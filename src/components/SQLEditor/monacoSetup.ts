import { loader } from "@monaco-editor/react";
import * as monaco from "monaco-editor/esm/vs/editor/editor.api.js";
import "monaco-editor/esm/vs/editor/edcore.main.js";
import "monaco-editor/esm/vs/basic-languages/sql/sql.contribution.js";
import EditorWorker from "monaco-editor/esm/vs/editor/editor.worker.js?worker";

interface MonacoWindow extends Window {
  MonacoEnvironment?: {
    getWorker: (_moduleId: string, _label: string) => Worker;
  };
  monaco?: typeof monaco;
}

/**
 * Configure @monaco-editor/react to use the locally bundled Monaco instance
 * and Vite-bundled editor worker instead of loading assets from cdn.jsdelivr.net.
 */
if (typeof window !== "undefined") {
  const win = window as MonacoWindow;
  win.MonacoEnvironment = {
    getWorker() {
      return new EditorWorker();
    },
  };
  win.monaco = monaco;
}

loader.config({ monaco });
