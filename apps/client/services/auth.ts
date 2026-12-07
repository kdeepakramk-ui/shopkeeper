import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import type { AuthMessage, AuthSession } from "@shop-keeper/shared-types";

const apiBaseUrl = (
  process.env.EXPO_PUBLIC_API_URL ?? "http://localhost:3000"
).replace(/\/+$/, "");
const refreshTokenKey = "shop-keeper.refresh-token";
let refreshInFlight: Promise<AuthSession | null> | null = null;
let sessionRefreshHandler: ((session: AuthSession) => void) | undefined;

export class ClientApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message);
    this.name = "ClientApiError";
  }
}

export function isNativePlatform(): boolean {
  return Platform.OS !== "web";
}

export async function registerAccount(input: {
  email: string;
  password: string;
  displayName: string;
}): Promise<AuthMessage> {
  return requestMessage("/api/auth/register", input);
}

export async function requestEmailVerification(email: string): Promise<string> {
  const result = await requestMessage("/api/auth/email-verification/request", {
    email,
  });
  return result.message;
}

export async function verifyEmail(token: string): Promise<string> {
  const result = await requestMessage("/api/auth/email-verification/complete", {
    token,
  });
  return result.message;
}

export async function loginAccount(input: {
  email: string;
  password: string;
}): Promise<AuthSession> {
  const session = await requestAuth("/api/auth/login", input);
  await saveRefreshToken(session);
  return session;
}

export function setSessionRefreshHandler(
  handler: (session: AuthSession) => void,
): void {
  sessionRefreshHandler = handler;
}

export function restoreSession(): Promise<AuthSession | null> {
  if (!refreshInFlight) {
    refreshInFlight = performSessionRefresh().finally(() => {
      refreshInFlight = null;
    });
  }
  return refreshInFlight;
}

async function performSessionRefresh(): Promise<AuthSession | null> {
  const native = isNativePlatform();
  const refreshToken = native
    ? await SecureStore.getItemAsync(refreshTokenKey)
    : undefined;

  if (native && !refreshToken) {
    return null;
  }

  const response = await fetch(`${apiBaseUrl}/api/auth/refresh`, {
    method: "POST",
    credentials: "include",
    headers: {
      ...platformHeaders(),
      "Content-Type": "application/json",
    },
    body: JSON.stringify(native ? { refreshToken } : {}),
  });

  if (response.status === 401) {
    await clearRefreshToken();
    return null;
  }
  const session = await readSession(response);
  await saveRefreshToken(session);
  return session;
}

export async function logoutAccount(): Promise<void> {
  const native = isNativePlatform();
  const refreshToken = native
    ? await SecureStore.getItemAsync(refreshTokenKey)
    : undefined;
  try {
    const response = await fetch(`${apiBaseUrl}/api/auth/logout`, {
      method: "POST",
      credentials: "include",
      headers: {
        ...platformHeaders(),
        "Content-Type": "application/json",
      },
      body: JSON.stringify(native ? { refreshToken } : {}),
    });
    if (!response.ok) {
      throw new ClientApiError("Could not end the session.", response.status);
    }
  } finally {
    await clearRefreshToken();
  }
}

export async function requestPasswordReset(email: string): Promise<string> {
  const response = await fetch(
    `${apiBaseUrl}/api/auth/password-reset/request`,
    {
      method: "POST",
      credentials: "include",
      headers: {
        ...platformHeaders(),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ email }),
    },
  );
  if (!response.ok) {
    throw new ClientApiError(await readErrorMessage(response), response.status);
  }
  const result = (await response.json()) as { message: string };
  return result.message;
}

export async function completePasswordReset(
  token: string,
  newPassword: string,
): Promise<string> {
  const response = await fetch(
    `${apiBaseUrl}/api/auth/password-reset/complete`,
    {
      method: "POST",
      credentials: "include",
      headers: {
        ...platformHeaders(),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ token, newPassword }),
    },
  );
  if (!response.ok) {
    throw new ClientApiError(await readErrorMessage(response), response.status);
  }
  const result = (await response.json()) as { message: string };
  return result.message;
}

export async function authenticatedFetch(
  path: string,
  accessToken: string,
  init: RequestInit = {},
): Promise<Response> {
  let response = await sendAuthenticatedRequest(path, accessToken, init);
  if (response.status === 401) {
    const refreshed = await restoreSession();
    if (!refreshed) {
      throw new ClientApiError(await readErrorMessage(response), 401);
    }
    sessionRefreshHandler?.(refreshed);
    response = await sendAuthenticatedRequest(
      path,
      refreshed.accessToken,
      init,
    );
  }
  if (!response.ok) {
    throw new ClientApiError(await readErrorMessage(response), response.status);
  }
  return response;
}

async function sendAuthenticatedRequest(
  path: string,
  accessToken: string,
  init: RequestInit,
): Promise<Response> {
  const headers = new Headers(init.headers);
  for (const [name, value] of Object.entries(platformHeaders())) {
    headers.set(name, value);
  }
  headers.set("Authorization", `Bearer ${accessToken}`);
  return fetch(`${apiBaseUrl}${path}`, {
    ...init,
    credentials: "include",
    headers,
  });
}

async function requestAuth(path: string, body: object): Promise<AuthSession> {
  const response = await fetch(`${apiBaseUrl}${path}`, {
    method: "POST",
    credentials: "include",
    headers: {
      ...platformHeaders(),
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  const session = await readSession(response);
  if (isNativePlatform() && !session.refreshToken) {
    throw new Error("The API did not return a native refresh token.");
  }
  return session;
}

async function requestMessage(
  path: string,
  body: object,
): Promise<AuthMessage> {
  const response = await fetch(`${apiBaseUrl}${path}`, {
    method: "POST",
    credentials: "include",
    headers: {
      ...platformHeaders(),
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    throw new ClientApiError(await readErrorMessage(response), response.status);
  }
  return (await response.json()) as AuthMessage;
}

async function readSession(response: Response): Promise<AuthSession> {
  if (!response.ok) {
    throw new ClientApiError(await readErrorMessage(response), response.status);
  }
  return (await response.json()) as AuthSession;
}

async function readErrorMessage(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { message?: unknown };
    if (typeof body.message === "string") {
      return body.message;
    }
    if (
      Array.isArray(body.message) &&
      body.message.every((item) => typeof item === "string")
    ) {
      return body.message.join(" ");
    }
  } catch {
    return `Request failed with status ${response.status}.`;
  }
  return `Request failed with status ${response.status}.`;
}

function platformHeaders(): Record<string, string> {
  return {
    "X-Client-Platform": isNativePlatform() ? "native" : "web",
  };
}

async function saveRefreshToken(session: AuthSession): Promise<void> {
  if (!isNativePlatform()) {
    return;
  }
  if (!session.refreshToken) {
    throw new Error("The API did not return a native refresh token.");
  }
  await SecureStore.setItemAsync(refreshTokenKey, session.refreshToken);
}

async function clearRefreshToken(): Promise<void> {
  if (isNativePlatform()) {
    await SecureStore.deleteItemAsync(refreshTokenKey);
  }
}
