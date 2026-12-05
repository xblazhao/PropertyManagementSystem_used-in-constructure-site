// Minimal .xlsx writer/reader (no third-party dependency).
// writeXlsx(sheetName, headers, rows) -> Blob ; readSheet(file) -> Promise<string[][]>
(() => {
  const encoder = new TextEncoder();
  const crcTable = (() => {
    const table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c >>> 0;
    }
    return table;
  })();
  const crc32 = bytes => {
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) crc = crcTable[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
  };
  const xml = value => String(value ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
  const column = index => {
    let name = '';
    for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + (n - 1) % 26) + name;
    return name;
  };

  // Stored (uncompressed) zip archive.
  const zip = files => {
    const chunks = [], central = [];
    let offset = 0;
    files.forEach(({ name, data }) => {
      const nameBytes = encoder.encode(name);
      const bytes = typeof data === 'string' ? encoder.encode(data) : data;
      const crc = crc32(bytes);
      const local = new DataView(new ArrayBuffer(30));
      local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true); local.setUint16(6, 0x0800, true);
      local.setUint32(14, crc, true); local.setUint32(18, bytes.length, true); local.setUint32(22, bytes.length, true);
      local.setUint16(26, nameBytes.length, true);
      chunks.push(new Uint8Array(local.buffer), nameBytes, bytes);
      const entry = new DataView(new ArrayBuffer(46));
      entry.setUint32(0, 0x02014b50, true); entry.setUint16(4, 20, true); entry.setUint16(6, 20, true); entry.setUint16(8, 0x0800, true);
      entry.setUint32(16, crc, true); entry.setUint32(20, bytes.length, true); entry.setUint32(24, bytes.length, true);
      entry.setUint16(28, nameBytes.length, true); entry.setUint32(42, offset, true);
      central.push(new Uint8Array(entry.buffer), nameBytes);
      offset += 30 + nameBytes.length + bytes.length;
    });
    const centralSize = central.reduce((sum, part) => sum + part.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
    end.setUint32(12, centralSize, true); end.setUint32(16, offset, true);
    return new Blob([...chunks, ...central, new Uint8Array(end.buffer)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  };

  const writeXlsx = (sheetName, headers, rows) => {
    const all = [headers, ...rows];
    const widths = headers.map((_, index) => Math.min(48, Math.max(8, ...all.map(row => String(row[index] ?? '').length * 1.8))));
    const sheetRows = all.map((row, r) => `<row r="${r + 1}">${row.map((value, c) => {
      const ref = `${column(c)}${r + 1}`;
      const style = r === 0 ? ' s="1"' : '';
      if (r > 0 && typeof value === 'number' && Number.isFinite(value)) return `<c r="${ref}"${style}><v>${value}</v></c>`;
      return `<c r="${ref}" t="inlineStr"${style}><is><t xml:space="preserve">${xml(value)}</t></is></c>`;
    }).join('')}</row>`).join('');
    const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${widths.map((width, i) => `<col min="${i + 1}" max="${i + 1}" width="${width.toFixed(1)}" customWidth="1"/>`).join('')}</cols><sheetData>${sheetRows}</sheetData></worksheet>`;
    const safeName = xml(String(sheetName || 'Sheet1').replace(/[\\/?*[\]:]/g, '').slice(0, 31) || 'Sheet1');
    return zip([
      { name: '[Content_Types].xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>' },
      { name: '_rels/.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>' },
      { name: 'xl/workbook.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${safeName}" sheetId="1" r:id="rId1"/></sheets></workbook>` },
      { name: 'xl/_rels/workbook.xml.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>' },
      { name: 'xl/styles.xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="宋体"/></font><font><b/><sz val="11"/><name val="宋体"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFEEF1F6"/></patternFill></fill></fills><borders count="2"><border/><border><left style="thin"><color rgb="FFD9D9D9"/></left><right style="thin"><color rgb="FFD9D9D9"/></right><top style="thin"><color rgb="FFD9D9D9"/></top><bottom style="thin"><color rgb="FFD9D9D9"/></bottom></border></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf/><xf fontId="1" fillId="2" borderId="1" applyFont="1" applyFill="1" applyBorder="1"/></cellXfs></styleSheet>' },
      { name: 'xl/worksheets/sheet1.xml', data: sheet }
    ]);
  };

  // ---- reader ----
  const inflate = async bytes => {
    if (typeof DecompressionStream === 'undefined') throw new Error('当前浏览器不支持读取 Excel，请改用 CSV 文件');
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  };
  const unzip = async buffer => {
    const view = new DataView(buffer);
    let end = buffer.byteLength - 22;
    while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
    if (end < 0) throw new Error('文件不是有效的 Excel（.xlsx）文件');
    const count = view.getUint16(end + 10, true);
    let pointer = view.getUint32(end + 16, true);
    const files = {};
    const decoder = new TextDecoder();
    for (let i = 0; i < count; i++) {
      const method = view.getUint16(pointer + 10, true);
      const size = view.getUint32(pointer + 20, true);
      const nameLength = view.getUint16(pointer + 28, true);
      const extraLength = view.getUint16(pointer + 30, true);
      const commentLength = view.getUint16(pointer + 32, true);
      const localOffset = view.getUint32(pointer + 42, true);
      const name = decoder.decode(new Uint8Array(buffer, pointer + 46, nameLength));
      const localStart = localOffset + 30 + view.getUint16(localOffset + 26, true) + view.getUint16(localOffset + 28, true);
      const raw = new Uint8Array(buffer, localStart, size);
      files[name] = { method, raw };
      pointer += 46 + nameLength + extraLength + commentLength;
    }
    return async name => {
      const file = files[name];
      if (!file) return null;
      const bytes = file.method === 0 ? file.raw : await inflate(file.raw);
      return decoder.decode(bytes);
    };
  };
  const columnIndex = ref => {
    const letters = ref.replace(/\d+/g, '');
    let index = 0;
    for (const char of letters) index = index * 26 + char.charCodeAt(0) - 64;
    return index - 1;
  };
  const readXlsx = async buffer => {
    const read = await unzip(buffer);
    const parser = new DOMParser();
    const shared = [];
    const sharedXml = await read('xl/sharedStrings.xml');
    if (sharedXml) {
      parser.parseFromString(sharedXml, 'application/xml').querySelectorAll('si').forEach(si => {
        shared.push([...si.getElementsByTagName('t')].map(t => t.textContent).join(''));
      });
    }
    let sheetPath = 'xl/worksheets/sheet1.xml';
    const workbook = await read('xl/workbook.xml');
    const rels = await read('xl/_rels/workbook.xml.rels');
    if (workbook && rels) {
      const firstSheet = parser.parseFromString(workbook, 'application/xml').getElementsByTagName('sheet')[0];
      const relId = firstSheet?.getAttribute('r:id');
      const target = [...parser.parseFromString(rels, 'application/xml').getElementsByTagName('Relationship')]
        .find(rel => rel.getAttribute('Id') === relId)?.getAttribute('Target');
      if (target) sheetPath = target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`;
    }
    const sheetXml = await read(sheetPath);
    if (!sheetXml) throw new Error('Excel 中没有找到工作表');
    const rows = [];
    parser.parseFromString(sheetXml, 'application/xml').querySelectorAll('sheetData > row').forEach(rowEl => {
      const row = [];
      rowEl.querySelectorAll('c').forEach(cell => {
        const type = cell.getAttribute('t');
        const index = cell.getAttribute('r') ? columnIndex(cell.getAttribute('r')) : row.length;
        let value = '';
        if (type === 'inlineStr') value = [...cell.getElementsByTagName('t')].map(t => t.textContent).join('');
        else {
          const v = cell.getElementsByTagName('v')[0]?.textContent ?? '';
          value = type === 's' ? shared[Number(v)] ?? '' : v;
        }
        row[index] = value;
      });
      rows.push(Array.from(row, value => value ?? ''));
    });
    return rows;
  };
  const parseCsv = text => {
    const result = []; let row = [], value = '', quoted = false;
    for (let i = 0; i < text.length; i++) {
      const char = text[i];
      if (char === '"') { if (quoted && text[i + 1] === '"') { value += '"'; i++; } else quoted = !quoted; }
      else if (char === ',' && !quoted) { row.push(value); value = ''; }
      else if ((char === '\n' || char === '\r') && !quoted) {
        if (char === '\r' && text[i + 1] === '\n') i++;
        row.push(value); if (row.some(item => item.trim())) result.push(row);
        row = []; value = '';
      } else value += char;
    }
    row.push(value); if (row.some(item => item.trim())) result.push(row);
    return result;
  };
  const readSheet = async file => {
    const buffer = await file.arrayBuffer();
    if (/\.xlsx$/i.test(file.name)) return readXlsx(buffer);
    let text;
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(buffer); }
    catch { text = new TextDecoder('gb18030').decode(buffer); }
    return parseCsv(text.replace(/^﻿/, ''));
  };
  window.WuyeExcel = { writeXlsx, readSheet };
})();
