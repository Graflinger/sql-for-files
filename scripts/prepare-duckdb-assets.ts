import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { gzipSync } from "node:zlib";

/**
 * Prepares self-hosted DuckDB-WASM runtime assets in public/vendor/duckdb-<version>/.
 *
 * - Copies browser Web Worker bundles directly from @duckdb/duckdb-wasm.
 * - Gzip-compresses the large .wasm modules so every file stays well below
 *   Cloudflare Pages' 25 MiB per-file static asset limit.
 * - Downloads official signed DuckDB WASM extensions (parquet, json, icu) and
 *   verifies pinned SHA-256 checksums so runtime queries never contact
 *   extensions.duckdb.org.
 */

const MAX_CLOUDFLARE_ASSET_BYTES = 25 * 1024 * 1024;
const EXTENSION_ENGINE_VERSION = "v1.4.3";
const EXTENSION_UPSTREAM_BASE = "https://extensions.duckdb.org";

interface ExtensionSpec {
  platform: "wasm_eh" | "wasm_mvp";
  name: "parquet" | "json" | "icu";
  sha256: string;
}

/**
 * Pinned official DuckDB extensions for @duckdb/duckdb-wasm 1.33.1-dev5.0 (DuckDB v1.4.3).
 * Update these checksums whenever @duckdb/duckdb-wasm is upgraded.
 */
const PINNED_EXTENSIONS: ExtensionSpec[] = [
  {
    platform: "wasm_eh",
    name: "parquet",
    sha256: "22765c8f7dc741cda2b571a66ac7bb355295d7d69a6c37e5315b265672984f55",
  },
  {
    platform: "wasm_eh",
    name: "json",
    sha256: "b997276c8e15cc3ebdeda340d73d15dc1c4f4755ad281280451cb0a2f79302e9",
  },
  {
    platform: "wasm_eh",
    name: "icu",
    sha256: "c152a87bf98d792ad64ef0b7bf2df89ab06ace37f49edd00b378da6163e8b38c",
  },
  {
    platform: "wasm_mvp",
    name: "parquet",
    sha256: "0785c6c95d003eff4faa7b3b4b660f02c9c92f6d68d135ddf330d42e3a650600",
  },
  {
    platform: "wasm_mvp",
    name: "json",
    sha256: "5771b6d57335eca8e2ba4fdaacb491a53b49577bd7f1b0c39e2cd7a39b4e9313",
  },
  {
    platform: "wasm_mvp",
    name: "icu",
    sha256: "584a02fe3d1b008ea1517c49497e84b8b736c6195094da7badee97688e8847fd",
  },
];

const WORKER_FILES = [
  "duckdb-browser-eh.worker.js",
  "duckdb-browser-mvp.worker.js",
] as const;

const WASM_FILES = [
  "duckdb-eh.wasm",
  "duckdb-mvp.wasm",
] as const;

function sha256Hex(buffer: Uint8Array): string {
  return createHash("sha256").update(buffer).digest("hex");
}

async function fileExistsWithSha256(filePath: string, expectedSha256: string): Promise<boolean> {
  try {
    const data = await fs.readFile(filePath);
    return sha256Hex(data) === expectedSha256;
  } catch {
    return false;
  }
}

async function isUpToDate(srcPath: string, destPath: string): Promise<boolean> {
  try {
    const [srcStat, destStat] = await Promise.all([fs.stat(srcPath), fs.stat(destPath)]);
    return destStat.size > 0 && destStat.mtimeMs >= srcStat.mtimeMs;
  } catch {
    return false;
  }
}

async function downloadVerifiedExtension(
  spec: ExtensionSpec,
  extensionsRoot: string
): Promise<string> {
  const relativePath = path.join(
    EXTENSION_ENGINE_VERSION,
    spec.platform,
    `${spec.name}.duckdb_extension.wasm`
  );
  const destPath = path.join(extensionsRoot, relativePath);

  if (await fileExistsWithSha256(destPath, spec.sha256)) {
    return destPath;
  }

  const url = `${EXTENSION_UPSTREAM_BASE}/${EXTENSION_ENGINE_VERSION}/${spec.platform}/${spec.name}.duckdb_extension.wasm`;
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Failed to download ${url}: HTTP ${response.status} ${response.statusText}`);
  }

  const bytes = new Uint8Array(await response.arrayBuffer());
  const actualSha256 = sha256Hex(bytes);
  if (actualSha256 !== spec.sha256) {
    throw new Error(
      `SHA-256 mismatch for ${url}: expected ${spec.sha256}, got ${actualSha256}`
    );
  }

  await fs.mkdir(path.dirname(destPath), { recursive: true });
  await fs.writeFile(destPath, bytes);
  console.log(`[prepare-duckdb] Downloaded ${relativePath} (${(bytes.byteLength / 1024 / 1024).toFixed(2)} MB)`);
  return destPath;
}

async function assertAllFilesWithinSizeLimit(dir: string): Promise<void> {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      await assertAllFilesWithinSizeLimit(fullPath);
      continue;
    }
    const stat = await fs.stat(fullPath);
    if (stat.size >= MAX_CLOUDFLARE_ASSET_BYTES) {
      throw new Error(
        `Asset ${fullPath} is ${(stat.size / 1024 / 1024).toFixed(2)} MiB, exceeding Cloudflare Pages' 25 MiB limit`
      );
    }
  }
}

async function run(): Promise<void> {
  const rootDir = process.cwd();
  const duckdbPkgPath = path.join(rootDir, "node_modules/@duckdb/duckdb-wasm/package.json");
  const duckdbPkg = JSON.parse(await fs.readFile(duckdbPkgPath, "utf8")) as { version: string };
  const duckdbDistDir = path.join(rootDir, "node_modules/@duckdb/duckdb-wasm/dist");

  const vendorRoot = path.join(rootDir, "public/vendor");
  const targetDirName = `duckdb-${duckdbPkg.version}`;
  const targetDir = path.join(vendorRoot, targetDirName);
  const extensionsRoot = path.join(targetDir, "extensions");

  await fs.mkdir(vendorRoot, { recursive: true });

  // Clean up any stale versioned DuckDB vendor folders from earlier releases.
  const existingVendorEntries = await fs.readdir(vendorRoot, { withFileTypes: true });
  for (const entry of existingVendorEntries) {
    if (entry.isDirectory() && entry.name.startsWith("duckdb-") && entry.name !== targetDirName) {
      await fs.rm(path.join(vendorRoot, entry.name), { recursive: true, force: true });
    }
  }

  await fs.mkdir(targetDir, { recursive: true });

  for (const workerFile of WORKER_FILES) {
    const src = path.join(duckdbDistDir, workerFile);
    const dest = path.join(targetDir, workerFile);
    if (!(await isUpToDate(src, dest))) {
      await fs.copyFile(src, dest);
      console.log(`[prepare-duckdb] Copied ${workerFile}`);
    }
  }

  for (const wasmFile of WASM_FILES) {
    const src = path.join(duckdbDistDir, wasmFile);
    const dest = path.join(targetDir, `${wasmFile}.gz`);
    if (!(await isUpToDate(src, dest))) {
      const raw = await fs.readFile(src);
      const compressed = gzipSync(raw, { level: 9 });
      await fs.writeFile(dest, compressed);
      console.log(
        `[prepare-duckdb] Compressed ${wasmFile} -> ${wasmFile}.gz (${(compressed.byteLength / 1024 / 1024).toFixed(2)} MB)`
      );
    }
  }

  await Promise.all(
    PINNED_EXTENSIONS.map((spec) => downloadVerifiedExtension(spec, extensionsRoot))
  );

  await assertAllFilesWithinSizeLimit(targetDir);
  console.log(`[prepare-duckdb] Self-hosted DuckDB assets ready in public/vendor/${targetDirName}/`);
}

run().catch((error: unknown) => {
  console.error("[prepare-duckdb] Failed to prepare DuckDB assets:", error);
  process.exit(1);
});
