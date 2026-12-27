'use strict';

const MarkdownIt = require('markdown-it');
const { profile: tableProfile } = require('./ui/table-layout');
const {
  Document, Packer, Paragraph, TextRun, ExternalHyperlink, ImageRun,
  Table, TableRow, TableCell, TableLayoutType, HeadingLevel, WidthType, BorderStyle,
  LevelFormat, AlignmentType,
} = require('docx');

const PAGE_WIDTH=11906,PAGE_HEIGHT=16838,PAGE_MARGIN=1440,FONT_HALF_POINTS=22;
const CONTENT_WIDTH=PAGE_WIDTH-2*PAGE_MARGIN;
const parser = require('./ui/callout-markdown').install(new MarkdownIt({ html: false, linkify: false, typographer: false }));
const HEADINGS = [null, HeadingLevel.HEADING_1, HeadingLevel.HEADING_2,
  HeadingLevel.HEADING_3, HeadingLevel.HEADING_4, HeadingLevel.HEADING_5, HeadingLevel.HEADING_6];

function safeLink(value) {
  return /^(https?:\/\/|mailto:)/i.test(value || '') && !/[\u0000-\u0020]/.test(value);
}

function localImage(value) {
  return typeof value === 'string' && value.length > 0 &&
    !/^[\\/]{2}/.test(value) && !/[\u0000-\u001f]/.test(value) &&
    (!/^[a-z][a-z\d+.-]*:/i.test(value) || /^[a-z]:[\\/]/i.test(value));
}

function imageType(data) {
  if (data.length >= 8 && data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'png';
  if (data.length >= 3 && data[0] === 255 && data[1] === 216 && data[2] === 255) return 'jpg';
  return null;
}

/**
 * Export offline Markdown as editable Word content. No file or network access is
 * performed here. resolveImage is the caller-controlled local-image capability.
 * Mermaid and mathematical notation are preserved as readable source, not rendered.
 * Unavailable/remote images are represented by their alternative text.
 */
async function markdownToDocx(markdown, options = {}) {
  if (typeof markdown !== 'string') throw new TypeError('Markdown must be a string');
  const tokens = parser.parse(markdown, {});
  const numbering = [];
  let listId = 0;

  async function inline(children = [], base = {}, inlineOptions = {}) {
    const output = [];
    const format = { ...base };
    const counts = { bold: 0, italics: 0, strike: 0 };
    let link = null;
    let checkTaskPrefix = inlineOptions.taskList === true;
    function push(run) { (link ? link.children : output).push(run); }
    function flushLink() {
      if (!link) return;
      output.push(...(safeLink(link.url) ? [new ExternalHyperlink({ link: link.url, children: link.children })] : link.children));
      link = null;
    }
    for (const token of children) {
      const mark = { strong: 'bold', em: 'italics', s: 'strike' }[token.type.replace(/_(open|close)$/, '')];
      if (mark && /_(open|close)$/.test(token.type)) {
        checkTaskPrefix = false;
        counts[mark] += token.nesting;
        format[mark] = Boolean(base[mark] || counts[mark] > 0);
      } else if (token.type === 'link_open') {
        checkTaskPrefix = false;
        flushLink();
        link = { url: token.attrGet('href') || '', children: [] };
      } else if (token.type === 'link_close') {
        flushLink();
      } else if (token.type === 'image') {
        checkTaskPrefix = false;
        const src = token.attrGet('src');
        let resolved;
        if (localImage(src) && typeof options.resolveImage === 'function') {
          try { resolved = await options.resolveImage(src); } catch (_) { /* Preserve alternative text. */ }
        }
        const data = resolved && (Buffer.isBuffer(resolved.data) || resolved.data instanceof Uint8Array)
          ? Buffer.from(resolved.data) : null;
        const type = data && imageType(data);
        if (type && Number.isFinite(resolved.width) && resolved.width > 0 && Number.isFinite(resolved.height) && resolved.height > 0) {
          const scale = Math.min(1, 600 / resolved.width, 800 / resolved.height);
          push(new ImageRun({ type, data, transformation: {
            width: Math.max(1, Math.round(resolved.width * scale)), height: Math.max(1, Math.round(resolved.height * scale)),
          }, altText: { title: token.content || 'Image', description: token.content || 'Image', name: token.content || 'Image' } }));
        } else {
          push(new TextRun({ ...format, text: `[${token.content || 'Image'}]`, italics: true, color: '777777' }));
        }
      } else if (token.type === 'softbreak' || token.type === 'hardbreak') {
        checkTaskPrefix = false;
        push(new TextRun({ ...format, text: '', break: 1 }));
      } else if (token.type === 'code_inline') {
        checkTaskPrefix = false;
        push(new TextRun({ ...format, text: token.content, font: 'Consolas', shading: { fill: 'F1F3F5' } }));
      } else if (token.content) {
        let text = token.content;
        if (checkTaskPrefix) {
          checkTaskPrefix = false;
          const task = /^\[([ xX])\](?:\s+|$)/.exec(text);
          if (task) {
            const rest = text.slice(task[0].length);
            const symbol = task[1].toLowerCase() === 'x' ? '☑' : '☐';
            text = rest ? `${symbol} ${rest}` : symbol;
          }
        }
        push(new TextRun({ ...format, text }));
      }
    }
    flushLink();
    return output;
  }

  const lists = [];
  let quoteDepth = 0, calloutDepth = 0;
  function isTaskInline(children = []) {
    const first = children[0];
    return !!(first && first.type === 'text' && /^\[([ xX])\](?:\s+|$)/.test(first.content || ''));
  }
  function paragraphOptions({ suppressBullet = false } = {}) {
    const props = { spacing: { after: 160, line: 300 } };
    const list = lists[lists.length - 1];
    if (list && list.pending) {
      if (suppressBullet) props.indent = { left: lists.length * 720, hanging: 300 };
      else props.numbering = { reference: list.reference, level: Math.min(lists.length - 1, 8) };
      list.pending = false;
    } else if (list) {
      props.indent = { left: lists.length * 720 };
    }
    if (quoteDepth) {
      props.indent = { left: (lists.length * 720) + quoteDepth * 360 };
      props.border = { left: { style: BorderStyle.SINGLE, size: 14, color: 'B6C2CF', space: 10 } };
    }
    if (calloutDepth) {
      props.shading = { fill: 'FFF8E7' };
      props.border = { ...props.border, left: { style: BorderStyle.SINGLE, size: 16, color: 'B89035', space: 10 } };
    }
    return props;
  }

  async function tableAt(start) {
    const rows = [];
    let cells = [];
    let cellText = [];
    let cellContent = [];
    let header = false;
    let hasMedia = false;
    let alignment;
    let i = start + 1;
    for (; i < tokens.length && tokens[i].type !== 'table_close'; i++) {
      const token = tokens[i];
      if (token.type === 'tr_open') cells = [];
      if (token.type === 'thead_open') header = true;
      if (token.type === 'thead_close') header = false;
      if (token.type === 'th_open' || token.type === 'td_open') {
        cellContent = [];
        cellText = [];
        const style = token.attrGet('style') || '';
        alignment = style.includes('center') ? AlignmentType.CENTER : style.includes('right') ? AlignmentType.RIGHT : AlignmentType.LEFT;
      }
      if (token.type === 'inline') { if(token.children?.some(child=>child.type==='image'))hasMedia=true; cellContent.push(new Paragraph({ children: await inline(token.children, { bold: header }), alignment })); cellText.push((token.children || []).map(child => child.content || '').join('')); }
      if (token.type === 'th_close' || token.type === 'td_close') cells.push({ text: cellText.join(' '), options: {
        children: cellContent.length ? cellContent : [new Paragraph('')],
        shading: header ? { fill: 'EEF2F6' } : calloutDepth ? { fill: 'FFF8E7' } : undefined,
      } });
      if (token.type === 'tr_close') rows.push({ cells, header });
    }
    const bounded = rows.every(row => row.cells.length <= 64);
    const profile = bounded ? tableProfile(rows.map(row => row.cells.map(cell => cell.text))) : null;
    const widths = profile?.widths;
    const totalWidth=profile&&!hasMedia?Math.min(CONTENT_WIDTH,Math.round(profile.widthEm*FONT_HALF_POINTS*10)):CONTENT_WIDTH;
    let cumulative=0,previous=0;
    const grid=widths?.map((width,index)=>{cumulative+=width;const edge=index===widths.length-1?totalWidth:Math.round(totalWidth*cumulative/100),size=edge-previous;previous=edge;return size;});
    const rendered = rows.map(row => new TableRow({ tableHeader: row.header, children: row.cells.map((cell, column) => new TableCell({ ...cell.options, ...(widths ? { width: { size: grid[column], type: WidthType.DXA } } : {}) })) }));
    return { table: new Table({ rows: rendered, ...(widths ? { layout: TableLayoutType.FIXED, columnWidths: grid } : { layout: TableLayoutType.AUTOFIT }), width: { size: totalWidth, type: WidthType.DXA } }), end: i };
  }

  const content = [];
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token.type === 'callout_open') {
      calloutDepth++;
      content.push(new Paragraph({ ...paragraphOptions(), children: [new TextRun({ text: token.meta.marker || ' ', bold: true })] }));
    } else if (token.type === 'callout_close') {
      calloutDepth--;
    } else if (token.type === 'bullet_list_open' || token.type === 'ordered_list_open') {
      const reference = `markdown-list-${++listId}`;
      const ordered = token.type === 'ordered_list_open';
      const start = Math.max(1, parseInt(token.attrGet('start') || '1', 10) || 1);
      numbering.push({ reference, levels: Array.from({ length: 9 }, (_, level) => ({
        level, format: ordered ? LevelFormat.DECIMAL : LevelFormat.BULLET,
        text: ordered ? `%${level + 1}.` : ['•', '◦', '▪'][level % 3],
        start, alignment: AlignmentType.LEFT,
        style: { paragraph: { indent: { left: (level + 1) * 720, hanging: 300 } } },
      })) });
      lists.push({ reference, ordered, pending: false });
    } else if (token.type === 'bullet_list_close' || token.type === 'ordered_list_close') {
      lists.pop();
    } else if (token.type === 'list_item_open') {
      if (lists.length) lists[lists.length - 1].pending = true;
    } else if (token.type === 'blockquote_open') {
      quoteDepth++;
    } else if (token.type === 'blockquote_close') {
      quoteDepth--;
    } else if (token.type === 'heading_open' || token.type === 'paragraph_open') {
      const next = tokens[i + 1];
      const topList = lists[lists.length - 1];
      const children = next && next.type === 'inline' ? next.children : [];
      const isTaskParagraph = token.type === 'paragraph_open' && quoteDepth === 0 && !!topList && !topList.ordered && topList.pending && isTaskInline(children);
      content.push(new Paragraph({ ...paragraphOptions({ suppressBullet: isTaskParagraph }),
        heading: token.type === 'heading_open' ? HEADINGS[Number(token.tag.slice(1))] : undefined,
        children: await inline(children, {}, { taskList: isTaskParagraph }),
      }));
      if (next && next.type === 'inline') i++;
    } else if (token.type === 'fence' || token.type === 'code_block') {
      const props = paragraphOptions();
      const lines = token.content.replace(/\n$/, '').split('\n');
      content.push(new Paragraph({ ...props, shading: { fill: 'F1F3F5' }, spacing: { after: 160, line: 260 },
        children: lines.map((line, index) => new TextRun({ text: line || ' ', font: 'Consolas', size: 20, break: index ? 1 : undefined })),
      }));
    } else if (token.type === 'hr') {
      content.push(new Paragraph({ ...paragraphOptions(), border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: 'CBD2D9' } } }));
    } else if (token.type === 'table_open') {
      const result = await tableAt(i);
      content.push(result.table, new Paragraph(''));
      i = result.end;
    }
  }
  const document = new Document({
    title: options.title || 'Markdown document', creator: 'MdDoc',
    description: 'Exported offline from Markdown. Diagrams and formulas are preserved as source.',
    styles: { default: { document: { run: { font: { ascii: 'Calibri', hAnsi: 'Calibri', eastAsia: 'Microsoft YaHei', cs: 'Calibri' }, size: FONT_HALF_POINTS } } } },
    numbering: { config: numbering },
    sections: [{ properties: { page: { size: { width:PAGE_WIDTH,height:PAGE_HEIGHT }, margin: { top:PAGE_MARGIN,right:PAGE_MARGIN,bottom:PAGE_MARGIN,left:PAGE_MARGIN } } }, children: content.length ? content : [new Paragraph('')] }],
  });
  return Packer.toBuffer(document);
}

module.exports = { markdownToDocx };
