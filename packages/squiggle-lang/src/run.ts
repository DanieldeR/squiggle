import { defaultEnv, Env } from "./dists/env.js";
import { defaultLinker, SqLinker } from "./public/SqLinker.js";
import { BaseRunner } from "./runners/BaseRunner.js";
import { SqProject } from "./public/SqProject/index.js";
import { SqModule } from "./public/SqProject/SqModule.js";
import { SqModuleOutput } from "./public/SqProject/SqModuleOutput.js";

// Simplified interface to SqProject for single-source execution.
export async function run(
  code: string,
  options?: {
    environment?: Env;
    linker?: SqLinker;
    // fermi fork: run on this runner (e.g. a PoolRunner of web workers) instead of the default
    runner?: BaseRunner;
    // fermi fork: cancel the run; it then rejects with RunAbortedError (name "AbortError")
    signal?: AbortSignal;
  }
): Promise<SqModuleOutput> {
  const project = new SqProject({
    environment: options?.environment ?? defaultEnv,
    linker: options?.linker ?? defaultLinker,
    runner: options?.runner,
    signal: options?.signal,
  });

  project.setHead("root", {
    module: new SqModule({
      name: "main",
      code,
    }),
  });
  return await project.waitForOutput("root");
}
