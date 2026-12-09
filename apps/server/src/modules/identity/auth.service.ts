import {
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { JwtService } from "@nestjs/jwt";
import * as argon2 from "argon2";
import { createHash, randomBytes } from "node:crypto";
import { createTransport } from "nodemailer";
import { Pool, PoolClient, QueryResultRow } from "pg";
import { DATABASE_POOL } from "../../database/database.constants";
import { AccessTokenClaims, AuthTokens, AuthUser } from "./auth.types";
import { LoginDto } from "./dto/login.dto";
import { RegisterDto } from "./dto/register.dto";

const SESSION_LIFETIME_DAYS = 30;
const PASSWORD_RESET_LIFETIME_MINUTES = 30;
const EMAIL_VERIFICATION_LIFETIME_HOURS = 24;
const INVALID_CREDENTIALS = "Invalid email or password.";
const PASSWORD_RESET_RESPONSE =
  "If an account exists for this email, a reset link will be sent.";
const EMAIL_VERIFICATION_RESPONSE =
  "If this email can be verified, a verification link will be sent.";

interface UserRow extends QueryResultRow {
  id: string;
  email: string;
  display_name: string;
  password_hash: string;
  email_verified_at: Date | null;
  disabled_at: Date | null;
}

interface MailSettings {
  host: string;
  from: string;
  webUrl: string;
  port: number;
  secure: boolean;
  user?: string;
  password?: string;
}

interface SessionRow extends QueryResultRow {
  id: string;
  user_id: string;
  email: string;
  display_name: string;
  current_refresh_token_hash: string;
  expires_at: Date;
  revoked_at: Date | null;
  disabled_at: Date | null;
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    @Inject(DATABASE_POOL) private readonly pool: Pool,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
  ) {}

  async register(input: RegisterDto): Promise<{ message: string }> {
    const mailSettings = getMailSettings(this.config);
    const email = input.email.trim();
    const emailNormalized = email.toLowerCase();
    const passwordHash = await argon2.hash(input.password, {
      type: argon2.argon2id,
    });
    const client = await this.pool.connect();
    let user: Pick<UserRow, "id" | "email" | "display_name">;
    let rawToken: string;

    try {
      await client.query("BEGIN");
      const insertedUser = await client.query<UserRow>(
        `INSERT INTO users
          (email, email_normalized, password_hash, display_name)
         VALUES ($1, $2, $3, $4)
         RETURNING id, email, display_name, password_hash,
                   email_verified_at, disabled_at`,
        [email, emailNormalized, passwordHash, input.displayName.trim()],
      );
      const createdUser = insertedUser.rows[0];
      if (!createdUser) {
        throw new Error("User insert did not return the created user.");
      }

      user = createdUser;
      rawToken = createRefreshToken();
      await this.insertEmailVerificationToken(client, user.id, rawToken);
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      if (isUniqueViolation(error)) {
        return { message: EMAIL_VERIFICATION_RESPONSE };
      }
      throw error;
    } finally {
      client.release();
    }

    await this.sendVerificationEmail(user, rawToken, mailSettings);
    return { message: EMAIL_VERIFICATION_RESPONSE };
  }

  async login(input: LoginDto): Promise<AuthTokens> {
    const result = await this.pool.query<UserRow>(
      `SELECT id, email, display_name, password_hash, email_verified_at,
              disabled_at
       FROM users
       WHERE email_normalized = $1`,
      [input.email.trim().toLowerCase()],
    );
    const user = result.rows[0];

    if (!user) {
      await argon2.hash(input.password, { type: argon2.argon2id });
      throw new UnauthorizedException(INVALID_CREDENTIALS);
    }

    const passwordMatches = await argon2.verify(
      user.password_hash,
      input.password,
    );
    if (!passwordMatches || user.disabled_at || !user.email_verified_at) {
      throw new UnauthorizedException(INVALID_CREDENTIALS);
    }

    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const tokens = await this.createSession(client, user);
      await client.query("COMMIT");
      return tokens;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async refresh(rawToken: string): Promise<AuthTokens> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const tokenHash = hashToken(rawToken);
      const found = await client.query<SessionRow>(
        `SELECT s.id, s.user_id, u.email, u.display_name,
                s.current_refresh_token_hash, s.expires_at, s.revoked_at,
                u.disabled_at
         FROM auth_session_tokens t
         JOIN auth_sessions s ON s.id = t.session_id
         JOIN users u ON u.id = s.user_id
         WHERE t.token_hash = $1
         FOR UPDATE OF s`,
        [tokenHash],
      );
      const session = found.rows[0];
      if (!session) {
        await client.query("COMMIT");
        throw new UnauthorizedException("Invalid or expired session.");
      }

      const expired =
        session.revoked_at !== null ||
        session.disabled_at !== null ||
        session.expires_at.getTime() <= Date.now();
      if (expired) {
        await client.query("COMMIT");
        throw new UnauthorizedException("Invalid or expired session.");
      }

      if (session.current_refresh_token_hash.trim() !== tokenHash) {
        await client.query(
          "UPDATE auth_sessions SET revoked_at = now() WHERE id = $1",
          [session.id],
        );
        await client.query("COMMIT");
        throw new UnauthorizedException("Invalid or expired session.");
      }

      const rawNextToken = createRefreshToken();
      const nextTokenHash = hashToken(rawNextToken);
      await client.query(
        `UPDATE auth_sessions
         SET current_refresh_token_hash = $1, last_used_at = now()
         WHERE id = $2`,
        [nextTokenHash, session.id],
      );
      await client.query(
        "INSERT INTO auth_session_tokens (token_hash, session_id) VALUES ($1, $2)",
        [nextTokenHash, session.id],
      );
      const accessToken = await this.issueAccessToken(
        session.user_id,
        session.id,
      );
      await client.query("COMMIT");

      return {
        accessToken,
        refreshToken: rawNextToken,
        user: toAuthUserFromSession(session),
      };
    } catch (error) {
      if (error instanceof UnauthorizedException) {
        throw error;
      }
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async logout(rawRefreshToken: string | undefined): Promise<void> {
    if (!rawRefreshToken) {
      return;
    }

    await this.pool.query(
      `UPDATE auth_sessions s
       SET revoked_at = COALESCE(revoked_at, now())
       FROM auth_session_tokens t
       WHERE s.id = t.session_id AND t.token_hash = $1`,
      [hashToken(rawRefreshToken)],
    );
  }

  async resendEmailVerification(email: string): Promise<{ message: string }> {
    const mailSettings = getMailSettings(this.config);
    const result = await this.pool.query<
      Pick<UserRow, "id" | "email" | "display_name" | "email_verified_at">
    >(
      `SELECT id, email, display_name, email_verified_at
       FROM users
       WHERE email_normalized = $1 AND disabled_at IS NULL`,
      [email.trim().toLowerCase()],
    );
    const existing = result.rows[0];
    if (!existing || existing.email_verified_at) {
      return { message: EMAIL_VERIFICATION_RESPONSE };
    }

    const client = await this.pool.connect();
    let rawToken: string | undefined;
    let user: Pick<UserRow, "id" | "email" | "display_name"> | undefined;
    try {
      await client.query("BEGIN");
      const locked = await client.query<
        Pick<UserRow, "id" | "email" | "display_name" | "email_verified_at">
      >(
        `SELECT id, email, display_name, email_verified_at
         FROM users WHERE id = $1 AND disabled_at IS NULL FOR UPDATE`,
        [existing.id],
      );
      user = locked.rows[0];
      if (!user || locked.rows[0]?.email_verified_at) {
        await client.query("COMMIT");
        return { message: EMAIL_VERIFICATION_RESPONSE };
      }

      rawToken = createRefreshToken();
      await client.query(
        `UPDATE email_verification_tokens SET used_at = now()
         WHERE user_id = $1 AND used_at IS NULL`,
        [user.id],
      );
      await client.query(
        `DELETE FROM email_verification_tokens
         WHERE user_id = $1 AND created_at < now() - INTERVAL '90 days'`,
        [user.id],
      );
      await this.insertEmailVerificationToken(client, user.id, rawToken);
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }

    if (!user || !rawToken) {
      throw new Error("Email verification token was not created.");
    }
    await this.sendVerificationEmail(user, rawToken, mailSettings);
    return { message: EMAIL_VERIFICATION_RESPONSE };
  }

  async verifyEmail(token: string): Promise<{ message: string }> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const tokenResult = await client.query<{ user_id: string }>(
        `SELECT user_id FROM email_verification_tokens
         WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now()
         FOR UPDATE`,
        [hashToken(token)],
      );
      const verification = tokenResult.rows[0];
      if (!verification) {
        await client.query("COMMIT");
        throw new UnauthorizedException(
          "Email verification link is invalid or expired.",
        );
      }

      const update = await client.query(
        `UPDATE users SET email_verified_at = now(), updated_at = now()
         WHERE id = $1 AND disabled_at IS NULL AND email_verified_at IS NULL`,
        [verification.user_id],
      );
      if (!update.rowCount) {
        await client.query("COMMIT");
        throw new UnauthorizedException(
          "Email verification link is invalid or expired.",
        );
      }
      await client.query(
        `UPDATE email_verification_tokens SET used_at = now()
         WHERE user_id = $1 AND used_at IS NULL`,
        [verification.user_id],
      );
      await client.query("COMMIT");
      return { message: "Email verified. You can now sign in." };
    } catch (error) {
      if (error instanceof UnauthorizedException) {
        throw error;
      }
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async requestPasswordReset(email: string): Promise<{ message: string }> {
    const mailSettings = getMailSettings(this.config);

    const result = await this.pool.query<
      Pick<UserRow, "id" | "email" | "display_name">
    >(
      `SELECT id, email, display_name
       FROM users
       WHERE email_normalized = $1 AND disabled_at IS NULL
         AND email_verified_at IS NOT NULL`,
      [email.trim().toLowerCase()],
    );
    const user = result.rows[0];
    if (!user) {
      return { message: PASSWORD_RESET_RESPONSE };
    }

    const token = createRefreshToken();
    const tokenHash = hashToken(token);
    const expiresAt = new Date(
      Date.now() + PASSWORD_RESET_LIFETIME_MINUTES * 60 * 1000,
    );
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(`SELECT id FROM users WHERE id = $1 FOR UPDATE`, [
        user.id,
      ]);
      await client.query(
        `UPDATE password_reset_tokens SET used_at = now()
         WHERE user_id = $1 AND used_at IS NULL`,
        [user.id],
      );
      await client.query(
        `DELETE FROM password_reset_tokens
         WHERE user_id = $1 AND created_at < now() - INTERVAL '90 days'`,
        [user.id],
      );
      await client.query(
        `INSERT INTO password_reset_tokens (token_hash, user_id, expires_at)
         VALUES ($1, $2, $3)`,
        [tokenHash, user.id, expiresAt],
      );
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }

    const transporter = createMailTransport(mailSettings);
    const resetUrl = new URL("/reset-password", mailSettings.webUrl);
    resetUrl.searchParams.set("token", token);
    try {
      await transporter.sendMail({
        from: mailSettings.from,
        to: user.email,
        subject: "Reset your Shop Keeper password",
        text: `Hello ${user.display_name}, use this link to reset your password. The link expires in ${PASSWORD_RESET_LIFETIME_MINUTES} minutes: ${resetUrl.toString()}`,
        html: `<p>Hello ${escapeHtml(user.display_name)},</p><p><a href="${escapeHtml(resetUrl.toString())}">Reset your Shop Keeper password</a></p><p>This link expires in ${PASSWORD_RESET_LIFETIME_MINUTES} minutes. If you did not request this, you can ignore this email.</p>`,
      });
    } catch (error) {
      await this.pool.query(
        `UPDATE password_reset_tokens SET used_at = now()
         WHERE token_hash = $1 AND used_at IS NULL`,
        [tokenHash],
      );
      // Keep the response generic to avoid revealing whether the email exists.
      this.logger.error("Password reset email delivery failed.", error);
    } finally {
      transporter.close();
    }

    return { message: PASSWORD_RESET_RESPONSE };
  }

  private async insertEmailVerificationToken(
    client: PoolClient,
    userId: string,
    rawToken: string,
  ): Promise<void> {
    const expiresAt = new Date(
      Date.now() + EMAIL_VERIFICATION_LIFETIME_HOURS * 60 * 60 * 1000,
    );
    await client.query(
      `INSERT INTO email_verification_tokens (token_hash, user_id, expires_at)
       VALUES ($1, $2, $3)`,
      [hashToken(rawToken), userId, expiresAt],
    );
  }

  private async sendVerificationEmail(
    user: Pick<UserRow, "id" | "email" | "display_name">,
    token: string,
    mailSettings: MailSettings,
  ): Promise<void> {
    const verificationUrl = new URL("/verify-email", mailSettings.webUrl);
    verificationUrl.searchParams.set("token", token);
    const transporter = createMailTransport(mailSettings);
    try {
      await transporter.sendMail({
        from: mailSettings.from,
        to: user.email,
        subject: "Verify your Shop Keeper email",
        text: `Hello ${user.display_name}, verify your email within ${EMAIL_VERIFICATION_LIFETIME_HOURS} hours: ${verificationUrl.toString()}`,
        html: `<p>Hello ${escapeHtml(user.display_name)},</p><p><a href="${escapeHtml(verificationUrl.toString())}">Verify your email address</a></p><p>This link expires in ${EMAIL_VERIFICATION_LIFETIME_HOURS} hours.</p>`,
      });
    } catch (error) {
      // Keep the response generic to avoid revealing whether the email exists.
      this.logger.error("Account verification email delivery failed.", error);
    } finally {
      transporter.close();
    }
  }

  async completePasswordReset(
    token: string,
    newPassword: string,
  ): Promise<{ message: string }> {
    const tokenHash = hashToken(token);
    const validToken = await this.pool.query<{ user_id: string }>(
      `SELECT user_id FROM password_reset_tokens
       WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now()`,
      [tokenHash],
    );
    if (!validToken.rows[0]) {
      throw new UnauthorizedException(
        "Password reset link is invalid or expired.",
      );
    }

    const passwordHash = await argon2.hash(newPassword, {
      type: argon2.argon2id,
    });
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const tokenResult = await client.query<{
        token_hash: string;
        user_id: string;
      }>(
        `SELECT token_hash, user_id
         FROM password_reset_tokens
         WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now()
         FOR UPDATE`,
        [tokenHash],
      );
      const reset = tokenResult.rows[0];
      if (!reset) {
        await client.query("COMMIT");
        throw new UnauthorizedException(
          "Password reset link is invalid or expired.",
        );
      }

      await client.query(
        "UPDATE users SET password_hash = $1, updated_at = now() WHERE id = $2",
        [passwordHash, reset.user_id],
      );
      await client.query(
        "UPDATE auth_sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL",
        [reset.user_id],
      );
      await client.query(
        "UPDATE password_reset_tokens SET used_at = now() WHERE user_id = $1 AND used_at IS NULL",
        [reset.user_id],
      );
      await client.query(
        `DELETE FROM password_reset_tokens
         WHERE user_id = $1 AND created_at < now() - INTERVAL '90 days'`,
        [reset.user_id],
      );
      await client.query("COMMIT");
      return { message: "Password reset successfully. Please sign in again." };
    } catch (error) {
      if (error instanceof UnauthorizedException) {
        throw error;
      }
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async authenticateAccessToken(token: string): Promise<{
    user: AuthUser;
    sessionId: string;
  }> {
    let claims: AccessTokenClaims;
    try {
      claims = await this.jwt.verifyAsync<AccessTokenClaims>(token, {
        issuer: "shop-keeper",
        audience: "shop-keeper-client",
        algorithms: ["HS256"],
      });
    } catch {
      throw new UnauthorizedException("Invalid or expired access token.");
    }

    if (!claims.sub || !claims.sid) {
      throw new UnauthorizedException("Invalid or expired access token.");
    }

    const result = await this.pool.query<SessionRow>(
      `SELECT s.id, s.user_id, u.email, u.display_name,
              s.current_refresh_token_hash, s.expires_at, s.revoked_at,
              u.disabled_at
       FROM auth_sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.id = $1 AND s.user_id = $2
         AND s.revoked_at IS NULL AND s.expires_at > now()
         AND u.disabled_at IS NULL
         AND u.email_verified_at IS NOT NULL`,
      [claims.sid, claims.sub],
    );
    const session = result.rows[0];
    if (!session) {
      throw new UnauthorizedException("Invalid or expired access token.");
    }

    return {
      user: toAuthUserFromSession(session),
      sessionId: session.id,
    };
  }

  private async createSession(
    client: PoolClient,
    user: Pick<UserRow, "id" | "email" | "display_name">,
  ): Promise<AuthTokens> {
    const rawRefreshToken = createRefreshToken();
    const refreshTokenHash = hashToken(rawRefreshToken);
    const expiresAt = new Date(
      Date.now() + SESSION_LIFETIME_DAYS * 24 * 60 * 60 * 1000,
    );
    const inserted = await client.query<{ id: string }>(
      `INSERT INTO auth_sessions (user_id, current_refresh_token_hash, expires_at)
       VALUES ($1, $2, $3)
       RETURNING id`,
      [user.id, refreshTokenHash, expiresAt],
    );
    const sessionId = inserted.rows[0]?.id;
    if (!sessionId) {
      throw new Error("Session insert did not return the created session.");
    }

    await client.query(
      "INSERT INTO auth_session_tokens (token_hash, session_id) VALUES ($1, $2)",
      [refreshTokenHash, sessionId],
    );

    return {
      accessToken: await this.issueAccessToken(user.id, sessionId),
      refreshToken: rawRefreshToken,
      user: toAuthUser(user),
    };
  }

  private issueAccessToken(userId: string, sessionId: string) {
    return this.jwt.signAsync(
      { sub: userId, sid: sessionId },
      {
        issuer: "shop-keeper",
        audience: "shop-keeper-client",
        algorithm: "HS256",
        expiresIn: 900,
      },
    );
  }
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function createRefreshToken(): string {
  return randomBytes(32).toString("base64url");
}

function toAuthUser(
  user: Pick<UserRow, "id" | "email" | "display_name">,
): AuthUser {
  return {
    id: user.id,
    email: user.email,
    displayName: user.display_name,
  };
}

function toAuthUserFromSession(session: SessionRow): AuthUser {
  return {
    id: session.user_id,
    email: session.email,
    displayName: session.display_name,
  };
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "23505"
  );
}

function getMailSettings(config: ConfigService): MailSettings {
  const host = config.get<string>("MAIL_SMTP_HOST");
  const from = config.get<string>("MAIL_SMTP_FROM");
  const rawWebUrl = config.get<string>("SHOP_KEEPER_WEB_URL");
  const user = config.get<string>("MAIL_SMTP_USER");
  const password = config.get<string>("MAIL_SMTP_PASSWORD");
  if (!host || !from || !rawWebUrl) {
    throw new ServiceUnavailableException("Email delivery is not configured.");
  }
  if (Boolean(user) !== Boolean(password)) {
    throw new ServiceUnavailableException(
      "Both MAIL_SMTP_USER and MAIL_SMTP_PASSWORD must be configured.",
    );
  }

  let webUrl: URL;
  try {
    webUrl = new URL(rawWebUrl);
  } catch {
    throw new ServiceUnavailableException(
      "SHOP_KEEPER_WEB_URL must be a valid absolute URL.",
    );
  }
  if (
    !["http:", "https:"].includes(webUrl.protocol) ||
    webUrl.username ||
    webUrl.password ||
    (config.get<string>("NODE_ENV") === "production" &&
      webUrl.protocol !== "https:")
  ) {
    throw new ServiceUnavailableException(
      "SHOP_KEEPER_WEB_URL must use HTTP locally and HTTPS in production.",
    );
  }

  const rawPort = config.get<string>("MAIL_SMTP_PORT", "587");
  const port = Number(rawPort);
  if (!Number.isSafeInteger(port) || port < 1 || port > 65535) {
    throw new ServiceUnavailableException(
      "MAIL_SMTP_PORT must be an integer between 1 and 65535.",
    );
  }

  const secureValue = config.get<string>("MAIL_SMTP_SECURE", "false");
  if (secureValue !== "true" && secureValue !== "false") {
    throw new ServiceUnavailableException(
      "MAIL_SMTP_SECURE must be either true or false.",
    );
  }
  return {
    host,
    from,
    webUrl: webUrl.toString(),
    port,
    secure: secureValue === "true",
    ...(user && password ? { user, password } : {}),
  };
}

function createMailTransport(settings: MailSettings) {
  return createTransport({
    host: settings.host,
    port: settings.port,
    secure: settings.secure,
    ...(settings.user && settings.password
      ? { auth: { user: settings.user, pass: settings.password } }
      : {}),
  });
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => {
    const entities: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };
    return entities[character] ?? character;
  });
}
