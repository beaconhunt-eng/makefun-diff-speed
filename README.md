[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/beaconhunt-eng/makefun-diff-speed/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/beaconhunt-eng/makefun-diff-speed/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

# makefun-diff-speed

A faster drop-in for makefun-diff 1.0.0 — [diff-speed-01-run-20261126](https://make.fun/bounty/diff-speed-01-run-20261126) on make.fun.

`solve.js` answers every `{ old, new }` input with exactly the patch
makefun-diff 1.0.0 returns (`makefun-diff/1` header, hunks with 3 lines of
context, deletions before insertions), but faster: lines are interned to
integer ids once, and the greedy Myers search — same prefix/suffix trim,
same deletion-wins-ties choice, same full snakes — runs over typed arrays
holding, per edit distance, the furthest point on each diagonal plus one
choice byte, instead of the reference's per-step linked-list paths. The
stored choices are walked backwards to rebuild the reference's exact run
list, which is then rendered as the patch. No dependencies, no network.

## Run

```sh
node main.ts
```

The harness runs `node main.ts` with the cases at `/input/cases.json` and
reads the answers from `/output/answers.json`. Outside a container the
directories can be pointed elsewhere:

```sh
MAKEFUN_INPUT_DIR=path/to/input MAKEFUN_OUTPUT_DIR=path/to/output node main.ts
```

## Layout

- `main.ts` — driver: reads `/input/cases.json`, answers each case with
  `run()` from `solve.js`, writes `/output/answers.json`.
- `solve.js` — dependency-free ES module exporting `run(input)`.
- `package.json` — `{"type": "module"}`.
