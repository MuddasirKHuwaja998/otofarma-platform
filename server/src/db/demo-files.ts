import { deflateSync } from 'node:zlib';

/**
 * Placeholder pictures and PDFs for the demo's reservation documents. They are drawn here, so the demo
 * never ships a photo of a real document.
 */

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

type Rgb = [number, number, number];

class Canvas {
  readonly px: Buffer;
  constructor(
    readonly w: number,
    readonly h: number,
    bg: Rgb,
  ) {
    this.px = Buffer.alloc(w * h * 3);
    this.rect(0, 0, w, h, bg);
  }
  set(x: number, y: number, c: Rgb) {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const i = (y * this.w + x) * 3;
    this.px[i] = c[0];
    this.px[i + 1] = c[1];
    this.px[i + 2] = c[2];
  }
  rect(x: number, y: number, w: number, h: number, c: Rgb) {
    for (let j = Math.max(0, y); j < Math.min(this.h, y + h); j++) for (let i = Math.max(0, x); i < Math.min(this.w, x + w); i++) this.set(i, j, c);
  }
  ellipse(cx: number, cy: number, rx: number, ry: number, c: Rgb) {
    for (let j = cy - ry; j <= cy + ry; j++)
      for (let i = cx - rx; i <= cx + rx; i++) if (((i - cx) / rx) ** 2 + ((j - cy) / ry) ** 2 <= 1) this.set(i, j, c);
  }
  png(): Buffer {
    const raw = Buffer.alloc((this.w * 3 + 1) * this.h);
    for (let y = 0; y < this.h; y++) {
      raw[y * (this.w * 3 + 1)] = 0;
      this.px.copy(raw, y * (this.w * 3 + 1) + 1, y * this.w * 3, (y + 1) * this.w * 3);
    }
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(this.w, 0);
    ihdr.writeUInt32BE(this.h, 4);
    ihdr[8] = 8;
    ihdr[9] = 2;
    return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
  }
}

/** A card-shaped document (identity card or health card): front with a photo box, back with a stripe. */
export function demoCard(kind: 'id' | 'tax', side: 'front' | 'back'): { content: Buffer; width: number; height: number } {
  const w = 640;
  const h = 404;
  const c = new Canvas(w, h, [226, 229, 232]);
  const card: Rgb = kind === 'id' ? [236, 232, 220] : [221, 234, 245];
  const band: Rgb = kind === 'id' ? [120, 98, 160] : [38, 104, 168];
  c.rect(24, 22, w - 48, h - 44, card);
  if (side === 'front') {
    c.rect(24, 22, w - 48, 56, band);
    c.rect(52, 104, 148, 186, [196, 200, 206]);
    c.ellipse(126, 170, 38, 46, [170, 176, 184]);
    c.ellipse(126, 268, 62, 34, [170, 176, 184]);
    for (let i = 0; i < 6; i++) c.rect(228, 110 + i * 32, i % 2 ? 230 : 320, 12, [150, 156, 166]);
  } else {
    c.rect(24, 62, w - 48, 44, [60, 64, 72]);
    for (let i = 0; i < 5; i++) c.rect(56, 140 + i * 34, i % 2 ? 300 : 420, 12, [150, 156, 166]);
    c.rect(w - 200, 300, 140, 50, band);
  }
  return { content: c.png(), width: w, height: h };
}

/** A photo of the ear for the hearing-aid fitting, as a soft shape on a plain background. */
export function demoEar(): { content: Buffer; width: number; height: number } {
  const c = new Canvas(480, 600, [232, 226, 220]);
  c.ellipse(240, 300, 150, 230, [214, 170, 142]);
  c.ellipse(250, 290, 96, 168, [226, 186, 160]);
  c.ellipse(262, 320, 34, 46, [150, 104, 84]);
  return { content: c.png(), width: 480, height: 600 };
}

/** A one-page PDF with a few lines of plain text (Helvetica, ASCII only). */
export function demoPdf(lines: string[]): Buffer {
  const esc = (s: string) => s.replace(/[^\x20-\x7e]/g, '').replace(/([\\()])/g, '\\$1');
  const text = ['BT', '/F1 18 Tf', '56 780 Td', `(${esc(lines[0] ?? '')}) Tj`, '/F1 11 Tf', '0 -34 Td', ...lines.slice(1).flatMap((l) => [`(${esc(l)}) Tj`, '0 -18 Td']), 'ET'].join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    `<< /Length ${Buffer.byteLength(text)} >>\nstream\n${text}\nendstream`,
  ];
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((o, i) => {
    offsets.push(Buffer.byteLength(out));
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out);
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}
