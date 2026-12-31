import { ApiEntity } from "@/common/decorator/api-swagger/api-entity-property.decorator";
import { BaseEntity } from "@/common/global-entity/base-entity.entity";
import { ProfileEntity } from "@/module/profile/_entities/profile.entity";
import { Column, Entity, Index, JoinColumn, OneToOne } from "typeorm";
import { FileProvider, FileType } from "../enum";
import { ApiProperty } from "@nestjs/swagger";
import { Exclude, Expose } from "class-transformer";

@ApiEntity()
@Entity("files")
@Index(["createdAt"])
@Index(["fileType"])
@Index(["provider"])
export class FileEntity extends BaseEntity {
  @ApiProperty({ enum: FileType, default: FileType.OTHER })
  @Exclude()
  @Column({ type: "enum", enum: FileType, default: FileType.OTHER })
  fileType: FileType;

  @ApiProperty({ enum: FileProvider, default: FileProvider.LOCAL_DISK })
  @Expose({ groups: ["fileProvider"] })
  @Column({
    type: "enum",
    enum: FileProvider,
    nullable: false,
    default: FileProvider.LOCAL_DISK,
  })
  provider: FileProvider;

  // LocalDisk: đường dẫn tương đối, vd: other/abc123.jpg · Cloudinary: URL https đầy đủ
  @Expose({ groups: ["fileProvider"] })
  @Column({ type: "varchar" })
  storagePath: string;

  @Expose({ groups: ["fileProvider"] })
  @Column({ type: "bigint" })
  size: number;

  @Expose({ groups: ["fileProvider"] })
  @Column({ type: "varchar" })
  fileKey: string;

  @Expose({ groups: ["fileProvider"] })
  @Column({ type: "varchar" })
  originalName: string;

  @Expose({ groups: ["fileProvider"] })
  @Column({ type: "varchar" })
  mimeType: string;

  @Expose({ groups: ["fileProvider"] })
  @Column({ type: "int", nullable: true, default: null })
  order: number;

  //Description
  @Expose({ groups: ["fileProvider"] })
  @Column({ nullable: true })
  metadata: string;

  // File tạm (upload xong nhưng chưa attach entity)
  @Expose({ groups: ["fileProvider"] })
  @Column({ default: true })
  isTemporary: boolean;

  @Expose()
  @ApiProperty({
    description: "URL to access the file",
    type: "string",
    example: "https://yourapp.com/file/abc123.jpg",
  })
  get url(): string {
    if (this.provider === FileProvider.CLOUDINARY) return this.storagePath;
    return `${process.env.APP_URL}/file/${this.storagePath}`;
  }
}
