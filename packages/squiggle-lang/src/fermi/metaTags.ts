// Metadata decorators (fermi fork addition), all built the same way as @provenance:
//
//   @hypothesis(likelihood, fields?)  likelihood: "beta" | "normal"; fields hold the prior, e.g.
//                                     {prior: [3, 7], evidence: 2}
//   @objective(rule, fields?)         rule: "mean" | "p_goal" | "ce"; fields e.g. {goal: 1e6} or {R: 5e5}
//   @forecast(id)                     links a value to a forecast record by id, e.g. "f-2026-014"
//
// Each stores `{kind, fields}` under its own tag key and never changes the value.
// Read back with Tag.getHypothesis, Tag.getObjective, Tag.getForecast.
import { ErrorMessage } from "../errors/messages.js";
import { frAny, frDictWithArbitraryKeys, frString } from "../library/FrType.js";
import { makeFnExample } from "../library/registry/core.js";
import { FnFactory } from "../library/registry/helpers.js";
import { makeDefinition } from "../reducer/lambda/FnDefinition.js";
import { ImmutableMap } from "../utility/immutable.js";
import { Value } from "../value/index.js";
import { vDict, vDictFromArray } from "../value/VDict.js";
import { vString } from "../value/VString.js";

export const HYPOTHESIS_LIKELIHOODS = ["beta", "normal"] as const;
export const OBJECTIVE_RULES = ["mean", "p_goal", "ce"] as const;

type TagKey = "hypothesis" | "objective" | "forecast";

function metaValue(
  name: string,
  allowed: readonly string[] | undefined,
  kind: string,
  fields: ImmutableMap<string, Value>
): Value {
  if (allowed && !allowed.includes(kind)) {
    throw ErrorMessage.argumentError(
      `${name} must be one of ${allowed.join(", ")}; got "${kind}"`
    );
  }
  if (!allowed && kind.trim() === "") {
    throw ErrorMessage.argumentError(`${name} must not be empty`);
  }
  return vDictFromArray([
    ["kind", vString(kind)],
    ["fields", vDict(fields)],
  ]);
}

function metaTag(
  maker: FnFactory,
  key: TagKey,
  getter: string,
  argName: string,
  allowed: readonly string[] | undefined,
  description: string,
  example: string
) {
  return [
    maker.make({
      name: key,
      description,
      displaySection: "Tags",
      examples: [makeFnExample(example, { useForTests: true })],
      definitions: [
        makeDefinition(
          [
            frAny({ genericName: "A" }),
            frString,
            frDictWithArbitraryKeys(frAny()),
          ],
          frAny({ genericName: "A" }),
          ([value, kind, fields]) =>
            value.mergeTags({
              [key]: metaValue(argName, allowed, kind, fields),
            }),
          { isDecorator: true }
        ),
        makeDefinition(
          [frAny({ genericName: "A" }), frString],
          frAny({ genericName: "A" }),
          ([value, kind]) =>
            value.mergeTags({
              [key]: metaValue(argName, allowed, kind, ImmutableMap()),
            }),
          { isDecorator: true }
        ),
      ],
    }),
    maker.make({
      name: getter,
      description: `Returns the value's ${key} tag as \`{kind, fields}\`, or an empty dict.`,
      displaySection: "Tags",
      definitions: [
        makeDefinition([frAny()], frAny(), ([value]) => {
          return value.tags?.value[key] ?? vDict(ImmutableMap());
        }),
      ],
    }),
  ];
}

export function metaTagsLibrary(maker: FnFactory) {
  return [
    ...metaTag(
      maker,
      "hypothesis",
      "getHypothesis",
      "Hypothesis likelihood",
      HYPOTHESIS_LIKELIHOODS,
      `Marks a value as a hypothesis whose prior is updated by evidence: \`likelihood\` is "beta" (yes/no outcomes) or "normal" (a continuous metric); \`fields\` hold the prior and bookkeeping such as the evidence count.`,
      `@hypothesis("beta", {prior: [3, 7], evidence: 1})
h = beta(3 + 4, 7 + 6)`
    ),
    ...metaTag(
      maker,
      "objective",
      "getObjective",
      "Objective rule",
      OBJECTIVE_RULES,
      `Says how options are ranked on a value: "mean" (expected value), "p_goal" (chance of reaching \`fields.goal\`) or "ce" (certainty equivalent with risk tolerance \`fields.R\`).`,
      `@objective("p_goal", {goal: 100})
v = 50 to 200`
    ),
    ...metaTag(
      maker,
      "forecast",
      "getForecast",
      "Forecast id",
      undefined,
      `Links a value to a forecast record by its id.`,
      `@forecast("f-0001")
x = 2 to 5`
    ),
  ];
}
