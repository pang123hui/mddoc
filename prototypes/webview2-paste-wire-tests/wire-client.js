'use strict';
// Test-only, owned child process. No product process, browser, clipboard or networking.
const {spawn} = require('node:child_process');
const MAX_LINE_BYTES = 65536;
const states = ['Prepared', 'Committed', 'Cancelled', 'Expired', 'Rejected', 'Unknown'];
const versionKeys = ['StoreId', 'PageRevision', 'DocumentId', 'DocumentGeneration', 'PathRevision', 'ContentRevision', 'SessionRevision', 'InteractionRevision'];
const receiptKeys = ['DocumentId', 'DocumentGeneration', 'ContentRevision', 'SessionRevision', 'RecoveryRevision', 'PasteApplications', 'CandidateId'];
const counter = value => Number.isSafeInteger(value) && value >= 0;
function shape(value, keys) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).length !== keys.length || !keys.every(k => Object.hasOwn(value, k))) throw Error('unsupported-fields');
}
function jsonValue(value, depth = 0, seen = new Set()) {
  if (depth > 16) throw Error('json-depth');
  if (value === null || typeof value === 'boolean') return;
  if (typeof value === 'string') {
    if (!value.isWellFormed()) throw Error('invalid-unicode');
    return;
  }
  if (typeof value === 'number') {
    if (!counter(value)) throw Error('unsafe-counter');
    return;
  }
  if (typeof value !== 'object' || seen.has(value)) throw Error('unsupported-json-value');
  if (!Array.isArray(value) && Object.getPrototypeOf(value) !== Object.prototype) throw Error('plain-json-required');
  seen.add(value);
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== 'string') throw Error('unsupported-json-key');
    if (Array.isArray(value) && key === 'length') continue;
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor.enumerable || !Object.hasOwn(descriptor, 'value')) throw Error('plain-json-required');
    jsonValue(descriptor.value, depth + 1, seen);
  }
  seen.delete(value);
}
function version(value) {
  shape(value, versionKeys);
  if (!['StoreId', 'DocumentId'].every(k => typeof value[k] === 'string' && value[k].length) ||
      !versionKeys.filter(k => !['StoreId', 'DocumentId'].includes(k)).every(k => counter(value[k])) ||
      value.ContentRevision === Number.MAX_SAFE_INTEGER || value.SessionRevision === Number.MAX_SAFE_INTEGER) throw Error('invalid-version');
}
function encodeRequest(request) {
  jsonValue(request);
  shape(request, ['RequestId', 'Kind', 'Payload']);
  if (!counter(request.RequestId) || !request.RequestId || typeof request.Kind !== 'string') throw Error('invalid-envelope');
  if (request.Kind === 'prepare') {
    shape(request.Payload, ['Version', 'Candidate']);
    version(request.Payload.Version);
    shape(request.Payload.Candidate, ['Markdown', 'Ir', 'Selection']);
    if (!Object.values(request.Payload.Candidate).every(v => typeof v === 'string')) throw Error('invalid-candidate');
  }
  const bytes = Buffer.from(JSON.stringify(request), 'utf8');
  if (bytes.length > MAX_LINE_BYTES) throw Error('line-too-large');
  return Buffer.concat([bytes, Buffer.from('\n')]);
}
function decodeEnvelope(text) {
  const envelope = JSON.parse(text);
  jsonValue(envelope);
  shape(envelope, ['RequestId', 'Kind', 'Reply', 'ProtocolError']);
  if (envelope.RequestId !== null && (!counter(envelope.RequestId) || !envelope.RequestId)) throw Error('invalid-request-id');
  if (envelope.Kind !== null && typeof envelope.Kind !== 'string') throw Error('invalid-kind');
  if (envelope.ProtocolError !== null) {
    if (typeof envelope.ProtocolError !== 'string' || envelope.Reply !== null) throw Error('invalid-error-envelope');
    return envelope;
  }
  if (['prepare', 'commit', 'cancel', 'status'].includes(envelope.Kind)) {
    const reply = envelope.Reply;
    shape(reply, ['State', 'Token', 'CandidateId', 'Error', 'Receipt']);
    if (!states.includes(reply.State)) throw Error('enum-name-required');
    for (const key of ['Token', 'CandidateId', 'Error'])
      if (reply[key] !== null && typeof reply[key] !== 'string') throw Error('invalid-reply-string');
    if (reply.Receipt !== null) {
      shape(reply.Receipt, receiptKeys);
      if (reply.State !== 'Committed' || !['DocumentId', 'CandidateId'].every(k => typeof reply.Receipt[k] === 'string') ||
          !receiptKeys.filter(k => !['DocumentId', 'CandidateId'].includes(k)).every(k => counter(reply.Receipt[k]))) throw Error('invalid-receipt');
    } else if (reply.State === 'Committed') throw Error('missing-receipt');
  }
  return envelope;
}
class WireClient {
  constructor(dotnet, dll) {
    this.child = spawn(dotnet, [dll], {stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true});
    this.pending = new Map();
    this.sequence = 0;
    this.buffer = Buffer.alloc(0);
    this.stderr = '';
    this.transcript = [];
    this.closed = false;
    this.child.stderr.on('data', b => { this.stderr = (this.stderr + b.toString('utf8')).slice(-4096); });
    this.child.on('error', e => this.fail(e));
    this.child.stdin.on('error', e => this.fail(e));
    this.exit = new Promise(resolve => this.child.once('exit', (code, signal) => {
      this.closed = true;
      this.fail(Error('host-exited:' + code + ':' + signal + ':' + this.stderr));
      resolve({code, signal});
    }));
    this.child.stdout.on('data', chunk => {
      try {
        // Never retain more than one bounded line, even for a malicious/no-newline peer.
        while (chunk.length) {
          const newline = chunk.indexOf(10);
          const part = newline < 0 ? chunk : chunk.subarray(0, newline);
          if (this.buffer.length + part.length > MAX_LINE_BYTES) throw Error('host-line-too-large');
          this.buffer = Buffer.concat([this.buffer, part]);
          if (newline < 0) break;
          const text = new TextDecoder('utf-8', {fatal: true}).decode(this.buffer);
          this.buffer = Buffer.alloc(0);
          const envelope = decodeEnvelope(text);
          this.transcript.push({direction: 'reply', envelope});
          const pending = this.pending.get(envelope.RequestId) || this.rawPending;
          if (!pending) throw Error('uncorrelated-response');
          if (!pending.raw && envelope.Kind !== pending.kind) throw Error('response-kind-mismatch');
          this.pending.delete(envelope.RequestId);
          if (pending.raw) this.rawPending = null;
          pending.resolve(envelope);
          chunk = chunk.subarray(newline + 1);
        }
      } catch (e) { this.fail(e); }
    });
  }
  fail(error) {
    for (const pending of this.pending.values()) pending.reject(error);
    this.pending.clear();
    if (this.rawPending) { this.rawPending.reject(error); this.rawPending = null; }
  }
  request(kind, payload = {}) {
    const request = {RequestId: ++this.sequence, Kind: kind, Payload: payload};
    const bytes = encodeRequest(request);
    this.transcript.push({direction: 'request', envelope: request});
    return new Promise((resolve, reject) => {
      if (this.closed) { reject(Error('host-closed')); return; }
      this.pending.set(request.RequestId, {kind, resolve, reject});
      this.child.stdin.write(bytes);
    }).then(envelope => {
      if (envelope.ProtocolError) throw Error('host-protocol:' + envelope.ProtocolError);
      return envelope.Reply;
    });
  }
  // Malformed-input probes only. No concurrent normal requests while this is pending.
  raw(bytes) {
    if (this.pending.size || this.rawPending) throw Error('raw-probe-must-be-exclusive');
    this.transcript.push({direction: 'raw-probe', bytes: bytes.length});
    return new Promise((resolve, reject) => {
      this.rawPending = {raw: true, resolve, reject};
      this.child.stdin.write(bytes);
    });
  }
  async close() {
    this.child.stdin.end();
    let timer;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => { this.child.kill(); reject(Error('owned-host-exit-timeout')); }, 5000);
    });
    try {
      const result = await Promise.race([this.exit, timeout]);
      if (result.code !== 0 || this.buffer.length) throw Error('host-unclean-exit');
      return result;
    } finally { clearTimeout(timer); }
  }
}
class FaultTransport {
  constructor(host) { this.host = host; this.calls = []; this.rules = []; }
  next(kind, rule) { this.rules.push({kind, ...rule}); }
  transport = (kind, payload, id) => {
    const index = this.rules.findIndex(rule => rule.kind === kind);
    const rule = index < 0 ? {} : this.rules.splice(index, 1)[0];
    const call = {kind, payload, id, rule, sent: false, received: false, delivered: false};
    this.calls.push(call);
    return new Promise((resolve, reject) => {
      call.resolve = resolve; call.reject = reject;
      if (!rule.holdRequest) this.releaseRequest(call);
    });
  };
  releaseRequest(call) {
    if (call.sent) throw Error('request-already-sent');
    call.sent = true;
    this.host.request(call.kind, call.payload).then(reply => {
      call.actualReply = reply; call.received = true;
      if (!call.rule.holdReply && !call.rule.dropReply) this.releaseReply(call);
    }, error => { call.error = error.message; call.received = true; call.reject(error); });
  }
  releaseReply(call) {
    if (!call.received || call.error || call.delivered) throw Error('no-undelivered-real-reply');
    call.delivered = true;
    call.resolve(call.actualReply);
  }
  evidence() {
    return this.calls.map(({kind, payload, id, rule, sent, received, delivered, actualReply, error}) =>
      ({kind, payload, id, rule, sent, received, delivered, actualReply, error}));
  }
}
module.exports = {WireClient, FaultTransport, encodeRequest, decodeEnvelope, version, MAX_LINE_BYTES};