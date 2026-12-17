// Plain-Squiggle export (fermi fork addition): removes the fork's own decorators and
// `Tag.<name>(...)` calls from source code, so a model runs on upstream Squiggle
// (which rejects unknown decorators). Comments and all other text are kept as written.
import { parse } from "../ast/parse.js";
import { ASTNode } from "../ast/types.js";
import { Err, Ok, result } from "../utility/result.js";

/** Decorators and Tag functions that only exist in this fork. */
export const FORK_TAG_NAMES = [
  "provenance",
  "hypothesis",
  "objective",
  "forecast",
] as const;

const isForkName = (s: string) =>
  (FORK_TAG_NAMES as readonly string[]).includes(s);

type Range = { start: number; end: number };

function isForkTagFn(node: ASTNode): boolean {
  // `Tag.provenance` parses as one identifier (module-qualified name) ...
  if (node.kind === "Identifier")
    return node.value.startsWith("Tag.") && isForkName(node.value.slice(4));
  // ... but accept a dot lookup too.
  return (
    node.kind === "DotLookup" &&
    isForkName(node.key) &&
    node.arg.kind === "Identifier" &&
    node.arg.value === "Tag"
  );
}

/**
 * End offset of a pipe's left argument including any parentheses around it:
 * in `(1 to 2) -> f`, the left argument's own location stops before `)`.
 */
export function leftArgEnd(
  code: string,
  pipeStart: number,
  leftStart: number,
  leftEnd: number
): number {
  const opening = code.slice(pipeStart, leftStart).replace(/\s/g, "");
  let open = /^\(+$/.test(opening) ? opening.length : 0;
  let end = leftEnd;
  while (open > 0) {
    let i = end;
    while (i < code.length && /\s/.test(code[i])) i++;
    if (code[i] !== ")") break;
    end = i + 1;
    open--;
  }
  return end;
}

function walk(node: unknown, visit: (n: ASTNode) => void) {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const child of node) walk(child, visit);
    return;
  }
  const n = node as Record<string, unknown>;
  if (typeof n["kind"] === "string" && n["location"]) visit(n as ASTNode);
  for (const [key, child] of Object.entries(n)) {
    if (key === "location" || key === "comments") continue;
    walk(child, visit);
  }
}

/** Code with every fork decorator and `-> Tag.<fork name>(...)` call removed. */
export function toPlainSquiggle(code: string): result<string, string> {
  const ast = parse(code, "plain-export");
  if (!ast.ok) return Err(ast.value.map((e) => e.toString()).join("\n"));

  const cuts: Range[] = [];
  walk(ast.value, (node) => {
    if (node.kind === "Decorator" && isForkName(node.name.value)) {
      // Remove the decorator and the whitespace after it, up to the next token.
      let end = node.location.end.offset;
      while (end < code.length && /\s/.test(code[end])) end++;
      cuts.push({ start: node.location.start.offset, end });
    } else if (node.kind === "Pipe" && isForkTagFn(node.fn)) {
      // `x -> Tag.provenance(...)` becomes `x`; `(a to b) -> Tag.provenance(...)` becomes `(a to b)`
      cuts.push({
        start: leftArgEnd(
          code,
          node.location.start.offset,
          node.leftArg.location.start.offset,
          node.leftArg.location.end.offset
        ),
        end: node.location.end.offset,
      });
    } else if (
      node.kind === "Call" &&
      isForkTagFn(node.fn) &&
      node.args.length > 0
    ) {
      // `Tag.provenance(x, ...)` becomes `x`
      const first = node.args[0];
      cuts.push({
        start: node.location.start.offset,
        end: first.location.start.offset,
      });
      cuts.push({
        start: first.location.end.offset,
        end: node.location.end.offset,
      });
    }
  });

  // Merge overlapping cuts, then apply from the end.
  cuts.sort((a, b) => a.start - b.start);
  const merged: Range[] = [];
  for (const c of cuts) {
    const last = merged.at(-1);
    if (last && c.start <= last.end) last.end = Math.max(last.end, c.end);
    else merged.push({ ...c });
  }
  let out = code;
  for (const c of merged.reverse())
    out = out.slice(0, c.start) + out.slice(c.end);
  return Ok(out);
}
