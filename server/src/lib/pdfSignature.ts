import type { SignatureStrokes } from '@oto/shared';

type Doc = PDFKit.PDFDocument;

/**
 * Draws a signature inside the box x, y, w, h: the strokes are fitted by their own outline (so a small signature in a
 * corner of the pad is drawn at a readable size), centred, kept in proportion, and clipped to the box, so nothing
 * can ever end up outside it.
 */
export function drawSignature(doc: Doc, s: SignatureStrokes | null | undefined, x: number, y: number, w: number, h: number, opts: { color?: string; lineWidth?: number; pad?: number; maxScale?: number } = {}) {
  if (!s || !s.strokes?.length || w <= 0 || h <= 0) return;
  const pts = s.strokes.flat().filter((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]));
  if (!pts.length) return;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [px, py] of pts) {
    if (px < minX) minX = px;
    if (px > maxX) maxX = px;
    if (py < minY) minY = py;
    if (py > maxY) maxY = py;
  }
  const pad = opts.pad ?? 0;
  const lw = opts.lineWidth ?? 1;
  const bw = Math.max(1, w - pad * 2 - lw);
  const bh = Math.max(1, h - pad * 2 - lw);
  const sw = Math.max(1, maxX - minX);
  const sh = Math.max(1, maxY - minY);
  // A tiny scribble is not blown up to fill the box: at most the size it had on the pad, fitted to the box.
  const natural = s.width > 0 && s.height > 0 ? Math.min(bw / s.width, bh / s.height) * (opts.maxScale ?? 2.2) : Infinity;
  const scale = Math.min(bw / sw, bh / sh, natural);
  const ox = x + (w - sw * scale) / 2;
  const oy = y + (h - sh * scale) / 2;
  doc.save();
  doc.rect(x, y, w, h).clip();
  doc.lineWidth(lw).strokeColor(opts.color ?? '#10213f').lineCap('round').lineJoin('round');
  for (const st of s.strokes) {
    if (!st.length) continue;
    const [fx, fy] = st[0]!;
    doc.moveTo(ox + (fx - minX) * scale, oy + (fy - minY) * scale);
    if (st.length === 1) doc.lineTo(ox + (fx - minX) * scale + 0.2, oy + (fy - minY) * scale);
    for (const [px, py] of st.slice(1)) doc.lineTo(ox + (px - minX) * scale, oy + (py - minY) * scale);
    doc.stroke();
  }
  doc.restore();
}
