// Faster drop-in for makefun-diff 1.0.0.
//
// Approach: the reference Myers search is reproduced exactly (same trim of
// the common prefix/suffix, same greedy diagonal choice with deletion
// winning every tie, same "never past either end" bounds, same full snake),
// but without its per-step linked-list path objects. Lines are interned to
// small integer ids once (shared map for old and new, so equality is one
// integer compare), and the search keeps, for every edit distance d, the
// furthest x reached on each diagonal in a typed array plus one choice byte
// per diagonal. The first d that reaches both ends is the script; walking
// the stored choices backwards rebuilds exactly the reference's run list.
// The patch (header, hunks, 3 lines of context, deletions before
// insertions, "%" after a final line with no newline) is then rendered the
// same way as the reference.

const KEEP = '=';
const DELETE = '-';
const INSERT = '+';
const CONTEXT = 3;

// Split `text` after every '\n' (a '\r' stays part of its line; a last line
// with no '\n' is a line too; the empty text has no lines), interning each
// line to an id in `map` and appending the line and its id to `lines`/`ids`.
function scan(text, map, lines, ids) {
  let start = 0;
  const len = text.length;
  while (start < len) {
    const nl = text.indexOf('\n', start);
    let line;
    if (nl === -1) {
      line = text.slice(start);
      start = len;
    } else {
      line = text.slice(start, nl + 1);
      start = nl + 1;
    }
    let id = map.get(line);
    if (id === undefined) {
      id = map.size;
      map.set(line, id);
    }
    lines.push(line);
    ids.push(id);
  }
}

// The edit runs of the middle slices (after prefix/suffix trim), as
// {kind, count} in order, following the reference's greedy Myers search.
//
// The search is first tried inside a diagonal band (klo..khi). That is
// exact, not a heuristic: the reference's own path is a witness for the
// furthest point on every diagonal it visits, so inside a band that holds
// the path and its neighbouring diagonals every value the search needs
// along that path equals the reference's, and a candidate from outside the
// band can only shrink in the banded search, never flip the reference's
// choice (deletion wins ties, and the winning predecessor's value is the
// exact one). Only one diagonal can reach both ends, so the first in-band
// arrival is the reference's arrival. The reconstructed path is checked
// against the band edges afterwards; anything too close to an edge, or any
// banded search that finds nothing, falls back to the unbanded search.
function editRunsCore(a, b, klo, khi) {
  const n = a.length;
  const m = b.length;
  if (n === 0 && m === 0) return [];
  // The final diagonal must lie inside the band, or no in-band path can
  // reach both ends.
  if (n - m < klo || n - m > khi) return null;

  // First diagonal of distance dd inside the band, last one, and the slot
  // of a diagonal inside its distance's array. Each distance's array holds
  // only its in-band diagonals, plus one pad slot at each end (filled -1):
  // a predecessor one diagonal outside the band then reads a pad slot
  // instead of needing a bounds check.
  const kStart = (dd) => {
    let s = Math.max(-dd, klo);
    if (((s + dd) & 1) !== 0) s++;
    return s;
  };
  const kEnd = (dd) => Math.min(dd, khi);
  const phys = (dd, kk) => ((kk - kStart(dd)) >> 1) + 1;

  // Vs[d] / Ch[d]: furthest old-lines-consumed x on each diagonal k of
  // edit distance d, and which predecessor won there
  // (0 = deletion from k-1, 1 = insertion from k+1). x = -1: no path.
  const Vs = [];
  const Ch = [];

  // d = 0: the opening snake on diagonal 0.
  let x0 = 0;
  while (x0 < n && x0 < m && a[x0] === b[x0]) x0++;
  const v0 = new Int32Array(3);
  v0.fill(-1);
  v0[phys(0, 0)] = x0;
  Vs.push(v0);
  Ch.push(new Uint8Array(3));
  if (x0 >= n && x0 >= m) {
    return x0 > 0 ? [{ kind: KEEP, count: x0 }] : [];
  }

  let foundD = -1;
  let foundK = 0;
  outer: for (let d = 1; d <= n + m; d++) {
    const ks = kStart(d);
    const ke = kEnd(d);
    if (ks > ke) return null;
    const prev = Vs[d - 1];
    const prevKs = kStart(d - 1);
    const cnt = ((ke - ks) >> 1) + 1;
    const cur = new Int32Array(cnt + 2);
    cur.fill(-1);
    const ch = new Uint8Array(cnt + 2);
    let any = false;
    for (let k = ks, idx = 1; k <= ke; k += 2, idx++) {
      // Deletion predecessor: diagonal k-1 of d-1; insertion: k+1 of d-1.
      // Either may sit in a pad slot (-1) when it lies outside the band.
      const xr = prev[((k - 1 - prevKs) >> 1) + 1];
      const xa = prev[((k + 1 - prevKs) >> 1) + 1];
      const canRemove = xr >= 0 && xr < n;
      // Insertion consumes new line xa-k-1, so it needs xa-k <= m.
      const canAdd = xa >= 0 && xa - k <= m;
      if (!canRemove && !canAdd) continue;
      any = true;
      // Deletion wins ties: compare xr against xa-1, as the reference does.
      const byDeletion = canRemove ? xr : -2;
      const byInsertion = canAdd ? xa - 1 : -2;
      let x;
      if (byDeletion >= byInsertion) {
        x = xr + 1;
        ch[idx] = 0;
      } else {
        x = xa;
        ch[idx] = 1;
      }
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) {
        x++;
        y++;
      }
      cur[idx] = x;
      if (x >= n && y >= m) {
        foundD = d;
        foundK = k;
        Vs.push(cur);
        Ch.push(ch);
        break outer;
      }
    }
    Vs.push(cur);
    Ch.push(ch);
    if (!any) return null;
  }
  if (foundD < 0) return null;

  // Walk the stored choices backwards from (foundD, foundK).
  const segs = [];
  let d = foundD;
  let k = foundK;
  let kMin = k;
  let kMax = k;
  while (d > 0) {
    const pi = phys(d, k);
    const xCur = Vs[d][pi];
    const choice = Ch[d][pi];
    const kPrev = choice === 0 ? k - 1 : k + 1;
    const xPrev = Vs[d - 1][phys(d - 1, kPrev)];
    if (xPrev < 0) return null;
    const xBefore = choice === 0 ? xPrev + 1 : xPrev;
    const snake = xCur - xBefore;
    if (snake > 0) segs.push({ kind: KEEP, count: snake });
    segs.push({ kind: choice === 0 ? DELETE : INSERT, count: 1 });
    k = kPrev;
    d--;
    if (k < kMin) kMin = k;
    if (k > kMax) kMax = k;
  }
  // The band must also hold the path's neighbouring diagonals; otherwise
  // the banded values along the path are not proven exact.
  if (kMin - 1 < klo || kMax + 1 > khi) return null;
  const first = Vs[0][phys(0, 0)];
  if (first > 0) segs.push({ kind: KEEP, count: first });
  segs.reverse();

  // Merge neighbouring runs of the same kind.
  const runs = [];
  for (const s of segs) {
    const last = runs[runs.length - 1];
    if (last !== undefined && last.kind === s.kind) last.count += s.count;
    else runs.push({ kind: s.kind, count: s.count });
  }
  return runs;
}

function editRuns(a, b) {
  const banded = editRunsCore(a, b, -512, 128);
  if (banded !== null) return banded;
  const full = editRunsCore(a, b, -(a.length + b.length), a.length + b.length);
  if (full === null) throw new Error('makefun-diff: the search ended without reaching both ends');
  return full;
}

// A line as the patch writes it: its op, the line, a newline, and "%" on a
// line of its own when the line had no trailing newline.
function written(op, line) {
  return line.endsWith('\n') ? op + line : op + line + '\n%\n';
}

export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }

  const map = new Map();
  const aLines = [];
  const bLines = [];
  const aIds = [];
  const bIds = [];
  scan(input.old, map, aLines, aIds);
  scan(input.new, map, bLines, bIds);
  const a = Int32Array.from(aIds);
  const b = Int32Array.from(bIds);
  const n = a.length;
  const m = b.length;

  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && a[n - 1 - suffix] === b[m - 1 - suffix]) suffix++;

  const runs = [];
  if (prefix > 0) runs.push({ kind: KEEP, count: prefix });
  runs.push(...editRuns(a.slice(prefix, n - suffix), b.slice(prefix, m - suffix)));
  if (suffix > 0) runs.push({ kind: KEEP, count: suffix });

  // The change runs: each a stretch of deletions and insertions between two
  // kept lines, at old line o and new line p.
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
    let c = changes[changes.length - 1];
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

  // The hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks[hunks.length - 1];
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }

  const out = [`makefun-diff/1 old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) out.push(written(KEEP, aLines[at]));
      for (let i = 0; i < c.dels; i++) out.push(written(DELETE, aLines[c.o + i]));
      for (let i = 0; i < c.ins; i++) out.push(written(INSERT, bLines[c.p + i]));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written(KEEP, aLines[at]));
  }
  return out.join('');
}
