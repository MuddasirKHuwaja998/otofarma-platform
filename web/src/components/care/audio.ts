import type { AudioFrequency, Ear } from '@oto/shared';

/**
 * Pure tones on one ear at a time, through the Web Audio API. Every tone has soft ramps (no clicks),
 * and the level is given in dBFS, already capped by the protocol's safety ceiling.
 */
export class TonePlayer {
  private ctx: AudioContext | null = null;
  private live: { osc: OscillatorNode; gain: GainNode }[] = [];

  private context(): AudioContext {
    if (!this.ctx) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new Ctor({ latencyHint: 'interactive' });
    }
    return this.ctx;
  }

  /** Must run from a tap or click, so the browser allows sound. */
  async unlock(): Promise<void> {
    const ctx = this.context();
    if (ctx.state !== 'running') await Promise.race([ctx.resume(), new Promise((r) => setTimeout(r, 1500))]);
  }
  /** False when the browser has suspended the sound (it needs a tap to come back). */
  get running(): boolean {
    return this.ctx?.state === 'running';
  }

  /** Plays a tone and resolves when it has finished. */
  play(opts: { freq: AudioFrequency; ear: Ear; dbfs: number; ms: number; pulsed: boolean }): Promise<void> {
    const ctx = this.context();
    const amp = Math.min(0.708, Math.pow(10, opts.dbfs / 20)); // never above -3 dBFS
    const merger = ctx.createChannelMerger(2);
    merger.connect(ctx.destination);
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = opts.freq;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    osc.connect(gain);
    // Channel 0 is the left ear, channel 1 the right ear.
    gain.connect(merger, 0, opts.ear === 'left' ? 0 : 1);
    const t0 = ctx.currentTime + 0.03;
    const ramp = 0.025;
    const pulses = opts.pulsed ? Math.max(2, Math.floor(opts.ms / 320)) : 1;
    const on = opts.pulsed ? 0.22 : opts.ms / 1000;
    const gap = opts.pulsed ? 0.1 : 0;
    for (let i = 0; i < pulses; i++) {
      const s = t0 + i * (on + gap);
      gain.gain.setValueAtTime(0, s);
      gain.gain.linearRampToValueAtTime(amp, s + ramp);
      gain.gain.setValueAtTime(amp, s + on - ramp);
      gain.gain.linearRampToValueAtTime(0, s + on);
    }
    const end = t0 + pulses * (on + gap);
    osc.start(t0);
    osc.stop(end + 0.02);
    const entry = { osc, gain };
    this.live.push(entry);
    return new Promise((resolve) => {
      let finished = false;
      const finish = () => {
        if (finished) return;
        finished = true;
        clearTimeout(guard);
        this.live = this.live.filter((x) => x !== entry);
        try {
          osc.disconnect();
          gain.disconnect();
          merger.disconnect();
        } catch {
          /* already disconnected */
        }
        resolve();
      };
      osc.onended = finish;
      // If the browser suspends the sound (screen locked, headphones reconnected), the test never waits forever.
      const guard = setTimeout(() => {
        try {
          osc.stop();
        } catch {
          /* already stopped */
        }
        finish();
      }, (end - ctx.currentTime) * 1000 + 700);
    });
  }

  stopAll() {
    for (const { osc, gain } of this.live) {
      try {
        gain.gain.cancelScheduledValues(0);
        gain.gain.value = 0;
        osc.stop();
      } catch {
        /* already stopped */
      }
    }
    this.live = [];
  }

  async close() {
    this.stopAll();
    await this.ctx?.close().catch(() => undefined);
    this.ctx = null;
  }
}

export type NoiseStatus = 'quiet' | 'moderate' | 'noisy' | 'not_measured';

export const noiseStatusFor = (dbfs: number): NoiseStatus => (dbfs <= -50 ? 'quiet' : dbfs <= -40 ? 'moderate' : 'noisy');

/**
 * Listens to the room through the microphone for a few seconds and reports the typical level
 * (median of short windows, in dBFS). The level is relative to the device's microphone.
 */
export async function measureRoom(opts: { seconds: number; onLevel: (dbfs: number) => void; signal?: AbortSignal }): Promise<number> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new Ctor();
  try {
    if (ctx.state !== 'running') await Promise.race([ctx.resume(), new Promise((r) => setTimeout(r, 1500))]);
    if (ctx.state !== 'running') throw new Error('The microphone could not be read');
    const src = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 2048;
    src.connect(analyser);
    const buf = new Float32Array(analyser.fftSize);
    const levels: number[] = [];
    const until = performance.now() + opts.seconds * 1000;
    while (performance.now() < until) {
      if (opts.signal?.aborted) break;
      await new Promise((r) => setTimeout(r, 100));
      analyser.getFloatTimeDomainData(buf);
      let sum = 0;
      for (const v of buf) sum += v * v;
      const rms = Math.sqrt(sum / buf.length);
      const db = rms > 0 ? Math.max(-100, 20 * Math.log10(rms)) : -100;
      levels.push(db);
      opts.onLevel(db);
    }
    levels.sort((a, b) => a - b);
    return levels.length ? levels[Math.floor(levels.length / 2)]! : -100;
  } finally {
    stream.getTracks().forEach((tr) => tr.stop());
    await ctx.close().catch(() => undefined);
  }
}
