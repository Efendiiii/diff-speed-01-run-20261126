// v7a: v3 + hoisted found-check + render push-fix (branchless selection REMOVED: 11% slower).
// Semantics identical to v3 (same forward-greedy path, same tie-breaks).
// Changes vs v3 (all inside editRuns / run):
//  1. The per-iteration `found` check is hoisted out of the loop: after each
//     row d, check only the single diagonal k == NM (index (NM+d)/2).
//     The full row d is computed (at most d extra steps, negligible).
//  2. render: `written` pushes op and line as separate array elements instead
//     of allocating `op + line` per line (fewer intermediate strings).
const KEEP = 0;
const DELETE = 1;
const INSERT = 2;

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

function editRuns(A, B, dLb) {
  const N = A.length;
  const M = B.length;
  if (N === 0 && M === 0) return [];
  const Ap = new Int32Array(N + 1);
  Ap.set(A);
  Ap[N] = -1;
  const Bp = new Int32Array(M + 1);
  Bp.set(B);
  Bp[M] = -2;
  let need0 = ((dLb + 1) * (dLb + 2)) / 2;
  if (need0 < 1024) need0 = 1024;
  if (need0 > 16777216) need0 = 16777216;
  let vsCap = need0;
  const use16 = N <= 65534;
  let Vs = use16 ? new Uint16Array(vsCap) : new Int32Array(vsCap);
  let vsLen = 0;
  const vsEnsure = (need) => {
    if (need <= vsCap) return;
    let nc = vsCap;
    while (nc < need) nc *= 4;
    const nf = use16 ? new Uint16Array(nc) : new Int32Array(nc);
    nf.set(Vs.subarray(0, vsLen));
    Vs = nf;
    vsCap = nc;
  };
  let x0 = 0;
  let y0 = 0;
  while (Ap[x0] === Bp[y0]) {
    x0++;
    y0++;
  }
  vsEnsure(1);
  Vs[0] = x0 + 1;
  vsLen = 1;
  if (x0 === N && y0 === M) {
    return x0 > 0 ? [{ kind: KEEP, count: x0 }] : [];
  }
  const NM = N - M;
  let dFinal = -1;
  let kFinal = 0;
  for (let d = 1; d <= N + M; d++) {
    const prevOff = ((d - 1) * d) / 2;
    const curOff = (d * (d + 1)) / 2;
    vsEnsure(curOff + d + 1);
    let pCur = curOff;
    let xDel = -1;
    // Main loop i = 0..d-1 (v3 branched xPre selection; branchless was 11% slower).
    for (let i = 0, k = -d; i < d; i++, k += 2) {
      const xIns = Vs[prevOff + i] - 1;
      const insM1 = xIns - 1;
      const canR = (xDel >>> 0) < N;
      const canA = xIns !== -1 && insM1 - k < M;
      if (canR || canA) {
        let xPre;
        if (canR && (!canA || xDel >= insM1)) xPre = xDel + 1;
        else xPre = xIns;
        let x = xPre;
        let y = xPre - k;
        while (Ap[x] === Bp[y]) {
          x++;
          y++;
        }
        Vs[pCur++] = x + 1;
      } else {
        Vs[pCur++] = 0;
      }
      xDel = xIns;
    }
    // Peeled i = d (k = d): insertion impossible.
    {
      const canR = (xDel >>> 0) < N;
      if (canR) {
        let x = xDel + 1;
        let y = x - d;
        while (Ap[x] === Bp[y]) {
          x++;
          y++;
        }
        Vs[pCur++] = x + 1;
      } else {
        Vs[pCur++] = 0;
      }
    }
    vsLen = curOff + d + 1;
    // Hoisted found-check: only diagonal k == NM can reach (N, M).
    if (((NM + d) & 1) === 0) {
      const iF = (NM + d) >> 1;
      if (iF >= 0 && iF <= d && Vs[curOff + iF] === N + 1) {
        dFinal = d;
        kFinal = NM;
        break;
      }
    }
  }
  if (dFinal === -1) throw new Error('makefun-diff: the search ended without reaching both ends');

  const rev = [];
  let d = dFinal;
  let k = kFinal;
  let x = N;
  while (d > 0) {
    const prevOff = ((d - 1) * d) / 2;
    const i = (k + d) >> 1;
    const xDel = i > 0 ? Vs[prevOff + i - 1] - 1 : -1;
    const xIns = i < d ? Vs[prevOff + i] - 1 : -1;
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
  const runs = [];
  for (let j = rev.length - 1; j >= 0; j--) {
    const r = rev[j];
    const last = runs.length ? runs[runs.length - 1] : undefined;
    if (last !== undefined && last.kind === r.kind) last.count += r.count;
    else runs.push({ kind: r.kind, count: r.count });
  }
  return runs;
}

function written(op, line, out) {
  if (line.charCodeAt(line.length - 1) === 10) out.push(op, line);
  else out.push(op, line, '\n%\n');
}

export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const oldText = input.old;
  const newText = input.new;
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
  let prefix = 0;
  while (prefix < n && prefix < m && A[prefix] === B[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && A[n - 1 - suffix] === B[m - 1 - suffix]) suffix++;
  const cnt = new Int32Array(map.size);
  for (let i = 0; i < A.length; i++) cnt[A[i]]++;
  for (let i = 0; i < B.length; i++) cnt[B[i]]--;
  let dLb = 0;
  for (let i = 0; i < cnt.length; i++) dLb += cnt[i] < 0 ? -cnt[i] : cnt[i];
  const runs = [];
  if (prefix > 0) runs.push({ kind: KEEP, count: prefix });
  runs.push(...editRuns(A.subarray(prefix, n - suffix), B.subarray(prefix, m - suffix), dLb));
  if (suffix > 0) runs.push({ kind: KEEP, count: suffix });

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
