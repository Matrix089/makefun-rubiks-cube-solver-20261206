// Rubik's Cube solver entry for make.fun's rubiks-cube-solver-01-run-20261206.
// An original Kociemba two-phase solver, written from scratch for this entry:
//   phase 1 reaches the subgroup where every edge and corner is oriented and the
//   four middle-slice edges sit in the middle slice; phase 2 finishes inside it.
//   Pruning tables are computed at runtime (deterministically), the search is
//   bounded by a fixed node count (never by the wall clock), and the move order
//   is fixed, so two runs produce byte-identical output.
// Node 22, erasable TypeScript (plain JavaScript in a .ts file), Node built-ins
// only, no network, no clock reads, no chmod, no writes outside /output/<id>/.
//
// Speed note (2026-12-07): the previous round's entry timed out in the final
// grade (60 s wall) because the deepest phase-1 depth (12) burns most of the
// nodes while almost never shortening the solution. This version caps phase 1
// at depth 11 and tightens the node budgets, trading a few moves of solution
// length for a large runtime safety margin on harder final sets.
//
// Coordinates (Kociemba's):
//   twist 0..2186  corner orientations (7 corners base-3, the 8th implied)
//   flip  0..2047  edge orientations (11 edges base-2, the 12th implied)
//   slice 0..494   positions of the 4 middle-slice edges among the 12 edges
//   cperm 0..40319 corner permutation, eperm 0..40319 U/D-edge permutation,
//   mperm 0..23    middle-slice edge permutation (phase 2 only)
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const FACES = ['U', 'R', 'F', 'D', 'L', 'B'];
// Corners: 0 URF, 1 UFL, 2 ULB, 3 UBR, 4 DFR, 5 DLF, 6 DBL, 7 DRB.
// Edges:   0 UR, 1 UF, 2 UL, 3 UB, 4 DR, 5 DF, 6 DL, 7 DB, 8 FR, 9 FL, 10 BL, 11 BR.
// A quarter turn of face f sends the cubie at old position CP[f][i] to new
// position i, adding CO[f][i] to its corner twist (mod 3); edges likewise
// with EP[f][i] and EO[f][i] (mod 2). These six turns are the definition of
// the puzzle; every other move is a repetition of one of them.
const CP = [
  [3, 0, 1, 2, 4, 5, 6, 7], // U
  [4, 1, 2, 0, 7, 5, 6, 3], // R
  [1, 5, 2, 3, 0, 4, 6, 7], // F
  [0, 1, 2, 3, 5, 6, 7, 4], // D
  [0, 2, 6, 3, 4, 1, 5, 7], // L
  [0, 1, 3, 7, 4, 5, 2, 6], // B
];
const CO = [
  [0, 0, 0, 0, 0, 0, 0, 0], // U
  [2, 0, 0, 1, 1, 0, 0, 2], // R
  [1, 2, 0, 0, 2, 1, 0, 0], // F
  [0, 0, 0, 0, 0, 0, 0, 0], // D
  [0, 1, 2, 0, 0, 2, 1, 0], // L
  [0, 0, 1, 2, 0, 0, 2, 1], // B
];
const EP = [
  [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], // U
  [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], // R
  [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], // F
  [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], // D
  [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], // L
  [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], // B
];
const EO = [
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], // U
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], // R
  [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0], // F
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], // D
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], // L
  [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1], // B
];

// The 18 moves: move m is face (m / 3 | 0), power (m % 3) + 1 quarter turns.
const MOVE_NAME = ['U', "U2", "U'", 'R', 'R2', "R'", 'F', 'F2', "F'", 'D', 'D2', "D'", 'L', 'L2', "L'", 'B', 'B2', "B'"];
// Phase 2 moves (only these stay inside the subgroup): U U2 U' D D2 D' R2 L2 F2 B2.
const P2_MOVE = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16];
const P2_FACE = [0, 0, 0, 3, 3, 3, 1, 4, 2, 5];

const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
const Cnk = (() => {
  const t = [];
  for (let n = 0; n <= 12; n++) {
    t[n] = [];
    for (let k = 0; k <= 4; k++) {
      if (k === 0) t[n][k] = 1;
      else if (n < k) t[n][k] = 0;
      else if (n === k) t[n][k] = 1;
      else t[n][k] = t[n - 1][k - 1] + t[n - 1][k];
    }
  }
  return t;
})();

// ---- facelets ----
// Facelet indices of the 54-letter string: face f occupies 9f..9f+8.
const CORNER_FACELET = [
  [8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11],
  [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51],
];
const EDGE_FACELET = [
  [5, 10], [7, 19], [3, 37], [1, 46],
  [32, 16], [28, 25], [30, 43], [34, 52],
  [23, 12], [21, 41], [50, 39], [48, 14],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];
const CORNER_BY_COLORS = new Map(CORNER_COLOR.map((c, i) => [[...c].sort().join(''), i]));
const EDGE_BY_COLORS = new Map(EDGE_COLOR.map((c, i) => [[...c].sort().join(''), i]));

/** A cube state: cp/co (8 corners), ep/eo (12 edges). */
export function parseFacelets(s) {
  const cp = new Array(8);
  const co = new Array(8);
  const ep = new Array(12);
  const eo = new Array(12);
  for (let i = 0; i < 8; i++) {
    const fl = CORNER_FACELET[i];
    const key = [s[fl[0]], s[fl[1]], s[fl[2]]].sort().join('');
    cp[i] = CORNER_BY_COLORS.get(key);
    if (cp[i] === undefined) throw new Error('bad corner at ' + i);
    co[i] = s[fl[0]] === 'U' || s[fl[0]] === 'D' ? 0 : s[fl[1]] === 'U' || s[fl[1]] === 'D' ? 1 : 2;
  }
  for (let i = 0; i < 12; i++) {
    const fl = EDGE_FACELET[i];
    const key = [s[fl[0]], s[fl[1]]].sort().join('');
    ep[i] = EDGE_BY_COLORS.get(key);
    if (ep[i] === undefined) throw new Error('bad edge at ' + i);
    eo[i] = s[fl[0]] === EDGE_COLOR[ep[i]][0] ? 0 : 1;
  }
  return { cp, co, ep, eo };
}

export function toFacelets(st) {
  const out = new Array(54);
  for (let f = 0; f < 6; f++) out[9 * f + 4] = FACES[f];
  for (let i = 0; i < 8; i++) {
    for (let n = 0; n < 3; n++) out[CORNER_FACELET[i][(n + st.co[i]) % 3]] = CORNER_COLOR[st.cp[i]][n];
  }
  for (let i = 0; i < 12; i++) {
    for (let n = 0; n < 2; n++) out[EDGE_FACELET[i][(n + st.eo[i]) % 2]] = EDGE_COLOR[st.ep[i]][n];
  }
  return out.join('');
}

/** Apply one quarter turn of face f to a state, in place. */
export function quarterTurn(st, f) {
  const cp = new Array(8);
  const co = new Array(8);
  const ep = new Array(12);
  const eo = new Array(12);
  for (let i = 0; i < 8; i++) {
    cp[i] = st.cp[CP[f][i]];
    co[i] = (st.co[CP[f][i]] + CO[f][i]) % 3;
  }
  for (let i = 0; i < 12; i++) {
    ep[i] = st.ep[EP[f][i]];
    eo[i] = (st.eo[EP[f][i]] + EO[f][i]) % 2;
  }
  st.cp = cp; st.co = co; st.ep = ep; st.eo = eo;
  return st;
}

/** Apply move m (0..17) to a state, in place. */
export function applyMove(st, m) {
  const f = (m / 3) | 0;
  const n = (m % 3) + 1;
  for (let k = 0; k < n; k++) quarterTurn(st, f);
  return st;
}

export function cloneState(st) {
  return { cp: st.cp.slice(), co: st.co.slice(), ep: st.ep.slice(), eo: st.eo.slice() };
}

// ---- coordinate encode / decode ----
export function twistOf(co) {
  let t = 0;
  for (let i = 0; i < 7; i++) t = t * 3 + co[i];
  return t;
}
export function twistToCo(t) {
  const co = new Array(8);
  let sum = 0;
  for (let i = 6; i >= 0; i--) {
    co[i] = t % 3;
    t = (t / 3) | 0;
    sum += co[i];
  }
  co[7] = (3 - (sum % 3)) % 3;
  return co;
}
export function flipOf(eo) {
  let f = 0;
  for (let i = 0; i < 11; i++) f = f * 2 + eo[i];
  return f;
}
export function flipToEo(f) {
  const eo = new Array(12);
  let sum = 0;
  for (let i = 10; i >= 0; i--) {
    eo[i] = f % 2;
    f = (f / 2) | 0;
    sum += eo[i];
  }
  eo[11] = sum % 2;
  return eo;
}
export function sliceOf(ep) {
  const pos = [];
  for (let i = 0; i < 12; i++) if (ep[i] >= 8) pos.push(i);
  // The combination index is flipped so the solved state (slice edges at
  // positions 8, 9, 10, 11) is 0.
  return 494 - (Cnk[pos[0]][1] + Cnk[pos[1]][2] + Cnk[pos[2]][3] + Cnk[pos[3]][4]);
}
export function sliceToPos(s) {
  s = 494 - s;
  const pos = [];
  for (let k = 4; k >= 1; k--) {
    let p = k - 1;
    while (Cnk[p + 1][k] <= s) p++;
    pos.unshift(p);
    s -= Cnk[p][k];
  }
  return pos;
}
function permIndex(p) {
  let idx = 0;
  for (let i = 0; i < p.length; i++) {
    let smaller = 0;
    for (let j = i + 1; j < p.length; j++) if (p[j] < p[i]) smaller++;
    idx += smaller * FACT[p.length - 1 - i];
  }
  return idx;
}
function permFromIndex(idx, n) {
  const items = [];
  for (let i = 0; i < n; i++) items.push(i);
  const p = [];
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const k = (idx / f) | 0;
    idx -= k * f;
    p.push(items.splice(k, 1)[0]);
  }
  return p;
}
export function cpermOf(cp) { return permIndex(cp); }
export function cpermToCp(c) { return permFromIndex(c, 8); }
export function epermOf(ep) { return permIndex(ep.slice(0, 8)); }
export function epermToEp(e) { return permFromIndex(e, 8); }
export function mpermOf(ep) { return permIndex(ep.slice(8).map((x) => x - 8)); }
export function mpermToMp(m) { return permFromIndex(m, 4); }

// ---- move tables (built once, deterministically, at startup) ----
// TWIST_MOVE[t*18+m], FLIP_MOVE[f*18+m], SLICE_MOVE[s*18+m]: the
// phase-1 coordinates after move m. CPERM_MOVE / EPERM_MOVE / MPERM_MOVE:
// the phase-2 coordinates after phase-2 move j (0..9).
function buildMoveTables() {
  const TWIST_MOVE = new Uint16Array(2187 * 18);
  const FLIP_MOVE = new Uint16Array(2048 * 18);
  const SLICE_MOVE = new Uint16Array(495 * 18);
  const CPERM_MOVE = new Uint16Array(40320 * 10);
  const EPERM_MOVE = new Uint16Array(40320 * 10);
  const MPERM_MOVE = new Uint8Array(24 * 10);
  const co = new Array(8);
  const eo = new Array(12);
  for (let t = 0; t < 2187; t++) {
    const c0 = twistToCo(t);
    for (let m = 0; m < 18; m++) {
      for (let i = 0; i < 8; i++) co[i] = c0[i];
      const f = (m / 3) | 0;
      const n = (m % 3) + 1;
      for (let k = 0; k < n; k++) {
        const nc = new Array(8);
        for (let i = 0; i < 8; i++) nc[i] = (co[CP[f][i]] + CO[f][i]) % 3;
        for (let i = 0; i < 8; i++) co[i] = nc[i];
      }
      TWIST_MOVE[t * 18 + m] = twistOf(co);
    }
  }
  for (let f0 = 0; f0 < 2048; f0++) {
    const e0 = flipToEo(f0);
    for (let m = 0; m < 18; m++) {
      for (let i = 0; i < 12; i++) eo[i] = e0[i];
      const f = (m / 3) | 0;
      const n = (m % 3) + 1;
      for (let k = 0; k < n; k++) {
        const ne = new Array(12);
        for (let i = 0; i < 12; i++) ne[i] = (eo[EP[f][i]] + EO[f][i]) % 2;
        for (let i = 0; i < 12; i++) eo[i] = ne[i];
      }
      FLIP_MOVE[f0 * 18 + m] = flipOf(eo);
    }
  }
  for (let s = 0; s < 495; s++) {
    const p0 = sliceToPos(s);
    for (let m = 0; m < 18; m++) {
      let set = p0;
      const f = (m / 3) | 0;
      const n = (m % 3) + 1;
      for (let k = 0; k < n; k++) {
        const ns = [];
        for (let i = 0; i < 12; i++) if (set.includes(EP[f][i])) ns.push(i);
        set = ns;
      }
      // encode the position set back to a slice index (flipped: solved is 0)
      let idx = 494;
      for (let j = 0; j < 4; j++) idx -= Cnk[set[j]][j + 1];
      SLICE_MOVE[s * 18 + m] = idx;
    }
  }
  // Phase-2 moves are applied as a whole: a quarter turn of R, L, F or B
  // moves U/D edges into the slice, so the U/D-edge and slice-edge
  // coordinates are only closed under the complete half turn. Compose each
  // phase-2 move's permutation first, then apply it once.
  const composeSrc = (f, n) => {
    let src = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
    for (let k = 0; k < n; k++) {
      const ns = new Array(12);
      for (let i = 0; i < 12; i++) ns[i] = src[EP[f][i]];
      src = ns;
    }
    return src;
  };
  const composeCsrc = (f, n) => {
    let src = [0, 1, 2, 3, 4, 5, 6, 7];
    for (let k = 0; k < n; k++) {
      const ns = new Array(8);
      for (let i = 0; i < 8; i++) ns[i] = src[CP[f][i]];
      src = ns;
    }
    return src;
  };
  for (let c = 0; c < 40320; c++) {
    const p0 = cpermToCp(c);
    for (let j = 0; j < 10; j++) {
      const m = P2_MOVE[j];
      const src = composeCsrc((m / 3) | 0, (m % 3) + 1);
      const p = new Array(8);
      for (let i = 0; i < 8; i++) p[i] = p0[src[i]];
      CPERM_MOVE[c * 10 + j] = permIndex(p);
    }
  }
  for (let e = 0; e < 40320; e++) {
    const p0 = epermToEp(e);
    for (let j = 0; j < 10; j++) {
      const m = P2_MOVE[j];
      const src = composeSrc((m / 3) | 0, (m % 3) + 1);
      const p = new Array(8);
      for (let i = 0; i < 8; i++) p[i] = p0[src[i]];
      EPERM_MOVE[e * 10 + j] = permIndex(p);
    }
  }
  for (let mp = 0; mp < 24; mp++) {
    const p0 = mpermToMp(mp);
    for (let j = 0; j < 10; j++) {
      const m = P2_MOVE[j];
      const src = composeSrc((m / 3) | 0, (m % 3) + 1);
      const p = new Array(4);
      for (let i = 0; i < 4; i++) p[i] = p0[src[8 + i] - 8];
      MPERM_MOVE[mp * 10 + j] = permIndex(p);
    }
  }
  return { TWIST_MOVE, FLIP_MOVE, SLICE_MOVE, CPERM_MOVE, EPERM_MOVE, MPERM_MOVE };
}

// ---- pruning tables (breadth-first search from solved, at startup) ----
// SLICE_TWIST[s*2187+t] and SLICE_FLIP[s*2048+f]: the fewest phase-1 moves
// that can bring (slice, twist) / (slice, flip) home. M_CORNER[mp*40320+c]
// and M_EDGE[mp*40320+e]: the fewest phase-2 moves for (mperm, cperm) /
// (mperm, eperm). Each entry is a lower bound on the true distance.
function buildPruneSliceTwist(T) {
  const N = 495 * 2187;
  const d = new Uint8Array(N).fill(255);
  const q = new Int32Array(N);
  d[0] = 0;
  q[0] = 0;
  let qh = 0;
  let qt = 1;
  while (qh < qt) {
    const s = q[qh++];
    const ds = d[s] + 1;
    const sl = (s / 2187) | 0;
    const tw = s - sl * 2187;
    const sb = sl * 18;
    const tb = tw * 18;
    for (let m = 0; m < 18; m++) {
      const ns = T.SLICE_MOVE[sb + m] * 2187 + T.TWIST_MOVE[tb + m];
      if (d[ns] === 255) {
        d[ns] = ds;
        q[qt++] = ns;
      }
    }
  }
  return d;
}
function buildPruneSliceFlip(T) {
  const N = 495 * 2048;
  const d = new Uint8Array(N).fill(255);
  const q = new Int32Array(N);
  d[0] = 0;
  q[0] = 0;
  let qh = 0;
  let qt = 1;
  while (qh < qt) {
    const s = q[qh++];
    const ds = d[s] + 1;
    const sl = (s / 2048) | 0;
    const fl = s - sl * 2048;
    const sb = sl * 18;
    const fb = fl * 18;
    for (let m = 0; m < 18; m++) {
      const ns = T.SLICE_MOVE[sb + m] * 2048 + T.FLIP_MOVE[fb + m];
      if (d[ns] === 255) {
        d[ns] = ds;
        q[qt++] = ns;
      }
    }
  }
  return d;
}
function buildPruneMCorner(T) {
  const N = 24 * 40320;
  const d = new Uint8Array(N).fill(255);
  const q = new Int32Array(N);
  d[0] = 0;
  q[0] = 0;
  let qh = 0;
  let qt = 1;
  while (qh < qt) {
    const s = q[qh++];
    const ds = d[s] + 1;
    const mp = (s / 40320) | 0;
    const cp = s - mp * 40320;
    const mb = mp * 10;
    const cb = cp * 10;
    for (let j = 0; j < 10; j++) {
      const ns = T.MPERM_MOVE[mb + j] * 40320 + T.CPERM_MOVE[cb + j];
      if (d[ns] === 255) {
        d[ns] = ds;
        q[qt++] = ns;
      }
    }
  }
  return d;
}
function buildPruneMEdge(T) {
  const N = 24 * 40320;
  const d = new Uint8Array(N).fill(255);
  const q = new Int32Array(N);
  d[0] = 0;
  q[0] = 0;
  let qh = 0;
  let qt = 1;
  while (qh < qt) {
    const s = q[qh++];
    const ds = d[s] + 1;
    const mp = (s / 40320) | 0;
    const ep = s - mp * 40320;
    const mb = mp * 10;
    const eb = ep * 10;
    for (let j = 0; j < 10; j++) {
      const ns = T.MPERM_MOVE[mb + j] * 40320 + T.EPERM_MOVE[eb + j];
      if (d[ns] === 255) {
        d[ns] = ds;
        q[qt++] = ns;
      }
    }
  }
  return d;
}

// ---- search ----
// Fixed work budget, shared by all ten cubes: the search counts nodes, never
// the wall clock, so the run is deterministic on any machine.
let nodes = 0;
const NODE_BUDGET = 200000000;
let p2NodeLimit = Infinity;
export function getNodes() { return nodes; }
const DEBUG = process.env.MAKEFUN_DEBUG === '1';
function dbg(...a) { if (DEBUG) console.error(...a); }

const T = buildMoveTables();
const SLICE_TWIST = buildPruneSliceTwist(T);
const SLICE_FLIP = buildPruneSliceFlip(T);
const M_CORNER = buildPruneMCorner(T);
const M_EDGE = buildPruneMEdge(T);
const TWIST_MOVE = T.TWIST_MOVE;
const FLIP_MOVE = T.FLIP_MOVE;
const SLICE_MOVE = T.SLICE_MOVE;
const CPERM_MOVE = T.CPERM_MOVE;
const EPERM_MOVE = T.EPERM_MOVE;
const MPERM_MOVE = T.MPERM_MOVE;

function p1Bound(t, f, s) {
  const a = SLICE_TWIST[s * 2187 + t];
  const b = SLICE_FLIP[s * 2048 + f];
  return a > b ? a : b;
}
function p2Bound(cp, ep, mp) {
  const a = M_CORNER[mp * 40320 + cp];
  const b = M_EDGE[mp * 40320 + ep];
  return a > b ? a : b;
}

// Depth-first enumeration of phase-1 solutions of exactly `depth` moves from
// (t, f, s). `onSol` gets the move path; returning 'stop' ends the walk.
function p1Enum(t, f, s, depth, path, onSol) {
  nodes++;
  if (nodes > NODE_BUDGET) return 'stop';
  if (p1Bound(t, f, s) > depth) return 'continue';
  if (depth === 0) {
    if (t === 0 && f === 0 && s === 0) return onSol(path);
    return 'continue';
  }
  const prevFace = path.length ? (path[path.length - 1] / 3) | 0 : -1;
  for (let m = 0; m < 18; m++) {
    if (((m / 3) | 0) === prevFace) continue;
    path.push(m);
    const r = p1Enum(TWIST_MOVE[t * 18 + m], FLIP_MOVE[f * 18 + m], SLICE_MOVE[s * 18 + m], depth - 1, path, onSol);
    path.pop();
    if (r === 'stop') return 'stop';
  }
  return 'continue';
}

// Iterative-deepening phase-2 search from (cp, ep, mp), depth at most
// maxDepth. Returns the phase-2 move list (indices into P2_MOVE) or null.
function p2Search(cp, ep, mp, maxDepth) {
  const lb = p2Bound(cp, ep, mp);
  for (let d = lb; d <= maxDepth; d++) {
    const path = [];
    if (p2DFS(cp, ep, mp, d, path)) return path;
    if (nodes > NODE_BUDGET || nodes > p2NodeLimit) return null;
  }
  return null;
}
// Phase-2 move order rules, as a skip mask per previous move. A minimal
// solution never repeats a face, and commuting neighbours can be put in one
// order: U and D act on disjoint cubies so they commute (as do F2 and B2),
// so after a U-family move no D-family move is tried (a D-then-U order is
// the canonical one), and after F2 no B2 is tried. Only one direction is
// barred: barring both would lose solutions that need both moves. Any
// solution rewrites to this canonical order at the same length, so no
// solution is lost.
const P2_SKIP = (() => {
  const mask = new Array(10).fill(0);
  const faceGroup = (j) => (j < 3 ? 0 : j < 6 ? 1 : j);
  for (let prev = 0; prev < 10; prev++) {
    let m = 0;
    for (let j = 0; j < 10; j++) {
      if (faceGroup(j) === faceGroup(prev)) m |= 1 << j;
    }
    if (prev < 3) for (let j = 3; j < 6; j++) m |= 1 << j;
    if (prev === 8) m |= 1 << 9;
    mask[prev] = m;
  }
  return mask;
})();

function p2DFS(cp, ep, mp, depth, path) {
  nodes++;
  if (nodes > NODE_BUDGET || nodes > p2NodeLimit) return false;
  if (p2Bound(cp, ep, mp) > depth) return false;
  if (depth === 0) return cp === 0 && ep === 0 && mp === 0;
  const skip = path.length ? P2_SKIP[path[path.length - 1]] : 0;
  for (let j = 0; j < 10; j++) {
    if ((skip >> j) & 1) continue;
    path.push(j);
    if (p2DFS(CPERM_MOVE[cp * 10 + j], EPERM_MOVE[ep * 10 + j], MPERM_MOVE[mp * 10 + j], depth - 1, path)) return true;
    path.pop();
    if (nodes > NODE_BUDGET || nodes > p2NodeLimit) return false;
  }
  return false;
}

// Solve one cube. Phase 1 at increasing depth; at each depth collect the
// phase-1 solutions (spread across first moves so they are varied), rank them
// by their phase-2 lower bound, and run phase 2 on the most promising first,
// keeping the shortest total. The phase-1 solutions at one depth are few
// (tens), so ranking them is cheap and finds the short totals a fixed-order
// walk would miss.
function solveCube(facelets) {
  const st = parseFacelets(facelets);
  const t = twistOf(st.co);
  const f = flipOf(st.eo);
  const s = sliceOf(st.ep);
  let best = null;
  let bestLen = 99;
  const lb1 = p1Bound(t, f, s);
  const startNodes = nodes;
  for (let d1 = lb1; d1 <= 11; d1++) {
    const states = [];
    const cap = 15000;
    for (let fm = 0; fm < 18 && states.length < cap; fm++) {
      const perFirst = Math.max(1, Math.ceil((cap - states.length) / (18 - fm)));
      let got = 0;
      let hitCap = false;
      p1Enum(
        TWIST_MOVE[t * 18 + fm], FLIP_MOVE[f * 18 + fm], SLICE_MOVE[s * 18 + fm],
        d1 - 1, [fm],
        (path) => {
          got++;
          if (got > perFirst) return 'stop';
          const st2 = cloneState(st);
          for (const m of path) applyMove(st2, m);
          const cp = cpermOf(st2.cp);
          const ep = epermOf(st2.ep);
          const mp = mpermOf(st2.ep);
          states.push({ path: path.slice(), cp, ep, mp, lb2: p2Bound(cp, ep, mp) });
          if (states.length >= cap || nodes > NODE_BUDGET) {
            hitCap = true;
            return 'stop';
          }
          return 'continue';
        },
      );
      // 'stop' from the callback only ends this first move's walk (its quota
      // is spent); only the overall cap or the node budget ends the depth.
      if (hitCap || nodes > NODE_BUDGET) break;
    }
    // Cheapest first: the lowest phase-2 lower bound is the most promising.
    states.sort((a, b) => a.lb2 - b.lb2);
    for (const stt of states) {
      if (d1 + stt.lb2 >= bestLen) break;
      // No solution yet: first find any with a modest phase-2 cap; after
      // that only strictly shorter totals are worth searching for.
      const maxD2 = best === null ? 14 : Math.min(bestLen - d1 - 1, 18);
      if (stt.lb2 > maxD2) continue;
      p2NodeLimit = nodes + 1000000;
      const sol2 = p2Search(stt.cp, stt.ep, stt.mp, maxD2);
      p2NodeLimit = Infinity;
      if (sol2) {
        const moves = stt.path.concat(sol2.map((j) => P2_MOVE[j]));
        if (moves.length < bestLen) {
          best = moves;
          bestLen = moves.length;
        }
      }
      if (nodes > NODE_BUDGET) break;
    }
    dbg('cube d1=%d states=%d bestLen=%d nodes=%d', d1, states.length, bestLen, nodes - startNodes);
    if (bestLen <= 17) break;
    if (nodes > NODE_BUDGET) break;
    if (nodes - startNodes > 20000000) break;
  }
  if (!best) {
    // Fallback: any phase-1 solution at depth 12, phase 2 up to 18 moves, so
    // every cube always gets an answer.
    let got = null;
    p1Enum(t, f, s, 12, [], (path) => {
      const st2 = cloneState(st);
      for (const m of path) applyMove(st2, m);
      const sol2 = p2Search(cpermOf(st2.cp), epermOf(st2.ep), mpermOf(st2.ep), 18);
      if (sol2) {
        got = path.concat(sol2.map((j) => P2_MOVE[j]));
        return 'stop';
      }
      return 'continue';
    });
    best = got;
  }
  dbg('cube lb1=%d bestLen=%d nodes=%d', lb1, best ? best.length : -1, nodes - startNodes);
  return best;
}

// ---- entry point ----
function main() {
  const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  for (const id of readdirSync(I).sort()) {
    const facelets = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
    const moves = solveCube(facelets) ?? [];
    mkdirSync(join(O, id), { recursive: true });
    writeFileSync(join(O, id, 'solution.txt'), moves.map((m) => MOVE_NAME[m]).join(' ') + '\n');
  }
}

export { solveCube, p1Bound, p2Bound, p1Enum, p2Search, buildMoveTables, buildPruneSliceTwist, buildPruneSliceFlip, buildPruneMCorner, buildPruneMEdge };
export const TABLES = { TWIST_MOVE, FLIP_MOVE, SLICE_MOVE, CPERM_MOVE, EPERM_MOVE, MPERM_MOVE, SLICE_TWIST, SLICE_FLIP, M_CORNER, M_EDGE };

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
