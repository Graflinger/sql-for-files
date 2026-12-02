import { test, expect } from "@playwright/test";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE_DIR = path.resolve(__dirname, "fixtures");

test.describe("Navigation", () => {
  test("loads the home page", async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveTitle(/SQL for Files/i);
  });

  test("navigates to editor page", async ({ page }) => {
    await page.goto("/");
    // Click the first "Editor" link in the navbar
    const editorLink = page.getByRole("link", { name: "Editor", exact: true });
    await editorLink.click();
    await expect(page).toHaveURL(/\/editor/);
    // Editor page should have DuckDB loading or ready state
    await expect(page.locator("body")).not.toBeEmpty();
  });

  test("navigates to docs page", async ({ page }) => {
    await page.goto("/docs");
    await expect(page.locator("body")).toContainText(/doc/i);
  });

  test("navigates to privacy page", async ({ page }) => {
    await page.goto("/privacy");
    await expect(page.locator("body")).toContainText(/privacy/i);
    await expect(page.locator("body")).toContainText("December 1, 2026");
  });

  test("navigates to legal page", async ({ page }) => {
    await page.goto("/legal");
    await expect(page.locator("body")).toContainText(/legal/i);
    await expect(page.locator("body")).toContainText(/personal and commercial/i);
    await expect(page.locator("body")).toContainText(/GNU AGPL v3/i);
    await expect(page.locator("body")).not.toContainText(/private, non-commercial use/i);
    await expect(page.locator("body")).toContainText("December 1, 2026");
  });
});

test.describe("SQL Editor - DuckDB Integration", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/editor");
    // Wait for DuckDB to initialize — the Run Query button becomes enabled when db is ready.
    // First wait for the button to appear (may be disabled initially), then wait for it to be enabled.
    const runButton = page.getByLabel("Run SQL query").first();
    await expect(runButton).toBeVisible({ timeout: 30000 });
    await expect(runButton).toBeEnabled({ timeout: 30000 });
  });

  /**
   * Helper: Set the Monaco editor content via its API and execute the query.
   * Direct keyboard typing is unreliable with Monaco because it intercepts keystrokes.
   */
  async function setEditorValueAndRun(page: import("@playwright/test").Page, sql: string) {
    // Set the editor value using Monaco's internal API
    await page.evaluate((sqlText) => {
      // Monaco editor exposes its model via the DOM element
      const editorElement = document.querySelector(".monaco-editor");
      if (!editorElement) throw new Error("Monaco editor element not found");
      // Access the editor instance via Monaco's global API
      // @ts-expect-error — monaco is available globally from @monaco-editor/react
      const monacoInstance = window.monaco;
      if (!monacoInstance) throw new Error("Monaco global not found");
      const models = monacoInstance.editor.getModels();
      if (models.length === 0) throw new Error("No Monaco models found");
      models[0].setValue(sqlText);
    }, sql);

    // Click the Run Query button to execute
    const runButton = page.getByLabel("Run SQL query").first();
    await runButton.click();
  }

  test("DuckDB initializes successfully", async ({ page }) => {
    // The Run Query button should be present and enabled (verified by beforeEach)
    const runButton = page.getByLabel("Run SQL query").first();
    await expect(runButton).toBeVisible();
    await expect(runButton).toBeEnabled();
  });

  test("uploads a CSV file and creates a table", async ({ page }) => {
    // Upload a CSV via the file input (multiple inputs exist for responsive layout)
    const fileInput = page.locator('input[type="file"]').first();
    await fileInput.setInputFiles(path.join(FIXTURE_DIR, "sample.csv"));

    // Wait for the table to appear in the sidebar — table name derived from "sample.csv" -> "sample"
    // Use exact match to avoid matching "sample_data" link or error messages
    await expect(page.getByText("sample", { exact: true })).toBeVisible({ timeout: 15000 });
  });

  test("executes a query on uploaded data", async ({ page }) => {
    // Upload file
    const fileInput = page.locator('input[type="file"]').first();
    await fileInput.setInputFiles(path.join(FIXTURE_DIR, "sample.csv"));

    // Wait for table to appear in the sidebar
    await expect(page.getByText("sample", { exact: true })).toBeVisible({ timeout: 15000 });

    // Set query and execute via Monaco API + Run button
    await setEditorValueAndRun(page, "SELECT * FROM sample LIMIT 5;");

    // Wait for results — should show row count info (e.g., "5 rows" or "Showing 5 of 5")
    await expect(page.getByText(/\d+ rows?/i).first()).toBeVisible({ timeout: 15000 });
  });

  test("exports and re-imports a Parquet database backup", async ({ page }) => {
    const fileInput = page.locator('input[type="file"]').first();
    await fileInput.setInputFiles(path.join(FIXTURE_DIR, "sample.csv"));
    await expect(page.getByText("sample", { exact: true })).toBeVisible({ timeout: 15000 });

    const downloadPromise = page.waitForEvent("download");
    await page.getByLabel("Export database").click();
    const download = await downloadPromise;
    const downloadPath = await download.path();
    expect(downloadPath).toBeTruthy();

    await page.getByLabel("Drop all tables").click();
    await page.getByRole("button", { name: "Drop All" }).click();
    await expect(page.getByText("No tables yet")).toBeVisible({ timeout: 15000 });

    const importInput = page.locator('input[accept=".zip"]').first();
    await importInput.setInputFiles(downloadPath!);
    await page.getByRole("button", { name: "Import", exact: true }).click();

    await expect(page.getByText("sample", { exact: true })).toBeVisible({ timeout: 15000 });

    await setEditorValueAndRun(page, "SELECT COUNT(*) AS count FROM sample;");
    await expect(page.locator("th", { hasText: "count" }).first()).toBeVisible({ timeout: 15000 });
    await expect(page.getByText("1 row").first()).toBeVisible({ timeout: 15000 });
  });

  test("shows error for invalid SQL", async ({ page }) => {
    // Set invalid SQL and execute
    await setEditorValueAndRun(page, "INVALID SQL QUERY;");

    // Should show "Query Error" heading in the results panel (use .first() due to desktop/mobile layout duplication)
    await expect(page.getByText("Query Error").first()).toBeVisible({ timeout: 15000 });
  });

  test("DuckDB can run built-in functions without tables", async ({ page }) => {
    // Set query and execute
    await setEditorValueAndRun(page, "SELECT 1 + 1 AS result;");

    // Should show "result" column header in the results table (use .first() due to desktop/mobile layout duplication)
    await expect(page.locator("th", { hasText: "result" }).first()).toBeVisible({ timeout: 15000 });
    // Verify the query completed with 1 row
    await expect(page.getByText(/1 row/i).first()).toBeVisible({ timeout: 15000 });
  });
});

test.describe("Privacy - Zero Third-Party Runtime Requests", () => {
  test("editor load, CSV/JSON/Parquet import, and SQL queries only contact same-origin", async ({ page, context }) => {
    const externalRequests: string[] = [];
    const vendorRequests: string[] = [];
    const allHttpRequests: Array<{ url: string; postData: string | null }> = [];
    const allowedOrigin = new URL("http://localhost:5173").origin;

    // Listen on the BrowserContext so Web Worker fetches (DuckDB WASM + extensions) are captured too.
    context.on("request", (request) => {
      const url = request.url();
      if (url.startsWith("blob:") || url.startsWith("data:")) {
        return;
      }
      const parsed = new URL(url);
      if (parsed.origin !== allowedOrigin) {
        externalRequests.push(url);
      }
      if (parsed.pathname.includes("/vendor/duckdb-")) {
        vendorRequests.push(parsed.pathname);
      }
      allHttpRequests.push({ url, postData: request.postData() });
    });

    await page.goto("/editor");
    const runButton = page.getByLabel("Run SQL query").first();
    await expect(runButton).toBeVisible({ timeout: 30000 });
    await expect(runButton).toBeEnabled({ timeout: 30000 });

    const runQuery = async (sql: string) => {
      await page.evaluate((sqlText) => {
        // @ts-expect-error — monaco is exposed globally by monacoSetup
        const models = window.monaco.editor.getModels();
        models[0].setValue(sqlText);
      }, sql);
      await runButton.click();
    };

    // 1. Upload CSV and query
    const fileInput = page.locator('input[type="file"]').first();
    await fileInput.setInputFiles(path.join(FIXTURE_DIR, "sample.csv"));
    await expect(page.getByText("sample", { exact: true })).toBeVisible({ timeout: 15000 });

    // 2. Upload JSON (triggers json.duckdb_extension.wasm) and query
    await fileInput.setInputFiles(path.join(FIXTURE_DIR, "records.json"));
    await expect(page.getByText("records", { exact: true })).toBeVisible({ timeout: 15000 });
    const secretQuery = "SELECT secret_code, CURRENT_TIMESTAMP AS ts FROM records WHERE secret_code = 'ALPHA-PRIVATE-991';";
    await runQuery(secretQuery);
    await expect(page.getByText("ALPHA-PRIVATE-991").first()).toBeVisible({ timeout: 15000 });

    // 3. Export Parquet backup and re-import (triggers parquet.duckdb_extension.wasm)
    const downloadPromise = page.waitForEvent("download");
    await page.getByLabel("Export database").click();
    const download = await downloadPromise;
    const downloadPath = await download.path();
    expect(downloadPath).toBeTruthy();

    await page.getByLabel("Drop all tables").click();
    await page.getByRole("button", { name: "Drop All" }).click();
    await expect(page.getByText("No tables yet")).toBeVisible({ timeout: 15000 });

    const importInput = page.locator('input[accept=".zip"]').first();
    await importInput.setInputFiles(downloadPath!);
    await page.getByRole("button", { name: "Import", exact: true }).click();
    await expect(page.getByText("records", { exact: true })).toBeVisible({ timeout: 15000 });

    // Verify ZERO third-party requests occurred (no cdn.jsdelivr.net, no extensions.duckdb.org)
    expect(externalRequests).toEqual([]);

    // Confirm DuckDB worker, gzipped WASM, and extensions were actually served from same-origin /vendor/
    expect(vendorRequests.some((p) => p.endsWith(".worker.js"))).toBe(true);
    expect(vendorRequests.some((p) => p.endsWith(".wasm.gz"))).toBe(true);
    expect(vendorRequests.some((p) => p.endsWith("/parquet.duckdb_extension.wasm"))).toBe(true);
    expect(vendorRequests.some((p) => p.endsWith("/json.duckdb_extension.wasm"))).toBe(true);

    // Verify no user filenames, file contents, or SQL queries leaked into any HTTP request
    const sensitiveTokens = ["sample.csv", "records.json", "ALPHA-PRIVATE-991", "BETA-PRIVATE-992", "secret_code"];
    for (const req of allHttpRequests) {
      for (const token of sensitiveTokens) {
        expect(req.url).not.toContain(token);
        if (req.postData) {
          expect(req.postData).not.toContain(token);
        }
      }
    }
  });
});
