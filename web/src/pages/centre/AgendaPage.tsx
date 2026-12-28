import { BOOKING_SERVICES, BOOKING_SERVICE_KEYS, SLOT_MINUTES, WEEKDAYS, italianHoliday, type BookingService, type OpeningHours } from '@oto/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarDays, CalendarPlus, ChevronLeft, ChevronRight, Clock, Copy, ExternalLink, LayoutGrid, Link2, Phone, Printer, Settings2, UserRound } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { PatientFinder } from '@/components/care/patients';
import type { PatientBrief } from '@/components/care/types';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field, Input, Select, Textarea } from '@/components/ui/input';
import { EmptyState, PageHeader } from '@/components/ui/misc';
import { Dialog, useConfirm } from '@/components/ui/overlay';
import { ApiError, get, patch, post, put } from '@/lib/api';
import { money } from '@/lib/format';
import { cn } from '@/lib/utils';

export interface Appointment {
  id: string;
  service: BookingService;
  date: string;
  time: string;
  endTime: string;
  status: 'booked' | 'arrived' | 'done' | 'no_show' | 'cancelled';
  patientId: string | null;
  firstName: string;
  lastName: string;
  phone: string;
  email: string | null;
  note: string | null;
  source: 'staff' | 'link';
}
interface AgendaData {
  today: string;
  shop: { id: string; name: string; code: string };
  settings: { hours: OpeningHours; slotMinutes: number; capacity: number; linkEnabled: boolean; closedOnHolidays: boolean; link: string; qr: string };
  items: Appointment[];
}

const addDays = (d: string, n: number) => {
  const x = new Date(`${d}T12:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};
const weekdayIdx = (d: string) => (new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7;
const mondayOf = (d: string) => addDays(d, -weekdayIdx(d));

export function serviceLabel(t: TFunction, s: BookingService) {
  const x = BOOKING_SERVICES[s];
  if (!x) return t('agenda.service.unknown');
  return x.price === null ? t(`agenda.service.${s}`) : `${t(`agenda.service.${s}`)} · ${x.perArea ? t('agenda.perArea', { price: money(x.price) }) : money(x.price)}`;
}

/** The shop's calendar: who comes when, booked by the staff or by patients through the shop's link. */
export function AgendaPage() {
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const confirm = useConfirm();
  const navigate = useNavigate();
  // A booked Screening 112: start (or pick up) the patient's check-up straight from the appointment.
  const startCheckup = useMutation({
    mutationFn: (patientId: string) => post<{ checkup: { id: string } }>('/api/centre/checkups', { patientId }),
    onSuccess: (r) => navigate(`/centre/screening112/${r.checkup.id}`),
  });
  // "?day=2026-12-24" (from a notification of an online booking) opens that day.
  const [params, setParams] = useSearchParams();
  const asked = /^\d{4}-\d{2}-\d{2}$/.test(params.get('day') ?? '') ? params.get('day') : null;
  const [day, setDay] = useState<string | null>(asked);
  const [week, setWeek] = useState<string | null>(asked ? mondayOf(asked) : null);
  useEffect(() => {
    if (!asked) return;
    setDay(asked);
    setWeek(mondayOf(asked));
    setParams((p) => { p.delete('day'); return p; }, { replace: true });
  }, [asked, setParams]);
  const [creating, setCreating] = useState(false);
  const [moving, setMoving] = useState<Appointment | null>(null);
  const [linking, setLinking] = useState<Appointment | null>(null);
  const [showLink, setShowLink] = useState(false);
  const [showHours, setShowHours] = useState(false);
  const { data: base } = useQuery({ queryKey: ['agenda', 'base'], queryFn: () => get<AgendaData>('/api/centre/agenda?days=1') });
  const today = base?.today ?? null;
  const from = week ?? (today ? mondayOf(today) : null);
  const { data, isLoading } = useQuery({ queryKey: ['agenda', from], queryFn: () => get<AgendaData>(`/api/centre/agenda?from=${from}&days=7`), enabled: !!from, placeholderData: (p) => p });
  const selected = day ?? today;
  const refresh = () => void qc.invalidateQueries({ queryKey: ['agenda'] });
  const update = useMutation({
    mutationFn: (v: { id: string; body: Record<string, unknown> }) => patch(`/api/centre/agenda/${v.id}`, v.body),
    onSuccess: refresh,
  });
  const fmtDay = useMemo(() => new Intl.DateTimeFormat(i18n.language === 'it' ? 'it-IT' : 'en-GB', { weekday: 'short', day: 'numeric', timeZone: 'UTC' }), [i18n.language]);
  const fmtLong = useMemo(() => new Intl.DateTimeFormat(i18n.language === 'it' ? 'it-IT' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }), [i18n.language]);
  const days = from ? Array.from({ length: 7 }, (_, i) => addDays(from, i)) : [];
  const items = (data?.items ?? []).filter((a) => a.date === selected);
  const hours = data?.settings.hours;
  const selectedHoliday = selected && data?.settings.closedOnHolidays !== false ? italianHoliday(selected) : null;
  const dayHours = selected && hours && !selectedHoliday ? hours[WEEKDAYS[weekdayIdx(selected)]!] : [];

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <PageHeader
        eyebrow={data?.shop.name}
        title={t('agenda.title')}
        subtitle={t('agenda.subtitle')}
        actions={
          <div className="flex flex-wrap gap-2 print:hidden">
            <Button variant="secondary" onClick={() => setShowLink(true)} disabled={!data}>
              <Link2 />
              {t('agenda.patientLink')}
            </Button>
            <Button variant="secondary" onClick={() => setShowHours(true)} disabled={!data}>
              <Settings2 />
              {t('agenda.hours')}
            </Button>
            <Button variant="secondary" onClick={() => window.print()} disabled={!data} className="max-sm:hidden">
              <Printer />
              {t('agenda.print')}
            </Button>
            <Button variant="primary" onClick={() => setCreating(true)} disabled={!data}>
              <CalendarPlus />
              {t('agenda.new')}
            </Button>
          </div>
        }
      />

      <div className="flex items-center gap-2 print:hidden">
        <Button variant="ghost" size="sm" className="max-sm:px-1" onClick={() => from && setWeek(addDays(from, -7))} aria-label={t('agenda.prevWeek')}>
          <ChevronLeft />
        </Button>
        <div className="grid flex-1 grid-cols-7 gap-1 sm:gap-1.5">
          {days.map((d) => {
            const n = (data?.items ?? []).filter((a) => a.date === d && !['cancelled', 'no_show'].includes(a.status)).length;
            const holiday = data?.settings.closedOnHolidays !== false ? italianHoliday(d) : null;
            const closed = hours ? !(hours[WEEKDAYS[weekdayIdx(d)]!] ?? []).length || !!holiday : false;
            return (
              <button
                key={d}
                type="button"
                onClick={() => setDay(d)}
                className={cn(
                  'grid min-h-[60px] place-items-center rounded-xl border px-1 py-1.5 text-center transition-colors',
                  d === selected ? 'border-accent bg-accent text-accent-fg' : 'border-line bg-surface hover:bg-surface-2',
                  closed && d !== selected && 'bg-surface-2/70 text-muted',
                )}
              >
                <span className="text-[11.5px] capitalize leading-tight sm:text-[12px]">{fmtDay.format(new Date(`${d}T12:00:00Z`))}</span>
                {/* Phones: a number badge (a word does not fit in 1/7 of the width); wider screens: the words. */}
                <span className={cn('text-[11px] sm:hidden', d === selected ? 'text-accent-fg' : 'text-muted')} aria-hidden={!!n}>
                  {closed ? '×' : n ? <span className={cn('inline-grid min-w-5 place-items-center rounded-full px-1 font-semibold', d === selected ? 'bg-accent-fg text-accent' : 'bg-accent-soft text-accent-text')}>{n}</span> : '—'}
                </span>
                <span className={cn('hidden text-[11px] sm:inline', d === selected ? 'text-accent-fg' : 'text-muted')}>{holiday ? t('agenda.holidayShort') : closed ? t('agenda.closed') : n ? t('agenda.count', { count: n }) : '—'}</span>
                {d === today && <span className={cn('size-1.5 rounded-full', d === selected ? 'bg-accent-fg' : 'bg-accent')} aria-label={t('agenda.today')} />}
              </button>
            );
          })}
        </div>
        <Button variant="ghost" size="sm" className="max-sm:px-1" onClick={() => from && setWeek(addDays(from, 7))} aria-label={t('agenda.nextWeek')}>
          <ChevronRight />
        </Button>
      </div>
      {today && selected !== today && (
        <button type="button" className="justify-self-start text-[13px] font-medium text-accent-text hover:underline print:hidden" onClick={() => { setDay(today); setWeek(null); }}>
          {t('agenda.backToToday')}
        </button>
      )}

      <section className="grid gap-3">
        <h2 className="flex flex-wrap items-baseline gap-2 text-[16px] font-semibold capitalize">
          <span className="hidden normal-case print:inline">{data?.shop.name} ·</span>
          {selected ? fmtLong.format(new Date(`${selected}T12:00:00Z`)) : ''}
          <span className="text-[12.5px] font-normal normal-case text-muted">{selectedHoliday ? t('agenda.holidayClosed', { name: t(`agenda.holiday.${selectedHoliday}`) }) : dayHours?.length ? dayHours.map(([a, b]) => `${a}–${b}`).join(' · ') : t('agenda.closedDay')}</span>
        </h2>
        {isLoading && !data ? (
          <div className="card h-40 animate-pulse" />
        ) : !items.length ? (
          <EmptyState icon={<CalendarDays />} title={t('agenda.emptyTitle')} body={t('agenda.emptyBody')} action={<Button variant="secondary" onClick={() => setCreating(true)}>{t('agenda.new')}</Button>} />
        ) : (
          <ul className="grid gap-2.5">
            {items.map((a) => (
              <li key={a.id} className={cn('card flex flex-wrap items-center gap-3 p-4', ['cancelled', 'no_show'].includes(a.status) && 'opacity-60')}>
                <div className="grid w-[74px] shrink-0 text-center">
                  <span className="text-[18px] font-semibold tabular-nums">{a.time}</span>
                  <span className="text-[11.5px] text-muted tabular-nums">{a.endTime}</span>
                </div>
                <div className="grid min-w-0 flex-1 basis-[16rem] gap-1">
                  <p className="flex flex-wrap items-center gap-2 text-[15px] font-semibold">
                    {a.firstName} {a.lastName}
                    <StatusBadge s={a.status} />
                    {a.source === 'link' && <Badge tone="accent">{t('agenda.fromLink')}</Badge>}
                  </p>
                  <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-muted">
                    <span>{serviceLabel(t, a.service)}</span>
                    <a href={`tel:${a.phone.replace(/\s/g, '')}`} className="inline-flex items-center gap-1 hover:text-fg">
                      <Phone className="size-3.5" />
                      {a.phone}
                    </a>
                    {a.note && <span>· {a.note}</span>}
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5 print:hidden">
                  {a.status === 'booked' && (
                    <>
                      <Button size="sm" variant="primary" onClick={() => update.mutate({ id: a.id, body: { status: 'arrived' } })}>
                        {t('agenda.arrived')}
                      </Button>
                      <Button size="sm" variant="secondary" onClick={() => setMoving(a)}>
                        <Clock />
                        {t('agenda.move')}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={async () => {
                          if (await confirm({ title: t('agenda.cancelQ'), body: t('agenda.cancelBody', { name: `${a.firstName} ${a.lastName}` }), confirmLabel: t('agenda.cancel'), danger: true })) update.mutate({ id: a.id, body: { status: 'cancelled' } });
                        }}
                      >
                        {t('agenda.cancel')}
                      </Button>
                    </>
                  )}
                  {a.service === 'checkup' && a.patientId && (a.status === 'booked' || a.status === 'arrived') && (
                    <Button size="sm" variant="primary" loading={startCheckup.isPending && startCheckup.variables === a.patientId} onClick={() => startCheckup.mutate(a.patientId!)}>
                      <LayoutGrid />
                      {t('agenda.startCheckup')}
                    </Button>
                  )}
                  {(a.status === 'booked' || a.status === 'arrived') &&
                    (a.patientId ? (
                      <Button size="sm" variant={a.status === 'arrived' ? 'primary' : 'ghost'} asChild>
                        <Link to={`/centre/patients/${a.patientId}`}>
                          <UserRound />
                          {t('agenda.openPatient')}
                        </Link>
                      </Button>
                    ) : (
                      a.status === 'arrived' && (
                        <Button size="sm" variant="primary" onClick={() => setLinking(a)}>
                          <UserRound />
                          {t('agenda.linkPatient')}
                        </Button>
                      )
                    ))}
                  {a.status === 'booked' && a.date <= (today ?? '') && (
                    <Button size="sm" variant="ghost" onClick={() => update.mutate({ id: a.id, body: { status: 'no_show' } })}>
                      {t('agenda.noShow')}
                    </Button>
                  )}
                  {a.status === 'arrived' && (
                    <Button size="sm" variant="ghost" onClick={() => update.mutate({ id: a.id, body: { status: 'done' } })}>
                      {t('agenda.done')}
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {creating && data && <NewAppointment open onClose={() => setCreating(false)} defaultDate={selected ?? data.today} onDone={(d) => { setCreating(false); setDay(d); setWeek(mondayOf(d)); refresh(); }} />}
      {moving && <MoveAppointment a={moving} onClose={() => setMoving(null)} onDone={() => { setMoving(null); refresh(); }} />}
      <Dialog open={!!linking} onOpenChange={(o) => !o && setLinking(null)} title={t('agenda.linkTitle')} description={linking ? t('agenda.linkBody', { name: `${linking.firstName} ${linking.lastName}` }) : undefined} size="lg">
        {linking && (
          <PatientFinder
            onPick={(p: PatientBrief) => {
              update.mutate({ id: linking.id, body: { patientId: p.id } });
              setLinking(null);
              toast.success(t('agenda.linked'));
            }}
          />
        )}
      </Dialog>
      {showLink && data && <PatientLinkDialog data={data} onClose={() => setShowLink(false)} onChanged={refresh} />}
      {showHours && data && <HoursDialog data={data} onClose={() => setShowHours(false)} onSaved={() => { setShowHours(false); refresh(); }} />}
    </div>
  );
}

function StatusBadge({ s }: { s: Appointment['status'] }) {
  const { t } = useTranslation();
  const tone = s === 'arrived' ? 'success' : s === 'done' ? 'neutral' : s === 'booked' ? 'outline' : 'danger';
  return <Badge tone={tone as 'success'}>{t(`agenda.status.${s}`)}</Badge>;
}

function TimePicker({ date, service, value, onChange, except }: { date: string; service: BookingService; value: string; onChange: (v: string) => void; except?: string }) {
  const { t } = useTranslation();
  const { data, isLoading } = useQuery({ queryKey: ['agenda-slots', date, service, except], queryFn: () => get<{ times: string[] }>(`/api/centre/agenda/slots?date=${date}&service=${service}${except ? `&except=${except}` : ''}`), enabled: !!date });
  if (isLoading) return <p className="text-[13px] text-muted">{t('agenda.loadingTimes')}</p>;
  if (!data?.times.length) return <p className="text-[13px] text-muted">{t('agenda.noTimes')}</p>;
  return (
    <div className="flex flex-wrap gap-1.5">
      {data.times.map((x) => (
        <button key={x} type="button" onClick={() => onChange(x)} className={cn('h-9 min-w-[64px] rounded-lg border px-2 text-[13.5px] tabular-nums', value === x ? 'border-accent bg-accent text-accent-fg' : 'border-line bg-surface hover:bg-surface-2')}>
          {x}
        </button>
      ))}
    </div>
  );
}

function NewAppointment({ open, onClose, defaultDate, onDone }: { open: boolean; onClose: () => void; defaultDate: string; onDone: (date: string) => void }) {
  const { t } = useTranslation();
  const [service, setService] = useState<BookingService>('hearing_test');
  const [date, setDate] = useState(defaultDate);
  const [time, setTime] = useState('');
  const [patient, setPatient] = useState<PatientBrief | null>(null);
  const [pick, setPick] = useState(false);
  const [who, setWho] = useState({ firstName: '', lastName: '', phone: '', email: '', note: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useMutation({
    meta: { silent: true },
    mutationFn: () => post('/api/centre/agenda', { service, date, time, patientId: patient?.id, ...who, email: who.email || undefined, note: who.note || undefined }),
    onSuccess: () => {
      toast.success(t('agenda.booked'));
      onDone(date);
    },
    onError: (e) => {
      if (e instanceof ApiError && e.fields) setErrors(e.fields);
      else toast.error(e instanceof ApiError && e.code === 'slot_taken' ? t('agenda.slotTaken') : e instanceof Error ? e.message : String(e));
    },
  });
  const ok = time && who.firstName.trim() && who.lastName.trim() && who.phone.replace(/\D/g, '').length >= 6;
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={t('agenda.new')}
      size="lg"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" disabled={!ok} loading={save.isPending} onClick={() => save.mutate()}>
            {t('agenda.book')}
          </Button>
        </>
      }
    >
      {pick ? (
        <PatientFinder
          onPick={(p) => {
            setPatient(p);
            setWho((w) => ({ ...w, firstName: p.firstName, lastName: p.lastName, phone: (p as PatientBrief & { phone?: string }).phone ?? w.phone }));
            setPick(false);
          }}
        />
      ) : (
        <div className="grid gap-4">
          <Field label={t('agenda.serviceLabel')}>
            {(id) => (
              <Select id={id} value={service} onChange={(e) => { setService(e.target.value as BookingService); setTime(''); }}>
                {BOOKING_SERVICE_KEYS.map((s) => (
                  <option key={s} value={s}>
                    {serviceLabel(t, s)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label={t('agenda.dateLabel')}>{(id) => <Input id={id} type="date" value={date} onChange={(e) => { setDate(e.target.value); setTime(''); }} />}</Field>
          <div className="grid gap-1.5">
            <p className="text-[13px] font-medium">{t('agenda.timeLabel')}</p>
            <TimePicker date={date} service={service} value={time} onChange={setTime} />
          </div>
          <div className="grid gap-2 rounded-xl bg-surface-2 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[13px] font-medium">{patient ? t('agenda.forPatient', { name: `${patient.firstName} ${patient.lastName}` }) : t('agenda.who')}</p>
              <Button size="sm" variant="secondary" onClick={() => setPick(true)}>
                <UserRound />
                {patient ? t('agenda.changePatient') : t('agenda.pickPatient')}
              </Button>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={t('patients.firstName')} required error={errors.firstName}>{(id) => <Input id={id} value={who.firstName} onChange={(e) => setWho({ ...who, firstName: e.target.value })} />}</Field>
              <Field label={t('patients.lastName')} required error={errors.lastName}>{(id) => <Input id={id} value={who.lastName} onChange={(e) => setWho({ ...who, lastName: e.target.value })} />}</Field>
              <Field label={t('patients.phone')} required error={errors.phone}>{(id) => <Input id={id} type="tel" value={who.phone} onChange={(e) => setWho({ ...who, phone: e.target.value })} />}</Field>
              <Field label={t('patients.email')} error={errors.email}>{(id) => <Input id={id} type="email" value={who.email} onChange={(e) => setWho({ ...who, email: e.target.value })} />}</Field>
            </div>
            <Field label={t('agenda.note')}>{(id) => <Textarea id={id} rows={2} value={who.note} onChange={(e) => setWho({ ...who, note: e.target.value })} />}</Field>
          </div>
        </div>
      )}
    </Dialog>
  );
}

function MoveAppointment({ a, onClose, onDone }: { a: Appointment; onClose: () => void; onDone: () => void }) {
  const { t } = useTranslation();
  const [date, setDate] = useState(a.date);
  const [time, setTime] = useState('');
  const move = useMutation({
    meta: { silent: true },
    mutationFn: () => patch(`/api/centre/agenda/${a.id}`, { date, time }),
    onSuccess: () => {
      toast.success(t('agenda.moved'));
      onDone();
    },
    onError: (e) => toast.error(e instanceof ApiError && e.code === 'slot_taken' ? t('agenda.slotTaken') : e instanceof Error ? e.message : String(e)),
  });
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={t('agenda.moveTitle', { name: `${a.firstName} ${a.lastName}` })}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" disabled={!time} loading={move.isPending} onClick={() => move.mutate()}>
            {t('agenda.move')}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <Field label={t('agenda.dateLabel')}>{(id) => <Input id={id} type="date" value={date} onChange={(e) => { setDate(e.target.value); setTime(''); }} />}</Field>
        <TimePicker date={date} service={a.service} value={time} onChange={setTime} except={a.id} />
      </div>
    </Dialog>
  );
}

function PatientLinkDialog({ data, onClose, onChanged }: { data: AgendaData; onClose: () => void; onChanged: () => void }) {
  const { t } = useTranslation();
  const confirm = useConfirm();
  const renew = useMutation({ mutationFn: () => post('/api/centre/agenda/settings/new-link'), onSuccess: onChanged });
  const url = data.settings.link;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={t('agenda.linkDialogTitle')} description={t('agenda.linkDialogBody')} size="md">
      <div className="grid gap-4">
        {!data.settings.linkEnabled && <p className="rounded-xl bg-warning-soft px-3 py-2 text-[13px]">{t('agenda.linkOff')}</p>}
        <div className="flex items-center gap-2">
          <Input readOnly value={url} onFocus={(e) => e.currentTarget.select()} aria-label={t('agenda.patientLink')} />
          <Button
            variant="secondary"
            onClick={() => {
              void navigator.clipboard?.writeText(url).then(() => toast.success(t('agenda.copied')), () => undefined);
            }}
          >
            <Copy />
            {t('agenda.copy')}
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <img src={data.settings.qr} alt={t('agenda.qrAlt')} className="size-40 rounded-xl border border-line bg-white p-2" />
          <div className="grid gap-2 text-[13px] text-muted">
            <p>{t('agenda.qrHint')}</p>
            <Button variant="primary" asChild>
              <a href={`${url}?tablet=1`} target="_blank" rel="noreferrer">
                <ExternalLink />
                {t('agenda.openTablet')}
              </a>
            </Button>
          </div>
        </div>
        <button
          type="button"
          className="justify-self-start text-[12.5px] text-muted hover:text-fg hover:underline"
          onClick={async () => {
            if (await confirm({ title: t('agenda.newLinkQ'), body: t('agenda.newLinkBody'), confirmLabel: t('agenda.newLink') })) renew.mutate();
          }}
        >
          {t('agenda.newLink')}
        </button>
      </div>
    </Dialog>
  );
}

function HoursDialog({ data, onClose, onSaved }: { data: AgendaData; onClose: () => void; onSaved: () => void }) {
  const { t } = useTranslation();
  const [hours, setHours] = useState<OpeningHours>(() => JSON.parse(JSON.stringify(data.settings.hours)) as OpeningHours);
  const [slot, setSlot] = useState(data.settings.slotMinutes);
  const [capacity, setCapacity] = useState(data.settings.capacity);
  const [linkEnabled, setLinkEnabled] = useState(data.settings.linkEnabled);
  const [holidaysClosed, setHolidaysClosed] = useState(data.settings.closedOnHolidays !== false);
  const save = useMutation({
    meta: { silent: true },
    mutationFn: () => put('/api/centre/agenda/settings', { hours, slotMinutes: slot, capacity, linkEnabled, closedOnHolidays: holidaysClosed }),
    onSuccess: () => {
      toast.success(t('agenda.hoursSaved'));
      onSaved();
    },
    onError: () => toast.error(t('agenda.hoursInvalid')),
  });
  const setRange = (d: (typeof WEEKDAYS)[number], i: number, j: 0 | 1, v: string) =>
    setHours((h) => ({ ...h, [d]: (h[d] ?? []).map((r, k) => (k === i ? ((j === 0 ? [v, r[1]] : [r[0], v]) as [string, string]) : r)) }));
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={t('agenda.hoursTitle')}
      description={t('agenda.hoursBody')}
      size="lg"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <div className="grid gap-2">
          {WEEKDAYS.map((d) => (
            <div key={d} className="flex flex-wrap items-center gap-2">
              <span className="w-24 text-[13.5px] font-medium">{t(`agenda.day.${d}`)}</span>
              {(hours[d] ?? []).map((r, i) => (
                <span key={i} className="flex items-center gap-1">
                  <Input type="time" value={r[0]} onChange={(e) => setRange(d, i, 0, e.target.value)} className="w-[108px]" aria-label={t('agenda.from')} />
                  –
                  <Input type="time" value={r[1]} onChange={(e) => setRange(d, i, 1, e.target.value)} className="w-[108px]" aria-label={t('agenda.to')} />
                </span>
              ))}
              {(hours[d] ?? []).length < 2 && (
                <Button size="sm" variant="ghost" onClick={() => setHours((h) => ({ ...h, [d]: [...(h[d] ?? []), (h[d] ?? []).length ? ['15:30', '19:30'] : ['09:00', '13:00']] }))}>
                  {(hours[d] ?? []).length ? t('agenda.addAfternoon') : t('agenda.open')}
                </Button>
              )}
              {(hours[d] ?? []).length > 0 && (
                <Button size="sm" variant="ghost" onClick={() => setHours((h) => ({ ...h, [d]: (h[d] ?? []).slice(0, -1) }))}>
                  {(hours[d] ?? []).length > 1 ? t('agenda.removeAfternoon') : t('agenda.closeDay')}
                </Button>
              )}
            </div>
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t('agenda.slotLabel')}>
            {(id) => (
              <Select id={id} value={slot} onChange={(e) => setSlot(Number(e.target.value))}>
                {SLOT_MINUTES.map((m) => (
                  <option key={m} value={m}>
                    {t('agenda.minutes', { count: m })}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label={t('agenda.capacityLabel')} hint={t('agenda.capacityHint')}>
            {(id) => (
              <Select id={id} value={capacity} onChange={(e) => setCapacity(Number(e.target.value))}>
                {[1, 2, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </div>
        <label className="flex cursor-pointer items-center gap-2 text-[13.5px]">
          <input type="checkbox" checked={linkEnabled} onChange={(e) => setLinkEnabled(e.target.checked)} className="size-4 accent-[var(--accent)]" />
          {t('agenda.linkEnabled')}
        </label>
        <label className="flex cursor-pointer items-start gap-2 text-[13.5px]">
          <input type="checkbox" checked={holidaysClosed} onChange={(e) => setHolidaysClosed(e.target.checked)} className="mt-0.5 size-4 shrink-0 accent-[var(--accent)]" />
          {t('agenda.holidaysClosed')}
        </label>
      </div>
    </Dialog>
  );
}
