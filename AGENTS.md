# AGENTS.md: working on this fork

This repository is **Dan's personal fork of Squiggle** (`DanieldeR/squiggle`), used by his app fermi. Work happens on the `fermi` branch. It never contributes upstream: no pull requests, issues or pushes to `quantified-uncertainty/squiggle`. Upstream's own guide is [CLAUDE.md](CLAUDE.md); this file covers the fork. What the fork adds: [FERMI-CHANGES.md](FERMI-CHANGES.md). Handoff notes for fork work: [fermi/HANDOFF.md](fermi/HANDOFF.md).

## Rules

1. **Generic language changes only.** Code, tests and docs here name no model, input, company, figure, source link, hostname or person from Dan's work. Tests use Squiggle's own examples or made-up models. Nothing from the fermi repo, its models, data or notes comes here.
2. **Everything opt-in.** With a new option unused, results must equal upstream `main`'s at the same seed (test 4).
3. **Keep fork code in new files** where possible (e.g. `src/runners/abort.ts`), and mark small edits to upstream files with a `fermi fork:` comment, so upstream merges touch few lines.
4. **Every change goes through a pull request inside this fork** (base `fermi`). Dan merges. List what each commit touches in the pull request.
5. **Merge upstream, never rebase.** `fermi` is public and is never force-pushed.

## Setup

- Node 22 (upstream's engine; Node 24 also works locally) and pnpm from corepack: `corepack pnpm` (the version is pinned in `package.json` `packageManager`).
- Install only what the published packages need: `pnpm install --filter "@quri/squiggle-components..." --frozen-lockfile`
- On Windows, package scripts need a POSIX shell: set `npm_config_script_shell` to Git Bash, and have `pnpm` on PATH (a shim running `corepack pnpm "$@"` works).

## Commands

| What                           | Command                                                                                                                                                                               |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Build from source              | `pnpm --filter "@quri/squiggle-components..." run build`                                                                                                                              |
| Test 1: Squiggle's suites      | `pnpm --filter @quri/squiggle-lang test` and `pnpm --filter @quri/squiggle-components test`                                                                                           |
| Cancellation tests             | `cd packages/squiggle-lang && NODE_OPTIONS=--experimental-vm-modules npx jest __tests__/runners`                                                                                      |
| Test 4: equal to upstream main | build upstream `main` in a worktree, then `node fermi/compat/parity.mjs --upstream <its squiggle-lang/dist/index.js> --fork packages/squiggle-lang/dist/index.js`                     |
| Leak guard tests               | `node fermi/test/leak-guard.test.mjs`                                                                                                                                                 |
| Pack tarballs for fermi        | `bash fermi/pack.sh <N> [out-dir]` builds and packs lang, components and their four workspace packages as `*-fermi.<N>.tgz`, with `fermi-pack.json` (versions, source commit, sha256) |

## Releasing a build to fermi

1. After a pull request is merged into `fermi`, pull it and run `bash fermi/pack.sh <N>` with N one higher than the last vendored build (see `fermi-pack.json` in fermi's `vendor/`).
2. In the fermi repo (not here): replace `vendor/*.tgz` and `vendor/fermi-pack.json`, `npm install`, run fermi's golden, decorator and export tests, and deploy. Tarballs move from this fork into fermi; nothing moves back.

## Leak guard

The fork is public. Four checks keep private work out:

- **One-way remotes.** A clone has `origin` (this fork) and `upstream` (Squiggle), with pushes to upstream disabled (`git remote set-url --push upstream DISABLED`), and never a remote pointing at fermi.
- **Pre-push hook** (`fermi/hooks/pre-push`; install with `git config core.hooksPath fermi/hooks`). It refuses pushes anywhere but this fork and runs `fermi/leak-guard.mjs` on the commits being pushed:
  - **Path allow-list:** `packages/squiggle-lang`, `packages/components`, `fermi/`, `.github/workflows/fermi-*.yml`, `.github/pull_request_template.md`, `AGENTS.md`, `FERMI-CHANGES.md`, `README.md`.
  - **Deny-list:** no added line, path or commit message may match it.
  - **Identity:** author and committer must use GitHub noreply addresses.
  - **gitleaks** for keys and tokens, when installed.
- **The deny-list is not in this repository.** Locally the hook reads it from the file named by `git config fermi.denylist`; CI reads the `FERMI_DENYLIST` repository secret. The guard fails closed without it, and never prints a rule or the text that matched (CI logs are public).
- **CI** (`fermi-ci.yml`) runs the same guard, its tests and gitleaks on every pull request and push to `fermi`. Upstream commits are never checked, so upstream merges pass.

Commit identity: `git config user.email "<id>+<login>@users.noreply.github.com"`.

## Upstream merges

`fermi-upstream-merge.yml` runs weekly (Mondays 06:17 UTC) and on demand:

1. It fetches upstream `main`.
2. When there are new commits, it merges them into `upstream-merge/<date>-<sha>` off `fermi`, with `git merge --no-ff`.
3. It runs test 1 and test 4.
4. It opens a pull request inside this fork, listing the upstream commits.

A conflict stops the job. Resolve it on that branch by hand, then open the pull request. After Dan merges, release a new build to fermi (above).

Upstream's own workflows (deploys, releases, Prisma, images) are disabled in this fork's Actions settings; only the `fermi-*` workflows run.

## Reporting

End each piece of work with a short note in the pull request covering:

- what changed,
- the test results (test 1, cancellation, test 4, leak guard),
- the build number packed, if any,
- anything that needs Dan's decision.

Update `fermi/HANDOFF.md` when you stop mid-way.
