'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {create} = require('../webview2/paste-transaction-coordinator');
const {WireClient, FaultTransport, encodeRequest, decodeEnvelope, MAX_LINE_BYTES} = require('./wire-client');
const [dotnet, dll, reportPath] = process.argv.slice(2);
if (!dotnet || !dll || !reportPath) throw Error('usage: node wire-test.js DOTNET HOST_DLL REPORT');
let assertions = 0;
const check = new Proxy(assert, {get(target, key) {
  const value = target[key];
  return typeof value === 'function' ? (...args) => { assertions++; return value(...args); } : value;
}});
const tests = [];
const test = (name, fn) => tests.push({name, fn});
const tick = () => new Promise(resolve => setImmediate(resolve));
async function until(predicate) {
  const end = Date.now() + 5000;
  while (!predicate()) {
    if (Date.now() >= end) throw Error('test-observation-timeout');
    await new Promise(resolve => setTimeout(resolve, 2));
  }
  await tick();
}
const candidate = () => ({Markdown: '\uFEFF# after\r\n中文 e\u0301 😀\nlast\n', Ir: '<p>中文 e\u0301 😀</p>', Selection: '{"anchor":1,"focus":1}'});
async function harness(host, behavior = () => true) {
  const before = await host.request('reset', {DocumentId: 'doc', Text: 'before\r\n中文 😀\n'});
  const live = {epoch: 1, editorId: 'synthetic-editor', documentId: 'doc', documentGeneration: before.Version.DocumentGeneration,
    revision: before.ContentRevision, mode: 'rich', focused: true, ime: false,
    selection: {anchor: 1, focus: 1}, markdown: before.Text, ir: '<p>before</p>'};
  const input = {version: before.Version, candidate: candidate()};
  const faults = new FaultTransport(host), applications = [];
  const coordinator = create({capture: () => live, transport: faults.transport, apply(...args) {
    applications.push(args);
    const ok = behavior();
    if (ok === true) live.markdown = args[0].Markdown;
    return ok;
  }});
  const c = coordinator;
  const last = () => faults.calls.at(-1);
  async function begin() { c.start('own', input); await until(() => c.inspect().state !== 'preparing'); check.equal(c.inspect().state, 'prepared'); }
  async function received(call = last()) { await until(() => call.received); return call; }
  return {host, before, live, input, faults, applications, c, last, begin, received};
}
function singleAttempt(h, prepareCount = 1, commitCount = 1) {
  check.equal(h.faults.calls.filter(x => x.kind === 'prepare').length, prepareCount);
  check.equal(h.faults.calls.filter(x => x.kind === 'commit').length, commitCount);
  const token = h.c.inspect().token;
  for (const call of h.faults.calls.filter(x => x.kind !== 'prepare')) check.equal(call.payload.Token, token);
}
async function noApplication(h, expectedText = h.before.Text) {
  const state = await h.host.request('snapshot');
  check.equal(h.applications.length, 0);
  check.equal(state.PasteApplications, 0);
  check.equal(state.HostPasteApplications, 0);
  check.equal(state.Text, expectedText);
  return state;
}

test('real prepare/commit/status/cancel preserve Unicode and apply exactly once', async (host, evidence) => {
  const h = await harness(host); evidence.h = h;
  await h.begin();
  const prepared = await host.request('snapshot');
  check.equal(prepared.Text, h.before.Text);
  check.equal(prepared.ContentRevision, h.before.ContentRevision);
  check.equal(prepared.SessionRevision, h.before.SessionRevision);
  check.equal(prepared.Dirty, false);
  check.equal(prepared.Retention.PreparedCount, 1);
  const original = {...h.input.candidate};
  h.input.candidate.Markdown = 'mutated caller input';
  h.c.commit(); h.c.commit(); await h.received();
  check.equal(h.c.inspect().state, 'applied');
  check.equal(h.applications.length, 1);
  check.equal(h.live.markdown, original.Markdown);
  check.equal(Object.isFrozen(h.applications[0][0]), true);
  const state = await host.request('snapshot'), result = h.c.inspect();
  check.equal(state.Text, original.Markdown);
  check.equal(state.Utf8Bytes, Buffer.byteLength(original.Markdown));
  check.equal(state.ContentRevision, h.before.ContentRevision + 1);
  check.equal(state.SessionRevision, h.before.SessionRevision + 1);
  check.equal(state.RecoveryRevision, 1);
  check.equal(state.HostRecoveryRevision, 1);
  check.equal(state.PasteApplications, 1);
  check.equal(state.HostPasteApplications, 1);
  check.equal(state.Dirty, true);
  check.equal(state.Retention.PreparedPayloadBytes, 0);
  for (const kind of ['status', 'cancel', 'commit']) {
    const payload = kind === 'commit' ? {Token: result.token, CandidateId: result.candidateId} : {Token: result.token};
    const reply = await host.request(kind, payload);
    check.equal(reply.State, 'Committed');
    check.deepEqual(reply.Receipt, result.receipt);
  }
  const after = await host.request('snapshot');
  check.deepEqual(after, state);
  singleAttempt(h);
});

test('lost actual commit reply recovers only by same-token status', async (host, evidence) => {
  const h = await harness(host); evidence.h = h; await h.begin();
  h.faults.next('commit', {dropReply: true}); h.c.commit();
  const commit = await h.received();
  check.equal(commit.actualReply.State, 'Committed');
  check.equal(commit.delivered, false);
  h.c.timeout(commit.id); check.equal(h.c.inspect().state, 'commit-unknown');
  h.c.commit(); h.c.query(); await h.received();
  check.equal(h.last().kind, 'status');
  check.equal(h.c.inspect().state, 'applied');
  check.equal(h.applications.length, 1);
  check.equal((await host.request('snapshot')).PasteApplications, 1);
  singleAttempt(h);
});

test('newer committed status precedes late actual commit reply without reapply', async (host, evidence) => {
  const h = await harness(host); evidence.h = h; await h.begin();
  h.faults.next('commit', {holdReply: true}); h.c.commit(); const commit = await h.received();
  h.c.timeout(commit.id); h.c.query(); await h.received();
  check.equal(h.c.inspect().state, 'applied');
  h.faults.releaseReply(commit); await tick();
  check.equal(h.c.inspect().state, 'applied'); check.equal(h.applications.length, 1);
  check.deepEqual(commit.actualReply.Receipt, h.last().actualReply.Receipt);
  singleAttempt(h);
});

for (const preparedFirst of [true, false]) test('actual Prepared status reordered ' + (preparedFirst ? 'before' : 'after') + ' commit result', async (host, evidence) => {
  const h = await harness(host); evidence.h = h; await h.begin();
  h.faults.next('commit', {holdRequest: true}); h.c.commit(); const commit = h.last();
  check.equal(commit.sent, false);
  h.c.timeout(commit.id);
  h.faults.next('status', {holdReply: true}); h.c.query(); const status = await h.received();
  check.equal(status.actualReply.State, 'Prepared');
  if (preparedFirst) {
    h.faults.releaseReply(status); await tick();
    check.equal(h.c.inspect().state, 'commit-unknown'); h.c.commit();
    check.equal(commit.sent, false);
  }
  h.faults.releaseRequest(commit); await h.received(commit);
  check.equal(commit.actualReply.State, 'Committed');
  check.equal(h.c.inspect().state, 'applied');
  if (!preparedFirst) { h.faults.releaseReply(status); await tick(); }
  check.equal(h.c.inspect().state, 'applied');
  check.equal(h.applications.length, 1);
  singleAttempt(h);
});

test('cancel during delayed prepare cancels the actual late ticket', async (host, evidence) => {
  const h = await harness(host); evidence.h = h;
  h.faults.next('prepare', {holdReply: true}); h.c.start('own', h.input); const prepare = await h.received();
  h.c.cancel(); check.equal(h.c.inspect().state, 'cancelling');
  h.faults.releaseReply(prepare); await until(() => h.c.inspect().state === 'cancelled');
  check.equal(h.last().kind, 'cancel'); check.equal(h.last().actualReply.State, 'Cancelled');
  await noApplication(h); singleAttempt(h, 1, 0);
});

test('prepare timeout releases late real candidate through cancellation', async (host, evidence) => {
  const h = await harness(host); evidence.h = h;
  h.faults.next('prepare', {holdReply: true}); h.c.start('own', h.input); const prepare = await h.received();
  h.c.timeout(prepare.id); check.equal(h.c.inspect().state, 'prepare-unknown');
  h.c.query(); check.equal(h.faults.calls.length, 1);
  h.faults.releaseReply(prepare); await until(() => h.c.inspect().state === 'cancelled');
  const state = await noApplication(h); check.equal(state.Retention.PreparedPayloadBytes, 0);
  singleAttempt(h, 1, 0);
});

test('lost actual cancel response resolves by status without commit', async (host, evidence) => {
  const h = await harness(host); evidence.h = h; await h.begin();
  h.faults.next('cancel', {dropReply: true}); h.c.cancel(); const cancel = await h.received();
  check.equal(cancel.actualReply.State, 'Cancelled');
  h.c.timeout(cancel.id); check.equal(h.c.inspect().state, 'cancel-unknown');
  h.c.query(); await h.received(); check.equal(h.c.inspect().state, 'cancelled');
  await noApplication(h); singleAttempt(h, 1, 0);
});

test('real host change between prepare and commit rejects stale candidate', async (host, evidence) => {
  const h = await harness(host); evidence.h = h; await h.begin();
  check.equal((await host.request('change', {Version: h.before.Version, Text: 'new host input'})).Applied, true);
  h.c.commit(); await h.received();
  check.equal(h.c.inspect().state, 'rejected'); check.equal(h.c.inspect().reason, 'stale-version');
  const state = await noApplication(h, 'new host input'); check.equal(state.ContentRevision, 1);
  const stale = await host.request('change', {Version: h.before.Version, Text: 'stale flush'});
  check.equal(stale.Applied, false); check.equal(stale.Error, 'stale-version');
  check.equal((await host.request('snapshot')).Text, 'new host input');
  singleAttempt(h);
});

test('stale captured interaction version rejects prepare on actual core', async (host, evidence) => {
  const h = await harness(host); evidence.h = h; await host.request('invalidate');
  h.c.start('own', h.input); await h.received();
  check.equal(h.c.inspect().state, 'rejected'); check.equal(h.c.inspect().reason, 'stale-version');
  await noApplication(h); singleAttempt(h, 1, 0);
});

test('local new input before commit cancels rather than overwriting', async (host, evidence) => {
  const h = await harness(host); evidence.h = h; await h.begin();
  h.live.markdown = 'new local input'; h.live.revision++; h.live.epoch++;
  h.c.commit(); await h.received(); check.equal(h.c.inspect().state, 'cancelled');
  check.equal(h.live.markdown, 'new local input'); await noApplication(h);
  singleAttempt(h, 1, 0);
});

test('local new input after host commit is preserved with retained receipt', async (host, evidence) => {
  const h = await harness(host); evidence.h = h; await h.begin();
  h.faults.next('commit', {holdReply: true}); h.c.commit(); const commit = await h.received();
  h.live.markdown = 'unsaved local typing'; h.live.revision++;
  h.faults.releaseReply(commit); await tick();
  check.equal(h.c.inspect().state, 'needs-resync');
  check.equal(h.c.inspect().reason, 'host-committed-local-view-changed');
  check.deepEqual(h.c.inspect().receipt, commit.actualReply.Receipt);
  check.equal(h.live.markdown, 'unsaved local typing'); check.equal(h.applications.length, 0);
  check.equal((await host.request('snapshot')).PasteApplications, 1);
  singleAttempt(h);
});

test('cancel after sent commit queries actual status and never applies locally', async (host, evidence) => {
  const h = await harness(host); evidence.h = h; await h.begin();
  h.faults.next('commit', {holdReply: true}); h.c.commit(); const commit = await h.received();
  h.c.cancel(); await h.received(); check.equal(h.last().kind, 'status');
  h.faults.releaseReply(commit); await tick();
  check.equal(h.c.inspect().state, 'needs-resync'); check.equal(h.applications.length, 0);
  check.equal(h.faults.calls.some(c => c.kind === 'cancel'), false);
  check.equal((await host.request('snapshot')).PasteApplications, 1);
  singleAttempt(h);
});

test('actual prepared expiry and later terminal eviction never replay', async (host, evidence) => {
  const h = await harness(host); evidence.h = h; await h.begin();
  await host.request('advance', {Milliseconds: 30000});
  h.c.commit(); await h.received();
  check.equal(h.c.inspect().state, 'expired'); check.equal(h.last().actualReply.State, 'Expired');
  const state = await noApplication(h); check.equal(state.Retention.PreparedPayloadBytes, 0);
  await host.request('advance', {Milliseconds: 120000});
  check.equal((await host.request('status', {Token: h.c.inspect().token})).State, 'Unknown');
  h.c.commit(); h.c.query(); singleAttempt(h);
});

test('committed receipt evicted before status is Unknown, not permission to repaste', async (host, evidence) => {
  const h = await harness(host); evidence.h = h; await h.begin();
  h.faults.next('commit', {holdReply: true}); h.c.commit(); const commit = await h.received();
  h.c.timeout(commit.id); await host.request('advance', {Milliseconds: 120000});
  h.c.query(); await h.received();
  check.equal(h.last().actualReply.State, 'Unknown');
  check.equal(h.c.inspect().state, 'needs-resync');
  check.equal(h.c.inspect().reason, 'commit-outcome-unrecoverable');
  h.faults.releaseReply(commit); await tick();
  check.equal(h.c.inspect().state, 'needs-resync'); check.equal(h.applications.length, 0);
  check.deepEqual(h.c.inspect().receipt, commit.actualReply.Receipt);
  h.c.commit(); h.c.query();
  check.equal((await host.request('snapshot')).PasteApplications, 1);
  singleAttempt(h);
});

test('failed synchronous apply is attempted once across two real receipts', async (host, evidence) => {
  const h = await harness(host, () => { throw Error('synthetic apply failure'); }); evidence.h = h; await h.begin();
  h.faults.next('commit', {holdReply: true}); h.c.commit(); const commit = await h.received();
  h.c.timeout(commit.id); h.c.query(); await h.received();
  h.faults.releaseReply(commit); await tick();
  check.equal(h.c.inspect().state, 'needs-resync'); check.equal(h.c.inspect().reason, 'apply-failed');
  check.equal(h.applications.length, 1); check.equal(h.c.inspect().applied, false);
  check.equal((await host.request('snapshot')).PasteApplications, 1);
  singleAttempt(h);
});

test('wire enum strings and safe integer boundaries are explicit in both runtimes', async (host, evidence) => {
  const h = await harness(host); evidence.h = h;
  const checks = await host.request('codecSelfTest'); check.equal(checks.Checks.length, 15);
  const max = Number.MAX_SAFE_INTEGER;
  const boundary = {...h.before.Version, PageRevision: max, DocumentGeneration: max, PathRevision: max,
    ContentRevision: max - 1, SessionRevision: max - 1, InteractionRevision: max};
  check.deepEqual(await host.request('probeVersion', {Version: boundary}), boundary);
  // Reaches the REAL core intact, then correctly rejects the intentionally stale version.
  h.input.version = boundary; h.live.documentGeneration = max;
  h.c.start('own', h.input); await h.received();
  check.equal(h.c.inspect().state, 'rejected'); check.equal(h.c.inspect().reason, 'stale-version');
  for (const value of [max, max + 1, -1, 1.5, NaN, Infinity]) {
    const invalid = {...h.before.Version, ContentRevision: value};
    const c = create({transport: () => { throw Error('must-not-send'); }, capture: () => h.live, apply: () => true});
    check.equal(c.start('own', {version: invalid, candidate: candidate()}).reason, 'invalid-host-version');
  }
  await noApplication(h);
});

test('strict host parser rejects unsupported fields, casing, nulls, numbers and framing', async (host, evidence) => {
  const h = await harness(host); evidence.h = h;
  const base = {RequestId: 700, Kind: 'prepare', Payload: {Version: h.before.Version, Candidate: candidate()}};
  const probes = [];
  for (const RequestId of [0, -1, Number.MAX_SAFE_INTEGER + 1, "1", null]) probes.push(JSON.stringify({...base, RequestId}));
  const clone = () => JSON.parse(JSON.stringify(base));
  let value = clone(); value.Payload.Version.contentRevision = value.Payload.Version.ContentRevision; delete value.Payload.Version.ContentRevision; probes.push(JSON.stringify(value));
  value = clone(); delete value.Payload.Candidate.Selection; probes.push(JSON.stringify(value));
  value = clone(); value.Payload.Candidate.Extra = 'no'; probes.push(JSON.stringify(value));
  value = clone(); value.Payload.Candidate.Markdown = null; probes.push(JSON.stringify(value));
  value = clone(); value.Payload.Version.ContentRevision = null; probes.push(JSON.stringify(value));
  value = clone(); value.Payload.Version.ContentRevision = '0'; probes.push(JSON.stringify(value));
  value = clone(); value.Payload.Version.ContentRevision = Number.MAX_SAFE_INTEGER; probes.push(JSON.stringify(value));
  value = clone(); value.Payload.Version.PageRevision = Number.MAX_SAFE_INTEGER + 1; probes.push(JSON.stringify(value));
  value = clone(); value.Kind = 0; probes.push(JSON.stringify(value));
  value = clone(); value.Kind = 'Prepare'; probes.push(JSON.stringify(value));
  value = clone(); value.Payload.Version.PageRevision = -1; probes.push(JSON.stringify(value));
  probes.push(JSON.stringify(base).replace('"PageRevision":1', '"PageRevision":1.0'));
  probes.push(JSON.stringify(base).replace('"PageRevision":1', '"PageRevision":1e0'));
  probes.push(JSON.stringify(base).replace('"PageRevision":1', '"PageRevision":1,"PageRevision":1'));
  value = clone(); value.Payload.Candidate.Markdown = '\uD800'; probes.push(JSON.stringify(value));
  probes.push('{"RequestId":700,"Kind":"snapshot","Payload":' + '['.repeat(20) + '0' + ']'.repeat(20) + '}');
  probes.push('{"RequestId":700,"Kind":"snapshot","Payload":{}');
  for (const probe of probes) {
    const result = await host.raw(Buffer.from(probe + '\n'));
    check.equal(typeof result.ProtocolError, 'string'); check.equal(result.Reply, null);
  }
  const invalidUtf8 = await host.raw(Buffer.from([0xc0, 0xaf, 10]));
  check.equal(invalidUtf8.ProtocolError, 'invalid-utf8');
  const over = await host.raw(Buffer.from(' '.repeat(MAX_LINE_BYTES + 1) + '\n'));
  check.equal(over.ProtocolError, 'line-too-large');
  const after = await noApplication(h); check.deepEqual(after, h.before);
  // Stream resynchronizes after rejected complete lines, then a real transaction still works.
  await h.begin(); h.c.commit(); await h.received(); check.equal(h.c.inspect().state, 'applied');
});

test('JS serialization rejects unsupported values and incompatible actual-reply encodings', async (host, evidence) => {
  const h = await harness(host); evidence.h = h; await h.begin();
  const actual = h.last().actualReply;
  const envelope = {RequestId: 1, Kind: 'prepare', Reply: actual, ProtocolError: null};
  check.equal(decodeEnvelope(JSON.stringify(envelope)).Reply.State, 'Prepared');
  // Negative codec probes mutate captured real envelopes only. Fault roundtrips above never fabricate replies.
  for (const state of [0, '0', 'prepared', 'NotAState', null]) {
    check.throws(() => decodeEnvelope(JSON.stringify({...envelope, Reply: {...actual, State: state}})));
  }
  check.throws(() => decodeEnvelope(JSON.stringify({...envelope, Reply: {...actual, Extra: true}})));
  const wrong = {...actual}; delete wrong.State; wrong.state = 'Prepared';
  check.throws(() => decodeEnvelope(JSON.stringify({...envelope, Reply: wrong})));
  for (const unsupported of [undefined, NaN, Infinity, 1.5, -1, Number.MAX_SAFE_INTEGER + 1, 1n, () => 1, Symbol('x'), new Date(), '\uD800']) {
    check.throws(() => encodeRequest({RequestId: 1, Kind: 'probe', Payload: {Unsupported: unsupported}}));
  }
  const cyclic = {}; cyclic.self = cyclic;
  check.throws(() => encodeRequest({RequestId: 1, Kind: 'probe', Payload: cyclic}));
  check.throws(() => encodeRequest({RequestId: 1, Kind: 'probe', Payload: {Text: 'x'.repeat(MAX_LINE_BYTES)}}));
  h.c.cancel(); await h.received(); await noApplication(h);
});

test('bounded error envelopes survive oversized Kind and escaped Unicode responses', async (host, evidence) => {
  const h = await harness(host); evidence.h = h;
  for (const kind of ['k'.repeat(65480), '界'.repeat(10000)]) {
    const bytes = Buffer.from(JSON.stringify({RequestId: 800, Kind: kind, Payload: {}}) + '\n');
    check.equal(bytes.length <= MAX_LINE_BYTES + 1, true);
    const error = await host.raw(bytes);
    check.equal(error.ProtocolError, 'unsupported-kind');
    check.equal(error.Kind, null);
    check.equal(Buffer.byteLength(JSON.stringify(error)) < 512, true);
  }
  const expanded = await host.raw(Buffer.from(JSON.stringify({RequestId: 801, Kind: 'reset',
    Payload: {DocumentId: 'doc', Text: '界'.repeat(6000)}}) + '\n'));
  check.equal(expanded.ProtocolError, 'response-too-large');
  check.equal(expanded.Kind, null);
  check.equal(expanded.Reply, null);
  // The failed reply is not rollback: reset occurred, so establish a new fixture explicitly.
  const restored = await host.request('reset', {DocumentId: 'doc', Text: 'restored fixture'});
  const frame = JSON.stringify({RequestId: 802, Kind: 'snapshot', Payload: {}});
  const exactLimit = Buffer.from(frame + ' '.repeat(MAX_LINE_BYTES - Buffer.byteLength(frame)) + '\n');
  const accepted = await host.raw(exactLimit);
  check.equal(accepted.ProtocolError, null);
  check.deepEqual(accepted.Reply, restored);
  const over = await host.raw(Buffer.from(' '.repeat(MAX_LINE_BYTES + 1) + '\n'));
  check.equal(over.ProtocolError, 'line-too-large');
  check.deepEqual(await host.request('snapshot'), restored);
  // Derive an exact 64 KiB ASCII response from the real host, without fabricating a reply.
  let id = 'doc';
  const reset = async (count, documentId) => host.raw(Buffer.from(JSON.stringify({RequestId: 901, Kind: 'reset',
    Payload: {DocumentId: documentId, Text: 'x'.repeat(count)}}) + '\n'));
  const baseline = await reset(30000, id);
  check.equal(baseline.ProtocolError, null);
  const room = MAX_LINE_BYTES - Buffer.byteLength(JSON.stringify(baseline));
  if (room % 2) id += 'x'; // DocumentId occurs once in the response.
  const exactResponse = await reset(30000 + Math.floor(room / 2), id);
  check.equal(exactResponse.ProtocolError, null);
  check.equal(Buffer.byteLength(JSON.stringify(exactResponse)), MAX_LINE_BYTES);
});
async function main() {
  const startedAt = new Date().toISOString(), results = [];
  let failed = false;
  for (const {name, fn} of tests) {
    const host = new WireClient(dotnet, dll), evidence = {};
    const before = assertions, start = Date.now();
    const result = {name, passed: false};
    let watchdog;
    try {
      await Promise.race([fn(host, evidence), new Promise((_, reject) => {
        watchdog = setTimeout(() => reject(Error('test-deadline')), 25000);
      })]);
      result.passed = true;
    } catch (error) { result.error = error.stack; failed = true; }
    finally {
      clearTimeout(watchdog);
      try { result.hostExit = await host.close(); } catch (error) { result.passed = false; result.cleanupError = error.message; failed = true; }
    }
    result.assertions = assertions - before; result.durationMs = Date.now() - start;
    result.transcript = host.transcript;
    if (evidence.h) result.transport = evidence.h.faults.evidence();
    results.push(result);
    console.log((result.passed ? 'PASS ' : 'FAIL ') + name + ' (' + result.assertions + ')');
    if (!result.passed) console.error(result.error || result.cleanupError);
  }
  const repo = path.resolve(__dirname, '../..');
  const sourcePaths = ['prototypes/webview2/PasteTransactionCore.cs', 'prototypes/webview2/paste-transaction-coordinator.js',
    ...fs.readdirSync(__dirname).filter(name => /\.(cs|js|csproj|ps1|Config|md)$/.test(name)).map(name => 'prototypes/webview2-paste-wire-tests/' + name)];
  const sources = Object.fromEntries(sourcePaths.map(file => [file, crypto.createHash('sha256').update(fs.readFileSync(path.join(repo, file))).digest('hex')]));
  const report = {startedAt, finishedAt: new Date().toISOString(), passed: !failed, groups: results.length,
    assertions, node: process.version, hostAssemblySha256: crypto.createHash('sha256').update(fs.readFileSync(dll)).digest('hex'),
    scope: 'Synthetic cross-language process wire only; not product IPC, DOM/history, clipboard, durable recovery, or security acceptance.',
    protocol: {lineBytes: MAX_LINE_BYTES, enums: 'exact string names', fields: 'PascalCase, exact schemas', counters: 'nonnegative JS safe integers; content/session require safe successor'},
    sources, results};
  fs.mkdirSync(path.dirname(reportPath), {recursive: true});
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n', 'utf8');
  console.log(JSON.stringify({passed: !failed, groups: results.length, assertions, report: reportPath}));
  if (failed) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });