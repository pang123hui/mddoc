'use strict';

// Clean Markdown formatting commands for CM6 EditorView.
function wrapInline(view, before, after = before, placeholder = '') {
  const { state } = view;
  const sel = state.selection.main;
  const doc = state.doc;
  const selected = doc.sliceString(sel.from, sel.to);

  // Toggle off if already wrapped immediately outside selection.
  if (
    sel.from >= before.length &&
    sel.to + after.length <= doc.length &&
    doc.sliceString(sel.from - before.length, sel.from) === before &&
    doc.sliceString(sel.to, sel.to + after.length) === after
  ) {
    view.dispatch({
      changes: [
        { from: sel.from - before.length, to: sel.from, insert: '' },
        { from: sel.to, to: sel.to + after.length, insert: '' },
      ],
      selection: { anchor: sel.from - before.length, head: sel.to - before.length },
      userEvent: 'input',
    });
    return true;
  }

  // Toggle off if selected text itself begins & ends with markers.
  if (
    selected.length >= before.length + after.length &&
    selected.startsWith(before) &&
    selected.endsWith(after)
  ) {
    const inner = selected.slice(before.length, selected.length - after.length);
    view.dispatch({
      changes: { from: sel.from, to: sel.to, insert: inner },
      selection: { anchor: sel.from, head: sel.from + inner.length },
      userEvent: 'input',
    });
    return true;
  }

  const content = selected || placeholder;
  const insert = before + content + after;
  view.dispatch({
    changes: { from: sel.from, to: sel.to, insert },
    selection: {
      anchor: sel.from + before.length,
      head: sel.from + before.length + content.length,
    },
    userEvent: 'input',
  });
  return true;
}

function toggleLinePrefix(view, prefix, regex) {
  const { state } = view;
  const { from, to } = state.selection.main;
  const startLine = state.doc.lineAt(from).number;
  const endLine = state.doc.lineAt(to).number;
  const lines = [];
  for (let n = startLine; n <= endLine; n++) lines.push(state.doc.line(n));
  const allMatch = lines.every(l => regex.test(l.text));
  const changes = [];
  lines.forEach((line, idx) => {
    if (allMatch) {
      const m = line.text.match(regex);
      if (m) changes.push({ from: line.from, to: line.from + m[0].length, insert: '' });
    } else {
      const actualPrefix = typeof prefix === 'function' ? prefix(idx) : prefix;
      changes.push({ from: line.from, to: line.from, insert: actualPrefix });
    }
  });
  view.dispatch({ changes, userEvent: 'input' });
  return true;
}

function setHeadingLevel(view, level) {
  const clamped = Math.max(1, Math.min(6, Number(level) || 1));
  const { state } = view;
  const line = state.doc.lineAt(state.selection.main.head);
  const match = line.text.match(/^(#{1,6})\s+/);
  const desired = '#'.repeat(clamped) + ' ';
  if (match && match[1].length === clamped) {
    view.dispatch({
      changes: { from: line.from, to: line.from + match[0].length, insert: '' },
      userEvent: 'input',
    });
  } else if (match) {
    view.dispatch({
      changes: { from: line.from, to: line.from + match[0].length, insert: desired },
      userEvent: 'input',
    });
  } else {
    view.dispatch({
      changes: { from: line.from, to: line.from, insert: desired },
      userEvent: 'input',
    });
  }
  return true;
}

function insertCodeBlock(view) {
  const { state } = view;
  const sel = state.selection.main;
  const selected = state.doc.sliceString(sel.from, sel.to);
  const before = sel.from > 0 && state.doc.sliceString(sel.from - 1, sel.from) !== '\n' ? '\n' : '';
  const after = sel.to < state.doc.length && state.doc.sliceString(sel.to, sel.to + 1) !== '\n' ? '\n' : '';
  const body = selected || '';
  const insert = `${before}\`\`\`\n${body}\n\`\`\`${after}`;
  const cursor = sel.from + before.length + 4 + body.length;
  view.dispatch({
    changes: { from: sel.from, to: sel.to, insert },
    selection: { anchor: cursor },
    userEvent: 'input',
  });
  return true;
}

function insertLink(view) {
  const { state } = view;
  const sel = state.selection.main;
  const selected = state.doc.sliceString(sel.from, sel.to);
  if (/^https?:\/\/\S+$/i.test(selected)) {
    const insert = `[链接文字](${selected})`;
    view.dispatch({
      changes: { from: sel.from, to: sel.to, insert },
      selection: { anchor: sel.from + 1, head: sel.from + 5 },
      userEvent: 'input',
    });
  } else {
    const label = selected || '链接文字';
    const insert = `[${label}](https://)`;
    const urlStart = sel.from + label.length + 3;
    view.dispatch({
      changes: { from: sel.from, to: sel.to, insert },
      selection: { anchor: urlStart, head: urlStart + 8 },
      userEvent: 'input',
    });
  }
  return true;
}

function insertTable(view) {
  const { state } = view;
  const sel = state.selection.main;
  const before = sel.from > 0 && state.doc.sliceString(sel.from - 1, sel.from) !== '\n' ? '\n\n' : '';
  const table = '| 列 1 | 列 2 | 列 3 |\n| --- | --- | --- |\n| 内容 | 内容 | 内容 |\n';
  const insert = before + table;
  view.dispatch({
    changes: { from: sel.from, to: sel.to, insert },
    selection: { anchor: sel.from + before.length + 2, head: sel.from + before.length + 5 },
    userEvent: 'input',
  });
  return true;
}

export function execFormatCommand(view, name, arg) {
  if (!view || view.state.readOnly || view.composing) return false;
  switch (name) {
    case 'headings': return setHeadingLevel(view, arg || 2);
    case 'bold': return wrapInline(view, '**', '**', '');
    case 'italic': return wrapInline(view, '*', '*', '');
    case 'strike': return wrapInline(view, '~~', '~~', '');
    case 'inline-code': return wrapInline(view, '`', '`', '');
    case 'quote': return toggleLinePrefix(view, '> ', /^>\s?/);
    case 'list': return toggleLinePrefix(view, '- ', /^[-*+]\s+/);
    case 'ordered-list': return toggleLinePrefix(view, idx => `${idx + 1}. `, /^\d+\.\s+/);
    case 'check': return toggleLinePrefix(view, '- [ ] ', /^[-*+]\s+\[[ xX]\]\s+/);
    case 'code': return insertCodeBlock(view);
    case 'link': return insertLink(view);
    case 'table': return insertTable(view);
    default: return false;
  }
}
