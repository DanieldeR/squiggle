#!/usr/bin/env node
// Leak guard for this fork (see AGENTS.md, "Leak guard").
//
// Checks the commits a push or pull request would add, i.e. commits reachable from --head
// that are neither on upstream main nor already on this fork's remote branches:
//   1. paths: every changed path must be inside the allow-list below;
//   2. deny-list: no added line, changed path or commit message may match a deny-list rule;
//   3. identity: author and committer emails must be GitHub noreply addresses.
// Commits that come from upstream (reachable from --upstream) are never checked, so
// merging upstream main into the fork passes.
//
// The deny-list is NOT in this repository. It is read from, in order:
//   FERMI_DENYLIST       the rules themselves (CI: a repository secret)
//   FERMI_DENYLIST_FILE  a path to a rules file
//   git config fermi.denylist   a path to a rules file (local clones)
// One case-insensitive regular expression per line; blank lines and lines starting with
// # are ignored. Without a deny-list the guard fails closed (exit 2).
//
// Output never prints a rule or the text that matched it (fork CI logs are public): only
// the commit, the file, the line number and the rule's index.
//
// Usage: node fermi/leak-guard.mjs --head <rev> [--base <rev>] [--upstream <ref>]
//        [--exclude-remote <name>]   (default origin: commits already on it are skipped)
// Exit: 0 clean, 1 violations, 2 setup error (no deny-list, bad revision).
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

export const ALLOWED_PATHS = [
  /^packages\/squiggle-lang\//,
  /^packages\/components\//,
  /^fermi\//,
  /^\.github\/workflows\/fermi-[\w.-]+\.ya?ml$/,
  /^\.github\/pull_request_template\.md$/,
  /^AGENTS\.md$/,
  /^FERMI-CHANGES\.md$/,
  /^README\.md$/,
];
const NOREPLY = /@users\.noreply\.github\.com$/i;

function git(args, opts = {}) {
  return execFileSync("git", args, {
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
    ...opts,
  });
}

export function loadDenyRules(env = process.env) {
  let text = env.FERMI_DENYLIST;
  if (!text && env.FERMI_DENYLIST_FILE)
    text = readFileSync(env.FERMI_DENYLIST_FILE, "utf8");
  if (!text) {
    let path = "";
    try {
      path = git(["config", "--get", "fermi.denylist"]).trim();
    } catch {
      path = "";
    }
    if (path && existsSync(path)) text = readFileSync(path, "utf8");
  }
  if (!text || !text.trim()) return null;
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#"))
    .map((l) => new RegExp(l, "i"));
}

function commitsToCheck({ head, base, upstream, excludeRemote }) {
  const args = ["rev-list", "--reverse", head, "--not"];
  if (base && !/^0+$/.test(base)) args.push(base);
  if (upstream) args.push(upstream);
  if (excludeRemote) args.push(`--remotes=${excludeRemote}`);
  const out = git(args).trim();
  return out ? out.split("\n") : [];
}

// Added lines of a commit as {file, line, text}. Merges: only their own changes (combined diff).
function addedLines(sha, isMerge) {
  const diff = git([
    "show",
    "--format=",
    "--unified=0",
    "--no-color",
    "--no-ext-diff",
    ...(isMerge ? ["--cc"] : []),
    sha,
  ]);
  const lines = [];
  let file = null;
  let lineNo = 0;
  for (const raw of diff.split("\n")) {
    if (raw.startsWith("+++ ")) {
      file = raw.slice(4).replace(/^b\//, "");
      continue;
    }
    const hunk = raw.match(/^@@@? .*?\+(\d+)(?:,\d+)? @@@?/);
    if (hunk) {
      lineNo = Number(hunk[1]);
      continue;
    }
    const prefix = isMerge ? raw.slice(0, 2) : raw.slice(0, 1);
    if (file && prefix.includes("+") && !prefix.includes("-")) {
      lines.push({ file, line: lineNo, text: raw.slice(prefix.length) });
      lineNo++;
    }
  }
  return lines;
}

function changedPaths(sha, isMerge) {
  const out = isMerge
    ? git(["diff-tree", "--cc", "--name-only", "-r", "--no-commit-id", sha])
    : git(["diff-tree", "--name-only", "-r", "--no-commit-id", "-M", sha]);
  return out
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);
}

export function checkCommits({
  head,
  base,
  upstream = "upstream/main",
  excludeRemote = "origin",
  rules,
}) {
  const violations = [];
  const shas = commitsToCheck({ head, base, upstream, excludeRemote });
  for (const sha of shas) {
    const short = sha.slice(0, 9);
    const parents =
      git(["rev-list", "--parents", "-n", "1", sha]).trim().split(" ").length -
      1;
    const isMerge = parents > 1;
    const [authorEmail, committerEmail] = git([
      "show",
      "-s",
      "--format=%ae%n%ce",
      sha,
    ])
      .trim()
      .split("\n");
    if (!NOREPLY.test(authorEmail) || !NOREPLY.test(committerEmail)) {
      violations.push(
        `${short}: author/committer email is not a GitHub noreply address`
      );
    }
    const message = git(["show", "-s", "--format=%B", sha]);
    message.split("\n").forEach((l, i) => {
      const k = rules.findIndex((r) => r.test(l));
      if (k >= 0)
        violations.push(
          `${short}: commit message line ${i + 1} matches deny-list rule #${k + 1}`
        );
    });
    for (const path of changedPaths(sha, isMerge)) {
      if (!ALLOWED_PATHS.some((re) => re.test(path)))
        violations.push(`${short}: path outside the allow-list: ${path}`);
      const k = rules.findIndex((r) => r.test(path));
      if (k >= 0)
        violations.push(
          `${short}: a changed path matches deny-list rule #${k + 1}`
        );
    }
    for (const { file, line, text } of addedLines(sha, isMerge)) {
      const k = rules.findIndex((r) => r.test(text));
      if (k >= 0)
        violations.push(
          `${short}: ${file} line ${line} matches deny-list rule #${k + 1}`
        );
    }
  }
  return { checked: shas.length, violations };
}

function main() {
  const args = process.argv.slice(2);
  const opt = (n, d) => {
    const i = args.indexOf(n);
    return i >= 0 ? args[i + 1] : d;
  };
  const head = opt("--head", "HEAD");
  const rules = loadDenyRules();
  if (!rules) {
    console.error(
      "leak guard: no deny-list configured (FERMI_DENYLIST, FERMI_DENYLIST_FILE or git config fermi.denylist). Refusing (fail closed)."
    );
    process.exit(2);
  }
  let result;
  try {
    result = checkCommits({
      head,
      base: opt("--base", undefined),
      upstream: opt("--upstream", "upstream/main"),
      excludeRemote: opt("--exclude-remote", "origin"),
      rules,
    });
  } catch (e) {
    console.error(`leak guard: ${String(e.message || e).split("\n")[0]}`);
    process.exit(2);
  }
  if (result.violations.length) {
    console.error(
      `leak guard: REFUSED. ${result.violations.length} problem(s) in ${result.checked} commit(s):`
    );
    for (const v of result.violations) console.error(`  - ${v}`);
    console.error(
      "Fix the commits (only generic language changes belong in this fork), then push again."
    );
    process.exit(1);
  }
  console.log(
    `leak guard: OK (${result.checked} commit(s) checked against ${rules.length} deny-list rules and the path allow-list)`
  );
}

if (
  import.meta.url === new URL(process.argv[1], "file:").href ||
  process.argv[1]?.endsWith("leak-guard.mjs")
) {
  main();
}
