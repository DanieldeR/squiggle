import { AnyWorkerRunner } from "./AnyWorkerRunner.js";

export class WebWorkerRunner extends AnyWorkerRunner {
  worker: Worker | undefined;

  constructor() {
    // This runner is browser-specific.
    if (typeof window === "undefined") {
      throw new Error("WebWorkerRunner is only available in browser");
    }
    super();

    /**
     * If you need to touch this code, make sure to check carefully both the components (storybook) and the hub editor.
     * This configuration and the esbuild configuration in `package.json` are extremely fragile.
     *
     * Details here: https://github.com/quantified-uncertainty/squiggle/pull/3456
     */
    this.worker = WebWorkerRunner.makeWorker();
  }

  private static makeWorker(): Worker {
    return new Worker(new URL("./esbuild-worker.js", import.meta.url), {
      type: "module",
    });
  }

  async getWorker(): Promise<Worker> {
    // fermi fork: after terminateWorker() (a cancelled run), start a fresh worker.
    this.worker ??= WebWorkerRunner.makeWorker();
    return this.worker;
  }

  override terminateWorker(): void {
    this.worker?.terminate();
    this.worker = undefined;
  }
}
