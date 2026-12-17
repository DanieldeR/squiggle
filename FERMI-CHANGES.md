# What this fork adds

This is Dan's personal fork of [Squiggle](https://github.com/quantified-uncertainty/squiggle), built from upstream `main` for his app, fermi. Branch: `fermi`. It is not meant for upstream: no pull requests go there.

Every addition is opt-in. With the new options unused, results are identical to upstream `main` at the same seed (test 4 in [AGENTS.md](AGENTS.md) checks this on every change).

Packages built from this fork are versioned `<upstream version>-fermi.<N>`, e.g. `0.10.1-fermi.1`.

## Added so far

| Since   | Feature                            | Where                                                                                                                                | Notes                                                              |
| ------- | ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------ |
| fermi.1 | Run cancellation via `AbortSignal` | `packages/squiggle-lang/src/runners/abort.ts` (new); small edits in the runners, `SqProject`, `SqModuleOutput`, `run.ts`, `index.ts` | See below                                                          |
| fermi.4 | `@hypothesis`, `@objective`, `@forecast` decorators and readers; `seedPerStatement` environment flag | `src/fermi/metaTags.ts` (new), `statementRng` in `src/fermi/flags.ts`; tag keys in `valueTags.ts` / `valueTagsUtils.ts`; one line in `fr/tag.ts`; `SqTags` readers; `Env.seedPerStatement`; reseeding in the `Reducer.evaluate` loop | See below |
| fermi.3 | `@provenance` decorator, `Tag.getProvenance`, plain-Squiggle export | `src/fermi/provenanceTag.ts`, `src/fermi/plainExport.ts` (new); `provenance` key in `value/valueTags.ts` and `valueTagsUtils.ts`; one line in `fr/tag.ts`; `SqTags.provenance()`; exports in `index.ts` | See below |
| fermi.2 | `sampleRoots` environment flag | `packages/squiggle-lang/src/fermi/flags.ts` (new); `Env.sampleRoots`; one loop in `reducer/Reducer.ts` | See below |
| fermi.1 | Build, pack and CI tooling         | `fermi/`, `.github/workflows/fermi-*.yml`                                                                                            | Pack script, leak guard, compatibility test, weekly upstream merge |

### Metadata decorators and seedPerStatement

- `@hypothesis(likelihood, fields?)` with likelihood `beta` or `normal`; `@objective(rule, fields?)` with rule `mean`, `p_goal` or `ce`; `@forecast(id)`. Each is stored as `{kind, fields}` under its own tag key, serializes with the other tags, and never changes the value. Readers: `Tag.getHypothesis`, `Tag.getObjective`, `Tag.getForecast`, and `SqTags.hypothesis() / objective() / forecast()`. `toPlainSquiggle` already strips them.
- `Env.seedPerStatement` (off by default): before each top-level statement the reducer's random stream is reseeded from (run seed, binding name), so a binding's draws do not depend on which statements ran before it. Off: identical to upstream.
- Tests: `__tests__/fermi/meta_tags_test.ts`.

### Provenance and plain export

- `@provenance(kind, fields?)` (decorator) and `x -> Tag.provenance(kind, fields?)` (function form, for dict members). `kind` must be one of `base_rate`, `sourced`, `assumption`, `evidence`; `fields` is any dict, stored as given. Stored as the tag `provenance` = `{kind, fields}`; it serializes with other tags. Values are unchanged.
- `Tag.getProvenance(x)` returns `{kind, fields}` or `{}`; `SqTags.provenance()` returns it as an `SqValue`.
- `toPlainSquiggle(code)` removes the fork's decorators (`@provenance`, and the names reserved for later: `@hypothesis`, `@objective`, `@forecast`) and `Tag.<name>(...)` calls, keeping comments and all other text, so a model runs on upstream Squiggle.
- Tests: `__tests__/fermi/provenance_test.ts` (decorator, reader, bad kind, values unchanged, serialization, export).

### sampleRoots

- `Env.sampleRoots?: boolean`, off by default. When on, a top-level binding whose value is a distribution that is not a sample set (`Sym.normal(5, 2)`, a point set) is turned into a sample set when it is bound, with the run's sample count and random stream. Tags are kept.
- Downstream nodes then use exactly those samples, so `getSamples()` on any node shows the draws the run used.
- Note: `normal()`, `a to b` and most constructors already return sample sets in Squiggle, so the flag changes little in models that use them.
- Tests: `packages/squiggle-lang/__tests__/fermi/sample_roots_test.ts`.

### Run cancellation

- `RunParams.signal?: AbortSignal`. When it aborts, `runner.run()` rejects with `RunAbortedError` (exported; its `name` is `"AbortError"`). `isAbortError(e)` recognises it and DOM-style abort errors.
- `WebWorkerRunner` and `NodeWorkerRunner` terminate the busy worker on abort and start a new one on the next run (`terminateWorker()`, a new no-op default on `AnyWorkerRunner`).
- `EmbeddedRunner` cannot interrupt a run on its own thread; it checks the signal before and after, so an aborted run still rejects.
- `PoolRunner` passes the signal to the runner doing the job. A job aborted while queued never starts. A job that rejects (for example when aborted) frees its thread; upstream's pool did not reset the thread on rejection.
- `run(code, { signal, runner })`: two new optional options. `new SqProject({ signal })`: a project-wide signal; `waitForOutput` rejects on abort.
- An aborted run produces no output, so nothing is cached for it; the next run of the same code runs normally.
- Also fixed along the way: `runWithWorker` now removes its message listener when a run settles (upstream left one listener per run on the worker).

## Planned (later fermi phases)

Metadata decorators (`@provenance`, `@hypothesis`, `@objective`, `@forecast`), shared draws per statement (`seedPerStatement`), worker serialization for the new tag keys, and a plain-Squiggle export that strips fork decorators. Each will be listed above when it lands.
