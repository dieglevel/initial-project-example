import { registerAs } from "@nestjs/config";

type AppConfigType = {
  NODE_ENV: "development" | "production" | "test";

  PORT: number;
  HOST: string;
  API_PREFIX: string;
  APP_URL: string;

  ROUTE_FOLDER: string;
  ROOT_UPLOAD_FOLDER: string;

  CLOUDINARY: {
    CLOUD_NAME?: string;
    API_KEY?: string;
    API_SECRET?: string;
    FOLDER: string;
  };

  MAIL: {
    SENDINBLUE_KEY?: string;
  };

  GOOGLE: {
    API_KEY?: string;
  };
};

export const appConfig = registerAs(
  "appConfig",
  (): AppConfigType => ({
    NODE_ENV: process.env.NODE_ENV as "development" | "production" | "test",
    PORT: parseInt(process.env.PORT ?? "3000", 10),
    HOST: process.env.HOST ?? "localhost",
    API_PREFIX: process.env.API_PREFIX ?? "api",
    APP_URL:
      process.env.APP_URL ??
      `http://${process.env.HOST ?? "localhost"}:${process.env.PORT ?? 3000}`,

    ROUTE_FOLDER: process.env.ROUTE_FOLDER ?? "file",
    ROOT_UPLOAD_FOLDER: process.env.ROOT_UPLOAD_FOLDER ?? "./",

    CLOUDINARY: {
      CLOUD_NAME: process.env.CLOUDINARY_CLOUD_NAME,
      API_KEY: process.env.CLOUDINARY_API_KEY,
      API_SECRET: process.env.CLOUDINARY_API_SECRET,
      FOLDER: process.env.CLOUDINARY_FOLDER || "dieglevel",
    },

    MAIL: {
      SENDINBLUE_KEY: process.env.SENDINBLUE_API_KEY,
    },

    GOOGLE: {
      API_KEY: process.env.GOOGLE_API_KEY,
    },
  }),
);
