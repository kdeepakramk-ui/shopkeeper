import type { ApiError } from "@shop-keeper/shared-types";

export class ApiRequestError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly details?: ApiError,
  ) {
    super(message);
    this.name = "ApiRequestError";
  }
}

export function createApiClient(baseUrl: string) {
  const normalizedBaseUrl = baseUrl.replace(/\/+$/, "");

  return {
    async get<T>(path: string, signal?: AbortSignal): Promise<T> {
      const response = await fetch(
        `${normalizedBaseUrl}/${path.replace(/^\/+/, "")}`,
        { method: "GET", signal },
      );

      if (!response.ok) {
        let details: ApiError | undefined;
        try {
          details = (await response.json()) as ApiError;
        } catch {
          details = undefined;
        }
        throw new ApiRequestError(
          details?.message ?? `Request failed with status ${response.status}`,
          response.status,
          details,
        );
      }

      return (await response.json()) as T;
    },
  };
}
