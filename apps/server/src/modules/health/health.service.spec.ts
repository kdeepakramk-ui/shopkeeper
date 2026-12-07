import { ServiceUnavailableException } from "@nestjs/common";
import { HealthService } from "./health.service";

describe("HealthService", () => {
  it("reports the database as ready when the query succeeds", async () => {
    const query = jest.fn(async () => undefined);
    const service = new HealthService({ query });

    await expect(service.checkDatabase()).resolves.toEqual({
      status: "ok",
      database: "ok",
    });
    expect(query).toHaveBeenCalledWith("SELECT 1");
  });

  it("returns service unavailable when PostgreSQL cannot be reached", async () => {
    const databaseError = new Error("connection refused");
    const query = jest.fn(async () => {
      throw databaseError;
    });
    const service = new HealthService({ query });

    const error = await service
      .checkDatabase()
      .catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(ServiceUnavailableException);
    if (!(error instanceof ServiceUnavailableException)) {
      throw new Error("Expected a ServiceUnavailableException.");
    }

    expect(error.getStatus()).toBe(503);
    expect(error.getResponse()).toEqual({
      status: "error",
      database: "error",
    });
    expect(error.cause).toBe(databaseError);
  });
});
