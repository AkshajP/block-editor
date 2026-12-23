import { describe, expect, it } from "vitest";

import { memoryStore, storeFromEnv } from "./index";

describe("memoryStore", () => {
  it("puts, gets and deletes", async () => {
    const store = memoryStore();
    await store.put("a/b", new Uint8Array([1, 2, 3]), "application/octet-stream");
    expect(await store.get("a/b")).toEqual(new Uint8Array([1, 2, 3]));
    expect(await store.get("missing")).toBeNull();
    await store.delete("a/b");
    await store.delete("a/b");
    expect(store.keys()).toEqual([]);
  });
});

describe("storeFromEnv", () => {
  it("needs a bucket", () => {
    expect(() => storeFromEnv({})).toThrow(/S3_BUCKET/);
  });
});

// Against a real S3 API (MinIO from docker-compose):
//   S3_ENDPOINT=http://localhost:9000 S3_ACCESS_KEY_ID=minioadmin S3_SECRET_ACCESS_KEY=minioadmin pnpm --filter @block-editor/storage test
const endpoint = process.env.S3_ENDPOINT;
describe.skipIf(!endpoint)("s3Store (live)", () => {
  const store = storeFromEnv({
    S3_ENDPOINT: endpoint,
    S3_BUCKET: process.env.S3_TEST_BUCKET ?? "block-editor-test",
    S3_ACCESS_KEY_ID: process.env.S3_ACCESS_KEY_ID,
    S3_SECRET_ACCESS_KEY: process.env.S3_SECRET_ACCESS_KEY,
    S3_FORCE_PATH_STYLE: "true",
    S3_CREATE_BUCKET: "true",
  });

  it("creates its bucket and round-trips an object", async () => {
    const key = `test/${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const bytes = new TextEncoder().encode("hello, object store");
    await store.put(key, bytes, "text/plain");
    expect(await store.get(key)).toEqual(bytes);
    await store.delete(key);
    expect(await store.get(key)).toBeNull();
    await store.delete(key);
  });
});
