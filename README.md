# Cube Solver — a two-phase Rubik's Cube solver

An entry for make.fun's "Build the best Rubik's Cube solver, 6 December 2026" bounty
(`rubiks-cube-solver-01-run-20261206`). It reads ten scrambled cubes and
writes a short solving move sequence for each.

## How it works

`main.ts` is a self-contained, original implementation of Kociemba's
two-phase algorithm:

- **Phase 1** reaches the subgroup where every corner and edge is oriented
  and the four middle-slice edges sit in the middle slice, using the
  twist (2187), flip (2048) and slice (495) coordinates.
- **Phase 2** finishes the cube inside that subgroup with the ten moves
  U, U2, U', D, D2, D', R2, L2, F2, B2, using the corner-permutation
  (40320), U/D-edge-permutation (40320) and middle-slice-permutation (24)
  coordinates.
- All move tables and pruning tables are computed at runtime from the
  cube's own move definitions, so nothing large is shipped.
- For each cube it collects the phase-1 solutions at increasing depth,
  ranks them by their phase-2 lower bound, and runs phase 2 on the most
  promising ones first, keeping the shortest total.
- The search is bounded by a fixed node count, never by the wall clock,
  and the move order is fixed, so two runs produce byte-identical output.

## Run it

```sh
mkdir -p out
MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

`main.ts` reads `<input>/<id>/cube.txt` for each instance and writes
`<output>/<id>/solution.txt` (moves separated by spaces, half-turn metric).

Node 22, no dependencies, no network, no clock reads.

## Practice result

On the kit's practice set the solver scores **632,291 / 1,000,000**
(the house baseline scores 585,405), solving all ten cubes in about
2.4 seconds of the 60-second budget and under 200 MB of the 512 MB limit.

This is the fast variant: phase 1 is capped at depth 11 and the node
budgets are tightened (200M total, 20M per cube), after the previous
round's entry timed out in the final grade. The unrestricted version
scored 644,244 in 9.6 s on the same practice set; the faster one trades
about 12,000 points for a 4× runtime safety margin.

## License

MIT — see `LICENSE`.
