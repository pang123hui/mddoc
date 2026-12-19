/* Pure comparison shared by the renderer and node tests. No document mutation. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MdDocLineDiff = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  function compare(before, after, budget = 2000000) {
    if (before === null) return { states: after.map(() => 'unknown'), oldIndices: after.map(() => -1), deletions: [], limited: false };
    const pairs = [];
    let start = 0, aEnd = before.length, bEnd = after.length;
    while (start < aEnd && start < bEnd && before[start] === after[start]) { pairs.push([start, start]); start++; }
    const suffix = [];
    while (aEnd > start && bEnd > start && before[aEnd - 1] === after[bEnd - 1]) suffix.push([--aEnd, --bEnd]);
    const n = aEnd - start, m = bEnd - start;
    let limited = false;
    if (n && m) {
      const maxD = Math.min(768, n + m);
      const stride = maxD + 1;
      const v = new Int32Array(maxD * 2 + 3);
      v.fill(-1);
      v[1 + stride] = 0;
      const trace = [];
      let found = false, work = 0;
      outer: for (let d = 0; d <= n + m; d++) {
        if (d > maxD || work > budget) { limited = true; break; }
        const snapLen = d * 2 + 1;
        const snapshot = new Int32Array(snapLen);
        snapshot.set(v.subarray(stride - d, stride + d + 1));
        trace.push(snapshot);
        for (let k = -d; k <= d; k += 2) {
          const idx = k + stride;
          const chooseDown = k === -d || (k !== d && v[idx - 1] < v[idx + 1]);
          const base = chooseDown ? v[idx + 1] : v[idx - 1];
          let x = chooseDown ? (base < 0 ? 0 : base) : (base < 0 ? 0 : base) + 1;
          let y = x - k;
          while (x < n && y < m && before[start + x] === after[start + y]) { x++; y++; work++; }
          v[idx] = x; work++;
          if (x >= n && y >= m) {
            const middle = [];
            for (let depth = d; depth >= 0; depth--) {
              const prev = trace[depth], diagonal = x - y;
              const leftIdx = diagonal - 1 + depth, rightIdx = diagonal + 1 + depth;
              const left = leftIdx >= 0 && leftIdx < prev.length ? prev[leftIdx] : -1;
              const right = rightIdx >= 0 && rightIdx < prev.length ? prev[rightIdx] : -1;
              const prevK = diagonal === -depth || (diagonal !== depth && left < right)
                ? diagonal + 1 : diagonal - 1;
              const pIdx = prevK + depth;
              const prevVal = pIdx >= 0 && pIdx < prev.length ? prev[pIdx] : -1;
              const prevX = prevVal < 0 ? 0 : prevVal, prevY = prevX - prevK;
              while (x > prevX && y > prevY) { middle.push([start + --x, start + --y]); }
              x = prevX; y = prevY;
            }
            for (const pair of middle.reverse()) pairs.push(pair); found = true; break outer;
          }
        }
      }
      if (!found) limited = true;
    }
    for (const pair of suffix.reverse()) pairs.push(pair);
    const states = after.map(() => 'changed'), oldIndices = after.map(() => -1), deletions = [];
    let a = 0, b = 0;
    for (const [ai, bi] of [...pairs, [before.length, after.length]]) {
      const replaced = Math.min(ai - a, bi - b);
      for (let i = 0; i < replaced; i++) oldIndices[b + i] = a + i;
      if (ai - a > replaced) deletions.push({ index: b + replaced, count: ai - a - replaced });
      if (bi < after.length) { states[bi] = 'clean'; oldIndices[bi] = ai; }
      a = ai + 1; b = bi + 1;
    }
    return { states, oldIndices, deletions, limited };
  }
  function textChanges(before, after) {
    const result = compare(before.split(''), after.split(''), 150000);
    const spans = [];
    let start = -1;
    for (let i = 0; i <= result.states.length; i++) {
      if (result.states[i] === 'changed') { if (start < 0) start = i; }
      else if (start >= 0) { spans.push({ start, end: i }); start = -1; }
    }
    return { spans, deletions: result.deletions, limited: result.limited };
  }
  return { compare, textChanges };
});
