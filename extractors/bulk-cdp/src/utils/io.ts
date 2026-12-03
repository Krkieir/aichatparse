import { createHash } from "node:crypto";
import { mkdir, open, rename } from "node:fs/promises";
import path from "node:path";
import { zstdCompressSync } from "node:zlib";
import type { ChatDocumentJson } from "../types.js";

export function sha256Hex(data: Uint8Array | string): string {
  return createHash("sha256").update(data).digest("hex");
}

export function compressZstd(data: Uint8Array | string): Buffer {
  const buf = typeof data === "string" ? Buffer.from(data, "utf8") : Buffer.from(data);
  return zstdCompressSync(buf);
}

/**
 * Atomically writes bytes/text to targetPath:
 * write to hidden .tmp -> fsync -> rename.
 */
export async function writeAtomic(targetPath: string, data: Uint8Array | string): Promise<void> {
  const dir = path.dirname(targetPath);
  const base = path.basename(targetPath);
  await mkdir(dir, { recursive: true });

  const tmpPath = path.join(dir, `.${base}.tmp.${process.pid}`);
  const handle = await open(tmpPath, "w");
  try {
    const buf = typeof data === "string" ? Buffer.from(data, "utf8") : data;
    await handle.writeFile(buf);
    await handle.sync();
  } finally {
    await handle.close();
  }

  await rename(tmpPath, targetPath);
}

/**
 * Deterministic JSON stringify with sorted object keys (matches BTreeMap ordering).
 */
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(",")}]`;
  }
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record)
    .filter((k) => record[k] !== undefined)
    .sort();
  const entries = keys.map((k) => `${JSON.stringify(k)}:${stableStringify(record[k])}`);
  return `{${entries.join(",")}}`;
}

/**
 * Computes canonical content_hash excluding `content_hash` and `updated_at`.
 */
export function computeCanonicalChatHash(chat: Omit<ChatDocumentJson, "content_hash">): string {
  const { updated_at: _ignored, ...canonical } = chat;
  return sha256Hex(stableStringify(canonical));
}

export interface BackoffOptions {
  maxAttempts?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  onRetry?: (attempt: number, err: unknown, delayMs: number) => void;
}

export async function withBackoff<T>(
  fn: () => Promise<T>,
  options: BackoffOptions = {},
): Promise<T> {
  const maxAttempts = options.maxAttempts ?? 4;
  const baseDelayMs = options.baseDelayMs ?? 1000;
  const maxDelayMs = options.maxDelayMs ?? 30000;

  let lastErr: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (attempt >= maxAttempts) {
        break;
      }
      const exp = Math.min(maxDelayMs, baseDelayMs * 2 ** (attempt - 1));
      const jitter = Math.floor(Math.random() * Math.min(1000, exp * 0.25));
      const delayMs = exp + jitter;
      options.onRetry?.(attempt, err, delayMs);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw lastErr;
}
