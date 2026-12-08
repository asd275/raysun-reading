// ===== 文档渲染器：结构化 block → .docx =====
// 设计：模型只负责"写内容"（一串 block），格式由这里保证。
// 这样既能写任意文档，又不会出现模型手搓 XML 导致的格式崩坏。
const {
  Document, Packer, Paragraph, TextRun, HeadingLevel,
  Table, TableRow, TableCell, WidthType, AlignmentType, PageBreak
} = require('docx');

function levelOf(n) {
  const v = Number(n) || 1;
  if (v <= 1) return HeadingLevel.HEADING_1;
  if (v === 2) return HeadingLevel.HEADING_2;
  return HeadingLevel.HEADING_3;
}

function textOf(b) {
  if (!b) return '';
  if (typeof b === 'string') return b;
  return String(b.text || b.content || '');
}

// 一个 block → 若干 Paragraph/Table
function buildBlock(b) {
  if (!b || typeof b !== 'object') return [];
  const type = String(b.type || 'para').toLowerCase();

  if (type === 'heading' || type === 'h') {
    return [new Paragraph({ text: textOf(b), heading: levelOf(b.level), spacing: { before: 200, after: 120 } })];
  }
  if (type === 'pagebreak' || type === 'page') {
    return [new Paragraph({ children: [new PageBreak()] })];
  }
  if (type === 'list' || type === 'bullet') {
    const items = Array.isArray(b.items) ? b.items : String(b.text || '').split('\n');
    return items.filter(function (x) { return String(x).trim(); }).map(function (x) {
      return new Paragraph({ text: String(x), bullet: { level: Number(b.level) || 0 }, spacing: { after: 60 } });
    });
  }
  if (type === 'numbered' || type === 'ordered') {
    const items = Array.isArray(b.items) ? b.items : String(b.text || '').split('\n');
    return items.filter(function (x) { return String(x).trim(); }).map(function (x) {
      return new Paragraph({ text: String(x), numbering: { reference: 'raysun-num', level: 0 }, spacing: { after: 60 } });
    });
  }
  if (type === 'table') {
    const rows = Array.isArray(b.rows) ? b.rows : [];
    if (!rows.length) return [];
    const header = !!b.header;
    return [new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: rows.map(function (r, ri) {
        const cells = Array.isArray(r) ? r : String(r).split('|');
        return new TableRow({
          tableHeader: header && ri === 0,
          children: cells.map(function (c) {
            return new TableCell({
              children: [new Paragraph({
                children: [new TextRun({ text: String(c || ''), bold: header && ri === 0 })]
              })]
            });
          })
        });
      })
    })];
  }
  if (type === 'quote') {
    return [new Paragraph({
      children: [new TextRun({ text: textOf(b), italics: true, color: '555555' })],
      indent: { left: 400 }, spacing: { after: 120 }
    })];
  }
  // 默认段落：支持 \n 分段
  const lines = textOf(b).split('\n');
  return lines.map(function (line, i) {
    return new Paragraph({
      children: [new TextRun({ text: line })],
      spacing: { after: i === lines.length - 1 ? 140 : 0 },
      alignment: b.align === 'center' ? AlignmentType.CENTER : undefined
    });
  });
}

async function renderDocx(title, blocks) {
  const children = [];
  if (title) {
    children.push(new Paragraph({
      children: [new TextRun({ text: String(title), bold: true, size: 36 })],
      alignment: AlignmentType.CENTER,
      spacing: { after: 240 }
    }));
  }
  (blocks || []).forEach(function (b) {
    buildBlock(b).forEach(function (p) { children.push(p); });
  });
  if (!children.length) children.push(new Paragraph({ text: '（空文档）' }));

  const doc = new Document({
    numbering: {
      config: [{
        reference: 'raysun-num',
        levels: [{ level: 0, format: 'decimal', text: '%1.', alignment: AlignmentType.START }]
      }]
    },
    styles: {
      default: {
        document: { run: { font: '等线', size: 24 } }   // 12pt 正文
      }
    },
    sections: [{ children: children }]
  });

  return await Packer.toBuffer(doc);
}

module.exports = { renderDocx };
