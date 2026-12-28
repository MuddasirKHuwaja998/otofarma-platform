/**
 * The Screening 112 report exactly as Miko's offline app makes it (December 2026): his own report code (makePaper, in
 * /s112/report.html, his file with one handle added: scripts/s112-report.mjs) draws the PDF from the results the
 * platform saved, which are his engine's results, and his own code reads the attached exams and documents
 * (collectFiles: every page becomes an image of the report). It runs in a hidden frame of the same site, so nothing
 * leaves the browser. The platform's own PDF (/api/…/report.pdf) stays as the fallback if a browser cannot run it.
 */
import { paperFileName, paperPayload, type PaperInput } from '@oto/shared/screening';

/** A document as his code keeps it (pages as images); it lives in his frame and goes back to his code as it is. */
type Doc = { scope: string; name: string; type: string; key: string; pages: { src: string; width: number; height: number }[] };

interface Paper {
  make: (json: string, files?: Doc[]) => Promise<{ bytes: Uint8Array; pages: number }>;
  collect: (items: { name: string; type: string; bytes: Uint8Array; lastModified?: number }[], scope: string, existing: unknown[]) => Promise<Doc[]>;
}

/** An attachment of the check-up, as the platform lists it. */
export interface CheckupFile {
  id: string;
  scope: string | null;
  name: string;
  mime: string;
  sizeBytes: number;
  pages: number;
  addedAt: string;
  addedByName: string | null;
}

let frame: Promise<Paper> | null = null;

/** His app, loaded once in a hidden frame (it does nothing while it waits) and kept for the next report. */
function paper(): Promise<Paper> {
  if (frame) return frame;
  frame = new Promise<Paper>((resolve, reject) => {
    const f = document.createElement('iframe');
    f.src = '/s112/report.html';
    f.title = 'Screening 112';
    f.setAttribute('aria-hidden', 'true');
    f.tabIndex = -1;
    Object.assign(f.style, { position: 'fixed', left: '-12000px', top: '0', width: '900px', height: '700px', border: '0', visibility: 'hidden', pointerEvents: 'none' });
    // His code sets the handle while the page loads: once the frame has loaded, a few seconds are plenty; a slow
    // connection gets 60 s to bring the file (2.8 MB).
    let loaded = 0;
    const started = Date.now();
    const wait = () => {
      const w = f.contentWindow as (Window & { __otoPaper?: Paper }) | null;
      if (w?.__otoPaper) return resolve(w.__otoPaper);
      if ((loaded && Date.now() - loaded > 5_000) || Date.now() - started > 60_000) return reject(new Error('report code not loaded'));
      window.setTimeout(wait, 100);
    };
    f.addEventListener('load', () => {
      loaded = Date.now();
    });
    wait();
    document.body.appendChild(f);
  }).catch((e: unknown) => {
    frame = null;
    document.querySelector('iframe[src="/s112/report.html"]')?.remove();
    throw e;
  });
  return frame;
}

/** Starts loading his app before the click (pointer on the button), so the report comes at once. */
export function warmS112Report() {
  void paper().catch(() => undefined);
}

/** A message of his attachment checks (5 files, 20 pages, 10 MB, PDF / JPG / PNG), or null for any other failure. */
export function attachmentProblem(e: unknown): string | null {
  return e && typeof e === 'object' && (e as Error).name === 'RangeError' && typeof (e as Error).message === 'string' ? (e as Error).message : null;
}

/**
 * Checks documents before they are attached, with his own rules and messages, and counts their pages (what his
 * report will hold). `kept`: the pages of the documents already attached.
 */
export async function checkAttachments(files: File[], scope: string, kept: number[]): Promise<number[]> {
  const api = await paper();
  const items = await Promise.all(files.map(async (f) => ({ name: f.name, type: f.type, lastModified: f.lastModified, bytes: new Uint8Array(await f.arrayBuffer()) })));
  const existing = kept.map((n, i) => ({ pages: Array.from({ length: n }, () => ({ src: '' })), key: `kept-${i}` }));
  const docs = await api.collect(items, scope, existing);
  return docs.map((d) => d.pages.length);
}

/** Documents already read by his code in this session, by attachment (they do not change once attached). */
const read = new Map<string, Doc>();

/** The attachments read by his code, in the order they were attached, for his report. */
async function attachments(api: Paper, base: string, files: CheckupFile[]): Promise<Doc[]> {
  const docs: Doc[] = [];
  for (const f of files) {
    let doc = read.get(f.id);
    if (!doc) {
      const res = await fetch(`${base}/files/${f.id}`, { credentials: 'same-origin', headers: { 'x-requested-with': 'oto' } });
      if (!res.ok) throw new Error(`attachment ${res.status}`);
      const bytes = new Uint8Array(await res.arrayBuffer());
      // A distinct date for each attachment: his code tells documents apart by name, size and date.
      [doc] = await api.collect([{ name: f.name, type: f.mime, bytes, lastModified: Date.parse(f.addedAt) || docs.length + 1 }], f.scope ?? '', docs);
      if (!doc) throw new Error('attachment not read');
      read.set(f.id, doc);
    }
    docs.push(doc);
  }
  return docs;
}

/** The report as a PDF file, made by Miko's own code, with the check-up's attachments. */
export async function makeS112Report(c: PaperInput & { id: string; files?: CheckupFile[] }, hq = false): Promise<{ blob: Blob; file: string; pages: number }> {
  const api = await paper();
  const docs = await attachments(api, `${hq ? '/api/hq' : '/api/centre'}/checkups/${c.id}`, c.files ?? []);
  const now = new Date();
  const out = await api.make(JSON.stringify(paperPayload(c, now)), docs);
  // A copy in this window (the bytes come from the frame).
  const blob = new Blob([new Uint8Array(out.bytes)], { type: 'application/pdf' });
  return { blob, file: paperFileName(c, now), pages: out.pages };
}
