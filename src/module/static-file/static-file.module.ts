import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";
import { StaticFileService } from "./static-file.service";
import { StaticFileController } from "./static-file.controller";
import { LocalDiskAdapter } from "./storage/service/local-disk.adapter";
import { CloudinaryAdapter } from "./storage/service/cloudinary.adapter";
import { FileEntity } from "./_entities/file.entity";
import { FileCleanupCron } from "./clean-temp-file.cron";

@Module({
  imports: [TypeOrmModule.forFeature([FileEntity])],
  controllers: [StaticFileController],
  exports: [StaticFileService],
  providers: [
    StaticFileService,
    FileCleanupCron,
    {
      provide: "LocalDiskAdapter",
      useClass: LocalDiskAdapter,
    },
    {
      provide: "CloudinaryAdapter",
      useClass: CloudinaryAdapter,
    },
  ],
})
export class StaticFileModule {}
