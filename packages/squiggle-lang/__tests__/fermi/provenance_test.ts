// Provenance decorator and plain-Squiggle export (fermi fork additions), on made-up models.
import { defaultEnvironment, run, toPlainSquiggle } from "../../src/index.js";
import { SqProject } from "../../src/public/SqProject/index.js";
import { EmbeddedWithSerializationRunner } from "../../src/runners/EmbeddedWithSerializationRunner.js";

const env = { ...defaultEnvironment, sampleCount: 1000, seed: "prov-test" };

async function bindings(code: string) {
  const out = await run(code, { environment: env });
  if (!out.result.ok) throw new Error(out.result.value.toString());
  return out.result.value.bindings;
}

async function runError(code: string) {
  const out = await run(code, { environment: env });
  return out.result.ok ? undefined : out.result.value.toString();
}

const model = `
@name("Widget demand")
@provenance("base_rate", {ref: "made-up reference class", read: "2 to 5", on: "2026-01-02", n: 40})
demand = 2 to 5

@provenance("assumption")
price = 3

parts = {
  a: 10 -> Tag.provenance("sourced", {cite: "made-up table 1", read: "10"}),
  b: Tag.provenance(20, "assumption", {owner: "me"}),
}

total = demand * price + parts.a + parts.b
`;

describe("@provenance", () => {
  test("stores kind and fields, readable via tags and Tag.getProvenance", async () => {
    const b = await bindings(
      model +
        `\nread = Tag.getProvenance(demand)\nnone = Tag.getProvenance(total)`
    );
    const p = b.get("demand")?.tags.provenance();
    expect(p?.tag).toBe("Dict");
    const read = b.get("read");
    expect(read?.toString()).toContain('kind: "base_rate"');
    expect(read?.toString()).toContain("n: 40");
    expect(b.get("none")?.toString()).toBe("{}");
    expect(b.get("demand")?.tags.name()).toBe("Widget demand");
  });

  test("works without fields, and in function form inside dicts", async () => {
    const b = await bindings(model);
    expect(b.get("price")?.tags.provenance()?.toString()).toContain(
      'kind: "assumption"'
    );
    const parts = b.get("parts");
    if (parts?.tag !== "Dict") throw new Error("not a dict");
    expect(parts.value.get("a")?.tags.provenance()?.toString()).toContain(
      "sourced"
    );
    expect(parts.value.get("b")?.tags.provenance()?.toString()).toContain(
      'owner: "me"'
    );
  });

  test("rejects an unknown kind", async () => {
    const err = await runError(`@provenance("guess")\nx = 1`);
    expect(err).toContain("Provenance kind must be one of");
  });

  test("does not change values (test 3)", async () => {
    const plain = toPlainSquiggle(model);
    if (!plain.ok) throw new Error(plain.value);
    const a = await bindings(model);
    const b = await bindings(plain.value);
    for (const name of ["demand", "price", "total"]) {
      const x = a.get(name);
      const y = b.get(name);
      if (x?.tag === "Dist" && y?.tag === "Dist") {
        // Same seed and the same statements, so the same draws: compare summaries exactly.
        for (const q of [0.05, 0.5, 0.95]) {
          expect(x.value.inv(env, q)).toEqual(y.value.inv(env, q));
        }
        expect(x.value.mean(env)).toEqual(y.value.mean(env));
      } else {
        expect(x?.tag).toBe("Number");
        expect(y?.tag).toBe("Number");
        if (x?.tag === "Number" && y?.tag === "Number")
          expect(x.value).toEqual(y.value);
      }
    }
  });

  test("survives the worker serialization path", async () => {
    const project = new SqProject({
      runner: new EmbeddedWithSerializationRunner(),
      environment: env,
    });
    project.setSimpleHead("main", model);
    const out = await project.waitForOutput("main");
    if (!out.result.ok) throw new Error(out.result.value.toString());
    const p = out.result.value.bindings.get("demand")?.tags.provenance();
    expect(p?.toString()).toContain("made-up reference class");
  });
});

describe("toPlainSquiggle (test 5)", () => {
  test("removes fork decorators and Tag calls, keeps everything else", () => {
    const plain = toPlainSquiggle(model);
    if (!plain.ok) throw new Error(plain.value);
    expect(plain.value).not.toContain("provenance");
    expect(plain.value).toContain('@name("Widget demand")');
    expect(plain.value).toContain("demand = 2 to 5");
    expect(plain.value).toContain("a: 10,");
    expect(plain.value).toContain("b: 20,");
  });

  test("keeps parentheses around a piped value", async () => {
    const code = `d = {a: (1 to 2) -> Tag.provenance("assumption"), b: ( (3 * 4) )  -> Tag.provenance("sourced")}\n`;
    const plain = toPlainSquiggle(code);
    if (!plain.ok) throw new Error(plain.value);
    expect(plain.value).toBe("d = {a: (1 to 2), b: ( (3 * 4) )}\n");
    expect(await runError(plain.value)).toBeUndefined();
  });

  test("keeps comments and leaves code without fork tags untouched", () => {
    const code = `// a comment\nx = 1 // trailing\n@doc("d")\ny = x + 1\n`;
    const plain = toPlainSquiggle(code);
    expect(plain.ok && plain.value).toBe(code);
  });

  test("the export of a decorated model runs", async () => {
    const plain = toPlainSquiggle(model);
    if (!plain.ok) throw new Error(plain.value);
    expect(await runError(plain.value)).toBeUndefined();
  });

  test("reports a parse error instead of guessing", () => {
    expect(toPlainSquiggle("x = (").ok).toBe(false);
  });
});
