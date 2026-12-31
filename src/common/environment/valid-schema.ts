import * as Joi from "joi";

const requiredWithoutDatabaseEnv = (schema: Joi.Schema) =>
  schema.when("DATABASE_ENV", {
    is: Joi.exist(),
    then: Joi.optional(),
    otherwise: Joi.required(),
  });

export const envValidationSchema = Joi.object({
  // Node environment
  NODE_ENV: Joi.string().valid("development", "production", "test").required(),

  // App
  PORT: Joi.number().default(3000),
  HOST: Joi.string().default("localhost"),
  API_PREFIX: Joi.string().default("api"),
  APP_URL: Joi.string().default("http://localhost:3000"),

  // JWT
  JWT_SECRET: Joi.string().required(),
  JWT_EXPIRATION_TIME: Joi.string().default("1d"),

  // Database: DATABASE_ENV + DATABASE_URL_*, hoặc POSTGRES_* (cách cũ)
  DATABASE_ENV: Joi.string().valid("production", "test").optional(),
  DATABASE_URL_PRODUCTION: Joi.string().optional(),
  DATABASE_URL_TEST: Joi.string().optional(),
  POSTGRES_HOST: requiredWithoutDatabaseEnv(Joi.string()),
  POSTGRES_PORT: requiredWithoutDatabaseEnv(Joi.number()),
  POSTGRES_USER: requiredWithoutDatabaseEnv(Joi.string()),
  POSTGRES_PASSWORD: requiredWithoutDatabaseEnv(Joi.string()),
  POSTGRES_DB: requiredWithoutDatabaseEnv(Joi.string()),

  CACHE_MODULE: Joi.string().valid("Redis", "Memory").default("Memory"),

  // // Redis
  // REDIS_HOST: Joi.string().required(),
  // REDIS_PORT: Joi.number().default(6379),
  // REDIS_CACHE_PREFIX: Joi.string().default("redis-cache"),
  // REDIS_BULL_PREFIX: Joi.string().default("redis-bull"),

  // // Mail
  // SENDINBLUE_API_KEY: Joi.string().required(),

  // // Google API
  // GOOGLE_API_KEY: Joi.string().optional(),

  // # File Upload
  ROUTE_FOLDER: Joi.string().default("file"),
  ROOT_UPLOAD_FOLDER: Joi.string().default("./"),

  // # Cloudinary (thiếu key → app vẫn chạy, upload trả 503)
  CLOUDINARY_CLOUD_NAME: Joi.string().allow("").optional(),
  CLOUDINARY_API_KEY: Joi.string().allow("").optional(),
  CLOUDINARY_API_SECRET: Joi.string().allow("").optional(),
  CLOUDINARY_FOLDER: Joi.string().allow("").optional(),
});
