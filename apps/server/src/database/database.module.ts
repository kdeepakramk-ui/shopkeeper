import { Module, OnApplicationShutdown } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Pool } from "pg";
import { DATABASE_POOL } from "./database.constants";
import { getIntegerConfig } from "../config/numeric-config";

class DatabaseShutdown implements OnApplicationShutdown {
  constructor(private readonly pool: Pool) {}

  async onApplicationShutdown(): Promise<void> {
    await this.pool.end();
  }
}

@Module({
  providers: [
    {
      provide: DATABASE_POOL,
      inject: [ConfigService],
      useFactory: (config: ConfigService) =>
        new Pool({
          connectionString: config.getOrThrow<string>("DATABASE_URL"),
          max: getIntegerConfig(config, "DATABASE_POOL_MAX", 10, 1, 100),
          idleTimeoutMillis: getIntegerConfig(
            config,
            "DATABASE_IDLE_TIMEOUT_MS",
            30000,
            1000,
            300000,
          ),
          connectionTimeoutMillis: getIntegerConfig(
            config,
            "DATABASE_CONNECT_TIMEOUT_MS",
            5000,
            100,
            60000,
          ),
        }),
    },
    {
      provide: DatabaseShutdown,
      inject: [DATABASE_POOL],
      useFactory: (pool: Pool) => new DatabaseShutdown(pool),
    },
  ],
  exports: [DATABASE_POOL],
})
export class DatabaseModule {}
