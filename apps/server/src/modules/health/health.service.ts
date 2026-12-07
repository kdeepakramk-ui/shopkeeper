import {
  Inject,
  Injectable,
  ServiceUnavailableException,
} from "@nestjs/common";
import { DATABASE_POOL } from "../../database/database.constants";

interface DatabaseQueryClient {
  query(query: string): Promise<unknown>;
}

@Injectable()
export class HealthService {
  constructor(
    @Inject(DATABASE_POOL) private readonly pool: DatabaseQueryClient,
  ) {}

  async checkDatabase() {
    try {
      await this.pool.query("SELECT 1");
    } catch (error) {
      throw new ServiceUnavailableException(
        { status: "error", database: "error" },
        { cause: error },
      );
    }

    return { status: "ok", database: "ok" };
  }
}
