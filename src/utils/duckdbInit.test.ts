import { gzipSync } from "node:zlib";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

import { fetchWasmBinary, getDuckDBVendorBaseUrl } from "./duckdbInit";

describe("duckdbInit", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  describe("getDuckDBVendorBaseUrl", () => {
    it("builds a versioned same-origin vendor URL for root base path", () => {
      expect(
        getDuckDBVendorBaseUrl("1.33.1-dev5.0", "https://sqlforfiles.app", "/")
      ).toBe("https://sqlforfiles.app/vendor/duckdb-1.33.1-dev5.0");
    });

    it("normalizes base paths without a trailing slash", () => {
      expect(
        getDuckDBVendorBaseUrl("1.33.1-dev5.0", "https://example.com", "/sub")
      ).toBe("https://example.com/sub/vendor/duckdb-1.33.1-dev5.0");
    });
  });

  describe("fetchWasmBinary", () => {
    it("returns raw WASM bytes untouched when not gzip-compressed", async () => {
      const wasmHeader = new Uint8Array([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]);
      globalThis.fetch = vi.fn().mockResolvedValue(
        new Response(wasmHeader, { status: 200 })
      );

      const result = new Uint8Array(await fetchWasmBinary("/vendor/duckdb-eh.wasm.gz"));
      expect(Array.from(result)).toEqual(Array.from(wasmHeader));
    });

    it("decompresses gzip-compressed WASM bytes transparently", async () => {
      const wasmPayload = new Uint8Array([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00, 42, 99]);
      const gzipped = gzipSync(wasmPayload);
      globalThis.fetch = vi.fn().mockResolvedValue(
        new Response(gzipped, { status: 200 })
      );

      const result = new Uint8Array(await fetchWasmBinary("/vendor/duckdb-eh.wasm.gz"));
      expect(Array.from(result)).toEqual(Array.from(wasmPayload));
    });

    it("throws a descriptive error when the HTTP response is not ok", async () => {
      globalThis.fetch = vi.fn().mockResolvedValue(
        new Response("Not Found", { status: 404, statusText: "Not Found" })
      );

      await expect(fetchWasmBinary("/vendor/missing.wasm.gz")).rejects.toThrow(
        "Failed to fetch DuckDB WASM module (404 Not Found)"
      );
    });
  });
});
