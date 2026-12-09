import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { DatabaseModule } from "./database/database.module";
import { HealthModule } from "./modules/health/health.module";
import { IdentityModule } from "./modules/identity/identity.module";
import { OrganizationsModule } from "./modules/businesses/organizations.module";
import { ConnectionsModule } from "./modules/connections/connections.module";
import { DocumentsModule } from "./modules/documents/documents.module";

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ["../../.env", ".env"],
    }),
    DatabaseModule,
    HealthModule,
    IdentityModule,
    OrganizationsModule,
    ConnectionsModule,
    DocumentsModule,
  ],
})
export class AppModule {}
