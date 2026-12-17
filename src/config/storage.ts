import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { access, mkdir, open, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, resolve } from "node:path";
import type { Readable } from "node:stream";
import { DeleteObjectCommand, GetObjectCommand, HeadBucketCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import type { AppEnv } from "./env.js";

type StorageDownload =
  | { type: "stream"; stream: Readable }
  | { type: "signed-url"; url: string };

export interface Storage {
  driver: AppEnv["STORAGE_DRIVER"];
  check(): Promise<void>;
  upload(key: string, body: Buffer, contentType: string): Promise<void>;
  download(key: string, attachmentName?: string): Promise<StorageDownload>;
  read(key: string, maxBytes: number): Promise<Buffer | null>;
  remove(key: string): Promise<void>;
}

export class StorageSizeError extends Error {}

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
    async read(key, maxBytes) {
      const file = await open(pathFor(key), "r").catch((error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") return null;
        throw error;
      });
      if (!file) return null;
      try {
        const { size } = await file.stat();
        if (size > maxBytes) throw new StorageSizeError();
        return await file.readFile();
      } finally {
        await file.close();
      }
    },
    async remove(key) {
      await rm(pathFor(key), { force: true });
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
      }), { abortSignal: AbortSignal.timeout(30_000) });
    },
    async download(key, attachmentName) {
      const fileName = attachmentName ? basename(attachmentName).replace(/[^a-z\d._ -]/gi, "_") : undefined;
      const command = new GetObjectCommand({
        Bucket: bucket, Key: storageKey(key),
        ResponseContentDisposition: fileName ? `attachment; filename="${fileName}"` : undefined,
      });
      const url = await getSignedUrl(client, command, { expiresIn: 15 * 60 });
      return { type: "signed-url", url };
    },
    async read(key, maxBytes) {
      const object = await client.send(new GetObjectCommand({ Bucket: bucket, Key: storageKey(key) }), {
        abortSignal: AbortSignal.timeout(15_000),
      }).catch((error: unknown) => {
        if (error instanceof Error && (error.name === "NoSuchKey" || error.name === "NotFound")) return null;
        throw error;
      });
      if (!object?.Body) return null;
      if (!(Symbol.asyncIterator in object.Body)) throw new Error("Stream R2 tidak tersedia.");
      const stream = object.Body as Readable;
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of stream) {
        const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
        size += bytes.length;
        if (size > maxBytes) throw new StorageSizeError();
        chunks.push(bytes);
      }
      return Buffer.concat(chunks, size);
    },
    async remove(key) {
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: storageKey(key) }), {
        abortSignal: AbortSignal.timeout(15_000),
      });
    },
  };
}

export function createStorage(env: AppEnv): Storage {
  if (env.STORAGE_DRIVER === "r2") {
    return r2Storage(env);
  }
  return localStorage(env.LOCAL_STORAGE_DIR);
}

export function storageForDriver(env: AppEnv, storage: Storage, driver: string) {
  if (driver === storage.driver) return storage;
  if (driver === "local") return localStorage(env.LOCAL_STORAGE_DIR ?? ".storage");
  return undefined;
}
