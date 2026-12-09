import {
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import * as argon2 from "argon2";
import { createTransport } from "nodemailer";
import { Pool } from "pg";
import { AuthService, hashToken } from "./auth.service";

jest.mock("argon2", () => ({
  hash: jest.fn(),
  verify: jest.fn(),
  argon2id: 2,
}));
jest.mock("nodemailer", () => ({
  createTransport: jest.fn(() => ({
    sendMail: jest.fn().mockResolvedValue(undefined),
    close: jest.fn(),
  })),
}));

describe("AuthService", () => {
  let pool: {
    query: jest.Mock;
    connect: jest.Mock;
  };
  let client: { query: jest.Mock; release: jest.Mock };
  let jwt: { signAsync: jest.Mock; verifyAsync: jest.Mock };
  let config: { get: jest.Mock };
  let service: AuthService;

  beforeEach(() => {
    client = { query: jest.fn(), release: jest.fn() };
    pool = {
      query: jest.fn(),
      connect: jest.fn().mockResolvedValue(client),
    };
    jwt = {
      signAsync: jest.fn().mockResolvedValue("access-token"),
      verifyAsync: jest.fn(),
    };
    config = {
      get: jest.fn((key: string, fallback?: string) => {
        const values: Record<string, string> = {
          MAIL_SMTP_HOST: "smtp.example.com",
          MAIL_SMTP_FROM: "Shop Keeper <no-reply@example.com>",
          MAIL_SMTP_PORT: "587",
          MAIL_SMTP_SECURE: "false",
          SHOP_KEEPER_WEB_URL: "https://shop.example.com",
        };
        return values[key] ?? fallback;
      }),
    };
    service = new AuthService(
      pool as unknown as Pool,
      jwt as never,
      config as unknown as ConfigService,
    );
    jest.clearAllMocks();
  });

  it("creates an unverified account and emails only a hashed verification token", async () => {
    const user = {
      id: "user-1",
      email: "owner@example.com",
      display_name: "Shop Owner",
      password_hash: "argon-hash",
      email_verified_at: null,
      disabled_at: null,
    };
    (argon2.hash as jest.Mock).mockResolvedValue("argon-hash");
    client.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [user] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });

    const result = await service.register({
      email: " Owner@Example.com ",
      password: "a-very-long-password",
      displayName: " Shop Owner ",
    });

    expect(result.message).toContain("verification link");
    expect(client.query).toHaveBeenNthCalledWith(1, "BEGIN");
    expect(client.query).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining("INSERT INTO users"),
      ["Owner@Example.com", "owner@example.com", "argon-hash", "Shop Owner"],
    );
    const verificationInsert = client.query.mock.calls.find(([query]) =>
      String(query).includes("INSERT INTO email_verification_tokens"),
    );
    expect(verificationInsert?.[1][0]).toMatch(/^[a-f0-9]{64}$/);
    expect(
      client.query.mock.calls.some(([query]) =>
        String(query).includes("INSERT INTO auth_sessions"),
      ),
    ).toBe(false);
    const transporter = jest.mocked(createTransport).mock.results[0]?.value;
    expect(transporter.sendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "owner@example.com",
        subject: "Verify your Shop Keeper email",
      }),
    );
    expect(client.query).toHaveBeenLastCalledWith("COMMIT");
    expect(client.release).toHaveBeenCalledTimes(1);
  });

  it("does not reveal an existing email during registration", async () => {
    (argon2.hash as jest.Mock).mockResolvedValue("argon-hash");
    client.query
      .mockResolvedValueOnce({ rows: [] })
      .mockRejectedValueOnce({ code: "23505" });

    await expect(
      service.register({
        email: "owner@example.com",
        password: "a-very-long-password",
        displayName: "Shop Owner",
      }),
    ).resolves.toEqual({
      message:
        "If this email can be verified, a verification link will be sent.",
    });
    expect(client.query).toHaveBeenLastCalledWith("ROLLBACK");
    expect(createTransport).not.toHaveBeenCalled();
  });

  it("uses the same credential error for an unknown account", async () => {
    pool.query.mockResolvedValue({ rows: [] });
    (argon2.hash as jest.Mock).mockResolvedValue("dummy-hash");

    await expect(
      service.login({ email: "unknown@example.com", password: "password" }),
    ).rejects.toThrow(new UnauthorizedException("Invalid email or password."));
    expect(argon2.hash).toHaveBeenCalledWith("password", {
      type: argon2.argon2id,
    });
    expect(pool.connect).not.toHaveBeenCalled();
  });

  it("does not allow an unverified account to create a session", async () => {
    pool.query.mockResolvedValue({
      rows: [
        {
          id: "user-1",
          email: "owner@example.com",
          display_name: "Shop Owner",
          password_hash: "argon-hash",
          email_verified_at: null,
          disabled_at: null,
        },
      ],
    });
    (argon2.verify as jest.Mock).mockResolvedValue(true);

    await expect(
      service.login({ email: "owner@example.com", password: "password" }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(pool.connect).not.toHaveBeenCalled();
  });

  it("verifies an email once and marks the matching token used", async () => {
    const rawToken = "email-verification-token";
    client.query.mockImplementation(async (query: string) => {
      if (query.includes("SELECT user_id FROM email_verification_tokens")) {
        return { rows: [{ user_id: "user-1" }] };
      }
      if (query.includes("UPDATE users SET email_verified_at")) {
        return { rowCount: 1, rows: [] };
      }
      return { rows: [] };
    });

    await expect(service.verifyEmail(rawToken)).resolves.toEqual({
      message: "Email verified. You can now sign in.",
    });
    expect(client.query).toHaveBeenCalledWith(
      expect.stringContaining("SELECT user_id FROM email_verification_tokens"),
      [hashToken(rawToken)],
    );
    expect(client.query).toHaveBeenCalledWith(
      expect.stringContaining("UPDATE email_verification_tokens"),
      ["user-1"],
    );
    expect(client.query).toHaveBeenLastCalledWith("COMMIT");
  });

  it("does not reveal account existence when requesting a password reset", async () => {
    pool.query.mockResolvedValue({ rows: [] });

    await expect(
      service.requestPasswordReset("unknown@example.com"),
    ).resolves.toEqual({
      message:
        "If an account exists for this email, a reset link will be sent.",
    });
    expect(createTransport).not.toHaveBeenCalled();
    expect(pool.connect).not.toHaveBeenCalled();
  });

  it("fails closed when password-reset email delivery is not configured", async () => {
    config.get.mockReturnValue(undefined);

    await expect(
      service.requestPasswordReset("owner@example.com"),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(pool.query).not.toHaveBeenCalled();
  });

  it("changes the password and revokes sessions when a reset token is valid", async () => {
    pool.query.mockResolvedValue({
      rows: [{ user_id: "user-1" }],
    });
    client.query.mockImplementation(async (query: string) => {
      if (query.includes("FROM password_reset_tokens")) {
        return {
          rows: [{ token_hash: hashToken("reset-token"), user_id: "user-1" }],
        };
      }
      return { rows: [], rowCount: 1 };
    });
    (argon2.hash as jest.Mock).mockResolvedValue("new-argon-hash");

    await expect(
      service.completePasswordReset("reset-token", "new-strong-password"),
    ).resolves.toMatchObject({
      message: expect.stringContaining("sign in again"),
    });
    expect(client.query).toHaveBeenCalledWith(
      expect.stringContaining("UPDATE users SET password_hash"),
      ["new-argon-hash", "user-1"],
    );
    expect(client.query).toHaveBeenCalledWith(
      expect.stringContaining("UPDATE auth_sessions SET revoked_at"),
      ["user-1"],
    );
    expect(client.query).toHaveBeenLastCalledWith("COMMIT");
  });

  it("rejects an invalid reset token before performing password hashing", async () => {
    pool.query.mockResolvedValue({ rows: [] });

    await expect(
      service.completePasswordReset("invalid-token", "new-strong-password"),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(argon2.hash).not.toHaveBeenCalled();
    expect(pool.connect).not.toHaveBeenCalled();
  });

  it("rotates refresh tokens and stores only their hashes", async () => {
    const oldToken = "old-refresh-token";
    client.query.mockImplementation(async (query: string) => {
      if (query.includes("FROM auth_session_tokens")) {
        return {
          rows: [
            {
              id: "session-1",
              user_id: "user-1",
              email: "owner@example.com",
              display_name: "Shop Owner",
              current_refresh_token_hash: hashToken(oldToken),
              expires_at: new Date(Date.now() + 60_000),
              revoked_at: null,
              disabled_at: null,
            },
          ],
        };
      }
      if (query.includes("INSERT INTO auth_session_tokens")) {
        return { rows: [] };
      }
      return { rows: [] };
    });

    const result = await service.refresh(oldToken);

    expect(result.refreshToken).not.toBe(oldToken);
    expect(result.accessToken).toBe("access-token");
    expect(result.user).toEqual({
      id: "user-1",
      email: "owner@example.com",
      displayName: "Shop Owner",
    });
    const tokenInsert = client.query.mock.calls.find(([query]) =>
      String(query).includes("INSERT INTO auth_session_tokens"),
    );
    expect(tokenInsert?.[1][0]).toBe(hashToken(result.refreshToken));
    expect(tokenInsert?.[1][0]).not.toBe(result.refreshToken);
    expect(client.query).toHaveBeenLastCalledWith("COMMIT");
  });

  it("authenticates the user with the user id, not the session id", async () => {
    jwt.verifyAsync.mockResolvedValue({ sub: "user-1", sid: "session-1" });
    pool.query.mockResolvedValue({
      rows: [
        {
          id: "session-1",
          user_id: "user-1",
          email: "owner@example.com",
          display_name: "Shop Owner",
          current_refresh_token_hash: "refresh-hash",
          expires_at: new Date(Date.now() + 60_000),
          revoked_at: null,
          disabled_at: null,
        },
      ],
    });

    await expect(
      service.authenticateAccessToken("access-token"),
    ).resolves.toEqual({
      user: {
        id: "user-1",
        email: "owner@example.com",
        displayName: "Shop Owner",
      },
      sessionId: "session-1",
    });
  });

  it("revokes the session when a previously rotated token is replayed", async () => {
    const oldToken = "old-refresh-token";
    client.query.mockImplementation(async (query: string) => {
      if (query.includes("FROM auth_session_tokens")) {
        return {
          rows: [
            {
              id: "session-1",
              user_id: "user-1",
              email: "owner@example.com",
              display_name: "Shop Owner",
              current_refresh_token_hash: hashToken("new-refresh-token"),
              expires_at: new Date(Date.now() + 60_000),
              revoked_at: null,
              disabled_at: null,
            },
          ],
        };
      }
      return { rows: [] };
    });

    await expect(service.refresh(oldToken)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(client.query).toHaveBeenCalledWith(
      "UPDATE auth_sessions SET revoked_at = now() WHERE id = $1",
      ["session-1"],
    );
    expect(client.query).toHaveBeenLastCalledWith("COMMIT");
  });
});
