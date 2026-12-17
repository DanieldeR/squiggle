// Provenance decorator (fermi fork addition): records where a value comes from.
//
//   @provenance("sourced", {cite: "Annual report 2025", read: "4.2", on: "2026-01-31"})
//   x = 4.2
//
//   d = {a: 3 -> Tag.provenance("assumption", {owner: "me"})}
//
// `kind` must be one of PROVENANCE_KINDS; `fields` is any dict and is stored as given.
// The tag never changes the value it decorates. Read it back with Tag.getProvenance.
import { ErrorMessage } from "../errors/messages.js";
import { frAny, frDictWithArbitraryKeys, frString } from "../library/FrType.js";
import { makeFnExample } from "../library/registry/core.js";
import { FnFactory } from "../library/registry/helpers.js";
import { makeDefinition } from "../reducer/lambda/FnDefinition.js";
import { Value } from "../value/index.js";
import { vDict, vDictFromArray } from "../value/VDict.js";
import { vString } from "../value/VString.js";
import { ImmutableMap } from "../utility/immutable.js";

export const PROVENANCE_KINDS = [
  "base_rate",
  "sourced",
  "assumption",
  "evidence",
] as const;
export type ProvenanceKind = (typeof PROVENANCE_KINDS)[number];

function makeProvenance(
  kind: string,
  fields: ImmutableMap<string, Value>
): Value {
  if (!(PROVENANCE_KINDS as readonly string[]).includes(kind)) {
    throw ErrorMessage.argumentError(
      `Provenance kind must be one of ${PROVENANCE_KINDS.join(", ")}; got "${kind}"`
    );
  }
  return vDictFromArray([
    ["kind", vString(kind)],
    ["fields", vDict(fields)],
  ]);
}

export function provenanceLibrary(maker: FnFactory) {
  return [
    maker.make({
      name: "provenance",
      description: `Records where a value comes from: \`kind\` is one of ${PROVENANCE_KINDS.map((k) => `"${k}"`).join(", ")}, and \`fields\` is a dict of free-form details (for example a citation, the value as read and the date it was read). The value itself is unchanged.`,
      displaySection: "Tags",
      examples: [
        makeFnExample(
          `@provenance("assumption", {owner: "me", note: "rough guess"})
x = 3 to 5`,
          { useForTests: true }
        ),
      ],
      definitions: [
        makeDefinition(
          [
            frAny({ genericName: "A" }),
            frString,
            frDictWithArbitraryKeys(frAny()),
          ],
          frAny({ genericName: "A" }),
          ([value, kind, fields]) =>
            value.mergeTags({ provenance: makeProvenance(kind, fields) }),
          { isDecorator: true }
        ),
        makeDefinition(
          [frAny({ genericName: "A" }), frString],
          frAny({ genericName: "A" }),
          ([value, kind]) =>
            value.mergeTags({
              provenance: makeProvenance(kind, ImmutableMap()),
            }),
          { isDecorator: true }
        ),
      ],
    }),
    maker.make({
      name: "getProvenance",
      description: `Returns the value's provenance as \`{kind, fields}\`, or an empty dict when it has none.`,
      displaySection: "Tags",
      definitions: [
        makeDefinition([frAny()], frAny(), ([value]) => {
          return value.tags?.provenance() ?? vDict(ImmutableMap());
        }),
      ],
    }),
  ];
}
