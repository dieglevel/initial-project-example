import {
  BadGatewayException,
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { v2 as cloudinary, type UploadApiResponse } from "cloudinary";
import { randomUUID } from "crypto";
import { extname } from "path";
import { Readable } from "stream";
import type { ReadableStream as WebReadableStream } from "stream/web";
import {
  FileStorageAdapter,
  StreamFileInfo,
  UploadedFileInfo,
} from "../file-storage.adapter";
import { FileType } from "../../enum";

type ResourceType = "image" | "video" | "raw";

interface CloudinaryConfig {
  CLOUD_NAME?: string;
  API_KEY?: string;
  API_SECRET?: string;
  FOLDER: string;
}

const UPLOAD_TIMEOUT_MS = 60_000;

/** Cloudinary xếp audio chung với video; mọi loại khác lưu nguyên bản (raw). */
export function getResourceType(mimeType: string): ResourceType {
  if (mimeType.startsWith("image/")) return "image";
  if (mimeType.startsWith("video/") || mimeType.startsWith("audio/")) {
    return "video";
  }
  return "raw";
}

/**
 * Lấy lại resource type và public id từ URL do Cloudinary trả về:
 * https://res.cloudinary.com/<cloud>/<type>/upload/v<version>/<public id>[.<ext>]
 * Với raw, phần đuôi thuộc về public id; với image / video thì không.
 */
export function parseCloudinaryUrl(url: string): {
  resourceType: ResourceType;
  publicId: string;
} {
  const match = new URL(url).pathname.match(
    /^\/[^/]+\/(image|video|raw)\/upload\/(?:v\d+\/)?(.+)$/,
  );
  if (!match) throw new Error(`Invalid Cloudinary URL: ${url}`);

  const resourceType = match[1] as ResourceType;
  const path = decodeURIComponent(match[2]);
  return {
    resourceType,
    publicId: resourceType === "raw" ? path : path.replace(/\.[^./]+$/, ""),
  };
}

/** `storagePath` của file Cloudinary là URL https đầy đủ. */
@Injectable()
export class CloudinaryAdapter implements FileStorageAdapter {
  private readonly logger = new Logger(CloudinaryAdapter.name);
  private readonly config: CloudinaryConfig;

  constructor(configService: ConfigService) {
    this.config = configService.getOrThrow<CloudinaryConfig>(
      "appConfig.CLOUDINARY",
    );
  }

  /** Báo lỗi khi dùng, không phải lúc khởi động, để thiếu key không làm sập cả app. */
  private getCredentials() {
    const { CLOUD_NAME, API_KEY, API_SECRET } = this.config;
    if (!CLOUD_NAME || !API_KEY || !API_SECRET) {
      this.logger.error(
        "Missing CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY or CLOUDINARY_API_SECRET",
      );
      throw new ServiceUnavailableException("File storage is not configured");
    }
    return {
      cloud_name: CLOUD_NAME,
      api_key: API_KEY,
      api_secret: API_SECRET,
      secure: true,
    };
  }

  async upload(
    file: Express.Multer.File,
    fileType: FileType = FileType.OTHER,
  ): Promise<UploadedFileInfo> {
    const credentials = this.getCredentials();
    const resourceType = getResourceType(file.mimetype);
    const name = `${Date.now()}-${randomUUID()}`;

    const result = await new Promise<UploadApiResponse>((resolve, reject) => {
      cloudinary.uploader
        .upload_stream(
          {
            ...credentials,
            resource_type: resourceType,
            folder: `${this.config.FOLDER}/${fileType}`,
            public_id:
              resourceType === "raw"
                ? `${name}${extname(file.originalname)}`
                : name,
            timeout: UPLOAD_TIMEOUT_MS,
          },
          (error, response) => {
            if (response && !error) return resolve(response);

            this.logger.error(
              `Upload failed: ${error?.http_code ?? ""} ${error?.message ?? "empty response"}`,
            );
            // 400 = file hỏng / không đúng định dạng; còn lại là lỗi phía lưu trữ
            reject(
              error?.http_code === 400
                ? new BadRequestException(error.message)
                : new BadGatewayException("File storage upload failed"),
            );
          },
        )
        .end(file.buffer);
    });

    return {
      fileKey: result.public_id,
      storagePath: result.secure_url,
      originalName: file.originalname,
      size: result.bytes,
      mimeType: file.mimetype,
    };
  }

  async delete(storagePath: string): Promise<boolean> {
    const { resourceType, publicId } = parseCloudinaryUrl(storagePath);
    const response = (await cloudinary.uploader.destroy(publicId, {
      ...this.getCredentials(),
      resource_type: resourceType,
      invalidate: true, // xóa cả bản cache trên CDN
    })) as { result: string };

    if (response.result === "ok") return true;
    if (response.result === "not found") return false;
    throw new Error(`Cloudinary delete failed: ${response.result}`);
  }

  async getStreamAndHeaders(
    storagePath: string,
    rangeHeader?: string,
  ): Promise<StreamFileInfo> {
    const response = await fetch(storagePath, {
      headers: rangeHeader ? { range: rangeHeader } : undefined,
    });
    if (!response.ok || !response.body) {
      await response.body?.cancel();
      if (response.status === 404 || response.status === 416) {
        throw new NotFoundException("File not found or range not satisfiable");
      }
      throw new BadGatewayException("File storage read failed");
    }

    const headers: Record<string, string> = {};
    for (const name of [
      "Content-Type",
      "Content-Length",
      "Content-Range",
      "Accept-Ranges",
    ]) {
      const value = response.headers.get(name);
      // fetch tự giải nén → Content-Length của bản nén không còn đúng
      if (
        value &&
        !(name === "Content-Length" && response.headers.has("content-encoding"))
      ) {
        headers[name] = value;
      }
    }

    return {
      statusCode: response.status,
      stream: Readable.fromWeb(response.body as WebReadableStream),
      headers,
    };
  }
}
