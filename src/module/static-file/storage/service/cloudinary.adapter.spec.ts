import { ServiceUnavailableException } from "@nestjs/common";
import type { ConfigService } from "@nestjs/config";
import { v2 as cloudinary } from "cloudinary";
import { FileType } from "../../enum";
import {
  CloudinaryAdapter,
  getResourceType,
  parseCloudinaryUrl,
} from "./cloudinary.adapter";

const createAdapter = (config: object) =>
  new CloudinaryAdapter({
    getOrThrow: () => ({ FOLDER: "app", ...config }),
  } as unknown as ConfigService);

const credentials = { CLOUD_NAME: "demo", API_KEY: "key", API_SECRET: "sec" };
const imageUrl =
  "https://res.cloudinary.com/demo/image/upload/v17/app/other/1-a.jpg";
const file = {
  originalname: "ảnh.jpg",
  mimetype: "image/jpeg",
  size: 3,
  buffer: Buffer.from("abc"),
} as Express.Multer.File;

describe("CloudinaryAdapter", () => {
  afterEach(() => jest.restoreAllMocks());

  it("maps mime types to Cloudinary resource types", () => {
    expect(getResourceType("image/png")).toBe("image");
    expect(getResourceType("audio/mpeg")).toBe("video");
    expect(getResourceType("application/pdf")).toBe("raw");
  });

  it("parses URLs, keeping the extension only for raw files", () => {
    expect(parseCloudinaryUrl(imageUrl)).toEqual({
      resourceType: "image",
      publicId: "app/other/1-a",
    });
    expect(
      parseCloudinaryUrl(
        "https://res.cloudinary.com/demo/raw/upload/v17/app/other/1-a.pdf",
      ),
    ).toEqual({ resourceType: "raw", publicId: "app/other/1-a.pdf" });
    expect(() => parseCloudinaryUrl("https://example.com/a.jpg")).toThrow();
  });

  it("uploads the buffer and stores the secure URL", async () => {
    const end = jest.fn();
    const uploadStream = jest
      .spyOn(cloudinary.uploader, "upload_stream")
      .mockImplementation(((
        _options: object,
        callback: (error: unknown, result: object) => void,
      ) => {
        end.mockImplementation(() =>
          callback(undefined, {
            public_id: "app/other/1-a",
            secure_url: imageUrl,
            bytes: 3,
          }),
        );
        return { end };
      }) as never);

    await expect(
      createAdapter(credentials).upload(file, FileType.OTHER),
    ).resolves.toEqual({
      fileKey: "app/other/1-a",
      storagePath: imageUrl,
      originalName: "ảnh.jpg",
      size: 3,
      mimeType: "image/jpeg",
    });
    expect(end).toHaveBeenCalledWith(file.buffer);
    expect(uploadStream).toHaveBeenCalledWith(
      expect.objectContaining({ resource_type: "image", folder: "app/other" }),
      expect.any(Function),
    );
  });

  it("rejects uploads when credentials are missing", async () => {
    await expect(createAdapter({}).upload(file)).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });

  it("reports deleted, missing and failed files", async () => {
    const destroy = jest
      .spyOn(cloudinary.uploader, "destroy")
      .mockResolvedValueOnce({ result: "ok" })
      .mockResolvedValueOnce({ result: "not found" })
      .mockResolvedValueOnce({ result: "error" });
    const adapter = createAdapter(credentials);

    await expect(adapter.delete(imageUrl)).resolves.toBe(true);
    await expect(adapter.delete(imageUrl)).resolves.toBe(false);
    await expect(adapter.delete(imageUrl)).rejects.toThrow("error");
    expect(destroy).toHaveBeenCalledWith(
      "app/other/1-a",
      expect.objectContaining({ resource_type: "image", invalidate: true }),
    );
  });
});
