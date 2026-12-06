'use strict';
// Unintegrated experiment. Transport and synchronous apply are injected; no DOM/IPC.
const freeze = value => {
  if (value && typeof value === 'object') { Object.values(value).forEach(freeze); Object.freeze(value); }
  return value;
};
const copy = value => freeze(JSON.parse(JSON.stringify(value)));
const versionCounters = ['PageRevision', 'DocumentGeneration', 'PathRevision', 'ContentRevision', 'SessionRevision', 'InteractionRevision'];
const receiptKeys = ['DocumentId','DocumentGeneration','ContentRevision','SessionRevision','RecoveryRevision','PasteApplications','CandidateId'];
const safeCounter = n => Number.isSafeInteger(n) && n >= 0;
function validVersion(v) {
  return v && ['StoreId','DocumentId'].every(k => typeof v[k] === 'string' && v[k].length > 0) &&
    versionCounters.every(k => safeCounter(v[k])) &&
    v.ContentRevision < Number.MAX_SAFE_INTEGER && v.SessionRevision < Number.MAX_SAFE_INTEGER;
}
const viewKeys = ['epoch', 'editorId', 'documentId', 'documentGeneration', 'revision', 'mode', 'focused', 'ime', 'selection', 'markdown', 'ir'];
function view(value) {
  for (const key of viewKeys) if (value?.[key] === undefined) throw Error('incomplete-view');
  if (!['epoch','documentGeneration','revision'].every(k => safeCounter(value[k]))) throw Error('invalid-view-version');
  return copy(Object.fromEntries(viewKeys.map(key => [key, value[key]])));
}
function route({formats, fileCount, supported, rejection}) {
  if (!Array.isArray(formats) || formats.length !== 1 || formats[0] !== 'text/plain' || fileCount !== 0 || !supported) return 'passThrough';
  return rejection ? 'reject' : 'own';
}
function create({transport, capture, apply}) {
  let state = 'idle', token, candidateId, candidate, snapshot, version, cancelled = false;
  let sequence = 0, commitSent = false, applied = false, applyAttempted = false, receipt, reason;
  const requests = new Map();
  const result = () => copy({state, token: token ?? null, candidateId: candidateId ?? null, receipt: receipt ?? null, reason: reason ?? null, applied, applyAttempted});
  function current() { try { return JSON.stringify(view(capture())) === JSON.stringify(snapshot); } catch { return false; } }
  function resync(why) { state = 'needs-resync'; reason = why; }
  function uncertain(kind) {
    if (state === 'applied' || state === 'needs-resync' || ['cancelled','expired','rejected'].includes(state)) return;
    state = commitSent ? 'commit-unknown' : kind === 'prepare' ? 'prepare-unknown' : 'cancel-unknown';
    reason = 'transport-outcome-unknown';
  }
  function receive(request, reply) {
    if (request.delivered) return; request.delivered = true;
    if (!reply || typeof reply.State !== 'string') { uncertain(request.kind); return; }
    if (request.kind === 'prepare' && reply.State === 'Prepared') {
      if (typeof reply.Token !== 'string' || !reply.Token || typeof reply.CandidateId !== 'string' || !reply.CandidateId) { uncertain('prepare'); return; }
      token = reply.Token; candidateId = reply.CandidateId;
      if (cancelled || !current() || state === 'prepare-unknown') { cancelled = true; state = 'cancelling'; send('cancel', {Token: token}); }
      else state = 'prepared';
      return;
    }
    if (reply.State !== 'Unknown' && request.kind !== 'prepare' && (reply.Token !== token || reply.CandidateId !== candidateId)) { uncertain(request.kind); return; }
    if (reply.State === 'Committed') {
      const r = reply.Receipt;
      if (!commitSent || !r || Object.keys(r).length !== receiptKeys.length || !receiptKeys.every(k => Object.hasOwn(r,k)) || r.CandidateId !== candidateId || r.DocumentId !== version.DocumentId || r.DocumentGeneration !== version.DocumentGeneration ||
          !['ContentRevision','SessionRevision','RecoveryRevision','PasteApplications'].every(k => safeCounter(r[k]) && r[k] > 0) ||
          r.ContentRevision !== version.ContentRevision + 1 || r.SessionRevision !== version.SessionRevision + 1) { resync('invalid-commit-receipt'); return; }
      if (receipt && !receiptKeys.every(k => receipt[k] === r[k])) { resync('conflicting-commit-receipt'); return; }
      receipt = copy(Object.fromEntries(receiptKeys.map(k => [k,r[k]])));
      if (applyAttempted || state === 'needs-resync') return;
      if (['cancelled','expired','rejected'].includes(state)) { resync('contradictory-terminal-result'); return; }
      if (cancelled || !current()) { resync('host-committed-local-view-changed'); return; }
      // Mark before calling: even a throw/partial apply must never be retried.
      applyAttempted = true;
      try {
        if (apply(candidate, snapshot, receipt) !== true) { state = 'needs-resync'; reason = 'apply-not-confirmed'; }
        else { applied = true; state = 'applied'; }
      } catch { state = 'needs-resync'; reason = 'apply-failed'; }
      return;
    }
    if (receipt || state === 'applied' || state === 'needs-resync') return;
    if (['cancelled','expired','rejected'].includes(state)) return;
    if (['Cancelled','Expired','Rejected'].includes(reply.State)) { state = reply.State.toLowerCase(); reason = reply.Error || null; return; }
    if (reply.State === 'Unknown') { resync(commitSent ? 'commit-outcome-unrecoverable' : 'ticket-unknown'); return; }
    // A status snapshot of Prepared does not prove an earlier in-flight commit cannot run.
    if (reply.State === 'Prepared') { if (commitSent) state = 'commit-unknown'; return; }
    uncertain(request.kind);
  }
  function send(kind, payload) {
    if (sequence >= 32) { resync('request-budget'); return null; }
    const id = ++sequence, request = {id, kind, delivered: false}; requests.set(id, request);
    try { Promise.resolve(transport(kind, copy(payload), id)).then(r => receive(request, r), () => uncertain(kind)); }
    catch { uncertain(kind); }
    return id;
  }
  return Object.freeze({
    start(decision, input) {
      if (state !== 'idle') throw Error('single-transaction-instance');
      if (decision === 'passThrough' || decision === 'reject') { state = decision; return result(); }
      if (decision !== 'own') throw Error('invalid-route');
      // Validate before JSON copying, which would silently turn nonfinite numbers into null.
      if (!validVersion(input?.version)) { state = 'rejected'; reason = 'invalid-host-version'; return result(); }
      try { snapshot = view(capture()); } catch { state = 'rejected'; reason = 'invalid-view'; return result(); }
      version = copy(input.version); candidate = copy(input.candidate);
      if (!snapshot.focused || snapshot.ime || snapshot.mode !== 'rich' || snapshot.documentId !== version.DocumentId || snapshot.documentGeneration !== version.DocumentGeneration) { state = 'rejected'; reason = 'ineligible-view'; return result(); }
      state = 'preparing'; send('prepare', {Version: version, Candidate: candidate}); return result();
    },
    commit() {
      if (state !== 'prepared' || commitSent) return result();
      if (!current()) return this.cancel();
      commitSent = true; state = 'committing'; send('commit', {Token: token, CandidateId: candidateId}); return result();
    },
    cancel() {
      if (['idle','passThrough','reject','cancelled','expired','rejected','applied','needs-resync'].includes(state)) return result();
      cancelled = true;
      if (!token) { state = 'cancelling'; return result(); }
      if (commitSent) { state = 'commit-unknown'; send('status', {Token: token}); }
      else { state = 'cancelling'; send('cancel', {Token: token}); }
      return result();
    },
    query() {
      if (token && ['commit-unknown','cancel-unknown','cancelling'].includes(state)) send('status', {Token: token});
      return result();
    },
    timeout(id) { const request = requests.get(id); if (request && !request.delivered) uncertain(request.kind); return result(); },
    inspect: result
  });
}
module.exports = Object.freeze({create, route});
