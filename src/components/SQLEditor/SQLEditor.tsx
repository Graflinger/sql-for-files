import { useState, useRef, useEffect } from "react";
import Editor from "@monaco-editor/react";
import "./monacoSetup";

import { useDuckDBContext } from "../../contexts/DuckDBContext";
import { useTheme } from "../../contexts/ThemeContextDef";
import type { editor } from "monaco-editor";
import { withDuckDBConnection } from "../../utils/duckdb";
import { quoteStringLiteral } from "../../utils/sql";

interface SQLEditorProps {
  onExecute: (sql: string) => Promise<void>;
  executing: boolean;
  disabled?: boolean;
  /** When true, the editor fills its container height */
  flexHeight?: boolean;
  /** Controlled value: SQL text managed by parent (for multi-tab support) */
  value?: string;
  /** Called when SQL text changes (for multi-tab support) */
  onChange?: (sql: string) => void;
}

/**
 * SQLEditor Component
 *
 * Provides a SQL code editor with syntax highlighting.
 */
export default function SQLEditor({
  onExecute,
  executing,
  disabled = false,
  flexHeight = false,
  value,
  onChange,
}: SQLEditorProps) {
  const { resolvedTheme } = useTheme();

  // Internal state used when not in controlled mode
  const [internalSql, setInternalSql] = useState("SELECT * FROM your_table LIMIT 10;");

  // Use controlled value if provided, otherwise internal state
  const sql = value !== undefined ? value : internalSql;
  const setSql = (newSql: string) => {
    if (onChange) {
      onChange(newSql);
    } else {
      setInternalSql(newSql);
    }
  };
  const [editorHeight, setEditorHeight] = useState(200);
  const [isResizing, setIsResizing] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);

  // Get DuckDB context
  const { db, tables } = useDuckDBContext();
  const editorRef = useRef<editor.IStandaloneCodeEditor | null>(null);
  const [tableColumns, setTableColumns] = useState<
    Record<string, Array<{ name: string; type: string }>>
  >({});

  // Use refs to store latest values for the completion provider
  const tablesRef = useRef(tables);
  const tableColumnsRef = useRef(tableColumns);

  // Update refs when state changes
  useEffect(() => {
    tablesRef.current = tables;
  }, [tables]);

  useEffect(() => {
    tableColumnsRef.current = tableColumns;
  }, [tableColumns]);

  // Fetch columns for all tables when tables change
  useEffect(() => {
    async function fetchColumns() {
      if (!db || tables.length === 0) return;

      const columnsMap: Record<
        string,
        Array<{ name: string; type: string }>
      > = {};

      for (const tableName of tables) {
        try {
          const result = await withDuckDBConnection(db, async (conn) =>
            conn.query(`
              SELECT column_name, data_type
              FROM information_schema.columns
              WHERE table_name = ${quoteStringLiteral(tableName)}
              ORDER BY ordinal_position
            `)
          );

          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          columnsMap[tableName] = result.toArray().map((row: any) => ({
            name: row.column_name as string,
            type: row.data_type as string,
          }));
        } catch (err) {
          console.error(`Failed to fetch columns for ${tableName}:`, err);
        }
      }

      setTableColumns(columnsMap);
    }

    fetchColumns();
  }, [db, tables]);

  /**
   * Handle editor mount - register autocomplete provider
   */

  const handleEditorMount = (
    editorInstance: editor.IStandaloneCodeEditor,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- Monaco type varies across @monaco-editor/react versions
    monaco: any
  ) => {
    editorRef.current = editorInstance;

    // Register SQL completion provider
    monaco.languages.registerCompletionItemProvider("sql", {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      provideCompletionItems: (model: any, position: any) => {
        const suggestions = [];

        // Use refs to get latest values (fixes closure issue)
        const currentTables = tablesRef.current;
        const currentTableColumns = tableColumnsRef.current;

        // Get the word being typed to determine the replacement range
        const word = model.getWordUntilPosition(position);
        const range = {
          startLineNumber: position.lineNumber,
          endLineNumber: position.lineNumber,
          startColumn: word.startColumn,
          endColumn: word.endColumn,
        };

        // Add table names
        for (const tableName of currentTables) {
          suggestions.push({
            label: tableName,
            kind: monaco.languages.CompletionItemKind.Class,
            detail: "Table",
            insertText: tableName,
            range: range,
          });

          // Add columns for each table
          const columns = currentTableColumns[tableName] || [];
          for (const column of columns) {
            suggestions.push({
              label: `${tableName}.${column.name}`,
              kind: monaco.languages.CompletionItemKind.Field,
              detail: `${tableName} (${column.type})`,
              insertText: `${tableName}.${column.name}`,
              documentation: `Column: ${column.name}\nType: ${column.type}\nTable: ${tableName}`,
              range: range,
            });

            // Also add just the column name
            suggestions.push({
              label: column.name,
              kind: monaco.languages.CompletionItemKind.Field,
              detail: `${column.type} (from ${tableName})`,
              insertText: column.name,
              documentation: `Column: ${column.name}\nType: ${column.type}\nTable: ${tableName}`,
              range: range,
            });
          }
        }

        // Add common SQL keywords
        const sqlKeywords = [
          "SELECT",
          "FROM",
          "WHERE",
          "GROUP BY",
          "ORDER BY",
          "HAVING",
          "JOIN",
          "LEFT JOIN",
          "RIGHT JOIN",
          "INNER JOIN",
          "OUTER JOIN",
          "LIMIT",
          "OFFSET",
          "AS",
          "DISTINCT",
          "COUNT",
          "SUM",
          "AVG",
          "MAX",
          "MIN",
          "AND",
          "OR",
          "NOT",
          "IN",
          "BETWEEN",
          "LIKE",
          "IS NULL",
          "IS NOT NULL",
          "CASE",
          "WHEN",
          "THEN",
          "ELSE",
          "END",
        ];

        for (const keyword of sqlKeywords) {
          suggestions.push({
            label: keyword,
            kind: monaco.languages.CompletionItemKind.Keyword,
            detail: "SQL Keyword",
            insertText: keyword,
            range: range,
          });
        }

        return { suggestions };
      },
    });
  };

  /**
   * Handle query execution
   * Triggered by "Run Query" button or Ctrl+Enter
   *
   * If text is selected, executes only the selection.
   * Otherwise, executes the entire query.
   */
  const handleRunQuery = async () => {
    let queryToExecute = sql;

    // Check if there's a text selection in the editor
    if (editorRef.current) {
      const selection = editorRef.current.getSelection();
      const model = editorRef.current.getModel();

      // If there's a selection (not just cursor position)
      if (selection && model && !selection.isEmpty()) {
        // Get the selected text
        const selectedText = model.getValueInRange(selection);
        if (selectedText.trim()) {
          queryToExecute = selectedText;
        }
      }
    }

    if (!queryToExecute.trim()) {
      alert("Please enter a SQL query");
      return;
    }

    await onExecute(queryToExecute);
  };


  /**
   * Handle keyboard shortcuts
   * Ctrl+Enter / Cmd+Enter = Run query
   */
  const handleEditorKeyDown = (event: React.KeyboardEvent) => {
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
      event.preventDefault();
      handleRunQuery();
    }
  };

  /**
   * Handle editor resize
   */
  const handleResizeStart = (e: React.MouseEvent) => {
    e.preventDefault();
    setIsResizing(true);
  };

  useEffect(() => {
    if (!isResizing) return;

    const handleMouseMove = (e: MouseEvent) => {
      const newHeight = Math.max(150, Math.min(600, editorHeight + e.movementY));
      setEditorHeight(newHeight);
    };

    const handleMouseUp = () => {
      setIsResizing(false);
    };

    document.addEventListener("mousemove", handleMouseMove);
    document.addEventListener("mouseup", handleMouseUp);

    return () => {
      document.removeEventListener("mousemove", handleMouseMove);
      document.removeEventListener("mouseup", handleMouseUp);
    };
  }, [isResizing, editorHeight]);

  return (
    <div className={`${flexHeight ? "flex flex-col flex-1 min-h-0" : "space-y-4"}`}>
      {/* Editor Container */}
      <div
        className={`
          ${flexHeight ? "flex-1 min-h-0 flex flex-col" : ""}
          ${flexHeight ? "" : "border border-slate-300 rounded-xl shadow-sm hover:border-blue-400 dark:border-slate-700 dark:hover:border-blue-500"}
          overflow-hidden transition-colors relative
        `}
        onKeyDown={handleEditorKeyDown}
      >
        <Editor
          height={flexHeight ? "100%" : `${editorHeight}px`}
          defaultLanguage="sql"
          value={sql}
          onChange={(value) => setSql(value || "")}
          onMount={handleEditorMount}
          theme={resolvedTheme === "dark" ? "vs-dark" : "vs-light"}
          options={{
            minimap: { enabled: false },
            fontSize: 14,
            lineNumbers: "on",
            scrollBeyondLastLine: false,
            automaticLayout: true,
            tabSize: 2,
            suggestOnTriggerCharacters: true,
            quickSuggestions: {
              other: true,
              comments: false,
              strings: false,
            },
            wordBasedSuggestions: "off",
            suggest: {
              showWords: false,
              showKeywords: true,
            },
          }}
        />
        {/* Resize Handle - Only shown when not in flexHeight mode */}
        {!flexHeight && (
          <div
            onMouseDown={handleResizeStart}
            className={`absolute bottom-0 left-0 right-0 h-2 cursor-ns-resize bg-slate-200 hover:bg-blue-400 transition-colors dark:bg-slate-800 dark:hover:bg-blue-500 ${
              isResizing ? "bg-blue-500" : ""
            } group`}
          >
            <div className="absolute inset-x-0 top-1/2 -translate-y-1/2 flex justify-center">
              <div className="h-1 w-12 rounded-full bg-slate-400 transition-colors group-hover:bg-blue-600 dark:bg-slate-500 dark:group-hover:bg-blue-300"></div>
            </div>
          </div>
        )}
      </div>

      {/* Action Buttons */}
      <div className={`flex items-center justify-between flex-wrap gap-2 ${flexHeight ? "flex-shrink-0 border-t border-slate-200 bg-white px-3 py-2 sm:px-4 dark:border-slate-800 dark:bg-slate-950" : ""}`}>
        <div className="flex items-center gap-2 sm:gap-3">
          <button
            onClick={handleRunQuery}
            disabled={executing || disabled}
            aria-label="Run SQL query"
            className={`
              group relative px-3 sm:px-5 py-2 rounded-lg font-semibold transition-colors duration-200 overflow-hidden text-sm
              focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2
              ${
                executing || disabled
                  ? "cursor-not-allowed bg-slate-200 text-slate-400 dark:bg-slate-800 dark:text-slate-500"
                  : "bg-gradient-to-r from-blue-600 to-indigo-600 text-white hover:from-blue-700 hover:to-indigo-700 shadow-lg active:scale-95"
              }
            `}
          >
            {executing ? (
              <span className="flex items-center gap-2 justify-center">
                <svg
                  className="animate-spin h-4 w-4"
                  width="16"
                  height="16"
                  fill="none"
                  viewBox="0 0 24 24"
                >
                  <circle
                    className="opacity-25"
                    cx="12"
                    cy="12"
                    r="10"
                    stroke="currentColor"
                    strokeWidth="4"
                  ></circle>
                  <path
                    className="opacity-75"
                    fill="currentColor"
                    d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                  ></path>
                </svg>
                <span className="hidden sm:inline">Executing...</span>
              </span>
            ) : (
              <span className="flex items-center gap-2 justify-center">
                <svg
                  className="w-4 h-4"
                  width="16"
                  height="16"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M14.752 11.168l-3.197-2.132A1 1 0 0010 9.87v4.263a1 1 0 001.555.832l3.197-2.132a1 1 0 000-1.664z"
                  />
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
                  />
                </svg>
                <span className="hidden sm:inline">Run Query</span>
              </span>
            )}
          </button>
        </div>

        {/* Keyboard Shortcut Hint with Info Popover */}
        <div className="relative hidden items-center gap-2 text-sm text-slate-600 sm:flex dark:text-slate-300">
          <span>Press</span>
          <kbd className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs font-semibold shadow-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100">
            Ctrl+Enter
          </kbd>
          <span>to run</span>
          <span className="ml-2 text-slate-400 dark:text-slate-500">(selection or full query)</span>

          {/* Info Icon for Shortcuts */}
          <div className="relative ml-2">
            <button
              onClick={() => setShowShortcuts(!showShortcuts)}
              onBlur={() => setTimeout(() => setShowShortcuts(false), 200)}
              className="rounded-full p-1 transition-colors hover:bg-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500 dark:hover:bg-slate-800"
              aria-label="View all keyboard shortcuts"
              title="View all shortcuts"
            >
              <svg className="w-4 h-4 text-slate-500 dark:text-slate-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
            </button>

            {/* Shortcuts Popover */}
            {showShortcuts && (
              <div className="absolute right-0 top-8 z-50 w-80 rounded-lg border border-slate-300 bg-white p-4 shadow-2xl dark:border-slate-700 dark:bg-slate-900">
                <div className="mb-3 flex items-center justify-between border-b border-slate-200 pb-2 dark:border-slate-700">
                  <h4 className="flex items-center gap-2 text-sm font-bold text-slate-800 dark:text-slate-100">
                    <svg className="w-4 h-4 text-blue-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8" />
                    </svg>
                    Keyboard Shortcuts
                  </h4>
                  <button
                    onClick={() => setShowShortcuts(false)}
                    className="text-slate-400 hover:text-slate-600 dark:text-slate-500 dark:hover:text-slate-200"
                    aria-label="Close shortcuts"
                  >
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                    </svg>
                  </button>
                </div>

                <div className="space-y-2 text-xs">
                  <div className="flex items-center justify-between border-b border-slate-100 py-2 dark:border-slate-800">
                    <span className="text-slate-700 dark:text-slate-200">Execute query</span>
                    <div className="flex items-center gap-1">
                      <kbd className="rounded border border-slate-300 bg-slate-100 px-2 py-1 text-xs font-mono dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100">Ctrl</kbd>
                      <span className="text-slate-400 dark:text-slate-500">+</span>
                      <kbd className="rounded border border-slate-300 bg-slate-100 px-2 py-1 text-xs font-mono dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100">Enter</kbd>
                    </div>
                  </div>

                  <div className="flex items-center justify-between border-b border-slate-100 py-2 dark:border-slate-800">
                    <span className="text-slate-700 dark:text-slate-200">Toggle comment</span>
                    <div className="flex items-center gap-1">
                      <kbd className="rounded border border-slate-300 bg-slate-100 px-2 py-1 text-xs font-mono dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100">Ctrl</kbd>
                      <span className="text-slate-400 dark:text-slate-500">+</span>
                      <kbd className="rounded border border-slate-300 bg-slate-100 px-2 py-1 text-xs font-mono dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100">/</kbd>
                    </div>
                  </div>

                  <div className="flex items-center justify-between border-b border-slate-100 py-2 dark:border-slate-800">
                    <span className="text-slate-700 dark:text-slate-200">Trigger autocomplete</span>
                    <div className="flex items-center gap-1">
                      <kbd className="rounded border border-slate-300 bg-slate-100 px-2 py-1 text-xs font-mono dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100">Ctrl</kbd>
                      <span className="text-slate-400 dark:text-slate-500">+</span>
                      <kbd className="rounded border border-slate-300 bg-slate-100 px-2 py-1 text-xs font-mono dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100">Space</kbd>
                    </div>
                  </div>

                  <div className="flex items-center justify-between border-b border-slate-100 py-2 dark:border-slate-800">
                    <span className="text-slate-700 dark:text-slate-200">Find in editor</span>
                    <div className="flex items-center gap-1">
                      <kbd className="rounded border border-slate-300 bg-slate-100 px-2 py-1 text-xs font-mono dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100">Ctrl</kbd>
                      <span className="text-slate-400 dark:text-slate-500">+</span>
                      <kbd className="rounded border border-slate-300 bg-slate-100 px-2 py-1 text-xs font-mono dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100">F</kbd>
                    </div>
                  </div>

                  <div className="flex items-center justify-between py-2">
                    <span className="text-slate-700 dark:text-slate-200">Multi-cursor edit</span>
                    <div className="flex items-center gap-1">
                      <kbd className="rounded border border-slate-300 bg-slate-100 px-2 py-1 text-xs font-mono dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100">Alt</kbd>
                      <span className="text-slate-400 dark:text-slate-500">+</span>
                      <kbd className="rounded border border-slate-300 bg-slate-100 px-2 py-1 text-xs font-mono dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100">Click</kbd>
                    </div>
                  </div>
                </div>

                <div className="mt-3 border-t border-slate-200 pt-3 dark:border-slate-700">
                  <p className="text-xs italic text-slate-500 dark:text-slate-400">
                    Use <kbd className="rounded border border-slate-300 bg-slate-100 px-1 py-0.5 font-mono dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100">Cmd</kbd> instead of <kbd className="rounded border border-slate-300 bg-slate-100 px-1 py-0.5 font-mono dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100">Ctrl</kbd> on Mac
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
