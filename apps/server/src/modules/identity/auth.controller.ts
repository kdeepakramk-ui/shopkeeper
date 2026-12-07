import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Throttle, ThrottlerGuard } from "@nestjs/throttler";
import { Request, Response } from "express";
import { AuthGuard } from "./auth.guard";
import { AuthService } from "./auth.service";
import { CurrentUser } from "./current-user.decorator";
import { LoginDto } from "./dto/login.dto";
import { EmailVerificationRequestDto } from "./dto/email-verification.dto";
import { EmailVerificationTokenDto } from "./dto/email-verification-token.dto";
import { PasswordResetCompleteDto } from "./dto/password-reset-complete.dto";
import { PasswordResetRequestDto } from "./dto/password-reset-request.dto";
import { RefreshDto } from "./dto/refresh.dto";
import { RegisterDto } from "./dto/register.dto";
import { AuthTokens, AuthUser } from "./auth.types";

const REFRESH_COOKIE = "shop_keeper_refresh";
const REFRESH_COOKIE_PATH = "/api/auth";
const REFRESH_COOKIE_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;

@ApiTags("identity")
@Controller("auth")
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly config: ConfigService,
  ) {}

  @Post("register")
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({ summary: "Register an account" })
  async register(
    @Body() input: RegisterDto,
  ) {
    return this.authService.register(input);
  }

  @Post("email-verification/request")
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  @ApiOperation({ summary: "Request an account verification email" })
  requestEmailVerification(@Body() input: EmailVerificationRequestDto) {
    return this.authService.resendEmailVerification(input.email);
  }

  @Post("email-verification/complete")
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({ summary: "Verify an account email using its token" })
  verifyEmail(@Body() input: EmailVerificationTokenDto) {
    return this.authService.verifyEmail(input.token);
  }

  @Post("login")
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({ summary: "Log in with email and password" })
  async login(
    @Body() input: LoginDto,
    @Headers("x-client-platform") platform: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    const tokens = await this.authService.login(input);
    return this.writeTokens(tokens, platform, response);
  }

  @Post("refresh")
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Rotate a refresh token" })
  async refresh(
    @Body() input: RefreshDto,
    @Headers("x-client-platform") platform: string | undefined,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    const isNative = platform === "native";
    const rawToken = isNative
      ? input.refreshToken
      : readCookie(request, REFRESH_COOKIE);
    if (!rawToken) {
      throw new UnauthorizedException("Refresh token is required.");
    }

    const tokens = await this.authService.refresh(rawToken);
    return this.writeTokens(tokens, platform, response);
  }

  @Post("password-reset/request")
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  @ApiOperation({ summary: "Request a password reset email" })
  requestPasswordReset(@Body() input: PasswordResetRequestDto) {
    return this.authService.requestPasswordReset(input.email);
  }

  @Post("password-reset/complete")
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({ summary: "Set a new password using a reset token" })
  completePasswordReset(@Body() input: PasswordResetCompleteDto) {
    return this.authService.completePasswordReset(
      input.token,
      input.newPassword,
    );
  }

  @Post("logout")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: "Revoke the current session" })
  async logout(
    @Body() input: RefreshDto,
    @Headers("x-client-platform") platform: string | undefined,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    const rawToken =
      platform === "native"
        ? input.refreshToken
        : readCookie(request, REFRESH_COOKIE);
    await this.authService.logout(rawToken);
    response.setHeader("Set-Cookie", this.clearRefreshCookie());
  }

  @Get("me")
  @UseGuards(AuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: "Get the authenticated account" })
  me(@CurrentUser() user: AuthUser): AuthUser {
    return user;
  }

  private writeTokens(
    tokens: AuthTokens,
    platform: string | undefined,
    response: Response,
  ) {
    if (platform === "native") {
      return tokens;
    }

    response.setHeader(
      "Set-Cookie",
      this.createRefreshCookie(tokens.refreshToken),
    );
    return { accessToken: tokens.accessToken, user: tokens.user };
  }

  private createRefreshCookie(token: string): string {
    const secure = this.config.get("NODE_ENV") === "production";
    return [
      `${REFRESH_COOKIE}=${encodeURIComponent(token)}`,
      "HttpOnly",
      "SameSite=Strict",
      `Path=${REFRESH_COOKIE_PATH}`,
      `Max-Age=${REFRESH_COOKIE_MAX_AGE_SECONDS}`,
      ...(secure ? ["Secure"] : []),
    ].join("; ");
  }

  private clearRefreshCookie(): string {
    const secure = this.config.get("NODE_ENV") === "production";
    return [
      `${REFRESH_COOKIE}=`,
      "HttpOnly",
      "SameSite=Strict",
      `Path=${REFRESH_COOKIE_PATH}`,
      "Max-Age=0",
      ...(secure ? ["Secure"] : []),
    ].join("; ");
  }
}

function readCookie(request: Request, name: string): string | undefined {
  const cookies = request.headers.cookie?.split(";") ?? [];
  const prefix = `${name}=`;
  const cookie = cookies.map((value) => value.trim()).find((value) =>
    value.startsWith(prefix),
  );
  if (!cookie) {
    return undefined;
  }

  const encodedValue = cookie.slice(prefix.length);
  try {
    return decodeURIComponent(encodedValue);
  } catch {
    return undefined;
  }
}
