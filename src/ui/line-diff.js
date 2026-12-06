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
      const v = new Map([[1, 0]]), trace = [];
      let found = false, work = 0;
      outer: for (let d = 0; d <= n + m; d++) {
        if (d > 768 || work > budget) { limited = true; break; }
        trace.push(new Map(v));
        for (let k = -d; k <= d; k += 2) {
          let x = k === -d || (k !== d && (v.get(k - 1) ?? -1) < (v.get(k + 1) ?? -1))
            ? (v.get(k + 1) ?? 0) : (v.get(k - 1) ?? 0) + 1;
          let y = x - k;
          while (x < n && y < m && before[start + x] === after[start + y]) { x++; y++; work++; }
          v.set(k, x); work++;
          if (x >= n && y >= m) {
            const middle = [];
            for (let depth = d; depth >= 0; depth--) {
              const prev = trace[depth], diagonal = x - y;
              const prevK = diagonal === -depth || (diagonal !== depth && (prev.get(diagonal - 1) ?? -1) < (prev.get(diagonal + 1) ?? -1))
                ? diagonal + 1 : diagonal - 1;
              const prevX = prev.get(prevK) ?? 0, prevY = prevX - prevK;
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
