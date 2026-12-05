import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { access, mkdir, open, rename, rm, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import type { Readable } from "node:stream";
import { GetObjectCommand, HeadBucketCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import type { AppEnv } from "./env.js";

type StorageDownload =
  | { type: "stream"; stream: Readable }
  | { type: "signed-url"; url: string };

export interface Storage {
  driver: AppEnv["STORAGE_DRIVER"];
  check(): Promise<void>;
  upload(key: string, body: Buffer, contentType: string): Promise<void>;
  download(key: string): Promise<StorageDownload>;
}

function storageKey(key: string) {
  const segments = key.split("/");
  if (!segments.every((segment) => /^[a-z\d_-][a-z\d_.-]*$/i.test(segment))) {
    throw new Error("Key aset penyimpanan tidak valid.");
  }
  return key;
}

function localStorage(directory: string): Storage {
  const root = resolve(directory);
  const pathFor = (key: string) => resolve(root, storageKey(key));

  return {
    driver: "local",
    async check() {
      await mkdir(root, { recursive: true });
      await access(root, constants.R_OK | constants.W_OK | constants.X_OK);
    },
    async upload(key, body) {
      const path = pathFor(key);
      await mkdir(dirname(path), { recursive: true });

      const temporaryPath = `${path}.${randomUUID()}.tmp`;
      try {
        await writeFile(temporaryPath, body, { flag: "wx" });
        await rename(temporaryPath, path);
      } catch (error) {
        await rm(temporaryPath, { force: true }).catch(() => {});
        throw error;
      }
    },
    async download(key) {
      const file = await open(pathFor(key), "r");
      return { type: "stream", stream: file.createReadStream() };
    },
  };
}

function r2Storage(env: Extract<AppEnv, { STORAGE_DRIVER: "r2" }>): Storage {
  const bucket = env.R2_BUCKET_NAME;
  const client = new S3Client({
    region: "auto",
    endpoint: `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: env.R2_ACCESS_KEY_ID,
      secretAccessKey: env.R2_SECRET_ACCESS_KEY,
    },
    requestChecksumCalculation: "WHEN_REQUIRED",
  });

  return {
    driver: "r2",
    async check() {
      await client.send(new HeadBucketCommand({ Bucket: bucket }), {
        abortSignal: AbortSignal.timeout(5_000),
      });
    },
    async upload(key, body, contentType) {
      await client.send(new PutObjectCommand({
        Bucket: bucket,
        Key: storageKey(key),
        Body: body,
        ContentType: contentType,
      }));
    },
    async download(key) {
      const command = new GetObjectCommand({ Bucket: bucket, Key: storageKey(key) });
      const url = await getSignedUrl(client, command, { expiresIn: 15 * 60 });
      return { type: "signed-url", url };
    },
  };
}

export function createStorage(env: AppEnv): Storage {
  if (env.STORAGE_DRIVER === "r2") {
    return r2Storage(env);
  }
  return localStorage(env.LOCAL_STORAGE_DIR);
}
