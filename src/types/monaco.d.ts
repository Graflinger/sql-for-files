declare module "monaco-editor/esm/vs/editor/edcore.main.js";
declare module "monaco-editor/esm/vs/editor/editor.worker.js?worker" {
  class MonacoEditorWorker extends Worker {
    constructor();
  }
  export default MonacoEditorWorker;
}
