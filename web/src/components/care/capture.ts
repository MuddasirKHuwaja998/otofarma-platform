/**
 * Getting a document photo ready before it leaves the phone: turned upright, made smaller (a document stays
 * readable at 2200 px), and checked for the usual problems (too dark, overexposed, blurry, too small).
 */

export type QualityFlag = 'dark' | 'bright' | 'blurry' | 'small';

export interface PreparedFile {
  blob: Blob;
  mime: string;
  width: number | null;
  height: number | null;
  flags: QualityFlag[];
  /** Object URL for the preview (revoke it when done). Null for PDFs. */
  preview: string | null;
  name: string;
}

const MAX_SIDE = 2200;
const MIN_SIDE = 700;

async function loadBitmap(file: Blob): Promise<ImageBitmap | HTMLImageElement> {
  if ('createImageBitmap' in window) {
    try {
      return await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch {
      /* fall back to an <img>, which also applies the photo's orientation */
    }
  }
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('unreadable'));
    };
    img.src = url;
  });
}

/** Brightness and sharpness on a small grey copy (variance of the Laplacian: low means blurry). */
function analyse(canvas: HTMLCanvasElement): { mean: number; sharpness: number } {
  const w = 360;
  const h = Math.max(1, Math.round((canvas.height / canvas.width) * w));
  const small = document.createElement('canvas');
  small.width = w;
  small.height = h;
  const ctx = small.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(canvas, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);
  const grey = new Float32Array(w * h);
  let sum = 0;
  for (let i = 0; i < w * h; i++) {
    const v = 0.299 * data[i * 4]! + 0.587 * data[i * 4 + 1]! + 0.114 * data[i * 4 + 2]!;
    grey[i] = v;
    sum += v;
  }
  let lapSum = 0;
  let lapSq = 0;
  let n = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const lap = grey[i - w]! + grey[i + w]! + grey[i - 1]! + grey[i + 1]! - 4 * grey[i]!;
      lapSum += lap;
      lapSq += lap * lap;
      n++;
    }
  }
  const lapMean = lapSum / Math.max(1, n);
  return { mean: sum / (w * h), sharpness: lapSq / Math.max(1, n) - lapMean * lapMean };
}

/** Turns a picked file into what is uploaded. `turns` rotates a photo by quarter turns clockwise. */
export async function prepareFile(file: File, turns = 0): Promise<PreparedFile> {
  if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
    return { blob: file, mime: 'application/pdf', width: null, height: null, flags: [], preview: null, name: file.name };
  }
  const bmp = await loadBitmap(file);
  const srcW = 'naturalWidth' in bmp ? bmp.naturalWidth : bmp.width;
  const srcH = 'naturalHeight' in bmp ? bmp.naturalHeight : bmp.height;
  const scale = Math.min(1, MAX_SIDE / Math.max(srcW, srcH));
  const w = Math.round(srcW * scale);
  const h = Math.round(srcH * scale);
  const q = ((turns % 4) + 4) % 4;
  const canvas = document.createElement('canvas');
  canvas.width = q % 2 ? h : w;
  canvas.height = q % 2 ? w : h;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((q * Math.PI) / 2);
  ctx.drawImage(bmp, -w / 2, -h / 2, w, h);
  if ('close' in bmp) bmp.close();
  const { mean, sharpness } = analyse(canvas);
  const flags: QualityFlag[] = [];
  if (Math.min(srcW, srcH) < MIN_SIDE) flags.push('small');
  if (mean < 55) flags.push('dark');
  else if (mean > 238) flags.push('bright');
  if (sharpness < 35) flags.push('blurry');
  const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('encode'))), 'image/jpeg', 0.86));
  return { blob, mime: 'image/jpeg', width: canvas.width, height: canvas.height, flags, preview: URL.createObjectURL(blob), name: file.name.replace(/\.[^.]+$/, '') + '.jpg' };
}

/** Sends one document with an upload progress callback (fetch cannot report progress). */
export function uploadDocument(url: string, p: PreparedFile, fields: Record<string, string>, onProgress: (fraction: number) => void): Promise<{ id: string }> {
  return new Promise((resolve, reject) => {
    const form = new FormData();
    // Fields first: the server reads them before the file.
    for (const [k, v] of Object.entries(fields)) form.append(k, v);
    if (p.width) form.append('width', String(p.width));
    if (p.height) form.append('height', String(p.height));
    if (p.flags.length) form.append('quality', p.flags.join(','));
    form.append('file', p.blob, p.name);
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url);
    xhr.setRequestHeader('x-requested-with', 'oto');
    xhr.setRequestHeader('accept', 'application/json');
    xhr.withCredentials = true;
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () => {
      let body: { id?: string; error?: { message?: string } } = {};
      try {
        body = JSON.parse(xhr.responseText);
      } catch {
        /* not JSON */
      }
      if (xhr.status >= 200 && xhr.status < 300) resolve(body as { id: string });
      else reject(new Error(body.error?.message ?? xhr.statusText));
    };
    xhr.onerror = () => reject(new Error('network'));
    xhr.send(form);
  });
}
