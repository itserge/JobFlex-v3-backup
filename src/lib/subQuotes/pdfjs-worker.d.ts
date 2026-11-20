// pdf.js ships no types for its worker module; the estimate reader only hands it to pdf.js as globalThis.pdfjsWorker
// (./pdfText ensureWorker), which reads its WorkerMessageHandler.
declare module "pdfjs-dist/legacy/build/pdf.worker.mjs" {
  export const WorkerMessageHandler: unknown;
}
