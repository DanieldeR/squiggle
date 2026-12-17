import { throwIfAborted } from "./abort.js";
import { BaseRunner, RunParams, RunResult } from "./BaseRunner.js";
import { baseRun } from "./common.js";

export class EmbeddedRunner extends BaseRunner {
  async run(params: RunParams): Promise<RunResult> {
    // fermi fork: an embedded run can't be interrupted once it starts (it runs on this
    // thread), so the signal is checked before and after it; an aborted run still rejects.
    throwIfAborted(params.signal);
    const result = await this.runUnchecked(params);
    throwIfAborted(params.signal);
    return result;
  }

  private async runUnchecked(params: RunParams): Promise<RunResult> {
    if (
      typeof window === "undefined" ||
      typeof MessageChannel === "undefined"
    ) {
      // fallback for Node.js environment and older browsers
      return baseRun(params);
    } else {
      // `baseRun` is not truly async, but we want to run it in the next tick in the browser, so that the UI can update first.
      // trick from https://stackoverflow.com/a/56727837
      return new Promise<RunResult>((resolve) => {
        const channel = new MessageChannel();
        channel.port1.onmessage = async () => resolve(baseRun(params));

        requestAnimationFrame(() => channel.port2.postMessage(undefined));
      });
    }
  }
}
