// Opt-in environment flags (fermi fork addition; see FERMI-CHANGES.md).
//
// sampleRoots: a top-level binding whose value is a distribution that is not a sample set
// (a symbolic or point-set distribution, e.g. `x = normal(5, 2)`) is turned into a sample
// set when it is bound, using the run's sample count and random stream. Every node built
// from it then works on those same samples, so the samples an application reads for a node
// (getSamples()) are the ones every downstream node used. Off by default: with the flag off,
// results are identical to upstream.

import { Env } from "../dists/env.js";
import { SampleSetDist } from "../dists/SampleSetDist/index.js";
import { getAleaRng, PRNG } from "../rng/index.js";
import { Value } from "../value/index.js";
import { vDist } from "../value/VDist.js";

export function sampleRoot(value: Value, env: Env, rng: PRNG): Value {
  if (!env.sampleRoots || value.type !== "Dist") {
    return value;
  }
  if (value.value instanceof SampleSetDist) {
    return value;
  }
  const sampled = SampleSetDist.fromDist(value.value, env, rng);
  if (!sampled.ok) {
    return value;
  }
  const converted = vDist(sampled.value);
  return value.tags ? converted.copyWithTags(value.tags) : converted;
}

/**
 * seedPerStatement: the random stream for one top-level binding, seeded by the run seed and the
 * binding's name, so a binding's draws are the same whichever statements run before it (for
 * example when one decision option adds or skips a statement).
 */
export function statementRng(runSeed: string, name: string): PRNG {
  return getAleaRng(`${runSeed}:${name}`);
}
