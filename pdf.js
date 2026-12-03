/* ============================================================
   KASKU — Pembuat PDF mini (pdf.js)
   Membuat file PDF langsung di HP tanpa library eksternal,
   jadi tetap jalan saat offline. Ukuran halaman A4.
   Koordinat: x dari kiri, y dari ATAS (dalam point, 1pt = 1/72 inci).
   ============================================================ */
(function (global) {
  'use strict';

  // Lebar karakter font standar PDF (per 1000 unit), karakter 32–126
  const W_REG = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];
  const W_BOLD = [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584];

  const PAGE_W = 595.28;
  const PAGE_H = 841.89;

  function normalize(str) {
    return String(str == null ? '' : str)
      .replace(/[‘’]/g, "'")
      .replace(/[“”]/g, '"')
      .replace(/[–—−]/g, '-')
      .replace(/…/g, '...')
      .replace(/[\r\n\t]+/g, ' ');
  }

  function charWidth(code, bold) {
    const table = bold ? W_BOLD : W_REG;
    if (code >= 32 && code <= 126) return table[code - 32];
    return 556;
  }

  function textWidth(str, size, bold) {
    str = normalize(str);
    let w = 0;
    for (const ch of str) w += charWidth(ch.codePointAt(0), bold);
    return (w / 1000) * size;
  }

  function encode(str) {
    let out = '';
    for (const ch of normalize(str)) {
      let c = ch.codePointAt(0);
      if (c > 255 || c < 32) c = 63; // '?'
      if (c === 40 || c === 41 || c === 92) out += '\\' + String.fromCharCode(c);
      else if (c < 128) out += String.fromCharCode(c);
      else out += '\\' + c.toString(8).padStart(3, '0');
    }
    return out;
  }

  function rgb(hex) {
    const h = hex.replace('#', '');
    const n = parseInt(h.length === 3 ? h.split('').map(x => x + x).join('') : h, 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255].map(v => v.toFixed(3)).join(' ');
  }

  const f = n => (Math.round(n * 100) / 100).toString();

  class MiniPDF {
    constructor() {
      this.pages = [];
      this.width = PAGE_W;
      this.height = PAGE_H;
      this.addPage();
    }
    addPage() { this.cur = []; this.pages.push(this.cur); return this.pages.length - 1; }
    setPage(i) { this.cur = this.pages[i]; }
    get pageCount() { return this.pages.length; }

    rect(x, y, w, h, color) {
      this.cur.push(`${rgb(color)} rg ${f(x)} ${f(PAGE_H - y - h)} ${f(w)} ${f(h)} re f`);
    }
    line(x1, y1, x2, y2, color, lw) {
      this.cur.push(`${rgb(color || '#000000')} RG ${f(lw || 0.6)} w ${f(x1)} ${f(PAGE_H - y1)} m ${f(x2)} ${f(PAGE_H - y2)} l S`);
    }
    /** y = garis dasar teks, diukur dari atas halaman. */
    text(str, x, y, opt) {
      opt = opt || {};
      const size = opt.size || 10;
      const bold = !!opt.bold;
      let s = normalize(str);
      if (opt.maxWidth && textWidth(s, size, bold) > opt.maxWidth) {
        while (s.length > 1 && textWidth(s + '...', size, bold) > opt.maxWidth) s = s.slice(0, -1);
        s = s.trimEnd() + '...';
      }
      const w = textWidth(s, size, bold);
      let tx = x;
      if (opt.align === 'right') tx = x - w;
      else if (opt.align === 'center') tx = x - w / 2;
      this.cur.push(`BT /${bold ? 'F2' : 'F1'} ${f(size)} Tf ${rgb(opt.color || '#000000')} rg ${f(tx)} ${f(PAGE_H - y)} Td (${encode(s)}) Tj ET`);
      return w;
    }

    output() {
      const objs = [];
      const add = s => { objs.push(s); return objs.length; };
      add('<< /Type /Catalog /Pages 2 0 R >>');
      add('PAGES');
      add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
      add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
      const kids = [];
      this.pages.forEach(cmds => {
        const content = cmds.join('\n');
        const cId = add(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
        const pId = add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${cId} 0 R >>`);
        kids.push(`${pId} 0 R`);
      });
      objs[1] = `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${kids.length} >>`;

      let out = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n';
      const offsets = [];
      objs.forEach((o, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
      const xref = out.length;
      out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
      offsets.forEach(o => { out += String(o).padStart(10, '0') + ' 00000 n \n'; });
      out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
      return out;
    }

    blob() {
      const s = this.output();
      const bytes = new Uint8Array(s.length);
      for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i) & 255;
      return new Blob([bytes], { type: 'application/pdf' });
    }
  }

  MiniPDF.textWidth = textWidth;
  global.MiniPDF = MiniPDF;
})(typeof window !== 'undefined' ? window : globalThis);
