// Tests for fermi/leak-guard.mjs, in a throwaway git repository, with a made-up deny-list.
// Run: node fermi/test/leak-guard.test.mjs   (exit 0 = all passed)
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { checkCommits, loadDenyRules } from "../leak-guard.mjs";

// Made-up rules: none of these words mean anything outside this test.
const RULES_TEXT = "# test rules\nzorblax\n198\\.51\\.100\\.\nquuxmodel\n";
const NOREPLY = "1+tester@users.noreply.github.com";

const repo = mkdtempSync(join(tmpdir(), "leak-guard-test-"));
const run = (args, env = {}) =>
  execFileSync("git", ["-c", "core.autocrlf=false", ...args], {
    cwd: repo,
    encoding: "utf8",
    env: { ...process.env, ...env },
  }).trim();
const as = (email) => ({
  GIT_AUTHOR_NAME: "t",
  GIT_AUTHOR_EMAIL: email,
  GIT_COMMITTER_NAME: "t",
  GIT_COMMITTER_EMAIL: email,
});
const commit = (files, msg, email = NOREPLY) => {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), text);
  }
  run(["add", "-A"]);
  run(["commit", "-q", "-m", msg], as(email));
  return run(["rev-parse", "HEAD"]);
};

let failures = 0;
const expect = (name, cond, detail = "") => {
  console.log(`${cond ? "PASS" : "FAIL"}  ${name}${cond ? "" : `  ${detail}`}`);
  if (!cond) failures++;
};

process.chdir(repo);
try {
  run(["init", "-q", "-b", "main"]);
  // "upstream": anything goes there, including paths outside the allow-list and denied words
  // (an upstream author could write anything; upstream commits are never checked).
  commit(
    {
      "apps/hub/page.ts": "upstream app code zorblax\n",
      "packages/squiggle-lang/src/a.ts": "export const a = 1;\n",
    },
    "upstream base",
    "someone@example.com"
  );
  run(["update-ref", "refs/remotes/upstream/main", "HEAD"]);
  run(["update-ref", "refs/remotes/origin/fermi", "HEAD"]);
  run(["checkout", "-q", "-b", "work"]);

  const rules = loadDenyRules({ FERMI_DENYLIST: RULES_TEXT });
  const check = (head) =>
    checkCommits({
      head,
      upstream: "upstream/main",
      excludeRemote: "origin",
      rules,
    });

  expect(
    "deny-list loads from FERMI_DENYLIST and skips comments",
    rules.length === 3
  );
  expect(
    "no deny-list configured -> null (the CLI then fails closed)",
    loadDenyRules({ FERMI_DENYLIST: "", FERMI_DENYLIST_FILE: "" }) === null
  );

  const clean = commit(
    {
      "packages/squiggle-lang/src/b.ts": "export const b = 2;\n",
      "fermi/notes.md": "generic\n",
    },
    "Add a generic language change"
  );
  let r = check(clean);
  expect(
    "clean generic change passes",
    r.violations.length === 0 && r.checked === 1,
    JSON.stringify(r)
  );
  run(["update-ref", "refs/remotes/origin/fermi", clean]);

  const word = commit(
    {
      "packages/squiggle-lang/src/c.ts":
        "// example\nconst x = 'Zorblax quarterly';\n",
    },
    "Add c"
  );
  r = check(word);
  expect(
    "an added line matching a deny rule is refused (case-insensitive)",
    r.violations.some(
      (v) => v.includes("c.ts line 2") && v.includes("rule #1")
    ),
    JSON.stringify(r)
  );
  expect(
    "the report never shows the matched text or the rule",
    !JSON.stringify(r).toLowerCase().includes("zorblax"),
    JSON.stringify(r)
  );
  run(["reset", "-q", "--hard", clean]);

  const ip = commit(
    { "packages/components/src/d.ts": "const host = '198.51.100.7';\n" },
    "Add d"
  );
  r = check(ip);
  expect(
    "a denied address in components is refused",
    r.violations.some((v) => v.includes("rule #2")),
    JSON.stringify(r)
  );
  run(["reset", "-q", "--hard", clean]);

  const outside = commit(
    { "apps/hub/new.ts": "export {};\n" },
    "Touch the hub app"
  );
  r = check(outside);
  expect(
    "a path outside the allow-list is refused",
    r.violations.some((v) => v.includes("outside the allow-list")),
    JSON.stringify(r)
  );
  run(["reset", "-q", "--hard", clean]);

  const named = commit(
    { "packages/squiggle-lang/src/quuxmodel.ts": "export {};\n" },
    "Add file"
  );
  r = check(named);
  expect(
    "a changed path matching a deny rule is refused",
    r.violations.some((v) => v.includes("changed path matches")),
    JSON.stringify(r)
  );
  run(["reset", "-q", "--hard", clean]);

  const msg = commit(
    { "packages/squiggle-lang/src/e.ts": "export {};\n" },
    "Port the quuxmodel idea"
  );
  r = check(msg);
  expect(
    "a commit message matching a deny rule is refused",
    r.violations.some((v) => v.includes("commit message line 1")),
    JSON.stringify(r)
  );
  run(["reset", "-q", "--hard", clean]);

  const email = commit(
    { "packages/squiggle-lang/src/f.ts": "export {};\n" },
    "Add f",
    "person@example.com"
  );
  r = check(email);
  expect(
    "a non-noreply author email is refused",
    r.violations.some((v) => v.includes("noreply")),
    JSON.stringify(r)
  );
  run(["reset", "-q", "--hard", clean]);

  // Upstream moves on (touching anything), and the fork merges it: passes.
  run(["checkout", "-q", "upstream/main"]);
  run(["checkout", "-q", "-b", "up2"]);
  const up2 = commit(
    { "apps/website/x.ts": "zorblax from upstream\n" },
    "Upstream change",
    "upstream-dev@example.com"
  );
  run(["update-ref", "refs/remotes/upstream/main", up2]);
  run(["checkout", "-q", "work"]);
  run(
    ["merge", "-q", "--no-ff", "-m", "Merge upstream main", "upstream/main"],
    as(NOREPLY)
  );
  r = check("HEAD");
  expect(
    "merging upstream main (any paths, any content) passes",
    r.violations.length === 0 && r.checked === 1,
    JSON.stringify(r)
  );
} finally {
  process.chdir(tmpdir());
  rmSync(repo, { recursive: true, force: true });
}

console.log(
  failures ? `\n${failures} test(s) failed` : "\nall leak-guard tests passed"
);
process.exit(failures ? 1 : 0);
