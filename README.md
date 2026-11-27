# Diff Two Texts Faster

[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/Efendiiii/diff-speed-01-run-20261126/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/Efendiiii/diff-speed-01-run-20261126/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![make.fun](https://img.shields.io/badge/make.fun-LIVE-brightgreen)](https://make.fun/bounty/diff-speed-01-run-20261126)
[![Node.js](https://img.shields.io/badge/node-22_LIVE-brightgreen)](https://nodejs.org/en/download)
[![Tests](https://img.shields.io/badge/tests-LIVE-brightgreen)](https://make.fun/bounty/diff-speed-01-run-20261126)

A faster drop-in for **makefun-diff 1.0.0** — a line diff that answers
byte-identically on every case, for the
[make.fun competition](https://make.fun/bounty/diff-speed-01-run-20261126)
`diff-speed-01-run-20261126` ($100, top 10 × $10).

## What it does

`run({ old, new })` returns the `makefun-diff/1` patch of the two texts:
a header line, then hunks with up to 3 kept lines of context, deletions
before insertions in each change run, and a `%` line after any line that
ends its file without a newline. Lines are cut after every `\n` (`\r`
is part of a line). The edit script is Myers' greedy search with
make.fun's tie-break — deletion wins when deletion and insertion reach
the same point — after a common prefix and suffix are trimmed.

## How it is faster

- Lines are hashed once to integer ids (one `Map` per case); the hot
  loop compares ints, never strings.
- Myers O(ND) runs on `Int32Array` V-arrays with no allocation per
  search step; the search is stored compactly and backtracked exactly,
  re-applying the forward tie-break at every step.
- Common prefix/suffix trimming and an identical-text fast path.
- No per-line string work in the patch renderer beyond the lines the
  patch itself must print.

## Verification

- Practice set (kit, 4 cases, ~21k–32k lines each): **4/4 byte-identical**
  to the oracle, ~0.11–0.25 s per case (baseline house program:
  ~0.45–0.89 s per case on the same machine).
- 26 hand-built edge cases (empty texts, no final newline, `\r` in the
  middle, long duplicate runs, identical texts, one line, thousands of
  lines, changes only at the end, repeated empty lines): **26/26 match**
  the house baseline.
- 300 randomised tie-heavy cases (small vocabulary, repeated runs,
  swaps, moved blocks, CRLF, bare endings) plus 5 large random cases:
  **all match** the house baseline.

## Run

```sh
node main.ts   # reads /input/cases.json, writes /output/answers.json
```

Node 22, no dependencies, no network. `main.ts` is the house driver;
`solve.js` is the entry.
