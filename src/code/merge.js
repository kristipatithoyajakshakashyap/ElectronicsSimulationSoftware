// Three-way line merge used to keep hand-edited code in step with the wiring.
//   base   = the code the generator produced last time (what the user started editing from)
//   mine   = the user's current text
//   theirs = what the generator produces for the circuit now
// Changes the user made are kept; changes the generator made (new pins, includes, setup lines…) are applied
// around them. Where both changed the same lines, the user's version wins and the merge reports a conflict.

/** Longest-common-subsequence diff of two line arrays → list of [aStart, aEnd, bStart, bEnd] changed hunks. */
function diffHunks(a, b) {
  const n = a.length, m = b.length;
  // Trim common prefix/suffix to keep the DP small.
  let pre = 0;
  while (pre < n && pre < m && a[pre] === b[pre]) pre++;
  let suf = 0;
  while (suf < n - pre && suf < m - pre && a[n - 1 - suf] === b[m - 1 - suf]) suf++;
  const A = a.slice(pre, n - suf), B = b.slice(pre, m - suf);
  const N = A.length, M = B.length;
  const dp = Array.from({ length: N + 1 }, () => new Uint32Array(M + 1));
  for (let i = N - 1; i >= 0; i--) for (let j = M - 1; j >= 0; j--) dp[i][j] = A[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const hunks = [];
  let i = 0, j = 0, hs = null;
  const flush = () => { if (hs) { hunks.push([hs[0] + pre, i + pre, hs[1] + pre, j + pre]); hs = null; } };
  while (i < N || j < M) {
    if (i < N && j < M && A[i] === B[j]) { flush(); i++; j++; continue; }
    if (!hs) hs = [i, j];
    if (j < M && (i >= N || dp[i][j + 1] >= dp[i + 1][j])) j++;
    else i++;
  }
  flush();
  return hunks;
}

/**
 * @returns {{ text: string, conflicts: number }}
 */
export function merge3(base, mine, theirs) {
  if (mine === base) return { text: theirs, conflicts: 0 };
  if (theirs === base) return { text: mine, conflicts: 0 };
  const B = base.split('\n'), M = mine.split('\n'), T = theirs.split('\n');
  const hm = diffHunks(B, M).map((h) => ({ who: 'mine', b0: h[0], b1: h[1], x0: h[2], x1: h[3] }));
  const ht = diffHunks(B, T).map((h) => ({ who: 'theirs', b0: h[0], b1: h[1], x0: h[2], x1: h[3] }));
  const all = [...hm, ...ht].sort((p, q) => p.b0 - q.b0 || p.b1 - q.b1);
  const out = [];
  let pos = 0, conflicts = 0;
  let k = 0;
  while (k < all.length) {
    // Group overlapping hunks (in base coordinates); an insertion touching a change counts as overlapping.
    let g0 = all[k].b0, g1 = all[k].b1;
    const group = [all[k++]];
    while (k < all.length && (all[k].b0 < g1 || (all[k].b0 === g1 && (all[k].b0 === all[k].b1 || g0 === g1)) || all[k].b0 === g0)) {
      g1 = Math.max(g1, all[k].b1);
      group.push(all[k++]);
    }
    for (let i = pos; i < g0; i++) out.push(B[i]);
    const mineH = group.filter((h) => h.who === 'mine'), theirH = group.filter((h) => h.who === 'theirs');
    const take = (hs, X) => {
      // Rebuild the side's version of base[g0, g1).
      const lines = [];
      let p = g0;
      for (const h of hs) {
        for (let i = p; i < h.b0; i++) lines.push(B[i]);
        for (let i = h.x0; i < h.x1; i++) lines.push(X[i]);
        p = h.b1;
      }
      for (let i = p; i < g1; i++) lines.push(B[i]);
      return lines;
    };
    if (!theirH.length) out.push(...take(mineH, M));
    else if (!mineH.length) out.push(...take(theirH, T));
    else {
      const a = take(mineH, M), b = take(theirH, T);
      if (a.join('\n') !== b.join('\n')) conflicts++;
      out.push(...a);   // the user's edit wins
    }
    pos = g1;
  }
  for (let i = pos; i < B.length; i++) out.push(B[i]);
  return { text: out.join('\n'), conflicts };
}
