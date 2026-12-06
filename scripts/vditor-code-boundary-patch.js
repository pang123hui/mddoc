'use strict';
const crypto = require('node:crypto');
const {patchVditorLoader, expectedSha256} = require('./vditor-loader-patch');
const keyupAnchor = 'this.element.addEventListener("keyup",(function(n){if(!n.isComposing&&!(0,d.yl)(n))';

// Vditor renders code twice. Ctrl+End can land in the disposable preview;
// input there is ignored by Lute. Redirect only that collapsed navigation to
// the existing editable source, without synthesizing keys or changing text.
function repairCodeBoundaryCaret(root, event) {
  if (event.isComposing || event.shiftKey || event.altKey ||
      !(event.ctrlKey || event.metaKey) || event.key !== 'End') return false;
  const document = root.ownerDocument;
  if (document.activeElement !== root) return false;
  const selection = document.defaultView.getSelection();
  if (!selection?.rangeCount || !selection.isCollapsed || !root.contains(selection.focusNode)) return false;
  const element = selection.focusNode.nodeType === 1 ? selection.focusNode : selection.focusNode.parentElement;
  const preview = element?.closest('pre.vditor-ir__preview');
  const block = preview?.parentElement;
  if (!block || block.getAttribute('data-type') !== 'code-block') return false;
  const source = preview.previousElementSibling;
  const code = source?.firstElementChild;
  if (!source?.classList.contains('vditor-ir__marker--pre') || code?.tagName !== 'CODE') return false;
  const walker = document.createTreeWalker(code, 4); // SHOW_TEXT
  let node, last;
  while ((node = walker.nextNode())) last = node;
  // No invented marker or paragraph for an unsupported/empty DOM shape.
  if (!last) return false;
  const range = document.createRange();
  // Lute's terminal newline is the code display sentinel, not a new line to add.
  // Keep it intact and position at the end of the preceding source content.
  range.setStart(last, last.data.length - (last.data.endsWith('\n') ? 1 : 0));
  range.collapse(true);
  block.classList.add('vditor-ir__node--expand');
  block.classList.remove('vditor-ir__node--hidden');
  selection.removeAllRanges();
  selection.addRange(range);
  code.scrollIntoView({block: 'nearest'});
  // A code element can be taller than the viewport. Reveal the actual caret,
  // not merely one edge of the code box, without changing the selection.
  let rect = range.getBoundingClientRect();
  // Chromium returns a zero collapsed rect on an empty preformatted line.
  // Measure its existing LF's line box using a detached Range; never move the
  // actual selection or insert a placeholder just to obtain geometry.
  if (!rect.height && last.data[range.startOffset] === '\n') {
    const line = range.cloneRange();
    line.setEnd(last, range.startOffset + 1);
    rect = line.getBoundingClientRect();
  }
  const box = root.getBoundingClientRect();
  if (rect.height > 0) {
    if (rect.bottom > box.bottom - 4) root.scrollTop += rect.bottom - box.bottom + 4;
    else if (rect.top < box.top + 4) root.scrollTop += rect.top - box.top - 4;
  }
  return true;
}

function installCodeBoundaryRepair(root, repair) {
  let pending = null;
  const clear = () => { pending = null; };
  root.addEventListener('keydown', event => {
    clear();
    if (event.defaultPrevented || event.isComposing || event.shiftKey || event.altKey ||
        !(event.ctrlKey || event.metaKey) || event.key !== 'End' ||
        root.ownerDocument.activeElement !== root) return;
    const selection = root.ownerDocument.defaultView.getSelection();
    if (selection?.rangeCount && root.contains(selection.focusNode) && root.contains(selection.anchorNode)) {
      pending = {origin: selection.focusNode, first: root.firstChild, last: root.lastChild, event};
    }
  }, true);
  root.addEventListener('keyup', event => {
    if (!pending || !['End', 'Control', 'Meta'].includes(event.key)) return;
    const intent = pending;
    clear();
    // A source rebuild invalidates the captured navigation intent.
    if (!root.contains(intent.origin) || root.firstChild !== intent.first || root.lastChild !== intent.last || intent.event.defaultPrevented || event.isComposing || event.shiftKey || event.altKey) return;
    repair(root, {key: 'End', ctrlKey: true});
  }, true);
  root.addEventListener('pointerdown', clear, true);
  root.addEventListener('blur', clear);
  root.addEventListener('compositionstart', clear, true);
}
function readCodeCopyText(code, original = code) {
  const parent = original.parentElement;
  return parent?.tagName === 'PRE' && parent.classList.contains('vditor-ir__preview')
    ? code.textContent : code.innerText;
}
function patchVditorCodeBoundary(bytes) {
  if (crypto.createHash('sha256').update(bytes).digest('hex') !== expectedSha256) {
    throw Error('Vditor code-boundary input changed; review the caret repair before building.');
  }
  let source = patchVditorLoader(bytes);
  if (source.split(keyupAnchor).length !== 2) throw Error('Vditor code-boundary patch must match exactly once.');
  // IR preview content may be skipped by content-visibility. innerText then
  // becomes empty even though the code exists. Preserve upstream handling of
  // non-IR contexts and its chroma line-number removal before reading the clone.
  const codeAnchor = 'var n,o,a,s=e.innerText;';
  const chromaAnchor = ')),s=l.innerText}else s.endsWith';
  if (source.split(codeAnchor).length !== 2 || source.split(chromaAnchor).length !== 2) {
    throw Error('Vditor IR copy-text patch must match exactly once.');
  }
  source = source.replace(codeAnchor, 'var n,o,a,s=(' + readCodeCopyText.toString() + ')(e);');
  source = source.replace(chromaAnchor, ')),s=(' + readCodeCopyText.toString() + ')(l,e)}else s.endsWith');
  return source.replace(keyupAnchor,
    '(' + installCodeBoundaryRepair.toString() + ')(t.element,(' + repairCodeBoundaryCaret.toString() + '));' + keyupAnchor);
}
module.exports = {patchVditorCodeBoundary, repairCodeBoundaryCaret, installCodeBoundaryRepair, readCodeCopyText, expectedSha256, keyupAnchor};