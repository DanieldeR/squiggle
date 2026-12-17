// sampleRoots (fermi fork addition): opt-in environment flag that binds top-level
// distributions as sample sets, so downstream nodes use exactly those samples.
// Note: normal(), `a to b` etc. already return sample sets by default; the flag affects
// symbolic distributions (Sym.*) and point sets.
import {
  defaultEnvironment,
  run,
  SqSampleSetDistribution,
} from "../../src/index.js";
import { SqProject } from "../../src/public/SqProject/index.js";
import { EmbeddedWithSerializationRunner } from "../../src/runners/EmbeddedWithSerializationRunner.js";

const env = { ...defaultEnvironment, sampleCount: 1000, seed: "flags-test" };

async function bindings(code: string, sampleRoots: boolean) {
  const out = await run(code, { environment: { ...env, sampleRoots } });
  if (!out.result.ok) throw new Error(out.result.value.toString());
  return out.result.value.bindings;
}

function samplesOf(
  b: Awaited<ReturnType<typeof bindings>>,
  name: string
): number[] {
  const v = b.get(name);
  if (v?.tag !== "Dist" || !(v.value instanceof SqSampleSetDistribution)) {
    throw new Error(`${name} is not a sample set`);
  }
  return [...v.value.getSamples()];
}

const isSampleSet = (b: Awaited<ReturnType<typeof bindings>>, name: string) => {
  const v = b.get(name);
  return v?.tag === "Dist" && v.value instanceof SqSampleSetDistribution;
};

describe("sampleRoots", () => {
  test("off by default: a top-level symbolic distribution stays symbolic", async () => {
    const b = await bindings("x = Sym.normal(5, 2)", false);
    expect(b.get("x")?.tag).toBe("Dist");
    expect(isSampleSet(b, "x")).toBe(false);
  });

  test("on: top-level symbolic distributions become sample sets of the run's size", async () => {
    const b = await bindings(
      ["x = Sym.normal(5, 2)", "y = Sym.lognormal(1, 0.3)", "n = 4"].join("\n"),
      true
    );
    expect(samplesOf(b, "x")).toHaveLength(1000);
    expect(samplesOf(b, "y")).toHaveLength(1000);
    expect(b.get("n")?.toString()).toBe("4"); // numbers are untouched
  });

  test("on: tags such as @name are kept", async () => {
    const b = await bindings(
      ['@name("Demand")', "x = Sym.normal(5, 2)"].join("\n"),
      true
    );
    expect(b.get("x")?.tags.name()).toBe("Demand");
  });

  test("on: downstream nodes use exactly the input's samples", async () => {
    const b = await bindings(
      ["x = Sym.normal(5, 2)", "y = x * 2", "z = x - x"].join("\n"),
      true
    );
    const xs = samplesOf(b, "x");
    expect(samplesOf(b, "y")).toEqual(xs.map((v) => v * 2));
    expect(samplesOf(b, "z").every((v) => v === 0)).toBe(true);
  });

  test("on: the mean stays within Monte Carlo error of the flag-off mean", async () => {
    const code = [
      "a = Sym.normal(10, 3)",
      "b = Sym.lognormal(1, 0.5)",
      "c = a * b + Sym.beta(2, 5)",
    ].join("\n");
    const off = (await bindings(code, false)).get("c");
    if (off?.tag !== "Dist") throw new Error("not a dist");
    const xs = samplesOf(await bindings(code, true), "c");
    const mean = xs.reduce((s, v) => s + v, 0) / xs.length;
    const sd = Math.sqrt(
      xs.reduce((s, v) => s + (v - mean) ** 2, 0) / (xs.length - 1)
    );
    expect(Math.abs(mean - off.value.mean(env))).toBeLessThan(
      (4 * sd) / Math.sqrt(xs.length)
    );
  });

  test("on or off: models built from sample sets are unchanged", async () => {
    const code = ["x = normal(5, 2)", "y = x * 3 + (1 to 4)"].join("\n");
    const a = await bindings(code, false);
    const b = await bindings(code, true);
    expect(samplesOf(b, "y")).toEqual(samplesOf(a, "y"));
  });

  test("on: survives the worker serialization path", async () => {
    const project = new SqProject({
      runner: new EmbeddedWithSerializationRunner(),
      environment: { ...env, sampleRoots: true },
    });
    project.setSimpleHead(
      "main",
      ["x = Sym.normal(0, 1)", "y = x + 1"].join("\n")
    );
    const out = await project.waitForOutput("main");
    if (!out.result.ok) throw new Error(out.result.value.toString());
    const y = out.result.value.bindings.get("y");
    expect(
      y?.tag === "Dist" && y.value instanceof SqSampleSetDistribution
    ).toBe(true);
  });
});
