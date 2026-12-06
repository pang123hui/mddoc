'use strict';
// Node-only microbenchmark, not end-to-end UI timing. Run: node test/search-index-benchmark.js
// Every sample uses a fresh process so delayed ArrayBuffer collection from the
// previous sample cannot corrupt retained-byte deltas. Inputs never exceed 1 MiB.
// Forced GC measures retained index storage only, not natural app memory/peak usage.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { performance } = require('node:perf_hooks');
const root = path.resolve(__dirname, '..');
if (process.argv[2] === '--sample') {
  const size = Number(process.argv[3]), scenario = process.argv[4], name = process.argv[5];
  if (![65536,1048576].includes(size) || !['dense','C','none'].includes(scenario) || !['findMatches','createMatchIndex'].includes(name) || !global.gc) throw Error('Invalid benchmark sample');
  const fn = require('../src/ui/document-search')[name];
  let text = scenario === 'C' ? 'int value = 1;\n'.repeat(Math.floor(size / 15)) : 'a'.repeat(size);
  const query = scenario === 'C' ? 'value' : scenario === 'dense' ? 'a' : 'z';
  text = Buffer.from(text, 'utf8').toString('utf8'); // Materialize a flat UTF-8 decoded string before the baseline GC.
  const bytes = Buffer.byteLength(text);
  global.gc(); const before = process.memoryUsage(), started = performance.now();
  const result = fn(text, query, { wholeWord: scenario === 'C' });
  const ms = performance.now() - started;
  global.gc(); const after = process.memoryUsage();
  // Read after GC to keep the returned index live throughout measurement.
  const count = result.length;
  console.log(JSON.stringify({ bytes, count, ms, before, after,
    retainedHeap: after.heapUsed - before.heapUsed,
    retainedArrayBuffers: after.arrayBuffers - before.arrayBuffers,
    retainedCombined: after.heapUsed - before.heapUsed + after.arrayBuffers - before.arrayBuffers }));
} else {
  const evidence = { createdAt: new Date().toISOString(), node: process.version, v8: process.versions.v8,
    platform: process.platform, arch: process.arch, cpu: os.cpus()[0]?.model,
    sourceSha256: crypto.createHash('sha256').update(fs.readFileSync(path.join(root, 'src/ui/document-search.js'))).digest('hex'),
    scope: 'Fresh Node process per sample; 5 rounds; <=1 MiB input; heap plus ArrayBuffer retained deltas, not peak memory or UI performance. Small signed deltas may contain GC noise.', groups: [] };
  const median = (rows, key) => rows.map(row => row[key]).sort((a,b) => a-b)[Math.floor(rows.length / 2)];
  for (const size of [65536,1048576]) for (const scenario of ['dense','C','none']) for (const name of ['findMatches','createMatchIndex']) {
    const samples = [];
    for (let round = 0; round < 5; round++) {
      const child = spawnSync(process.execPath, ['--expose-gc', __filename, '--sample', String(size), scenario, name], { cwd: root, encoding: 'utf8', timeout: 30000 });
      if (child.error || child.status !== 0) throw child.error || Error(child.stderr || 'Sample failed');
      samples.push(JSON.parse(child.stdout));
    }
    const group = { size, scenario, name, samples, median: Object.fromEntries(['ms','retainedHeap','retainedArrayBuffers','retainedCombined'].map(key => [key, median(samples,key)])) };
    evidence.groups.push(group); console.log(JSON.stringify({ size, scenario, name, count: samples[0].count, median: group.median }));
  }
  const directory = path.join(root, 'test-output', 'search-index-benchmark-' + Date.now());
  fs.mkdirSync(directory, { recursive: true });
  const output = path.join(directory, 'results.json'); fs.writeFileSync(output, JSON.stringify(evidence, null, 2) + '\n');
  console.log('Evidence: ' + output);
}
