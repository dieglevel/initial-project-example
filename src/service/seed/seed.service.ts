import { Inject, Injectable, OnModuleInit } from "@nestjs/common";
import { ConfigService, ConfigType } from "@nestjs/config";
import { databaseConfig } from "@/common/environment/types/database.type";
import { DataSource } from "typeorm";

@Injectable()
export class SeedService implements OnModuleInit {
  constructor(
    private dataSource: DataSource,
    @Inject(databaseConfig.KEY)
    private database: ConfigType<typeof databaseConfig>,
  ) {}

  async onModuleInit() {
    // Không bao giờ seed vào Production
    if (this.database.target === "test") {
      // Seeder
    }
  }
}
