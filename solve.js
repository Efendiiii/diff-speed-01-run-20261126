// makefun-diff 1.0.0 drop-in, faster: byte-identical patch, Myers O(ND) on
// per-line integer ids (Int32Array), no allocation per search step.
// Semantics (from the reference index.js header, restated here):
//  lines are cut after every '\n' ('\r' is part of a line); a last line
//  without '\n' is a line too. Common prefix, then common suffix of the
//  remainder, are kept. Between them Myers greedy search runs from the
//  first lines: for d = 0,1,2,... and each diagonal k = x - y, the furthest
//  point of d edits on k is one old line past the (d-1)-point on k-1 (a
//  deletion) or one new line past the (d-1)-point on k+1 (an insertion),
//  whichever lies further into the old text, deletion on a tie; a move
//  past the end of either text is no candidate; no diagonal pruning at
//  the edges. From that point the path follows equal lines as far as it
//  can. The first path to reach both ends is the edit script.
//  Patch: header line, then hunks with up to 3 kept lines before/after
//  each change run, runs at most 6 kept lines apart sharing a hunk,
//  deletions before insertions in a run, '%' after a line with no '\n'.

const KEEP = 0;
const DELETE = 1;
const INSERT = 2;

/** Tokenize `text` into its lines and integer ids (one id per distinct line). */
function tokenize(text, map) {
  const lines = [];
  const ids = [];
  const L = text.length;
  let start = 0;
  while (start < L) {
    const idx = text.indexOf('\n', start);
    let line;
    if (idx === -1) {
      line = text.slice(start);
      start = L;
    } else {
      line = text.slice(start, idx + 1);
      start = idx + 1;
    }
    lines.push(line);
    let id = map.get(line);
    if (id === undefined) {
      id = map.size;
      map.set(line, id);
    }
    ids.push(id);
  }
  return { lines, ids: Int32Array.from(ids) };
}

/**
 * Edit runs of the trimmed slices A (old) and B (new), as [{kind, count}]
 * in order, kind 0 = keep, 1 = delete, 2 = insert. Forward Myers search
 * storing all V[d] rows in ONE flat Int32Array (row d starts at offset
 * d*(d+1)/2 and holds d+1 entries, compact index (k+d)/2, -1 = no path,
 * else x = old lines consumed after the snake), then exact backtracking
 * re-applying the forward tie-break at every step. Capacity grows
 * geometrically (doubling) since D is only known while looping.
 */
function editRuns(A, B) {
  const N = A.length;
  const M = B.length;
  if (N === 0 && M === 0) return [];
  let vsCap = 1024;
  let Vs = new Int32Array(vsCap);
  let vsLen = 0; // entries already filled (rows below the current d)
  const vsOffset = (d) => (d * (d + 1)) / 2;
  const vsEnsure = (need) => {
    if (need <= vsCap) return;
    let nc = vsCap;
    while (nc < need) nc *= 2;
    const nf = new Int32Array(nc);
    nf.set(Vs.subarray(0, vsLen));
    Vs = nf;
    vsCap = nc;
  };
  // d = 0: snake from (0,0) on diagonal 0.
  let x0 = 0;
  let y0 = 0;
  while (x0 < N && y0 < M && A[x0] === B[y0]) {
    x0++;
    y0++;
  }
  vsEnsure(1);
  Vs[0] = x0;
  vsLen = 1;
  if (x0 === N && y0 === M) {
    return x0 > 0 ? [{ kind: KEEP, count: x0 }] : [];
  }
  let dFinal = -1;
  let kFinal = 0;
  let iFinal = 0;
  for (let d = 1; d <= N + M; d++) {
    const prevOff = vsOffset(d - 1);
    const curOff = vsOffset(d);
    vsEnsure(curOff + d + 1);
    let found = false;
    for (let i = 0; i <= d; i++) {
      const k = -d + 2 * i;
      const xDel = i > 0 ? Vs[prevOff + i - 1] : -1; // V[d-1][k-1]
      const xIns = i < d ? Vs[prevOff + i] : -1; // V[d-1][k+1]
      const canR = xDel !== -1 && xDel < N;
      const canA = xIns !== -1 && xIns - 1 - k < M;
      if (!canR && !canA) {
        Vs[curOff + i] = -1;
        continue;
      }
      // Deletion iff byDel >= byIns, byDel = canR ? xDel : -2,
      // byIns = canA ? xIns - 1 : -2.
      let xPre;
      if (canR && (!canA || xDel >= xIns - 1)) xPre = xDel + 1;
      else xPre = xIns;
      let x = xPre;
      // The snake keeps y = x - k, so both bounds fold into one limit on x,
      // computed once per diagonal instead of checked on every snake step.
      const xLim = N < M + k ? N : M + k;
      while (x < xLim && A[x] === B[x - k]) {
        x++;
      }
      Vs[curOff + i] = x;
      if (x === N && x - k === M) {
        dFinal = d;
        kFinal = k;
        iFinal = i;
        found = true;
        break;
      }
    }
    vsLen = curOff + d + 1;
    if (found) break;
  }
  if (dFinal === -1) throw new Error('makefun-diff: the search ended without reaching both ends');

  // Backtrack from (dFinal, kFinal), re-applying the tie-break.
  const rev = [];
  let d = dFinal;
  let k = kFinal;
  let x = N;
  while (d > 0) {
    const prevOff = vsOffset(d - 1);
    const i = (k + d) >> 1;
    const xDel = i > 0 ? Vs[prevOff + i - 1] : -1;
    const xIns = i < d ? Vs[prevOff + i] : -1;
    const canR = xDel !== -1 && xDel < N;
    const canA = xIns !== -1 && xIns - 1 - k < M;
    const isDel = canR && (!canA || xDel >= xIns - 1);
    const xPre = isDel ? xDel + 1 : xIns;
    const snake = x - xPre;
    if (snake > 0) rev.push({ kind: KEEP, count: snake });
    rev.push({ kind: isDel ? DELETE : INSERT, count: 1 });
    if (isDel) {
      k = k - 1;
      x = xDel;
    } else {
      k = k + 1;
      x = xIns;
    }
    d--;
  }
  if (x > 0) rev.push({ kind: KEEP, count: x });
  // Reverse, merging consecutive runs of the same kind.
  const runs = [];
  for (let j = rev.length - 1; j >= 0; j--) {
    const r = rev[j];
    const last = runs.length ? runs[runs.length - 1] : undefined;
    if (last !== undefined && last.kind === r.kind) last.count += r.count;
    else runs.push({ kind: r.kind, count: r.count });
  }
  return runs;
}

/** A line as the patch writes it. */
function written(op, line, out) {
  if (line.charCodeAt(line.length - 1) === 10) out.push(op + line);
  else out.push(op + line + '\n%\n');
}

export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const oldText = input.old;
  const newText = input.new;
  // Fast path: identical texts (string equality) — header only.
  if (oldText === newText) {
    let n = 0;
    for (let i = oldText.indexOf('\n'); i !== -1; i = oldText.indexOf('\n', i + 1)) n++;
    if (oldText.length > 0 && oldText.charCodeAt(oldText.length - 1) !== 10) n++;
    return `makefun-diff/1 old=${n} new=${n} hunks=0 deleted=0 inserted=0\n`;
  }
  const map = new Map();
  const aTok = tokenize(oldText, map);
  const bTok = tokenize(newText, map);
  const a = aTok.lines;
  const b = bTok.lines;
  const A = aTok.ids;
  const B = bTok.ids;
  const n = a.length;
  const m = b.length;
  // Common prefix, then common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && A[prefix] === B[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && A[n - 1 - suffix] === B[m - 1 - suffix]) suffix++;
  const runs = [];
  if (prefix > 0) runs.push({ kind: KEEP, count: prefix });
  runs.push(...editRuns(A.subarray(prefix, n - suffix), B.subarray(prefix, m - suffix)));
  if (suffix > 0) runs.push({ kind: KEEP, count: suffix });

  // Change runs: stretches of deletions/insertions between kept lines.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const r of runs) {
    if (r.kind === KEEP) {
      o += r.count;
      p += r.count;
      continue;
    }
    let c = changes.length ? changes[changes.length - 1] : undefined;
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (r.kind === DELETE) {
      c.dels += r.count;
      o += r.count;
      deleted += r.count;
    } else {
      c.ins += r.count;
      p += r.count;
      inserted += r.count;
    }
  }

  // Hunks: change runs at most 2 * 3 kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks.length ? hunks[hunks.length - 1] : undefined;
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 6) h.push(c);
    else hunks.push([c]);
  }
  const out = [`makefun-diff/1 old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - 3);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(3, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) written('=', a[at], out);
      for (let i = 0; i < c.dels; i++) written('-', a[c.o + i], out);
      for (let i = 0; i < c.ins; i++) written('+', b[c.p + i], out);
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) written('=', a[at], out);
  }
  return out.join('');
}
