/**
 * Digits in noise (Screening 112, test U02): Miko's recordings of the ten Italian digits and his mixing, unchanged.
 * Three digits are placed on a 3.35-second track and mixed with a soft noise at the given voice-to-noise ratio; the
 * whole is kept at a comfortable level. `null` plays the digits without noise (the volume check).
 */

const RATE = 22050;
let tracks: Float32Array[] | null = null;
let loading: Promise<Float32Array[]> | null = null;

export function loadDigits(): Promise<Float32Array[]> {
  if (tracks) return Promise.resolve(tracks);
  loading ??= fetch('/screening/digits.json')
    .then((r) => {
      if (!r.ok) throw new Error('digits');
      return r.json() as Promise<{ digits: string[] }>;
    })
    .then(({ digits }) => {
      tracks = digits.map((b64) => {
        const data = atob(b64);
        const x = new Float32Array(data.length / 2);
        for (let i = 0; i < x.length; i++) x[i] = (((data.charCodeAt(2 * i) | (data.charCodeAt(2 * i + 1) << 8)) << 16) >> 16) / 32768;
        const rms = Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);
        return x.map((v) => v / rms);
      });
      return tracks;
    })
    .catch((e: unknown) => {
      loading = null;
      throw e;
    });
  return loading;
}

export function mix(all: Float32Array[], digits: string, db: number | null, rand = Math.random): Float32Array {
  const voice = new Float32Array(Math.round(RATE * 3.35));
  for (let i = 0; i < digits.length; i++) voice.set(all[Number(digits[i])]!, Math.round(RATE * (0.31 + 0.898 * i)));
  const a = new Float32Array(voice.length);
  let sum = 0;
  let last = 0;
  for (let i = 0; i < a.length; i++) {
    last = 0.82 * last + rand() * 2 - 1;
    a[i] = last;
    sum += last * last;
  }
  const noiseRms = Math.sqrt(sum / a.length);
  const ratio = db === null ? 0 : 10 ** (-db / 20);
  const level = 0.043 / Math.sqrt(1 + ratio * ratio);
  let max = 0;
  for (let i = 0; i < a.length; i++) {
    const env = Math.min(1, i / 3200, (a.length - 1 - i) / 5200);
    a[i] = (voice[i]! + (a[i]! / noiseRms) * ratio) * level * env;
    max = Math.max(max, Math.abs(a[i]!));
  }
  if (max > 0.67) for (let i = 0; i < a.length; i++) a[i]! *= 0.67 / max;
  return a;
}

type AC = typeof AudioContext;
let ctx: AudioContext | null = null;
let source: AudioBufferSourceNode | null = null;
let token = 0;
let settle: ((v: 'stopped') => void) | null = null;

export function stopDigits() {
  token++;
  settle?.('stopped');
  settle = null;
  if (source) {
    source.onended = null;
    try {
      source.stop();
    } catch {
      /* already stopped */
    }
    source.disconnect();
    source = null;
  }
}

/** Plays a mixed track; resolves when it has finished (or rejects when the browser cannot play sound). */
export async function playDigits(data: Float32Array): Promise<'ended' | 'stopped'> {
  stopDigits();
  const mine = token;
  const Ctor = (window.AudioContext ?? (window as unknown as { webkitAudioContext?: AC }).webkitAudioContext) as AC | undefined;
  if (!Ctor) throw new Error('audio');
  if (!ctx || ctx.state === 'closed') ctx = new Ctor();
  if (ctx.state !== 'running') await ctx.resume();
  if (token !== mine) return 'stopped';
  const b = ctx.createBuffer(1, data.length, RATE);
  b.getChannelData(0).set(data);
  const s = ctx.createBufferSource();
  s.buffer = b;
  s.connect(ctx.destination);
  source = s;
  return new Promise((resolve) => {
    settle = resolve;
    s.onended = () => {
      settle = null;
      if (token !== mine) return resolve('stopped');
      s.disconnect();
      source = null;
      resolve('ended');
    };
    s.start();
  });
}

export const randomDigits = () => Array.from({ length: 3 }, () => Math.floor(Math.random() * 10)).join('');
