import { Bird, Car, Dog, Droplets, Music, Phone, Plane, Watch, type LucideIcon } from 'lucide-react';
import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { HEARING_BANDS, type AudioFrequency, type Ear, type PointResult, type ScreeningProtocol, type ScreeningSummary } from '@oto/shared';

/** Standard audiogram colours: right ear red (circles), left ear blue (crosses). */
export const EAR_COLOR: Record<Ear, string> = { right: 'oklch(0.6 0.2 25)', left: 'oklch(0.58 0.17 255)' };

const AXIS_FREQS = [250, 500, 1000, 2000, 4000, 8000] as const;
const DB_MIN = -10;
const DB_MAX = 110;

const BAND_FILL: Record<string, string> = {
  normal: 'oklch(0.75 0.13 150 / 0.13)',
  mild: 'oklch(0.85 0.14 110 / 0.16)',
  moderate: 'oklch(0.85 0.15 90 / 0.18)',
  moderately_severe: 'oklch(0.78 0.15 65 / 0.18)',
  severe: 'oklch(0.7 0.17 45 / 0.18)',
  profound: 'oklch(0.62 0.19 25 / 0.18)',
};

/** The "speech banana": where everyday speech sits (illustrative outline, upper edge then lower edge). */
const BANANA_TOP: [number, number][] = [[250, 30], [400, 22], [700, 18], [1200, 19], [2000, 22], [3200, 20], [5000, 15], [7000, 12]];
const BANANA_BOTTOM: [number, number][] = [[7000, 32], [5000, 44], [3200, 53], [2000, 58], [1200, 60], [700, 59], [400, 54], [250, 46]];

/** Illustrative speech sounds (Italian), placed as in the classic familiar-sounds audiogram. */
const PHONEMES: { t: string; f: number; db: number }[] = [
  { t: 'z', f: 260, db: 26 },
  { t: 'v', f: 330, db: 30 },
  { t: 'u', f: 300, db: 42 },
  { t: 'm b d', f: 360, db: 35 },
  { t: 'n', f: 420, db: 39 },
  { t: 'o', f: 560, db: 46 },
  { t: 'l', f: 520, db: 40 },
  { t: 'a', f: 820, db: 42 },
  { t: 'e', f: 640, db: 36 },
  { t: 'r', f: 950, db: 50 },
  { t: 'i', f: 1150, db: 33 },
  { t: 'p', f: 1450, db: 34 },
  { t: 'g', f: 1650, db: 46 },
  { t: 'c', f: 2600, db: 30 },
  { t: 'ci', f: 2100, db: 50 },
  { t: 'sc', f: 2300, db: 55 },
  { t: 't', f: 3300, db: 32 },
  { t: 'f', f: 4300, db: 26 },
  { t: 's', f: 5200, db: 29 },
];

/** Everyday sounds (illustrative, not measured). */
const SOUNDS: { id: string; icon: LucideIcon; f: number; db: number }[] = [
  { id: 'birds', icon: Bird, f: 6200, db: 12 },
  { id: 'watch', icon: Watch, f: 3600, db: 8 },
  { id: 'tap', icon: Droplets, f: 1400, db: 6 },
  { id: 'dog', icon: Dog, f: 650, db: 66 },
  { id: 'piano', icon: Music, f: 300, db: 68 },
  { id: 'phone', icon: Phone, f: 2300, db: 78 },
  { id: 'car', icon: Car, f: 420, db: 88 },
  { id: 'plane', icon: Plane, f: 1500, db: 102 },
];

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(680);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.round(e!.contentRect.width)));
    ro.observe(el);
    setW(Math.round(el.getBoundingClientRect().width) || 680);
    return () => ro.disconnect();
  }, []);
  return { ref, w };
}

/** A smooth closed path through points (Catmull-Rom → cubic Bézier). */
function smoothPath(pts: [number, number][]): string {
  const n = pts.length;
  let d = `M${pts[0]![0].toFixed(1)},${pts[0]![1].toFixed(1)}`;
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n]!;
    const p1 = pts[i]!;
    const p2 = pts[(i + 1) % n]!;
    const p3 = pts[(i + 2) % n]!;
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += ` C${c1[0]!.toFixed(1)},${c1[1]!.toFixed(1)} ${c2[0]!.toFixed(1)},${c2[1]!.toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`;
  }
  return `${d} Z`;
}

interface Plotted {
  ear: Ear;
  f: AudioFrequency;
  level: number;
  status: PointResult['status'];
  reliable: boolean;
  /** Not heard at the highest level presented. */
  beyond: boolean;
}

export interface AudiogramProps {
  summary: ScreeningSummary | null;
  protocol: ScreeningProtocol;
  ceilings?: Partial<Record<AudioFrequency, number>>;
  calibrated: boolean;
  highlight?: AudioFrequency[];
  showBanana?: boolean;
  showSounds?: boolean;
  showBands?: boolean;
  /** Static rendering for print: no hover. */
  still?: boolean;
}

export function Audiogram({ summary, protocol, ceilings, calibrated, highlight = [], showBanana = true, showSounds = false, showBands = true, still }: AudiogramProps) {
  const { t } = useTranslation();
  const { ref, w } = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<Plotted | null>(null);
  const clipId = `ag-clip-${useId().replace(/:/g, '')}`;
  const narrow = w < 520;
  const W = Math.max(330, w);
  const H = narrow ? 360 : 420;
  const m = { l: narrow ? 40 : 52, r: showBands ? (narrow ? 12 : 128) : 16, t: 18, b: 46 };
  const pw = W - m.l - m.r;
  const ph = H - m.t - m.b;
  const x = (f: number) => m.l + (Math.log2(f / 250) / 5) * pw;
  const y = (db: number) => m.t + ((Math.min(DB_MAX, Math.max(DB_MIN, db)) - DB_MIN) / (DB_MAX - DB_MIN)) * ph;

  const plotted = useMemo(() => {
    const out: Plotted[] = [];
    if (!summary) return out;
    for (const ear of ['right', 'left'] as Ear[]) {
      for (const f of protocol.frequencies) {
        const r = summary.points[ear]?.[f];
        if (!r) continue;
        const ceiling = Math.min(protocol.maxLevel, ceilings?.[f] ?? protocol.maxLevel);
        if (r.status === 'threshold' && r.level !== null) out.push({ ear, f, level: r.level, status: r.status, reliable: r.reliable, beyond: false });
        else if (r.status === 'no_response') out.push({ ear, f, level: ceiling, status: r.status, reliable: r.reliable, beyond: true });
        else if (r.status === 'pass' && r.level !== null) out.push({ ear, f, level: r.level, status: r.status, reliable: r.reliable, beyond: false });
        else if (r.status === 'refer' && r.level !== null) out.push({ ear, f, level: r.level, status: r.status, reliable: r.reliable, beyond: true });
      }
    }
    return out;
  }, [summary, protocol, ceilings]);

  const missing = useMemo(() => {
    if (!summary) return [] as { ear: Ear; f: AudioFrequency }[];
    const out: { ear: Ear; f: AudioFrequency }[] = [];
    for (const ear of protocol.ears) for (const f of protocol.frequencies) {
      const r = summary.points[ear]?.[f];
      if (!r || r.status === 'incomplete' || r.status === 'not_tested') out.push({ ear, f });
    }
    return out;
  }, [summary, protocol]);

  const off = (ear: Ear) => (ear === 'right' ? -5 : 5);
  const banana = smoothPath([...BANANA_TOP, ...BANANA_BOTTOM].map(([f, db]) => [x(f), y(db)]));
  const unit = calibrated ? 'dB HL' : t('audiotest.chart.relative');

  return (
    <div ref={ref} className="w-full">
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} role="img" aria-label={t('audiotest.chart.aria')} className="block select-none overflow-visible font-sans">
        <defs>
          <clipPath id={clipId}>
            <rect x={m.l} y={m.t} width={pw} height={ph} />
          </clipPath>
        </defs>
        {/* Reference bands */}
        {showBands &&
          HEARING_BANDS.map((b) => {
            const y1 = y(Math.max(DB_MIN, b.from - (b.id === 'normal' ? 0 : 0.5)));
            const y2 = y(Math.min(DB_MAX, b.to + 0.5));
            return (
              <g key={b.id}>
                <rect x={m.l} y={y1} width={pw} height={Math.max(0, y2 - y1)} fill={BAND_FILL[b.id]} />
                {!narrow && (
                  <text x={m.l + pw + 12} y={(y1 + y2) / 2} dominantBaseline="middle" className="fill-[var(--muted)] text-[11px] font-medium">
                    {t(`audiotest.band.${b.id}`)}
                  </text>
                )}
              </g>
            );
          })}

        {/* Frequencies that call for a closer look */}
        {highlight.map((f) => (
          <rect key={f} x={x(f / Math.SQRT2 ** 0.5)} y={m.t} width={x(f * Math.SQRT2 ** 0.5) - x(f / Math.SQRT2 ** 0.5)} height={ph} fill="oklch(0.78 0.15 70 / 0.16)" stroke="oklch(0.72 0.15 70 / 0.5)" strokeDasharray="3 3" rx={6} />
        ))}

        {/* Grid */}
        {AXIS_FREQS.map((f) => (
          <line key={f} x1={x(f)} x2={x(f)} y1={m.t} y2={m.t + ph} stroke="var(--line)" strokeWidth={protocol.frequencies.includes(f as AudioFrequency) ? 1.2 : 0.8} strokeDasharray={protocol.frequencies.includes(f as AudioFrequency) ? undefined : '2 4'} />
        ))}
        {Array.from({ length: (DB_MAX - DB_MIN) / 10 + 1 }, (_, i) => DB_MIN + i * 10).map((db) => (
          <g key={db}>
            <line x1={m.l} x2={m.l + pw} y1={y(db)} y2={y(db)} stroke="var(--line)" strokeWidth={db === 0 ? 1.2 : 0.7} />
            {(db % 20 === 0 || !narrow) && (
              <text x={m.l - 8} y={y(db)} textAnchor="end" dominantBaseline="middle" className="fill-[var(--subtle)] text-[10.5px] tabular-nums">
                {db}
              </text>
            )}
          </g>
        ))}
        {AXIS_FREQS.map((f) => (
          <text key={f} x={x(f)} y={m.t + ph + 18} textAnchor="middle" className={protocol.frequencies.includes(f as AudioFrequency) ? 'fill-[var(--fg)] text-[11.5px] font-semibold tabular-nums' : 'fill-[var(--subtle)] text-[10.5px] tabular-nums'}>
            {f >= 1000 ? `${f / 1000}k` : f}
          </text>
        ))}
        <text x={m.l + pw / 2} y={H - 6} textAnchor="middle" className="fill-[var(--muted)] text-[11px]">
          {t('audiotest.chart.frequency')}
        </text>
        <text transform={`translate(12 ${m.t + ph / 2}) rotate(-90)`} textAnchor="middle" className="fill-[var(--muted)] text-[11px]">
          {unit}
        </text>

        {/* Speech banana and everyday sounds: illustrative */}
        {showBanana && (
          <g aria-hidden clipPath={`url(#${clipId})`}>
            <path d={banana} fill="oklch(0.86 0.15 90 / 0.32)" stroke="oklch(0.74 0.15 80 / 0.9)" strokeWidth={1.2} strokeDasharray="5 4" />
            {PHONEMES.map((p) => (
              <text key={p.t} x={x(p.f)} y={y(p.db)} textAnchor="middle" dominantBaseline="middle" className="fill-[oklch(0.45_0.08_75)] text-[11px] font-semibold italic dark:fill-[oklch(0.88_0.08_85)]">
                {p.t}
              </text>
            ))}
          </g>
        )}
        {showSounds &&
          SOUNDS.map((s) => {
            const Icon = s.icon;
            return (
              <g key={s.id} aria-hidden opacity={0.75}>
                <circle cx={x(s.f)} cy={y(s.db)} r={13} fill="var(--surface)" stroke="var(--line-strong)" />
                <Icon x={x(s.f) - 8} y={y(s.db) - 8} width={16} height={16} strokeWidth={1.8} className="text-[var(--muted)]" />
                {!narrow && (
                  <text x={x(s.f) > m.l + pw - 150 ? x(s.f) - 17 : x(s.f) + 17} y={y(s.db)} textAnchor={x(s.f) > m.l + pw - 150 ? 'end' : 'start'} dominantBaseline="middle" className="fill-[var(--subtle)] text-[10px]">
                    {t(`audiotest.sound.${s.id}`)}
                  </text>
                )}
              </g>
            );
          })}

        {/* Measured responses */}
        {(['right', 'left'] as Ear[]).map((ear) => {
          const pts = plotted.filter((p) => p.ear === ear).sort((a, b) => a.f - b.f);
          if (pts.length < 2) return null;
          const d = pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.f) + off(ear)},${y(p.level)}`).join(' ');
          return <path key={ear} d={d} fill="none" stroke={EAR_COLOR[ear]} strokeWidth={2.4} strokeLinejoin="round" strokeLinecap="round" />;
        })}
        {plotted.map((p) => {
          const cx = x(p.f) + off(p.ear);
          const cy = y(p.level);
          const color = EAR_COLOR[p.ear];
          return (
            <g
              key={`${p.ear}-${p.f}`}
              tabIndex={still ? undefined : 0}
              role={still ? undefined : 'button'}
              aria-label={`${t(`audiotest.ear.${p.ear}`)} ${p.f} Hz: ${p.beyond ? t('audiotest.chart.beyond', { level: p.level }) : `${p.level} ${unit}`}`}
              onMouseEnter={() => !still && setHover(p)}
              onMouseLeave={() => setHover(null)}
              onFocus={() => !still && setHover(p)}
              onBlur={() => setHover(null)}
              className="cursor-default outline-none"
            >
              <circle cx={cx} cy={cy} r={14} fill="transparent" />
              {p.ear === 'right' ? (
                <circle cx={cx} cy={cy} r={6.5} fill="var(--surface)" stroke={color} strokeWidth={2.6} strokeDasharray={p.reliable ? undefined : '3 2'} />
              ) : (
                <path d={`M${cx - 6},${cy - 6} L${cx + 6},${cy + 6} M${cx + 6},${cy - 6} L${cx - 6},${cy + 6}`} stroke={color} strokeWidth={2.8} strokeLinecap="round" strokeDasharray={p.reliable ? undefined : '3 2'} />
              )}
              {p.beyond && <path d={`M${cx},${cy + 9} l0,12 m-4,-4 l4,4 l4,-4`} fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />}
              {!p.reliable && (
                <text x={cx + 9} y={cy - 9} className="text-[10px] font-bold" fill={color}>
                  ?
                </text>
              )}
            </g>
          );
        })}
        {missing.map(({ ear, f }) => (
          <text key={`m-${ear}-${f}`} x={x(f) + off(ear)} y={m.t + 12} textAnchor="middle" className="text-[11px] font-bold" fill={EAR_COLOR[ear]}>
            ?
          </text>
        ))}

        {hover && (
          <g pointerEvents="none">
            {(() => {
              const label = `${t(`audiotest.ear.${hover.ear}`)} · ${hover.f} Hz`;
              const value = hover.beyond ? t('audiotest.chart.beyond', { level: hover.level }) : `${hover.level} ${unit}`;
              const bw = Math.max(label.length, value.length) * 6.6 + 20;
              const bx = Math.min(W - bw - 4, Math.max(4, x(hover.f) - bw / 2));
              const by = y(hover.level) > m.t + 70 ? y(hover.level) - 58 : y(hover.level) + 18;
              return (
                <>
                  <rect x={bx} y={by} width={bw} height={42} rx={9} fill="var(--fg)" opacity={0.94} />
                  <text x={bx + 10} y={by + 16} className="fill-[var(--surface)] text-[11px] font-semibold">
                    {label}
                  </text>
                  <text x={bx + 10} y={by + 32} className="fill-[var(--surface)] text-[11px] opacity-80">
                    {value}
                  </text>
                </>
              );
            })()}
          </g>
        )}
      </svg>
    </div>
  );
}

/** Legend under the chart. */
export function AudiogramLegend({ banana, highlight }: { banana: boolean; highlight: boolean }) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[13px] text-muted">
      <span className="flex items-center gap-2">
        <svg width="16" height="16" aria-hidden>
          <circle cx="8" cy="8" r="5.5" fill="none" stroke={EAR_COLOR.right} strokeWidth="2.4" />
        </svg>
        {t('audiotest.ear.right')}
      </span>
      <span className="flex items-center gap-2">
        <svg width="16" height="16" aria-hidden>
          <path d="M3,3 L13,13 M13,3 L3,13" stroke={EAR_COLOR.left} strokeWidth="2.4" strokeLinecap="round" />
        </svg>
        {t('audiotest.ear.left')}
      </span>
      {banana && (
        <span className="flex items-center gap-2">
          <span className="size-3.5 rounded-full border border-dashed border-[oklch(0.74_0.15_80)] bg-[oklch(0.86_0.15_90/0.45)]" aria-hidden />
          {t('audiotest.chart.banana')}
        </span>
      )}
      {highlight && (
        <span className="flex items-center gap-2">
          <span className="size-3.5 rounded border border-dashed border-[oklch(0.72_0.15_70)] bg-[oklch(0.78_0.15_70/0.25)]" aria-hidden />
          {t('audiotest.chart.affected')}
        </span>
      )}
    </div>
  );
}
