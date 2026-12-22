import { computeCodiceFiscale, codiceFiscaleMatches, type Sex } from '@oto/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Download, Eraser, FileSignature, FileUp, MapPin, PenLine, Printer, TriangleAlert } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/input';
import { Dialog } from '@/components/ui/overlay';
import { ApiError, api, get, post } from '@/lib/api';
import { date } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { Patient } from './types';

/**
 * Miko, December 2026: the patient's identity complete and right, the codice fiscale worked out from it, and the
 * patient's form signed on the screen (or on paper as a backup) before anything else.
 */

// ---------------------------------------------------------------------------
// Place of birth

export interface PlaceOption {
  code: string;
  name: string;
  province: string | null;
  country: string | null;
  label: string;
}

function useDebounced<T>(value: T, ms = 200): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return v;
}

/** Type a few letters of the comune (or the country, for people born abroad) and pick it from the list. */
export function PlacePicker({ id, value, onChange, birthDate, invalid }: { id?: string; value: { code: string; label: string } | null; onChange: (p: { code: string; label: string } | null) => void; birthDate?: string; invalid?: boolean }) {
  const { t } = useTranslation();
  const [q, setQ] = useState(value?.label ?? '');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const dq = useDebounced(q.trim());
  useEffect(() => setQ(value?.label ?? ''), [value?.label]);
  const { data } = useQuery({
    queryKey: ['places', dq, birthDate ?? ''],
    queryFn: () => get<{ items: PlaceOption[] }>(`/api/places/birth?q=${encodeURIComponent(dq)}${birthDate ? `&date=${birthDate}` : ''}`).then((r) => r.items),
    enabled: open && dq.length >= 2 && dq !== value?.label,
    staleTime: 5 * 60_000,
  });
  const items = data ?? [];
  const pick = (p: PlaceOption) => {
    onChange({ code: p.code, label: p.label });
    setQ(p.label);
    setOpen(false);
  };
  return (
    <div className="relative">
      <MapPin className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-subtle" aria-hidden />
      <Input
        id={id}
        value={q}
        autoComplete="off"
        className={cn('pl-9', invalid && 'border-danger')}
        placeholder={t('identity.placePh')}
        role="combobox"
        aria-expanded={open && items.length > 0}
        aria-autocomplete="list"
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
          setActive(0);
          if (value) onChange(null);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (!items.length) return;
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setActive((a) => Math.min(a + 1, items.length - 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, 0));
          } else if (e.key === 'Enter') {
            e.preventDefault();
            pick(items[active]!);
          }
        }}
      />
      {open && items.length > 0 && (
        <ul role="listbox" className="absolute inset-x-0 top-full z-50 mt-1 max-h-64 overflow-y-auto rounded-xl border border-line bg-surface p-1 shadow-lg">
          {items.map((p, i) => (
            <li key={p.code + p.name} role="option" aria-selected={i === active}>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(p)}
                className={cn('flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm', i === active ? 'bg-accent-soft text-accent-text' : 'hover:bg-surface-2')}
              >
                <span className="font-medium">{p.label}</span>
                <span className="text-xs text-muted">{p.country ? t('identity.abroad') : t('identity.comune')} · {p.code}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Identity with the codice fiscale worked out

export interface IdentityValue {
  lastName: string;
  firstName: string;
  sex: Sex | '';
  birthDate: string;
  place: { code: string; label: string } | null;
  taxCode: string;
  /** The operator typed the code from the card (omocodia cases); otherwise it is the one worked out. */
  manualTaxCode: boolean;
}

export const identityFromPatient = (p: Pick<Patient, 'firstName' | 'lastName' | 'sex' | 'birthDate' | 'birthPlace' | 'birthPlaceCode' | 'taxCode'>): IdentityValue => ({
  lastName: p.lastName,
  firstName: p.firstName,
  sex: p.sex === 'M' || p.sex === 'F' ? p.sex : '',
  birthDate: p.birthDate ?? '',
  place: p.birthPlaceCode ? { code: p.birthPlaceCode, label: p.birthPlace ?? p.birthPlaceCode } : null,
  taxCode: p.taxCode ?? '',
  manualTaxCode: false,
});

const details = (v: IdentityValue) => ({ lastName: v.lastName, firstName: v.firstName, sex: v.sex || undefined, birthDate: v.birthDate, placeCode: v.place?.code ?? '' });

/** The codice fiscale for the identity: the one worked out, or the one typed when it matches (omocodia). */
export function identityTaxCode(v: IdentityValue): string | null {
  const computed = computeCodiceFiscale(details(v));
  if (!computed) return null;
  if (v.manualTaxCode) return codiceFiscaleMatches(v.taxCode, details(v)) ? v.taxCode.toUpperCase() : null;
  return computed;
}

export function identityComplete(v: IdentityValue): boolean {
  return !!(v.lastName.trim() && v.firstName.trim() && v.sex && v.birthDate && v.place && identityTaxCode(v));
}

export function IdentityFields({ value, onChange, errors = {}, autoFocus }: { value: IdentityValue; onChange: (v: IdentityValue) => void; errors?: Record<string, string>; autoFocus?: boolean }) {
  const { t } = useTranslation();
  const set = (patch: Partial<IdentityValue>) => onChange({ ...value, ...patch });
  const computed = useMemo(() => computeCodiceFiscale(details(value)), [value]);
  const today = new Date().toISOString().slice(0, 10);
  const manualOk = value.manualTaxCode && codiceFiscaleMatches(value.taxCode, details(value));
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label={t('patients.lastName')} required error={errors.lastName}>
        {(id) => <Input id={id} value={value.lastName} onChange={(e) => set({ lastName: e.target.value })} autoComplete="off" autoFocus={autoFocus} />}
      </Field>
      <Field label={t('patients.firstName')} required error={errors.firstName}>
        {(id) => <Input id={id} value={value.firstName} onChange={(e) => set({ firstName: e.target.value })} autoComplete="off" />}
      </Field>
      <Field label={t('identity.sex')} required error={errors.sex}>
        {() => (
          <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label={t('identity.sex')}>
            {(['M', 'F'] as const).map((s) => (
              <button
                key={s}
                type="button"
                role="radio"
                aria-checked={value.sex === s}
                onClick={() => set({ sex: s })}
                className={cn('h-10 rounded-[10px] border text-sm font-medium transition-colors', value.sex === s ? 'border-accent bg-accent-soft text-accent-text' : 'border-line bg-surface hover:bg-surface-2')}
              >
                {t(`identity.sexValue.${s}`)}
              </button>
            ))}
          </div>
        )}
      </Field>
      <Field label={t('patients.birthDate')} required error={errors.birthDate}>
        {(id) => <Input id={id} type="date" min="1900-01-01" max={today} value={value.birthDate} onChange={(e) => set({ birthDate: e.target.value })} />}
      </Field>
      <Field label={t('patients.birthPlace')} required error={errors.birthPlaceCode} hint={t('identity.placeHint')} className="sm:col-span-2">
        {(id) => <PlacePicker id={id} value={value.place} onChange={(place) => set({ place })} birthDate={value.birthDate || undefined} invalid={!!errors.birthPlaceCode} />}
      </Field>
      <div className="sm:col-span-2">
        <div className={cn('flex flex-wrap items-center gap-3 rounded-xl border px-4 py-3', computed ? 'border-accent/40 bg-accent-soft/50' : 'border-dashed border-line bg-surface-2')}>
          <span className="grid min-w-0 flex-1 gap-0.5">
            <span className="label-caps">{t('patients.taxCode')}</span>
            {value.manualTaxCode ? (
              <Input value={value.taxCode} onChange={(e) => set({ taxCode: e.target.value.toUpperCase().replace(/\s/g, '').slice(0, 16) })} className="mt-1 max-w-xs font-mono tracking-wider" maxLength={16} aria-label={t('patients.taxCode')} />
            ) : (
              <span className={cn('font-mono text-[18px] font-semibold tracking-[0.12em]', !computed && 'text-subtle')}>{computed ?? '················'}</span>
            )}
            <span className={cn('flex items-center gap-1.5 text-xs', errors.taxCode ? 'text-danger' : 'text-muted')}>
              {errors.taxCode ? (
                <>
                  <TriangleAlert className="size-3.5" />
                  {errors.taxCode}
                </>
              ) : value.manualTaxCode ? (
                manualOk ? (
                  <>
                    <CheckCircle2 className="size-3.5 text-success" />
                    {t('identity.cfManualOk')}
                  </>
                ) : (
                  t('identity.cfManualHint')
                )
              ) : computed ? (
                <>
                  <CheckCircle2 className="size-3.5 text-success" />
                  {t('identity.cfAuto')}
                </>
              ) : (
                t('identity.cfWaiting')
              )}
            </span>
          </span>
          {computed && (
            <Button type="button" variant="ghost" size="sm" onClick={() => set({ manualTaxCode: !value.manualTaxCode, taxCode: value.manualTaxCode ? '' : computed })}>
              {value.manualTaxCode ? t('identity.cfUseAuto') : t('identity.cfDifferent')}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Signature on the screen

export interface Strokes {
  width: number;
  height: number;
  strokes: [number, number][][];
}

/** Draw with a finger, a pen or the mouse. Kept as strokes, so the PDF draws the signature sharp. */
export function SignaturePad({ onChange, height = 200 }: { onChange: (s: Strokes | null) => void; height?: number }) {
  const { t } = useTranslation();
  const canvas = useRef<HTMLCanvasElement>(null);
  const strokes = useRef<[number, number][][]>([]);
  const drawing = useRef<number | null>(null);
  const [empty, setEmpty] = useState(true);
  const size = useRef({ w: 600, h: height });

  const pen = (ctx: CanvasRenderingContext2D, c: HTMLCanvasElement) => {
    const dpr = window.devicePixelRatio || 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = getComputedStyle(c).color || '#10213f';
  };
  const redraw = () => {
    const c = canvas.current;
    if (!c) return;
    const ctx = c.getContext('2d')!;
    pen(ctx, c);
    ctx.clearRect(0, 0, size.current.w, size.current.h);
    for (const s of strokes.current) {
      if (!s.length) continue;
      ctx.beginPath();
      ctx.moveTo(s[0]![0], s[0]![1]);
      if (s.length === 1) ctx.lineTo(s[0]![0] + 0.1, s[0]![1]);
      for (const [x, y] of s.slice(1)) ctx.lineTo(x, y);
      ctx.stroke();
    }
  };
  // Only the new bit of line is drawn while the patient signs, so long signatures stay smooth on tablets.
  const segment = (a: [number, number], b: [number, number]) => {
    const c = canvas.current;
    if (!c) return;
    const ctx = c.getContext('2d')!;
    pen(ctx, c);
    ctx.beginPath();
    ctx.moveTo(a[0], a[1]);
    ctx.lineTo(b[0] + (a[0] === b[0] && a[1] === b[1] ? 0.1 : 0), b[1]);
    ctx.stroke();
  };

  useEffect(() => {
    const c = canvas.current!;
    const fit = () => {
      const w = Math.max(1, c.parentElement!.clientWidth);
      const old = size.current.w;
      // A rotated tablet or a resized window: the signature is scaled with the box, never left outside it.
      if (old > 0 && w !== old && strokes.current.length) {
        const k = w / old;
        strokes.current = strokes.current.map((st) => st.map(([x, y]) => [Math.round(x * k * 10) / 10, y] as [number, number]));
      }
      const dpr = window.devicePixelRatio || 1;
      size.current = { w, h: height };
      c.width = Math.round(w * dpr);
      c.height = Math.round(height * dpr);
      c.style.width = `${w}px`;
      c.style.height = `${height}px`;
      redraw();
      if (w !== old && strokes.current.length) emit();
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(c.parentElement!);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [height]);

  /** The point under the finger, kept inside the box (a finger that slides out stays on the edge). */
  const point = (e: React.PointerEvent): [number, number] => {
    const r = canvas.current!.getBoundingClientRect();
    const x = Math.min(Math.max(e.clientX - r.left, 1), size.current.w - 1);
    const y = Math.min(Math.max(e.clientY - r.top, 1), size.current.h - 1);
    return [Math.round(x * 10) / 10, Math.round(y * 10) / 10];
  };
  const emit = () => {
    const pts = strokes.current.flat().length;
    setEmpty(pts === 0);
    onChange(pts ? { width: Math.round(size.current.w), height: size.current.h, strokes: strokes.current.map((s) => [...s]) } : null);
  };
  const clear = () => {
    strokes.current = [];
    redraw();
    emit();
  };
  const end = () => {
    if (drawing.current === null) return;
    drawing.current = null;
    // Very long signatures are thinned out, so they always fit what the server accepts.
    let all = strokes.current.flat().length;
    while (all > 5000) {
      strokes.current = strokes.current.map((st) => (st.length > 4 ? st.filter((_, i) => i % 2 === 0 || i === st.length - 1) : st));
      all = strokes.current.flat().length;
    }
    if (strokes.current.length > 180) strokes.current = strokes.current.filter((st) => st.length > 1).slice(-180);
    emit();
  };

  return (
    <div className="grid gap-2">
      <div className="relative overflow-hidden rounded-xl border-2 border-dashed border-line-strong bg-white text-[#10213f]">
        <canvas
          ref={canvas}
          className="block touch-none"
          aria-label={t('identity.signHere')}
          onPointerDown={(e) => {
            if (drawing.current !== null) return;
            e.preventDefault();
            e.currentTarget.setPointerCapture(e.pointerId);
            drawing.current = e.pointerId;
            const p = point(e);
            strokes.current.push([p]);
            segment(p, p);
          }}
          onPointerMove={(e) => {
            if (drawing.current !== e.pointerId) return;
            const s = strokes.current[strokes.current.length - 1]!;
            const p = point(e);
            const last = s[s.length - 1]!;
            if (Math.abs(p[0] - last[0]) + Math.abs(p[1] - last[1]) < 1.5 || s.length >= 1900) return;
            s.push(p);
            segment(last, p);
          }}
          onPointerUp={end}
          onPointerCancel={end}
          onLostPointerCapture={end}
        />
        <span className="pointer-events-none absolute inset-x-8 bottom-10 border-b border-[#c9cfd8]" aria-hidden />
        {empty && <span className="pointer-events-none absolute inset-x-0 bottom-3 text-center text-xs text-[#8a93a0]">{t('identity.signHere')}</span>}
      </div>
      <div className="flex justify-end">
        <Button type="button" variant="ghost" size="sm" onClick={clear} disabled={empty}>
          <Eraser />
          {t('identity.clear')}
        </Button>
      </div>
    </div>
  );
}

/** The signature step: on the screen (required), with printing, signing and scanning as the backup. */
export function SignatureStep({ mode, onMode, onStrokes }: { mode: 'screen' | 'paper'; onMode: (m: 'screen' | 'paper') => void; onStrokes: (s: Strokes | null) => void }) {
  const { t } = useTranslation();
  return (
    <div className="grid gap-4">
      {mode === 'screen' ? (
        <>
          <div className="grid gap-1">
            <p className="flex items-center gap-2 text-sm font-semibold">
              <PenLine className="size-4 text-accent-text" />
              {t('identity.signTitle')}
            </p>
            <p className="text-[13px] text-muted">{t('identity.signBody')}</p>
          </div>
          <SignaturePad onChange={onStrokes} />
          <button type="button" className="justify-self-start text-[13px] font-medium text-accent-text hover:underline" onClick={() => onMode('paper')}>
            {t('identity.cantSign')}
          </button>
        </>
      ) : (
        <div className="grid gap-3 rounded-xl border border-line bg-surface-2 p-4">
          <p className="flex items-center gap-2 text-sm font-semibold">
            <Printer className="size-4 text-accent-text" />
            {t('identity.paperTitle')}
          </p>
          <ol className="grid list-decimal gap-1 pl-5 text-[13px] text-muted">
            <li>{t('identity.paper1')}</li>
            <li>{t('identity.paper2')}</li>
            <li>{t('identity.paper3')}</li>
          </ol>
          <p className="text-[13px] font-medium">{t('identity.paperNote')}</p>
          <button type="button" className="justify-self-start text-[13px] font-medium text-accent-text hover:underline" onClick={() => onMode('screen')}>
            {t('identity.backToScreen')}
          </button>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// The signed form on the patient's file, and the paper backup

export const formPdfUrl = (id: string) => `/api/centre/patients/${id}/form.pdf`;

export function useUploadSignedForm(id: string, onDone?: (p: Patient) => void) {
  const qc = useQueryClient();
  const { t } = useTranslation();
  return useMutation({
    meta: { silent: true },
    mutationFn: (file: File) => {
      const form = new FormData();
      form.append('file', file, file.name);
      return api<{ patient: Patient }>(`/api/centre/patients/${id}/signed-form`, { form });
    },
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ['patient', id] });
      void qc.invalidateQueries({ queryKey: ['patients'] });
      toast.success(t('identity.scanSaved'));
      onDone?.(r.patient);
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : String(e)),
  });
}

/** Download the form to print, and upload the scan once signed. */
export function PaperActions({ id, onDone }: { id: string; onDone?: (p: Patient) => void }) {
  const { t } = useTranslation();
  const input = useRef<HTMLInputElement>(null);
  const upload = useUploadSignedForm(id, onDone);
  return (
    <div className="flex flex-wrap gap-2">
      <Button variant="secondary" asChild>
        <a href={formPdfUrl(id)} target="_blank" rel="noreferrer">
          <Download />
          {t('identity.downloadToPrint')}
        </a>
      </Button>
      <Button variant="primary" loading={upload.isPending} onClick={() => input.current?.click()}>
        <FileUp />
        {t('identity.uploadScan')}
      </Button>
      <input ref={input} type="file" accept="application/pdf,image/jpeg,image/png" capture="environment" className="hidden" onChange={(e) => e.target.files?.[0] && upload.mutate(e.target.files[0])} />
    </div>
  );
}

/** Sign now on the screen (a dialog with the pad). */
export function SignNowDialog({ open, onOpenChange, id, onDone }: { open: boolean; onOpenChange: (o: boolean) => void; id: string; onDone?: (p: Patient) => void }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [strokes, setStrokes] = useState<Strokes | null>(null);
  const [mode, setMode] = useState<'screen' | 'paper'>('screen');
  const sign = useMutation({
    meta: { silent: true },
    mutationFn: () => post<{ patient: Patient }>(`/api/centre/patients/${id}/signature`, { strokes }),
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ['patient', id] });
      void qc.invalidateQueries({ queryKey: ['patients'] });
      toast.success(t('identity.signed'));
      onOpenChange(false);
      onDone?.(r.patient);
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : String(e)),
  });
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (o) {
          setStrokes(null);
          setMode('screen');
        }
        onOpenChange(o);
      }}
      title={t('identity.signDialogTitle')}
      size="lg"
      footer={
        mode === 'screen' ? (
          <>
            <Button variant="ghost" onClick={() => onOpenChange(false)}>
              {t('common.cancel')}
            </Button>
            <Button variant="primary" disabled={!strokes} loading={sign.isPending} onClick={() => sign.mutate()}>
              <FileSignature />
              {t('identity.confirmSignature')}
            </Button>
          </>
        ) : undefined
      }
    >
      {open && (
        <div className="grid gap-4">
          <SignatureStep mode={mode} onMode={setMode} onStrokes={setStrokes} />
          {mode === 'paper' && (
            <PaperActions
              id={id}
              onDone={(p) => {
                onOpenChange(false);
                onDone?.(p);
              }}
            />
          )}
        </div>
      )}
    </Dialog>
  );
}

/** On the patient's file: is the form signed, how, and the PDF. */
export function PatientFormCard({ p }: { p: Patient }) {
  const { t } = useTranslation();
  const [signing, setSigning] = useState(false);
  const identityMissing = p.missing.filter((m) => m !== 'signature');
  return (
    <section className={cn('card card-pad grid gap-3', !p.form.signedAt && 'border-warning/50')}>
      <div className="flex flex-wrap items-center gap-2">
        <FileSignature className={cn('size-4', p.form.signedAt ? 'text-success' : 'text-warning')} />
        <h2 className="text-[15px] font-semibold">{t('identity.formTitle')}</h2>
        <span className={cn('rounded-full px-2 py-0.5 text-[11.5px] font-semibold', p.form.signedAt ? 'bg-success-soft text-success' : 'bg-warning-soft text-[oklch(0.5_0.12_70)]')}>
          {p.form.signedAt ? t(`identity.signedBy.${p.form.method ?? 'screen'}`) : t('identity.notSigned')}
        </span>
      </div>
      <p className="text-[13px] text-muted">
        {p.form.signedAt
          ? t('identity.signedOn', { date: date(p.form.signedAt), name: p.formSignedByName ?? '—' })
          : identityMissing.length
            ? t('identity.completeFirst')
            : t('identity.notSignedBody')}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" size="sm" asChild>
          <a href={formPdfUrl(p.id)} target="_blank" rel="noreferrer">
            <Download />
            {p.form.method === 'screen' ? t('identity.downloadSigned') : t('identity.downloadToPrint')}
          </a>
        </Button>
        {p.formScan && (
          <Button variant="secondary" size="sm" asChild>
            <a href={p.formScan.url} target="_blank" rel="noreferrer">
              <FileSignature />
              {t('identity.viewScan')}
            </a>
          </Button>
        )}
        {!p.form.signedAt && !identityMissing.length && (
          <Button variant="primary" size="sm" onClick={() => setSigning(true)}>
            <PenLine />
            {t('identity.signNow')}
          </Button>
        )}
      </div>
      <SignNowDialog open={signing} onOpenChange={setSigning} id={p.id} />
    </section>
  );
}
