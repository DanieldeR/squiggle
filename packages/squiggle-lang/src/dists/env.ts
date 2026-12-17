import * as magicNumbers from "../magicNumbers.js";

export type Env = {
  sampleCount: number; // int
  xyPointLength: number; // int
  seed: string; // for RNG
  profile?: boolean;
  // fermi fork: opt-in flags (see src/fermi/flags.ts). Off unless set.
  sampleRoots?: boolean;
  seedPerStatement?: boolean;
};

export const defaultEnv: Env = {
  sampleCount: magicNumbers.Environment.defaultSampleCount,
  xyPointLength: magicNumbers.Environment.defaultXYPointLength,
  seed: magicNumbers.Environment.defaultSeed,
  profile: false,
};
