// Compatibility test 4: with the fork's opt-in features unused (no signal, default flags),
// the fork's results equal upstream main's at the same seed, for Squiggle's own example
// models in this repository. Per top-level binding: the mean and the 5th, 50th and 95th
// percentiles of distributions, and the value of numbers, must match exactly.
//
// Usage: node fermi/compat/parity.mjs --upstream <upstream squiggle-lang dist/index.js>
//                                     --fork <this fork's squiggle-lang dist/index.js>
// Exit 1 on any difference. Models that fail on BOTH builds (e.g. they need imports) are
// listed as skipped; a model that fails on only one build is a difference.
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const args = process.argv.slice(2);
const opt = (n) => {
  const i = args.indexOf(n);
  if (i < 0) throw new Error(`missing ${n}`);
  return resolve(args[i + 1]);
};
const [upstream, fork] = await Promise.all([
  import(pathToFileURL(opt("--upstream")).href),
  import(pathToFileURL(opt("--fork")).href),
]);

const ROOT = resolve(
  new URL("../..", import.meta.url).pathname.replace(/^\/([a-z]:)/i, "$1")
);
const DIRS = [
  "packages/squiggle-lang/examples",
  "packages/studio/examples",
  "packages/relative-values/examples",
  "internal-packages/ai/examples",
];
const models = DIRS.flatMap((d) => {
  try {
    return readdirSync(join(ROOT, d))
      .filter((f) => f.endsWith(".squiggle"))
      .map((f) => join(d, f));
  } catch {
    return [];
  }
});
const ENV = { sampleCount: 5000, xyPointLength: 1000, seed: "parity" };

function summarize(bindings) {
  const out = {};
  const walk = (v, path, depth) => {
    if (depth > 4) return;
    if (v.tag === "Number") out[path] = { value: v.value };
    else if (v.tag === "Bool") out[path] = { value: v.value ? 1 : 0 };
    else if (v.tag === "Dist") {
      const q = (p) => {
        const r = v.value.inv(ENV, p);
        return r.ok ? r.value : NaN;
      };
      out[path] = {
        mean: v.value.mean(ENV),
        p5: q(0.05),
        p50: q(0.5),
        p95: q(0.95),
      };
    } else if (v.tag === "Dict")
      for (const [k, c] of v.value.entries())
        walk(c, `${path}.${k}`, depth + 1);
    else if (v.tag === "Array")
      v.value
        .getValues()
        .forEach((c, i) => walk(c, `${path}[${i}]`, depth + 1));
  };
  for (const [k, v] of bindings.entries()) walk(v, k, 0);
  return out;
}

async function runOn(lib, code) {
  const o = await lib.run(code, { environment: ENV });
  return o.result.ok
    ? { ok: true, s: summarize(o.result.value.bindings) }
    : { ok: false, error: o.result.value.toString() };
}

const same = (a, b) => (Number.isNaN(a) && Number.isNaN(b)) || a === b;
let failures = 0;
let compared = 0;
for (const m of models) {
  const code = readFileSync(join(ROOT, m), "utf8");
  const [a, b] = await Promise.all([runOn(upstream, code), runOn(fork, code)]);
  if (!a.ok && !b.ok) {
    console.log(
      `SKIP  ${m}: fails on both builds (${a.error.split("\n")[0].slice(0, 80)})`
    );
    continue;
  }
  if (a.ok !== b.ok) {
    failures++;
    console.log(
      `FAIL  ${m}: runs on ${a.ok ? "upstream only" : "the fork only"}`
    );
    continue;
  }
  const diffs = [];
  for (const path of new Set([...Object.keys(a.s), ...Object.keys(b.s)])) {
    if (!a.s[path] || !b.s[path]) {
      diffs.push(`${path} present on one build only`);
      continue;
    }
    for (const stat of Object.keys(a.s[path])) {
      compared++;
      if (!same(a.s[path][stat], b.s[path][stat]))
        diffs.push(`${path} ${stat}: ${a.s[path][stat]} vs ${b.s[path][stat]}`);
    }
  }
  if (diffs.length) failures++;
  console.log(
    `${diffs.length ? "FAIL" : "PASS"}  ${m}: ${Object.keys(a.s).length} bindings${diffs.length ? `; ${diffs.slice(0, 5).join("; ")}` : ""}`
  );
}
console.log(
  `\n${models.length} models, ${compared} statistics compared, ${failures} failing.`
);
process.exit(failures ? 1 : 0);
