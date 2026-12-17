# Fork handoff notes

Newest first. Each entry covers what was done, what is next and how to check it. The full workflow is in [AGENTS.md](../AGENTS.md).

## Phase 5: metadata decorators and seedPerStatement (Dec 17, 2026)

- `@hypothesis`, `@objective`, `@forecast` (src/fermi/metaTags.ts) and `Env.seedPerStatement` (src/fermi/flags.ts, Reducer loop). These are the last fork additions the v2 spec needs.
- Tests: 8 in `__tests__/fermi/meta_tags_test.ts`; the whole squiggle-lang suite passes (2,145).
- Branch `phase-5`, stacked on `phase-3` (pull request into `phase-3`). Merge order: #1, #2, #3, then this.

## Phase 3: provenance and plain export (Dec 17, 2026)

- `@provenance` / `Tag.provenance` / `Tag.getProvenance` (src/fermi/provenanceTag.ts); `toPlainSquiggle` (src/fermi/plainExport.ts).
- Tests: 9 in `__tests__/fermi/provenance_test.ts`; the whole squiggle-lang suite passes (2,037 tests).
- Branch `phase-3`, stacked on `phase-2` (pull request into `phase-2`). Merge #1, #2, then this.

## Phase 2: sampleRoots (Dec 17, 2026)

- `Env.sampleRoots` (src/fermi/flags.ts): top-level non-sample-set distributions are bound as sample sets. Off by default; test 4 unchanged.
- Tests: 7 in `__tests__/fermi/sample_roots_test.ts`.
- Branch `phase-2`, stacked on `phase-0` (pull request into `phase-0`). Merge #1 first, then this.

## Phase 0: fork set up (Dec 17, 2026)

**Done**

- The fork was created from upstream `main` at `aba761e` (Nov 22, 2026). Branch `fermi` starts exactly there and is the default branch.
- Run cancellation via `AbortSignal` (see FERMI-CHANGES.md), with tests in `packages/squiggle-lang/__tests__/runners/abort_test.ts`.
- `fermi/pack.sh` builds the following from source and packs them as `*-fermi.<N>.tgz`:
  - `@quri/squiggle-lang`, `@quri/squiggle-components`,
  - the four workspace packages they depend on (`serializer`, `ui`, `prettier-plugin-squiggle`, `squiggle-textmate-grammar`). All four changed upstream since the last npm release, and `ui` did so without a version bump.
- Leak guard: `fermi/leak-guard.mjs`, the `fermi/hooks/pre-push` hook, its tests in `fermi/test/`, and the CI job.
- Test 4 (`fermi/compat/parity.mjs`): Squiggle's example models give identical results on the fork and on upstream `main`.
- CI: `fermi-ci.yml` (leak guard, gitleaks, build, tests 1 and 4, pack smoke test) and `fermi-upstream-merge.yml` (weekly merge into a pull request).

**Results at the end of phase 0**

- Test 1 passes: squiggle-lang 110 suites, 1,984 tests passed (19 skipped upstream), plus the serialization-runner pass.
- Cancellation: 6 tests pass.
- Test 4: 8 example models identical; 2 skipped because they need imports.
- Leak guard: 11 tests pass.

**Next (later phases, as fermi asks)**

- `sampleRoots` (phase 2).
- `@provenance` plus the plain-Squiggle export (phase 3).
- `@hypothesis` (phase 5).
- `seedPerStatement` and `@objective` (phase 6).
- `@forecast` (phase 7).

Each lands as its own pull request into `fermi`, with FERMI-CHANGES.md updated.

**Known issues**

- On Windows, package scripts need Git Bash as `npm_config_script_shell`, and `pnpm` on PATH (AGENTS.md, Setup).
- Two Squiggle example models (`packages/studio/examples/*.squiggle`) need imports and are skipped by test 4.
