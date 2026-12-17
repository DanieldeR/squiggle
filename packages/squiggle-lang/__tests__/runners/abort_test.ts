// Run cancellation (fermi fork addition): runs given an AbortSignal reject with
// RunAbortedError when it aborts, worker runners terminate the busy worker, aborted
// runs are never cached, and PoolRunner passes the signal to the job's runner.
import { isAbortError, run, RunAbortedError } from "../../src/index.js";
import { SqProject } from "../../src/public/SqProject/index.js";
import { withAbort } from "../../src/runners/abort.js";
import { AnyWorkerRunner } from "../../src/runners/AnyWorkerRunner.js";
import {
  BaseRunner,
  RunParams,
  RunResult,
} from "../../src/runners/BaseRunner.js";
import { EmbeddedRunner } from "../../src/runners/EmbeddedRunner.js";
import { PoolRunner } from "../../src/runners/PoolRunner.js";

// A worker that accepts jobs and never answers: the only way out of a run is to abort it.
class SilentWorker extends EventTarget {
  terminated = false;
  posted = 0;
  postMessage() {
    this.posted++;
  }
  terminate() {
    this.terminated = true;
  }
}

class SilentWorkerRunner extends AnyWorkerRunner {
  workers: SilentWorker[] = [];
  current: SilentWorker | undefined;

  async getWorker(): Promise<Worker> {
    if (!this.current) {
      this.current = new SilentWorker();
      this.workers.push(this.current);
    }
    return this.current as unknown as Worker;
  }

  override terminateWorker(): void {
    this.current?.terminate();
    this.current = undefined;
  }
}

// A runner whose jobs finish only when the test says so (by code); records the jobs it started.
class ControlledRunner extends BaseRunner {
  started: string[] = [];
  private finishers = new Map<string, () => void>();
  private embedded = new EmbeddedRunner();

  async run(params: RunParams): Promise<RunResult> {
    const code = params.module.code;
    this.started.push(code);
    const gate = new Promise<void>((resolve) =>
      this.finishers.set(code, resolve)
    );
    await withAbort(gate, params.signal);
    return this.embedded.run({ ...params, signal: undefined });
  }

  finish(code: string) {
    this.finishers.get(code)?.();
  }
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

describe("run cancellation", () => {
  test("an already-aborted signal rejects without running", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      run("1 + 1", { signal: controller.signal })
    ).rejects.toBeInstanceOf(RunAbortedError);
  });

  test("without a signal, run() behaves as before", async () => {
    const output = await run("x = 2 + 3");
    expect(output.result.ok).toBe(true);
  });

  test("aborting a worker run rejects it and terminates the worker", async () => {
    const runner = new SilentWorkerRunner();
    const controller = new AbortController();
    const pending = run("x = 1", { runner, signal: controller.signal });
    await tick();
    expect(runner.workers).toHaveLength(1);
    expect(runner.workers[0].posted).toBe(1);

    controller.abort();
    await expect(pending).rejects.toBeInstanceOf(RunAbortedError);
    expect(runner.workers[0].terminated).toBe(true);

    // The next run starts a fresh worker.
    const second = new AbortController();
    const next = run("x = 2", { runner, signal: second.signal });
    await tick();
    expect(runner.workers).toHaveLength(2);
    expect(runner.workers[1].terminated).toBe(false);
    second.abort();
    await expect(next).rejects.toBeInstanceOf(RunAbortedError);
  });

  test("an aborted run is never cached as an output", async () => {
    const runner = new SilentWorkerRunner();
    const controller = new AbortController();
    const project = new SqProject({ runner, signal: controller.signal });
    project.setSimpleHead("main", "x = 1");
    const pending = project.waitForOutput("main");
    await tick();
    controller.abort();
    await expect(pending).rejects.toBeInstanceOf(RunAbortedError);
    await tick();
    expect(project.getOutput("main")).toBeUndefined();
    expect(project.state.outputs.size).toBe(0);
  });

  test("a pool job aborted while queued never starts, and the pool keeps working", async () => {
    const inner = new ControlledRunner();
    const pool = new PoolRunner({ makeRunner: () => inner, maxThreads: 1 });

    const first = run("a = 1", { runner: pool });
    await tick();
    const queued = new AbortController();
    const second = run("b = 2", { runner: pool, signal: queued.signal });
    await tick();
    queued.abort();
    await expect(second).rejects.toBeInstanceOf(RunAbortedError);

    inner.finish("a = 1");
    const firstOutput = await first;
    expect(firstOutput.result.ok).toBe(true);
    expect(inner.started).toEqual(["a = 1"]);

    // An aborted running job frees its thread too.
    const running = new AbortController();
    const third = run("c = 3", { runner: pool, signal: running.signal });
    await tick();
    running.abort();
    await expect(third).rejects.toBeInstanceOf(RunAbortedError);

    const fourth = run("d = 4", { runner: pool });
    await tick();
    inner.finish("d = 4");
    expect((await fourth).result.ok).toBe(true);
    expect(inner.started).toEqual(["a = 1", "c = 3", "d = 4"]);
  });

  test("isAbortError recognises RunAbortedError and DOM-style AbortErrors", () => {
    expect(isAbortError(new RunAbortedError())).toBe(true);
    const domLike = Object.assign(new Error("x"), { name: "AbortError" });
    expect(isAbortError(domLike)).toBe(true);
    expect(isAbortError(new Error("other"))).toBe(false);
    expect(isAbortError(undefined)).toBe(false);
  });
});
