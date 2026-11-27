// makefun-diff 1.0.0, the house entry, make.fun's own reference program: the harness runs `node /bot/main.ts` (node22). It reads every case from /input/cases.json (a JSON
// array of {id, input}), answers each one alone with run() from solve.js, and writes /output/answers.json: a JSON
// array of the answers, one per case and in the cases' order. An entry keeps this driver and replaces solve.js with a
// faster module whose run(input) returns the same answer for every input. Outside a container MAKEFUN_INPUT_DIR and MAKEFUN_OUTPUT_DIR stand in for /input and /output.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setFlagsFromString } from 'node:v8';

// V8's incremental marking off, set before solve.js is imported so all of its work runs under it (the rules: the house
// baseline runs with --no-incremental-marking, and an entry may tune V8's flags too).
// The import below MUST stay dynamic: a static import of ./solve.js would be evaluated before this module body runs,
// i.e. before the flag is set, and the solver's hot loop would then run under incremental marking.
setFlagsFromString('--no-incremental-marking');

/** solve.js, imported by its URL (a .js module carries no types) and typed by its contract. */
const mod = (await import(new URL('./solve.js', import.meta.url).href)) as { run?: (input: unknown) => unknown };

// Fail fast if the solver is not wired: a missing/non-function run() would otherwise surface only as a confusing
// TypeError mid-run (or, worse, as a silently short answers.json). The solver must export run({ old, new }) -> string.
if (typeof mod.run !== 'function') {
  throw new TypeError('makefun-diff: solve.js does not export run(input)');
}
const run = mod.run;

const INPUT_DIR = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

const cases = JSON.parse(readFileSync(join(INPUT_DIR, 'cases.json'), 'utf8')) as { id: string; input: unknown }[];
if (!Array.isArray(cases)) {
  throw new TypeError('makefun-diff: cases.json must be a JSON array of {id, input}');
}

// One JSON.stringify per answer, joined once into a single write. Each answer is checked to be a string first:
// the scorer compares answers as JSON values, so a non-string answer would silently serialize as null and fail
// the whole gate (passed=0) instead of failing loudly here. No case is cached or reused for another — every
// answer is a pure function of its own input, so the run is deterministic across repeated executions.
const parts = new Array<string>(cases.length);
for (let i = 0; i < cases.length; i++) {
  const answer = run(cases[i].input);
  if (typeof answer !== 'string') {
    throw new TypeError(`makefun-diff: run() for case ${cases[i].id} did not return a string`);
  }
  parts[i] = JSON.stringify(answer);
}

// The grader mounts /output writable; mkdir is a no-op there. It only matters for local runs, where the output
// directory may not exist yet. Never remove /output itself — only write answers.json inside it.
mkdirSync(OUTPUT_DIR, { recursive: true });
writeFileSync(join(OUTPUT_DIR, 'answers.json'), `[${parts.join(',')}]`);
