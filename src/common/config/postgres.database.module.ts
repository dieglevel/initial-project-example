import { Module, OnModuleInit } from "@nestjs/common";
import { ConfigType } from "@nestjs/config";
import { TypeOrmModule } from "@nestjs/typeorm";
import { toPgOptions } from "../database/database-target";
import { databaseConfig } from "../environment/types/database.type";

@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      inject: [databaseConfig.KEY],
      useFactory: (database: ConfigType<typeof databaseConfig>) => {
        const { user, ...connection } = toPgOptions(database.connection);
        return {
          type: "postgres",
          ...connection,
          username: user,
          autoLoadEntities: true,
          entities: ["dist/**/*.entity.js"],
          // Schema chỉ thay đổi qua migration
          synchronize: false,
          dropSchema: false,
        };
      },
    }),
  ],
  exports: [],
  providers: [],
})
export class InitialPostgresModule implements OnModuleInit {
  onModuleInit() {}
}
