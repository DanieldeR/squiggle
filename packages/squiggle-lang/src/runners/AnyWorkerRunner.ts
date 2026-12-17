import { squiggleCodec } from "../serialization/squiggle.js";
import { throwIfAborted, withAbort } from "./abort.js";
import { BaseRunner, RunParams, RunResult } from "./BaseRunner.js";
import { deserializeRunResult } from "./serialization.js";
import { SquiggleWorkerJob, SquiggleWorkerResponse } from "./worker.js";

export async function runWithWorker(
  { module, environment, imports }: RunParams,
  worker: Worker
): Promise<RunResult> {
  const serializedImports: SquiggleWorkerJob["imports"] = {};
  const store = squiggleCodec.makeSerializer();
  for (const [path, value] of Object.entries(imports)) {
    const entrypoint = store.serialize("value", value);
    serializedImports[path] = entrypoint;
  }
  const bundle = store.getBundle();

  worker.postMessage({
    module: {
      name: module.name,
      code: module.code,
    },
    environment,
    bundle,
    imports: serializedImports,
  } satisfies SquiggleWorkerJob);

  return new Promise<RunResult>((resolve, reject) => {
    const listener = (e: MessageEvent<SquiggleWorkerResponse>) => {
      // fermi fork: one listener per run, removed when the run settles.
      worker.removeEventListener("message", listener);
      if (e.data.type === "internal-error") {
        reject(new Error(`Internal worker error: ${e.data.payload}`));
        return;
      }
      if (e.data.type !== "result") {
        reject(
          new Error(`Unexpected message ${JSON.stringify(e.data)} from worker`)
        );
        return;
      }
      const { payload } = e.data;

      resolve(deserializeRunResult(payload));
    };
    worker.addEventListener("message", listener);
  });
}

export abstract class AnyWorkerRunner extends BaseRunner {
  async run(params: RunParams): Promise<RunResult> {
    throwIfAborted(params.signal);
    const worker = await this.getWorker();

    // fermi fork: on abort, terminate the busy worker; the next run gets a new one.
    return await withAbort(runWithWorker(params, worker), params.signal, () =>
      this.terminateWorker()
    );
  }

  abstract getWorker(): Promise<Worker>;

  // fermi fork: stop the current worker (if any); getWorker() must then start a new one.
  // The default does nothing, so subclasses written before cancellation keep working.
  terminateWorker(): void {
    // No worker to stop by default.
  }
}
