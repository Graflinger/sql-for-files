# AGENTS.md — Coding Agent Reference

Browser-based SQL query interface using DuckDB-WASM. All processing is client-side.
This file is the primary agent reference for project context, architecture, and implementation status.

## Build & Run Commands

```bash
npm install              # Install dependencies
npm run dev              # Start Vite dev server (port 5173, --host enabled)
npm run build            # Type check, generate sitemap.xml + llms.txt, Vite build, prerender pages
npm run lint             # ESLint (flat config, TS + React rules)
npm run preview          # Preview production build locally
npm run validate:seo     # Check dist/ for SEO regressions (run after build)
npm run verify:live      # Read-only HTTP checks against https://sqlforfiles.app (or --base=URL)
```

### TypeScript Only

```bash
npx tsc -b               # Type-check all project references (app + node configs)
npx tsc -b --clean       # Clean build artifacts
```

### Tests

```bash
npm test                 # Run Vitest unit/component tests
npm run test:watch       # Run Vitest in watch mode
npm run test:coverage    # Run Vitest with coverage
npm run test:e2e         # Run Playwright end-to-end tests
npm run test:all         # Run unit + E2E suites
```

Testing is configured with **Vitest**, **Testing Library**, and **Playwright**.
Use Vitest for unit/component coverage and Playwright for browser flows.

## CI/CD

`.github/workflows/ci.yml` runs lint, type check, unit tests, E2E tests, the build, and
`npm run validate:seo` on pushes and pull requests to `main`.

Production is served by Cloudflare Pages at `https://sqlforfiles.app`. Releases are promoted
by merging `main` into the `releases/cloudflare` branch, which Cloudflare Pages builds.
The old GitHub Pages deployment (`VITE_BASE_PATH=/sql-for-files/`) is legacy; `public/_redirects`
301-redirects that base path.

## Public URLs and SEO

- Every public route is listed in `src/data/publicRoutes.ts`; the sitemap, llms.txt, prerender,
  and `scripts/validate-seo.ts` all read from it.
- Canonical URL form has **no trailing slash** (except `/`). Build helpers live in
  `src/utils/siteUrl.ts` (`canonicalUrl`, `normalizeSitePath`); internal `<Link>`s use the same form.
- `scripts/prerender.ts` writes each route as a flat `name.html` file (`routeHtmlFile`).
  Cloudflare Pages serves `/name` from `name.html` with 200 and 308-redirects `/name/`.
  Never emit `name/index.html`: Cloudflare would redirect the canonical URL to a slash URL.
- Unknown URLs render `src/pages/NotFound.tsx` (route `*`), prerendered to `dist/404.html`,
  which Cloudflare Pages serves with a 404 status. Pass `canonicalPath={null}` to `SEO` for
  pages that must not declare a canonical URL.
- `public/sitemap.xml` and `public/llms.txt` are generated (`npm run generate:sitemap`,
  `npm run generate:llms`); commit the regenerated files. Bump lastmod dates only when content changes.
- `public/_headers` keeps `*.pages.dev` hosts out of search indexes; `public/_redirects` holds
  path redirects. Host-level redirects (such as `www`) need Cloudflare dashboard rules.
- Structured data must describe only visible, true facts. Never add ratings, reviews,
  or invented statistics; `validate:seo` fails on `aggregateRating`/`review`.
- Landing pages (`src/data/landingPages.ts`) target product intent; guides target explanation
  intent and link back via `relatedPagePath`. `validate:seo` fails on duplicate or near-duplicate titles.

## Tech Stack

Vite 7, React 19, TypeScript 5.9 (strict), DuckDB-WASM 1.33 (self-hosted),
Monaco Editor (self-hosted), Tailwind CSS 4 (PostCSS plugin), IndexedDB (`idb-keyval`), JSZip,
React Router DOM 7, Apache Arrow 21.

## Project Structure

```
src/
  contexts/         # React contexts (DuckDB, Notifications, EditorTabs)
  hooks/            # Custom hooks (useFileAdd, useQueryExecution, usePersistence, ...)
  components/       # UI components grouped by feature folder
    IDE/            # IDE shell (IDELayout, Sidebar, EditorPanel, ResultsPanel, ...)
    SQLEditor/      # Monaco editor wrapper with autocomplete
    QueryResults/   # Results table + CSV export
    FileAdder/      # Drag-and-drop file upload
    DatabaseManager/# Table list with schema viewer
    Notification/   # Toast notification system
  pages/            # Route-level page components (About, Docs, Privacy, Legal, SQLEditor)
  types/            # Shared TypeScript interfaces
  utils/            # Pure utility functions (CSV, SQL quoting, DuckDB helpers, table naming)
```

## Agent Skills

- Store repository skills in `.agents/skills/<skill-name>/SKILL.md`
- Treat `.agents/skills` as the canonical in-repo location for project-specific skills
- Keep skills focused on one repeatable workflow, not broad repository policy
- Prefer the portable Agent Skills frontmatter subset:
  - `name`
  - `description`
- Add tool-specific metadata only when explicitly needed; keep the main skill instructions portable
- When adding a new widely useful repo skill, also document the decision briefly in this `AGENTS.md`

### Skill Naming

- Skill directory name must match the `name` in frontmatter
- Use lowercase kebab-case names such as `new-page` and `create-skill`

### Current Repository Skills

- `new-page`: create route-level pages in `src/pages` that match existing layout, styling, SEO, and routing conventions
- `create-skill`: create additional skills for this repo using the `.agents/skills` convention and portable skill format
- `add-lesson`: create or update Learn SQL lessons with the expected chapter structure, sample data, challenge validation, and supported renderer markup
- `add-guide`: create SEO guide/blog articles in `src/data/guides`, including Medium-style Learn SQL companion posts that cross-reference lesson routes and related guides

### Page Implementation Guidance

When adding a new route-level page:

- Prefer the `new-page` skill
- Place the file in `src/pages/` using a PascalCase filename and `export default function`
- Add SEO metadata with `src/components/SEO/SEO`
- Register the route in `src/App.tsx`
- Match the existing visual language from `About.tsx`, `Docs.tsx`, `Privacy.tsx`, and `Legal.tsx`
- Prefer existing container, spacing, card, and typography patterns over inventing new page shells
- Use Tailwind utilities only; avoid inline styles except for truly dynamic values

## Current Product Surface

- Import CSV, JSON, and Parquet files into DuckDB-WASM tables in the browser
- Run SQL queries with Monaco-based editing, history, schema browsing, and table previews
- Export query results as CSV
- Export/import full databases as versioned **Parquet ZIP** backups
- Persist tables and query history locally via IndexedDB
- Visualize results and compute classification statistics on full Arrow results

## Code Style

### Imports

Order: 1) React, 2) third-party, 3) local (relative paths). Separate groups with blank lines.
Use `import type { ... }` for type-only imports (enforced by `verbatimModuleSyntax`).

```ts
import { useState, useRef, useEffect } from "react";
import type { ReactNode } from "react";

import Editor from "@monaco-editor/react";

import { useDuckDBContext } from "../../contexts/DuckDBContext";
import type { QueryResult } from "../types/query";
```

### Naming Conventions

| Element          | Convention         | Example                          |
|------------------|--------------------|----------------------------------|
| Components       | PascalCase         | `QueryResults`, `IDELayout`      |
| Component files  | PascalCase.tsx     | `SQLEditor.tsx`, `TableList.tsx`  |
| Hooks            | camelCase, `use*`  | `useFileAdd`, `useQueryExecution` |
| Hook files       | camelCase.ts       | `useFileAdd.ts`                  |
| Contexts         | PascalCase+Context | `DuckDBContext`, `NotificationContext` |
| Interfaces       | PascalCase         | `QueryResult`, `AddProgress`     |
| Constants        | UPPER_SNAKE_CASE   | `DISPLAY_LIMIT`, `STORAGE_KEYS`  |
| Utility files    | camelCase.ts       | `tableName.ts`                   |
| CSS classes      | Tailwind utilities | No CSS modules or custom classes |

### TypeScript

- **Strict mode** is enabled (`strict: true`, `noUnusedLocals`, `noUnusedParameters`)
- Prefer `interface` over `type` for object shapes
- Use `Record<string, unknown>` for generic row data, not `any`
- When `any` is unavoidable (DuckDB Arrow interop), add `// eslint-disable-next-line @typescript-eslint/no-explicit-any`
- Target: ES2022, module: ESNext, JSX: react-jsx
- Use `as Error` for catch clause typing: `catch (err) { const errorObj = err as Error; }`

### Components

- **Functional components only** — no class components
- **One component per file**, filename matches the component name
- Components use `export default function ComponentName()`
- Props defined as inline `interface` above the component; destructure in signature
- Use JSDoc `/** ... */` comments on exported components and hooks

```tsx
interface SQLEditorProps {
  onExecute: (sql: string) => Promise<void>;
  executing: boolean;
  disabled?: boolean;
}

/** SQLEditor provides a Monaco-based SQL code editor. */
export default function SQLEditor({ onExecute, executing, disabled = false }: SQLEditorProps) {
  // ...
}
```

### Hooks & Exports

- Hooks: named `export function useHookName()`
- Return object with named properties: `return { executeQuery, executing, result, error }`
- Use `useState<Type | null>(null)` for nullable state
- Components: `export default function` (one per file)
- Contexts: export both `Provider` component and `useXxxContext` hook from same file
- Types: named `export interface` / `export type`
- Barrel files (`index.ts`): re-export defaults as named for grouped components (see `components/IDE/index.ts`)

### Error Handling

- Wrap **all** async operations in try-catch
- Log errors with `console.error("descriptive message:", err)`
- Show user-facing errors via the notification system: `addNotification({ type: "error", title: "..." })`
- Store error state in hooks: `const [error, setError] = useState<Error | null>(null)`
- Clear previous errors before new operations: `setError(null)`
- Do NOT throw from hooks unless the caller explicitly needs it

### Formatting

- **2-space indentation**, **double quotes**, **semicolons**
- No explicit Prettier config — devcontainer uses Prettier with defaults + format-on-save
- **Tailwind CSS** for all styling — no inline `style` objects except for dynamic values (e.g., resize heights)
- Template literals for string interpolation, backtick SQL queries

### Async Patterns

- Always `async/await`, never raw `.then()` chains
- DuckDB connections must be closed after use. Prefer the shared helper in `src/utils/duckdb.ts`:
  `await withDuckDBConnection(db, async (conn) => { ... })`
- Use `finally` blocks for cleanup (removing notifications, resetting loading state)
- Dynamic imports for heavy libraries: `const JSZip = (await import("jszip")).default;`
- When interpolating dynamic table names or string literals into SQL, use the shared helpers in `src/utils/sql.ts`

### Memory Constraints

Browser hard limit: ~4GB (practical: 2-3GB). Query results display max 1000 rows (`DISPLAY_LIMIT`).
Keep full Arrow table in memory for CSV export. Warn at >100K rows, strong warning at >1M.
All processing is in-memory — no disk spillover (OPFS is not used).

## Classification Feature

The **Classification tab** in the results panel computes per-column statistics on the
**full Arrow result set** (not the truncated display data). Stats are computed eagerly
after each query completes, so they are typically ready before the user clicks the tab.

### Architecture

```
SQLEditorContent
  ├─ useQueryExecution → result (with arrowTable)
  └─ <IDELayout result={activeTab.result}>
       └─ <ResultsPanel result={result}>
            └─ <ResultsTabsContainer result={result}>
                 └─ [Classification tab]
                      └─ <ClassificationResults result={result}>
                           ├─ useDuckDBContext() → db
                           └─ useClassification(db, arrowTable)
                                ├─ registers Arrow table as DuckDB temp table
                                ├─ runs aggregate SQL per column type
                                └─ returns { classification, computing, error }
```

### Column Type Detection

Arrow schema field types are mapped to classification categories:

| Category    | Arrow Types                                  | Stats Computed                                  |
|-------------|----------------------------------------------|-------------------------------------------------|
| **numeric** | `Int*`, `Uint*`, `Float*`, `Decimal`         | min, max, mean, median, mode, null count        |
| **date**    | `Date*`, `Timestamp*`                        | min, max, mean, median, mode, null count        |
| **string**  | `Utf8`, `LargeUtf8`                         | min length, max length, null count              |
| **boolean** | `Bool`                                       | true count, false count, null count             |
| **other**   | Everything else                              | Skipped (null stats)                            |

### Key Files

| File                                              | Purpose                                      |
|---------------------------------------------------|----------------------------------------------|
| `src/types/classification.ts`                     | Type definitions for classification results  |
| `src/hooks/useClassification.ts`                  | Hook: registers Arrow as temp table, runs aggregate SQL, handles staleness |
| `src/components/Classification/ClassificationResults.tsx` | UI component: per-column stats table with loading/empty/error states |

### Computation Strategy

- **Eager**: computation starts immediately after query execution completes
- **Staleness guard**: a counter ref tracks the current arrowTable; stale results are discarded
- **Temp table**: Arrow table is registered via `conn.insertArrowTable()`, stats SQL runs against it, then the temp table is dropped
- **Separate connection**: classification uses its own DuckDB connection, so it does not block user queries

## Visualisation Feature

The **Visualisation tab** in the results panel renders charts from query results using
**Apache ECharts 6** via the `echarts-for-react` wrapper. Charts are tree-shaken (import
only the chart types needed). The ECharts `dataset` API maps directly to SQL result rows.

### Renderer Strategy

Use the **Canvas renderer** for interactive display (better performance with large datasets)
and the **SVG renderer** for export. For typical query result sizes (≤1000 rows), defaulting
to SVG everywhere is also fine. ECharts supports switching renderers per instance.

### Export

Charts must support high-quality export for embedding in PowerPoint, Excel, etc.

| Format           | Method                                                      | Notes                                    |
|------------------|-------------------------------------------------------------|------------------------------------------|
| **SVG**          | SVG renderer → `getDataURL()` or grab SVG DOM directly      | Vector, scales perfectly, Office 365+ native support |
| **PNG**          | Canvas renderer → `getDataURL({ type: 'png', pixelRatio: 2 })` | Universal; use `pixelRatio: 2–3` for crisp output |
| **Clipboard**    | Canvas → `toBlob()` → `navigator.clipboard.write()`        | Paste directly into Office apps          |

## Gitignore Notes

The `.gitignore` excludes most `*.md` files except `README.md` and `AGENTS.md`.
Repository skills are an intentional exception via `!.agents/skills/**/SKILL.md`.
Local planning docs (implementation_plan.md, MARKETING_PLAN.md,
SEO_AI_DISCOVERABILITY_NON_CODE_TASKS.md, etc.) are intentionally untracked.
