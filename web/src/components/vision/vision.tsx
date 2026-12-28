import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import {
  decimalTenths,
  snellen20,
  VISION_TESTS,
  type AcuityResult,
  type FindingLevel,
  type OptoDir,
  type VisionFinding,
  type VisionOutcome,
  type VisionResults,
  type VisionTest,
} from '@oto/shared';
import { Badge } from '@/components/ui/badge';
import { dateTime } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { PatientBrief } from '@/components/care/types';
import { fullName } from '@/components/care/patients';

// ---------------------------------------------------------------------------
// Types (as the API returns them)

export interface VisionSetup {
  pxPerMm: number;
  calibrated: boolean;
  distanceM: number;
  correction: 'unknown' | 'glasses' | 'contacts' | 'none';
  checks: Record<'brightness' | 'light' | 'nightMode' | 'measured', boolean>;
  screen: { w: number; h: number; dpr: number };
}

type WithMs<T> = T & { ms?: number | null };
export interface VisionScreening {
  id: string;
  number: string;
  status: 'in_progress' | 'completed' | 'abandoned';
  trial: boolean;
  setup: VisionSetup | null;
  results: VisionResults & { acuity?: Partial<Record<'R' | 'L', WithMs<AcuityResult>>> };
  done: Record<VisionTest, 'none' | 'partial' | 'done'>;
  findings: VisionFinding[];
  outcome: VisionOutcome | null;
  age: number | null;
  patient: PatientBrief | null;
  location: { id: string; name: string; code: string; town: string | null } | null;
  operatorName: string | null;
  startedAt: string;
  completedAt: string | null;
  can: { edit: boolean; complete: boolean; abandon: boolean };
}

export interface VisionRow {
  id: string;
  number: string;
  status: VisionScreening['status'];
  trial: boolean;
  outcome: VisionOutcome | null;
  testsDone: number;
  startedAt: string;
  completedAt: string | null;
  patient: PatientBrief;
  location: { id: string; name: string; code: string; town: string | null };
}

// ---------------------------------------------------------------------------
// The optotype

const E_PATH = 'M0 0H5V1H1V2H5V3H1V4H5V5H0Z';
const ROT: Record<OptoDir, number> = { right: 0, down: 90, left: 180, up: 270 };

/** The tumbling E, `size` CSS pixels high, its opening pointing to `dir`. Drawn crisp, never smoothed. */
export function OptoE({ size, dir, fill = '#000', className }: { size: number; dir: OptoDir; fill?: string; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 5 5" style={{ transform: `rotate(${ROT[dir]}deg)` }} shapeRendering="crispEdges" className={className} aria-hidden>
      <path d={E_PATH} fill={fill} />
    </svg>
  );
}

// ---------------------------------------------------------------------------
// Device calibration: remembered on this tablet (not patient data)

const CAL_KEY = 'oto-vision-calibration';
export const NOMINAL_PX_PER_MM = 96 / 25.4;
export function loadCalibration(): { pxPerMm: number; calibrated: boolean; distanceM: number } {
  try {
    const v = JSON.parse(localStorage.getItem(CAL_KEY) ?? 'null') as { pxPerMm?: number; calibrated?: boolean; distanceM?: number } | null;
    return { pxPerMm: v?.pxPerMm && v.pxPerMm > 1 ? v.pxPerMm : NOMINAL_PX_PER_MM, calibrated: !!v?.calibrated, distanceM: v?.distanceM ?? 2 };
  } catch {
    return { pxPerMm: NOMINAL_PX_PER_MM, calibrated: false, distanceM: 2 };
  }
}
export function saveCalibration(v: { pxPerMm: number; calibrated: boolean; distanceM: number }) {
  try {
    localStorage.setItem(CAL_KEY, JSON.stringify(v));
  } catch {
    /* private mode: the operator calibrates again next time */
  }
}

// ---------------------------------------------------------------------------
// Outcome and findings

const TONE: Record<FindingLevel, 'success' | 'warning' | 'danger'> = { g: 'success', b: 'warning', w: 'danger' };
const OUTCOME_LEVEL: Record<VisionOutcome, FindingLevel> = { normal: 'g', borderline: 'b', refer: 'w' };

export function VisionOutcomeBadge({ outcome, status, className }: { outcome: VisionOutcome | null; status?: VisionScreening['status']; className?: string }) {
  const { t } = useTranslation();
  if (!outcome) return <Badge tone={status === 'abandoned' ? 'neutral' : 'accent'} dot={status === 'in_progress'} className={className}>{t(`vision.status.${status ?? 'in_progress'}`)}</Badge>;
  return (
    <Badge tone={TONE[OUTCOME_LEVEL[outcome]]} className={className}>
      {t(`vision.outcome.${outcome}`)}
    </Badge>
  );
}

export function LevelChip({ level }: { level: FindingLevel }) {
  const { t } = useTranslation();
  return <Badge tone={TONE[level]}>{t(`vision.level.${level}`)}</Badge>;
}

const nf = (x: number, d = 2) => x.toFixed(d).replace('.', ',');

export function fmtAcuity(t: TFunction, x: AcuityResult) {
  return `${x.capped ? '≤ ' : ''}${nf(x.lm)} logMAR · ${decimalTenths(x.lm)}/10 · 20/${snellen20(x.lm)}`;
}
const fmtDeg = (t: TFunction, v: number) => (v >= 99 ? t('vision.val.notReached') : `${nf(v, 1)}°`);

/** The measured value of a finding, in words, from the stored results. */
export function findingValue(t: TFunction, f: VisionFinding, r: VisionResults): string {
  const eye = f.eye === 'B' ? null : f.eye;
  switch (f.kind) {
    case 'acuity': {
      const x = r.acuity?.[eye!];
      return x ? `${fmtAcuity(t, x)} (${t('vision.val.series', { a: nf(x.series[0]), b: nf(x.series[1]) })})` : '—';
    }
    case 'acuityDiff': {
      const df = Math.abs((r.acuity?.R?.lm ?? 0) - (r.acuity?.L?.lm ?? 0));
      return t('vision.val.diff', { value: nf(df), count: Math.round(df / 0.1) });
    }
    case 'near':
      return r.near ? `${fmtAcuity(t, r.near)} (${t('vision.val.series', { a: nf(r.near.series[0]), b: nf(r.near.series[1]) })})` : '—';
    case 'astig': {
      const x = r.astig?.[eye!];
      if (!x) return '—';
      return x.axis ? t(x.rel === 'high' ? 'vision.val.astigAxis' : 'vision.val.astigAxisOnce', { axis: x.axis }) : t('vision.val.astigUniform');
    }
    case 'duo': {
      const x = r.duo?.[eye!];
      if (!x) return '—';
      return t('vision.val.duoWith', { v: t(`vision.duo.${x.corrected}`) }) + (x.uncorrected ? `; ${t('vision.val.duoWithout', { v: t(`vision.duo.${x.uncorrected}`) })}` : '');
    }
    case 'amsler': {
      const x = r.amsler?.[eye!];
      if (!x) return '—';
      if (!x.issues.length) return t('vision.val.amslerOk');
      return x.issues.map((i) => t(`vision.amslerIssue.${i}`)).join(', ') + (x.zones.length ? `; ${t('vision.val.zones', { zones: x.zones.map((z) => t(`vision.zone.${z}`).toLowerCase()).join(', ') })}` : '');
    }
    case 'contrast':
      return r.contrast ? t('vision.val.contrast', { lcs: nf(r.contrast.lcs), pct: nf(100 / 10 ** r.contrast.lcs, 1), a: nf(r.contrast.series[0]), b: nf(r.contrast.series[1]) }) : '—';
    case 'color':
      return r.color ? t('vision.val.color', { rg: fmtDeg(t, r.color.rg), by: fmtDeg(t, r.color.by) }) : '—';
  }
}

/** What the value is compared with. */
export function findingRef(t: TFunction, f: VisionFinding, ageKnown: boolean): string {
  const forAge = ageKnown ? ` ${t('vision.ref.forAge')}` : '';
  switch (f.kind) {
    case 'acuity':
      return t('vision.ref.acuity', { limit: nf(f.limit ?? 0.1, 1), tenths: decimalTenths(f.limit ?? 0.1) }) + forAge;
    case 'contrast':
      return t('vision.ref.contrast', { limit: nf(f.limit ?? 1.65) }) + forAge;
    default:
      return t(`vision.ref.${f.kind}`);
  }
}

export function findingTitle(t: TFunction, f: VisionFinding) {
  return f.eye === 'B' ? t(`vision.kind.${f.kind}`) : t('vision.kindEye', { kind: t(`vision.kind.${f.kind}`), eye: t(`vision.eye.${f.eye}`) });
}

/** The results table: one row per finding, with the advice for anything to look into. */
export function FindingsTable({ s }: { s: Pick<VisionScreening, 'findings' | 'results' | 'age'> }) {
  const { t } = useTranslation();
  if (!s.findings.length) return <p className="text-sm text-muted">{t('vision.noResults')}</p>;
  return (
    <div className="scroll-thin -mx-[var(--pad-card)] overflow-x-auto px-[var(--pad-card)] focus-visible:outline-2 focus-visible:outline-accent" tabIndex={0} role="region" aria-label="VISTATEST">
      <table className="w-full min-w-[760px] border-collapse text-[13.5px]">
        <thead>
          <tr className="border-b border-line text-left text-[12px] font-medium text-subtle">
            <th className="py-2 pr-3 font-medium">{t('vision.col.test')}</th>
            <th className="py-2 pr-3 font-medium">{t('vision.col.result')}</th>
            <th className="py-2 pr-3 font-medium">{t('vision.col.ref')}</th>
            <th className="py-2 pr-3 font-medium">{t('vision.col.level')}</th>
            <th className="py-2 pr-3 font-medium">{t('vision.col.reliability')}</th>
            <th className="py-2 font-medium">{t('vision.col.advice')}</th>
          </tr>
        </thead>
        <tbody>
          {s.findings.map((f, i) => (
            <tr key={i} className={cn('border-b border-line align-top', f.level === 'w' && 'bg-danger-soft/40')}>
              <td className="py-2.5 pr-3 font-medium">{findingTitle(t, f)}</td>
              <td className="py-2.5 pr-3">{findingValue(t, f, s.results)}</td>
              <td className="py-2.5 pr-3 text-muted">{findingRef(t, f, s.age !== null)}</td>
              <td className="py-2.5 pr-3">
                <LevelChip level={f.level} />
              </td>
              <td className="py-2.5 pr-3 text-muted">{f.rel ? t(`vision.rel.${f.rel}`) : '–'}</td>
              <td className="py-2.5">
                {t(`vision.advice.${f.advice}`)}
                {f.level !== 'g' && <span className="mt-0.5 block text-[12px] text-subtle">{t(`vision.who.${f.who}`)}</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ---------------------------------------------------------------------------
// The receipt-style report (printable)

const SECTION_KINDS: Record<VisionTest, VisionFinding['kind'][]> = {
  acuity: ['acuity', 'acuityDiff'],
  near: ['near'],
  astig: ['astig'],
  duo: ['duo'],
  amsler: ['amsler'],
  contrast: ['contrast'],
  color: ['color'],
};

function Kv({ k, v, bold }: { k: string; v: string; bold?: boolean }) {
  return (
    <div className="flex justify-between gap-2">
      <span className="shrink-0">{k}</span>
      <span className={cn('min-w-0 break-words text-right', bold && 'font-bold')}>{v}</span>
    </div>
  );
}
const Hr = () => <div className="my-[7px] border-t border-dashed border-[#555]" />;

/** A summary printed like the slip of an analyser, as in Miko's page. Prints alone on the page. */
export function VisionReceipt({ s }: { s: VisionScreening }) {
  const { t } = useTranslation();
  const p = s.patient;
  const at = s.completedAt ?? s.startedAt;
  const setup = s.setup;
  const ms = (x: unknown) => {
    const v = x && typeof x === 'object' && 'ms' in x ? (x as { ms: unknown }).ms : null;
    return typeof v === 'number' && v >= 1000 ? `${Math.round(v / 1000)} s` : null;
  };
  const msOf = (f: VisionFinding) => {
    const r = s.results as Record<string, unknown>;
    const v = f.eye === 'B' ? r[f.kind] : (r[f.kind] as Record<string, unknown> | undefined)?.[f.eye];
    return ms(v);
  };
  const actions = s.findings.filter((f) => f.level !== 'g');
  const yesNo = (v?: boolean) => (v ? t('vision.receipt.yes') : t('vision.receipt.notConfirmed'));
  return (
    <div className="vision-receipt relative bg-[#fdfdfb] px-[18px] py-[22px] font-mono text-[12.5px] leading-[1.45] text-[#111] shadow-[0_16px_36px_-18px_#0008] print:mx-auto print:w-[80mm] print:shadow-none" aria-label={t('vision.receipt.label')}>
      <div className="text-center font-bold">{t('vision.receipt.title')}</div>
      <div className="text-center">{t('vision.receipt.subtitle')}</div>
      <Hr />
      <div className="text-center font-bold">{t('vision.receipt.screening')}</div>
      <div className="text-center font-bold">{t('vision.receipt.notDiagnostic')}</div>
      {s.trial && <div className="text-center font-bold">{t('vision.receipt.trial')}</div>}
      <Hr />
      <Kv k={t('vision.receipt.date')} v={dateTime(at)} />
      <Kv k={t('vision.receipt.id')} v={s.number} />
      <Kv k={t('vision.receipt.patient')} v={p ? `${fullName(p)} · ${p.code}` : '—'} />
      <Kv k={t('vision.receipt.age')} v={s.age !== null ? t('vision.receipt.years', { count: s.age }) : '—'} />
      <Kv k={t('vision.receipt.correction')} v={setup ? t(`vision.correction.${setup.correction}`) : '—'} />
      {s.location && <Kv k={t('vision.receipt.facility')} v={s.location.code} />}
      <Hr />
      <div className="font-bold">{t('vision.receipt.conditions')}</div>
      {setup ? (
        <>
          <Kv k={t('vision.receipt.screen')} v={`${setup.screen.w}x${setup.screen.h} @${setup.screen.dpr}x`} />
          <Kv k={t('vision.receipt.calibration')} v={setup.calibrated ? `${nf(setup.pxPerMm)} px/mm` : t('vision.receipt.notDone')} />
          <Kv k={t('vision.receipt.distance')} v={distLabel(setup.distanceM)} />
          {(['brightness', 'light', 'nightMode', 'measured'] as const).map((k) => (
            <Kv key={k} k={t(`vision.receipt.check.${k}`)} v={yesNo(setup.checks[k])} />
          ))}
        </>
      ) : (
        <div>{t('vision.receipt.notDone')}</div>
      )}
      {VISION_TESTS.map((test) => {
        const rows = s.findings.filter((f) => SECTION_KINDS[test].includes(f.kind));
        return (
          <div key={test}>
            <Hr />
            <div className="font-bold">{t(`vision.receipt.section.${test}`)}</div>
            <div>{t('vision.receipt.method', { text: t(`vision.method.${test}`) })}</div>
            {!rows.length ? (
              <Kv k={t('vision.receipt.state')} v={t('vision.receipt.notRun')} />
            ) : (
              rows.map((f, i) => (
                <div key={i} className="mt-1.5">
                  <Kv k={f.eye === 'B' ? (f.kind === 'acuityDiff' ? t('vision.receipt.diff') : t('vision.receipt.both')) : (f.eye === 'R' ? t('vision.receipt.eyeR') : t('vision.receipt.eyeL'))} v={t(`vision.levelShort.${f.level}`)} bold />
                  <div>{t('vision.receipt.value', { v: findingValue(t, f, s.results) })}</div>
                  <div>{t('vision.receipt.ref', { v: findingRef(t, f, s.age !== null) })}</div>
                  {f.bar !== null && (
                    <div className="mb-1 mt-0.5 flex gap-[2px]">
                      {Array.from({ length: 10 }, (_, k) => (
                        <i key={k} className={cn('h-2 flex-1 border border-[#111]', k < Math.round(f.bar! * 10) && 'bg-[#111]')} />
                      ))}
                    </div>
                  )}
                  {f.rel && <Kv k={t('vision.receipt.reliability')} v={t(`vision.rel.${f.rel}`)} />}
                  {msOf(f) && <Kv k={t('vision.receipt.duration')} v={msOf(f)!} />}
                </div>
              ))
            )}
          </div>
        );
      })}
      <Hr />
      <div className="font-bold">{t('vision.receipt.overall')}</div>
      {!s.findings.length ? (
        <div>{t('vision.noResults')}</div>
      ) : (
        <>
          <Kv k={t('vision.receipt.outcome')} v={s.outcome ? t(`vision.levelShort.${s.outcome === 'normal' ? 'g' : s.outcome === 'borderline' ? 'b' : 'w'}`) : '—'} bold />
          {!actions.length ? (
            <div>{t('vision.receipt.noAlarm')}</div>
          ) : (
            actions.map((f, i) => (
              <div key={i}>
                {i + 1}. {findingTitle(t, f)}: {t(`vision.advice.${f.advice}`)}
                <div className="pl-4">→ {t(`vision.who.${f.who}`)}</div>
              </div>
            ))
          )}
          {s.findings.some((f) => f.rel === 'low') && <div className="mt-1">{t('vision.receipt.lowNote')}</div>}
        </>
      )}
      <Hr />
      <div>{t('vision.receipt.disclaimer')}</div>
      <div className="h-1.5" />
      <Kv k={t('vision.receipt.operator')} v={s.operatorName ?? '______________'} />
      <div className="h-1.5" />
      <Kv k={t('vision.receipt.signature')} v="______________" />
      <Hr />
      <div className="text-center">{t('vision.receipt.end')}</div>
    </div>
  );
}

export const distLabel = (d: number) => (d < 1 ? `${Math.round(d * 100)} cm` : `${String(d).replace('.', ',')} m`);
