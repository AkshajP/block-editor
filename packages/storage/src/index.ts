import {
  CreateBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  NoSuchKey,
  PutObjectCommand,
  S3Client,
  S3ServiceException,
} from "@aws-sdk/client-s3";

/**
 * Where uploaded images and snapshot PDFs live: an S3-compatible object
 * store (MinIO in development, S3/R2/GCS in production). Keys are opaque
 * paths chosen by callers (`assets/<workspace>/<sha256>`,
 * `snapshots/<id>.pdf`) and stored as `storageKey` on their rows. The
 * bucket is private; the app serves objects after its own access checks.
 */
export interface BlobStore {
  put(key: string, bytes: Uint8Array, contentType: string): Promise<void>;
  /** The object's bytes, or null when there is none. */
  get(key: string): Promise<Uint8Array | null>;
  /** Removes the object; a missing one is not an error. */
  delete(key: string): Promise<void>;
}

export interface S3StoreConfig {
  bucket: string;
  /** e.g. http://localhost:9000 for MinIO; omit for AWS. */
  endpoint?: string;
  region: string;
  accessKeyId?: string;
  secretAccessKey?: string;
  /** MinIO and most S3-compatibles want path-style URLs. */
  forcePathStyle?: boolean;
  /** Create the bucket on first use (development). */
  createBucket?: boolean;
}

export function s3Store(config: S3StoreConfig): BlobStore {
  const client = new S3Client({
    region: config.region,
    endpoint: config.endpoint,
    forcePathStyle: config.forcePathStyle,
    credentials: config.accessKeyId && config.secretAccessKey ? { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey } : undefined,
  });
  const Bucket = config.bucket;

  let ready: Promise<void> | null = null;
  const ensureBucket = () =>
    (ready ??= (async () => {
      if (!config.createBucket) return;
      try {
        await client.send(new HeadBucketCommand({ Bucket }));
      } catch (e) {
        if (status(e) !== 404 && status(e) !== 403) throw e;
        await client.send(new CreateBucketCommand({ Bucket })).catch((err) => {
          if (!/BucketAlreadyOwnedByYou|BucketAlreadyExists/.test(String((err as Error).name))) throw err;
        });
      }
    })().catch((e) => {
      ready = null;
      throw e;
    }));

  return {
    async put(key, bytes, contentType) {
      await ensureBucket();
      await client.send(new PutObjectCommand({ Bucket, Key: key, Body: bytes, ContentType: contentType, ContentLength: bytes.byteLength }));
    },
    async get(key) {
      await ensureBucket();
      try {
        const res = await client.send(new GetObjectCommand({ Bucket, Key: key }));
        return res.Body ? await res.Body.transformToByteArray() : null;
      } catch (e) {
        if (e instanceof NoSuchKey || status(e) === 404) return null;
        throw e;
      }
    },
    async delete(key) {
      await ensureBucket();
      await client.send(new DeleteObjectCommand({ Bucket, Key: key }));
    },
  };
}

function status(e: unknown): number | undefined {
  return e instanceof S3ServiceException ? e.$metadata.httpStatusCode : (e as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode;
}

/** For tests: objects in a Map. */
export function memoryStore(): BlobStore & { keys(): string[] } {
  const objects = new Map<string, Uint8Array>();
  return {
    async put(key, bytes) {
      objects.set(key, new Uint8Array(bytes));
    },
    async get(key) {
      return objects.get(key) ?? null;
    },
    async delete(key) {
      objects.delete(key);
    },
    keys: () => [...objects.keys()].sort(),
  };
}

/**
 * The store configured by the environment:
 *
 *   S3_ENDPOINT, S3_REGION (default us-east-1), S3_BUCKET,
 *   S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY,
 *   S3_FORCE_PATH_STYLE ("true" for MinIO), S3_CREATE_BUCKET ("true" in dev)
 */
export function storeFromEnv(env: Record<string, string | undefined> = process.env): BlobStore {
  if (!env.S3_BUCKET) throw new Error("Object storage isn't configured: set S3_BUCKET (and S3_ENDPOINT etc.; see apps/web/.env.example)");
  return s3Store({
    bucket: env.S3_BUCKET,
    endpoint: env.S3_ENDPOINT || undefined,
    region: env.S3_REGION || "us-east-1",
    accessKeyId: env.S3_ACCESS_KEY_ID,
    secretAccessKey: env.S3_SECRET_ACCESS_KEY,
    forcePathStyle: env.S3_FORCE_PATH_STYLE === "true",
    createBucket: env.S3_CREATE_BUCKET === "true",
  });
}

let shared: BlobStore | null = null;

/** The app's store, from the environment, made once. */
export function blobStore(): BlobStore {
  return (shared ??= storeFromEnv());
}
