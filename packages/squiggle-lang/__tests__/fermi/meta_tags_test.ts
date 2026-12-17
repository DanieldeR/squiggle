// @hypothesis, @objective, @forecast and the seedPerStatement flag (fermi fork additions),
// on made-up models.
import {
  defaultEnvironment,
  run,
  SqSampleSetDistribution,
  toPlainSquiggle,
} from "../../src/index.js";
import { SqProject } from "../../src/public/SqProject/index.js";
import { EmbeddedWithSerializationRunner } from "../../src/runners/EmbeddedWithSerializationRunner.js";

const env = { ...defaultEnvironment, sampleCount: 500, seed: "meta-test" };

async function bindings(code: string, extra: object = {}) {
  const out = await run(code, { environment: { ...env, ...extra } });
  if (!out.result.ok) throw new Error(out.result.value.toString());
  return out.result.value.bindings;
}

const model = `
@hypothesis("beta", {prior: [3, 7], evidence: 2})
h_lift = beta(3 + 12, 7 + 28)

@objective("ce", {R: 500})
@forecast("f-0001")
value = h_lift * 1000
`;

function samples(b: Awaited<ReturnType<typeof bindings>>, name: string) {
  const v = b.get(name);
  if (v?.tag !== "Dist" || !(v.value instanceof SqSampleSetDistribution))
    throw new Error(`${name} is not a sample set`);
  return [...v.value.getSamples()];
}

describe("metadata decorators", () => {
  test("store kind and fields; readers return them", async () => {
    const b = await bindings(
      model +
        `\nh = Tag.getHypothesis(h_lift)\no = Tag.getObjective(value)\nf = Tag.getForecast(value)\nnone = Tag.getObjective(h_lift)`
    );
    expect(b.get("h")?.toString()).toContain('kind: "beta"');
    expect(b.get("h")?.toString()).toContain("prior: [3, 7]");
    expect(b.get("o")?.toString()).toContain('kind: "ce"');
    expect(b.get("f")?.toString()).toContain('kind: "f-0001"');
    expect(b.get("none")?.toString()).toBe("{}");
    expect(b.get("h_lift")?.tags.hypothesis()?.toString()).toContain("beta");
    expect(b.get("value")?.tags.objective()?.toString()).toContain("R: 500");
    expect(b.get("value")?.tags.forecast()?.toString()).toContain("f-0001");
  });

  test("reject unknown likelihoods and rules", async () => {
    for (const code of [
      `@hypothesis("poisson")\nx = 1`,
      `@objective("median")\nx = 1`,
      `@forecast("")\nx = 1`,
    ]) {
      const out = await run(code, { environment: env });
      expect(out.result.ok).toBe(false);
    }
  });

  test("don't change values, and the plain export drops them", async () => {
    const plain = toPlainSquiggle(model);
    if (!plain.ok) throw new Error(plain.value);
    expect(plain.value).not.toMatch(/hypothesis|objective|forecast/);
    const a = await bindings(model);
    const b = await bindings(plain.value);
    expect(samples(a, "value")).toEqual(samples(b, "value"));
  });

  test("survive the worker serialization path", async () => {
    const project = new SqProject({
      runner: new EmbeddedWithSerializationRunner(),
      environment: env,
    });
    project.setSimpleHead("main", model);
    const out = await project.waitForOutput("main");
    if (!out.result.ok) throw new Error(out.result.value.toString());
    const v = out.result.value.bindings.get("value");
    expect(v?.tags.objective()?.toString()).toContain("ce");
    expect(v?.tags.forecast()?.toString()).toContain("f-0001");
  });
});

describe("seedPerStatement", () => {
  const withExtra = "a = normal(0, 1)\nx = normal(0, 1)\n";
  const without = "x = normal(0, 1)\n";

  test("off (default): a statement's draws depend on what ran before it", async () => {
    const a = samples(await bindings(withExtra), "x");
    const b = samples(await bindings(without), "x");
    expect(a).not.toEqual(b);
  });

  test("on: a statement's draws depend only on the seed and its name", async () => {
    const a = samples(
      await bindings(withExtra, { seedPerStatement: true }),
      "x"
    );
    const b = samples(await bindings(without, { seedPerStatement: true }), "x");
    expect(a).toEqual(b);
  });

  test("on: different names get different draws; the seed still matters", async () => {
    const b = await bindings("x = normal(0, 1)\ny = normal(0, 1)\n", {
      seedPerStatement: true,
    });
    expect(samples(b, "x")).not.toEqual(samples(b, "y"));
    const c = await bindings(without, {
      seedPerStatement: true,
      seed: "other",
    });
    expect(samples(c, "x")).not.toEqual(samples(b, "x"));
  });

  test("on: works with sampleRoots", async () => {
    const a = samples(
      await bindings("a = Sym.normal(0, 1)\nx = Sym.normal(0, 1)\n", {
        seedPerStatement: true,
        sampleRoots: true,
      }),
      "x"
    );
    const b = samples(
      await bindings("x = Sym.normal(0, 1)\n", {
        seedPerStatement: true,
        sampleRoots: true,
      }),
      "x"
    );
    expect(a).toEqual(b);
  });
});
