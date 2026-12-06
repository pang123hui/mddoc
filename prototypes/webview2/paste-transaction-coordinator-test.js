'use strict';
const assert = require('node:assert/strict');
const {create, route} = require('./paste-transaction-coordinator');
const tick = async () => { await Promise.resolve(); await Promise.resolve(); };
const token = 'paste-test-ticket', candidateId = 'sha256:synthetic';
const prepared = {State: 'Prepared', Token: token, CandidateId: candidateId};
const committed = {...prepared, State: 'Committed', Receipt: {DocumentId: 'doc', DocumentGeneration: 1, ContentRevision: 2, SessionRevision: 3, RecoveryRevision: 1, PasteApplications: 1, CandidateId: candidateId}};
function harness(behavior = () => true) {
  const live = {epoch: 1, editorId: 'editor', documentId: 'doc', documentGeneration: 1, revision: 0, mode: 'rich', focused: true, ime: false, selection: {anchor: 1, focus: 2}, markdown: 'before', ir: '<p>before</p>'};
  const calls = [], applications = [];
  const input = {version: {StoreId:'store',PageRevision:1,DocumentId:'doc',DocumentGeneration:1,PathRevision:0,ContentRevision:1,SessionRevision:2,InteractionRevision:1}, candidate: {Markdown: 'after', Ir: '<p>after</p>', Selection: '{}'}};
  const c = create({capture: () => live, transport(kind, payload, id) {
    return new Promise((resolve, reject) => calls.push({kind, payload, id, resolve, reject}));
  }, apply(...args) { applications.push(args); const ok = behavior(); if (ok === true) live.markdown = args[0].Markdown; return ok; }});
  const reply = async (i, value) => { calls[i].resolve(value); await tick(); };
  const begin = async () => { c.start('own', input); await reply(0, prepared); assert.equal(c.inspect().state, 'prepared'); };
  return {c, live, calls, applications, input, reply, begin};
}
const tests = [];
const test = (name, fn) => tests.push({name, fn});
test('routing never acquires unsupported formats or context', () => {
  for (const data of [{formats:['text/html']}, {formats:['text/plain','text/html']}, {fileCount:1}, {supported:false}]) assert.equal(route({formats:['text/plain'],fileCount:0,supported:true,...data}), 'passThrough');
  assert.equal(route({formats:['text/plain'],fileCount:0,supported:true,rejection:'session-budget'}), 'reject');
  for (const decision of ['passThrough','reject']) { const h=harness(); h.c.start(decision); assert.equal(h.calls.length,0); assert.equal(h.applications.length,0); assert.throws(()=>h.c.start('own',h.input)); }
});
test('one commit one synchronous application, immutable captured inputs', async () => {
  const h=harness(); await h.begin(); h.input.candidate.Markdown='tampered'; h.c.commit(); h.c.commit(); assert.equal(h.calls.length,2);
  await h.reply(1,committed); assert.equal(h.live.markdown,'after'); assert.equal(h.applications.length,1); assert.equal(h.c.inspect().state,'applied');
  assert(Object.isFrozen(h.applications[0][0])); assert(Object.isFrozen(h.applications[0][1].selection));
  h.c.query(); h.c.cancel(); assert.equal(h.calls.length,2);
});
test('preparation stale on every view dimension including ABA epoch', async () => {
  const mutations=[v=>v.epoch++,v=>v.editorId='new',v=>v.documentId='other',v=>v.documentGeneration++,v=>v.revision++,v=>v.mode='source',v=>v.focused=false,v=>v.ime=true,v=>v.selection.focus++,v=>v.markdown+='new',v=>v.ir+='new'];
  for(const mutate of mutations){const h=harness();h.c.start('own',h.input);mutate(h.live);await h.reply(0,prepared);assert.equal(h.calls[1].kind,'cancel');assert.equal(h.applications.length,0);assert.notEqual(h.c.inspect().state,'prepared');}
});
test('cancel before prepared token cancels late ticket without commit',async()=>{
  const h=harness();h.c.start('own',h.input);h.c.cancel();await h.reply(0,prepared);assert.equal(h.calls[1].kind,'cancel');await h.reply(1,{...prepared,State:'Cancelled'});assert.equal(h.c.inspect().state,'cancelled');assert.equal(h.applications.length,0);
});
test('prepare timeout does not allocate new ticket; late prepared is cancelled',async()=>{
  const h=harness();h.c.start('own',h.input);h.c.timeout(1);assert.equal(h.c.inspect().state,'prepare-unknown');h.c.query();assert.equal(h.calls.length,1);await h.reply(0,prepared);assert.equal(h.calls[1].kind,'cancel');
});
test('stale before commit sends cancel only',async()=>{
  const h=harness();await h.begin();h.live.revision++;h.c.commit();assert.equal(h.calls[1].kind,'cancel');assert.equal(h.applications.length,0);
});
test('lost commit response queried with same token, duplicate results apply once',async()=>{
  const h=harness();await h.begin();h.c.commit();h.c.timeout(2);assert.equal(h.c.inspect().state,'commit-unknown');h.c.commit();h.c.query();assert.equal(h.calls[2].kind,'status');assert.deepEqual(h.calls[2].payload,{Token:token});await h.reply(2,committed);await h.reply(1,committed);assert.equal(h.applications.length,1);assert.equal(h.c.inspect().state,'applied');assert.equal(h.calls.filter(x=>x.kind==='prepare').length,1);assert.equal(h.calls.filter(x=>x.kind==='commit').length,1);
});
test('out-of-order Prepared status cannot authorize recommit',async()=>{
  const h=harness();await h.begin();h.c.commit();h.c.timeout(2);h.c.query();await h.reply(2,prepared);assert.equal(h.c.inspect().state,'commit-unknown');h.c.commit();assert.equal(h.calls.length,3);await h.reply(1,committed);assert.equal(h.applications.length,1);
});
test('late Prepared status after committed cannot regress result',async()=>{
  const h=harness();await h.begin();h.c.commit();h.c.timeout(2);h.c.query();await h.reply(1,committed);await h.reply(2,prepared);assert.equal(h.c.inspect().state,'applied');assert.equal(h.applications.length,1);
});
test('postcommit local typing is preserved and requires resync',async()=>{
  const h=harness();await h.begin();h.c.commit();h.live.markdown='new local input';h.live.revision++;await h.reply(1,committed);assert.equal(h.c.inspect().state,'needs-resync');assert.equal(h.c.inspect().receipt.ContentRevision,2);assert.equal(h.live.markdown,'new local input');assert.equal(h.applications.length,0);
});
test('cancel after commit queries only and committed result requires resync',async()=>{
  const h=harness();await h.begin();h.c.commit();h.c.cancel();assert.equal(h.calls[2].kind,'status');await h.reply(2,committed);await h.reply(1,committed);assert.equal(h.c.inspect().state,'needs-resync');assert.equal(h.applications.length,0);assert.equal(h.live.markdown,'before');
});
test('throwing or unconfirmed apply attempted once without rollback',async()=>{
  for(const behavior of [()=>{throw Error('apply fault');},()=>false,()=>Promise.resolve(true)]){const h=harness(behavior);await h.begin();h.c.commit();h.c.timeout(2);h.c.query();await h.reply(1,committed);await h.reply(2,committed);assert.equal(h.c.inspect().state,'needs-resync');assert.equal(h.applications.length,1);assert.equal(h.c.inspect().applyAttempted,true);assert.equal(h.c.inspect().applied,false);}
});
test('evicted terminal Unknown requires resync, late receipt never replays',async()=>{
  const h=harness();await h.begin();h.c.commit();h.c.timeout(2);h.c.query();await h.reply(2,{State:'Unknown',Error:'unknown-ticket'});assert.equal(h.c.inspect().state,'needs-resync');h.c.commit();h.c.query();await h.reply(1,committed);assert.equal(h.c.inspect().receipt.ContentRevision,2);assert.equal(h.applications.length,0);assert.equal(h.calls.length,3);
});
test('definite host rejection or expiry has no fallback or apply',async()=>{
  for(const State of ['Rejected','Expired']){const h=harness();await h.begin();h.c.commit();await h.reply(1,{...prepared,State,Error:'test'});h.c.commit();h.c.query();assert.equal(h.applications.length,0);assert.equal(h.calls.length,2);assert.equal(h.c.inspect().state,State.toLowerCase());}
});
test('cancel response lost followed by status resolves same token',async()=>{
  const h=harness();await h.begin();h.c.cancel();h.c.timeout(2);assert.equal(h.c.inspect().state,'cancel-unknown');h.c.query();await h.reply(2,{...prepared,State:'Cancelled'});await h.reply(1,{...prepared,State:'Cancelled'});assert.equal(h.c.inspect().state,'cancelled');assert.equal(h.applications.length,0);
});
test('transport rejection is ambiguous not permission to replay',async()=>{
  const h=harness();await h.begin();h.c.commit();h.calls[1].reject(Error('lost'));await tick();assert.equal(h.c.inspect().state,'commit-unknown');h.c.commit();assert.equal(h.calls.length,2);
});
test('mismatched token and receipt never apply',async()=>{
  const h=harness();await h.begin();h.c.commit();await h.reply(1,{...committed,Token:'wrong'});assert.equal(h.c.inspect().state,'commit-unknown');h.c.query();await h.reply(2,{...committed,Receipt:{...committed.Receipt,DocumentId:'other'}});assert.equal(h.c.inspect().state,'needs-resync');assert.equal(h.applications.length,0);
});
test('request retention is bounded and no automatic polling',async()=>{
  const h=harness();await h.begin();h.c.commit();h.c.timeout(2);for(let i=0;i<40;i++)h.c.query();assert.equal(h.calls.length,32);assert.equal(h.c.inspect().state,'needs-resync');assert.equal(h.calls.filter(x=>x.kind==='commit').length,1);
});
test('older Prepared status cannot revive any definite terminal',async()=>{
  for(const State of ['Cancelled','Rejected','Expired']){const h=harness();await h.begin();h.c.commit();h.c.timeout(2);h.c.query();await h.reply(1,{...prepared,State});await h.reply(2,prepared);assert.equal(h.c.inspect().state,State.toLowerCase());h.c.commit();assert.equal(h.calls.length,3);assert.equal(h.applications.length,0);}
});
test('conflicting receipt after application exposes resync without reapply',async()=>{
  const h=harness();await h.begin();h.c.commit();h.c.timeout(2);h.c.query();await h.reply(1,committed);await h.reply(2,{...committed,Receipt:{...committed.Receipt,RecoveryRevision:2}});assert.equal(h.c.inspect().state,'needs-resync');assert.equal(h.c.inspect().reason,'conflicting-commit-receipt');assert.equal(h.applications.length,1);assert.equal(h.live.markdown,'after');
});
test('timeout of older request cannot downgrade newer definite outcome',async()=>{
  for(const State of ['Committed','Cancelled','Rejected','Expired']){const h=harness();await h.begin();h.c.commit();h.c.timeout(2);h.c.query();await h.reply(2,State==='Committed'?committed:{...prepared,State});const prior=h.c.inspect().state;h.c.timeout(2);assert.equal(h.c.inspect().state,prior);}
});
test('invalid captured host versions reject before transport including increment overflow',()=>{
  for(const key of ['PageRevision','DocumentGeneration','PathRevision','ContentRevision','SessionRevision','InteractionRevision'])for(const n of [-1,0.5,NaN,Infinity,-Infinity,Number.MAX_SAFE_INTEGER+1,'1',null,undefined]){const h=harness();h.input.version[key]=n;h.c.start('own',h.input);assert.equal(h.c.inspect().state,'rejected');assert.equal(h.calls.length,0);assert.equal(h.applications.length,0);}
  for(const key of ['ContentRevision','SessionRevision']){const h=harness();h.input.version[key]=Number.MAX_SAFE_INTEGER;h.c.start('own',h.input);assert.equal(h.c.inspect().reason,'invalid-host-version');assert.equal(h.calls.length,0);}
  for(const key of ['StoreId','DocumentId']){const h=harness();delete h.input.version[key];h.c.start('own',h.input);assert.equal(h.calls.length,0);assert.equal(h.c.inspect().state,'rejected');}
});
test('old replayed skipped unsafe and nonfinite receipt revisions require resync without apply',async()=>{
  for(const key of ['ContentRevision','SessionRevision'])for(const n of [0,1,999,Number.MAX_SAFE_INTEGER,Number.MAX_SAFE_INTEGER+1,NaN,Infinity,-Infinity,0.5,'2',null,undefined]){const h=harness();await h.begin();h.c.commit();await h.reply(1,{...committed,Receipt:{...committed.Receipt,[key]:n}});assert.equal(h.c.inspect().state,'needs-resync',key+':'+n);assert.equal(h.c.inspect().reason,'invalid-commit-receipt');assert.equal(h.applications.length,0);assert.equal(h.live.markdown,'before');}
  const h=harness();await h.begin();h.c.commit();await h.reply(1,{...committed,Receipt:{...committed.Receipt,SessionRevision:2}});assert.equal(h.c.inspect().state,'needs-resync');assert.equal(h.applications.length,0);
});
test('largest safely incrementable revision accepts exact successor only',async()=>{
  const h=harness();h.input.version.ContentRevision=h.input.version.SessionRevision=Number.MAX_SAFE_INTEGER-1;await h.begin();h.c.commit();await h.reply(1,{...committed,Receipt:{...committed.Receipt,ContentRevision:Number.MAX_SAFE_INTEGER,SessionRevision:Number.MAX_SAFE_INTEGER}});assert.equal(h.c.inspect().state,'applied');assert.equal(h.applications.length,1);
});
test('nonfinite or unsafe renderer snapshot versions reject before transport',()=>{
  for(const key of ['epoch','documentGeneration','revision'])for(const n of [NaN,Infinity,Number.MAX_SAFE_INTEGER+1,-1,0.5]){const h=harness();h.live[key]=n;h.c.start('own',h.input);assert.equal(h.c.inspect().state,'rejected');assert.equal(h.calls.length,0);}
});
test('zero or unsafe recovery/application counters cannot be honest commit receipts',async()=>{
  for(const key of ['RecoveryRevision','PasteApplications'])for(const n of [0,-1,NaN,Infinity,Number.MAX_SAFE_INTEGER+1]){const h=harness();await h.begin();h.c.commit();await h.reply(1,{...committed,Receipt:{...committed.Receipt,[key]:n}});assert.equal(h.c.inspect().state,'needs-resync');assert.equal(h.applications.length,0);}
});
test('receipt schema is strict but key order has no semantic meaning',async()=>{
  const h=harness();await h.begin();h.c.commit();h.c.timeout(2);h.c.query();await h.reply(1,committed);await h.reply(2,{...committed,Receipt:Object.fromEntries(Object.entries(committed.Receipt).reverse())});assert.equal(h.c.inspect().state,'applied');assert.equal(h.applications.length,1);
  for(const malformed of [{...committed.Receipt,FutureRevision:1},Object.fromEntries(Object.entries(committed.Receipt).filter(([key])=>key!=='RecoveryRevision'))]){const x=harness();await x.begin();x.c.commit();await x.reply(1,{...committed,Receipt:malformed});assert.equal(x.c.inspect().state,'needs-resync');assert.equal(x.applications.length,0);}
});
(async()=>{for(const t of tests){await t.fn();console.log('PASS '+t.name);}console.log(`${tests.length} deterministic coordinator groups passed; no product integration, clipboard, GUI or network.`);})().catch(error=>{console.error(error);process.exitCode=1;});
