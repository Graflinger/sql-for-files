import type { AsyncDuckDB } from "@duckdb/duckdb-wasm";

import { withDuckDBConnection } from "./duckdb";
import { quoteStringLiteral } from "./sql";

let dbPromise: Promise<AsyncDuckDB> | null = null;

/**
 * Resolve the same-origin base URL for versioned self-hosted DuckDB assets.
 *
 * Assets are prepared into `public/vendor/duckdb-<version>/` by
 * `scripts/prepare-duckdb-assets.ts` so runtime initialization never contacts
 * third-party CDNs or extensions.duckdb.org.
 */
export function getDuckDBVendorBaseUrl(
  packageVersion: string,
  origin: string = window.location.origin,
  baseUrl: string = import.meta.env.BASE_URL || "/"
): string {
  const normalizedBase = baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`;
  return `${origin}${normalizedBase}vendor/duckdb-${packageVersion}`;
}

/**
 * Fetch a self-hosted DuckDB WASM binary and transparently decompress gzip.
 *
 * The raw DuckDB WASM modules (~33-38 MB) exceed Cloudflare Pages' 25 MiB
 * per-file static asset limit, so they are stored as `.wasm.gz` (~7-8 MB) and
 * decompressed client-side before instantiation.
 */
export async function fetchWasmBinary(url: string): Promise<ArrayBuffer> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(
      `Failed to fetch DuckDB WASM module (${response.status} ${response.statusText})`
    );
  }

  const buffer = await response.arrayBuffer();
  const bytes = new Uint8Array(buffer);

  // Detect gzip magic header (0x1f 0x8b); if a proxy/server already decoded it
  // into raw WASM (\0asm), pass the buffer through directly.
  const isGzipped = bytes.byteLength >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
  if (!isGzipped) {
    return buffer;
  }

  if (typeof DecompressionStream === "undefined") {
    throw new Error(
      "Your browser does not support DecompressionStream required to load DuckDB WASM."
    );
  }

  const decompressedStream = new Blob([buffer])
    .stream()
    .pipeThrough(new DecompressionStream("gzip"));
  return new Response(decompressedStream).arrayBuffer();
}

async function initializeSelfHostedDuckDB(): Promise<AsyncDuckDB> {
  const duckdb = await import("@duckdb/duckdb-wasm");
  const vendorBaseUrl = getDuckDBVendorBaseUrl(duckdb.PACKAGE_VERSION);

  const bundles: import("@duckdb/duckdb-wasm").DuckDBBundles = {
    mvp: {
      mainModule: `${vendorBaseUrl}/duckdb-mvp.wasm.gz`,
      mainWorker: `${vendorBaseUrl}/duckdb-browser-mvp.worker.js`,
    },
    eh: {
      mainModule: `${vendorBaseUrl}/duckdb-eh.wasm.gz`,
      mainWorker: `${vendorBaseUrl}/duckdb-browser-eh.worker.js`,
    },
  };

  const bundle = await duckdb.selectBundle(bundles);
  if (!bundle.mainWorker) {
    throw new Error("Could not resolve self-hosted DuckDB Web Worker bundle.");
  }

  const wasmBuffer = await fetchWasmBinary(bundle.mainModule);
  const wasmBlobUrl = URL.createObjectURL(
    new Blob([wasmBuffer], { type: "application/wasm" })
  );

  const worker = new Worker(bundle.mainWorker);
  const logger = new duckdb.ConsoleLogger(duckdb.LogLevel.WARNING);
  const db = new duckdb.AsyncDuckDB(logger, worker);

  try {
    await db.instantiate(wasmBlobUrl, bundle.pthreadWorker);
  } catch (err) {
    worker.terminate();
    throw err;
  } finally {
    URL.revokeObjectURL(wasmBlobUrl);
  }

  const extensionRepoUrl = `${vendorBaseUrl}/extensions`;
  await withDuckDBConnection(db, async (conn) => {
    await conn.query(
      `SET custom_extension_repository = ${quoteStringLiteral(extensionRepoUrl)}`
    );
    await conn.query(
      `SET autoinstall_extension_repository = ${quoteStringLiteral(extensionRepoUrl)}`
    );
  });

  return db;
}

/**
 * Initialize and return the singleton self-hosted AsyncDuckDB instance.
 * Resets cached promise on failure so subsequent mounts can retry.
 */
export function getSelfHostedDuckDB(): Promise<AsyncDuckDB> {
  if (!dbPromise) {
    dbPromise = initializeSelfHostedDuckDB().catch((err) => {
      dbPromise = null;
      throw err;
    });
  }
  return dbPromise;
}

/** Reset cached singleton promise (intended for unit tests). */
export function resetSelfHostedDuckDB(): void {
  dbPromise = null;
}
