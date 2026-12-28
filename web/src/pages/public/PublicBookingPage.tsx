import { useMutation, useQuery } from '@tanstack/react-query';
import { ArrowLeft, CalendarCheck, CalendarPlus, Check, Ear, Eye, LayoutGrid, MapPin, Phone, Stethoscope } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams, useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/input';
import { ApiError, get, post } from '@/lib/api';
import i18n from '@/lib/i18n';
import { money } from '@/lib/format';
import { cn } from '@/lib/utils';

interface Info {
  shop: { name: string; town: string | null; address: string; phone: string | null };
  services: { key: string; minutes: number; priceCents: number; perArea?: boolean }[];
  today: string;
  days: { date: string; open: boolean; holiday?: string | null }[];
}

const ICON: Record<string, typeof Ear> = { hearing_test: Ear, vision_test: Eye, hearing_bundle: Stethoscope, vision_bundle: Stethoscope, checkup: LayoutGrid };

/**
 * The shop's booking page for patients (Miko, December 2026): no sign-in. The patient picks the service, the day and a
 * free time, writes name and phone and books. With ?tablet=1 it is the shop's tablet: after each booking it starts
 * again for the next person.
 */
export function PublicBookingPage() {
  const { t } = useTranslation();
  const { slug = '' } = useParams();
  const [params] = useSearchParams();
  const tablet = params.get('tablet') === '1';
  useEffect(() => {
    // The page for patients is in Italian.
    if (i18n.language !== 'it') void i18n.changeLanguage('it');
  }, []);
  const { data, error, isLoading } = useQuery({ queryKey: ['booking', slug], queryFn: () => get<Info>(`/api/public/booking/${slug}`), retry: false });
  const [service, setService] = useState<string | null>(null);
  const [date, setDate] = useState<string | null>(null);
  const [time, setTime] = useState<string | null>(null);
  const [who, setWho] = useState({ firstName: '', lastName: '', phone: '', email: '' });
  const [consent, setConsent] = useState(false);
  const [website, setWebsite] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [done, setDone] = useState<{ date: string; time: string; service: string; firstName: string } | null>(null);
  const firstOpen = data?.days.find((d) => d.open)?.date ?? null;
  const day = date ?? firstOpen;
  const slots = useQuery({
    queryKey: ['booking-slots', slug, day, service],
    queryFn: () => get<{ times: string[] }>(`/api/public/booking/${slug}/slots?date=${day}&service=${service}`),
    enabled: !!day && !!service,
  });
  const book = useMutation({
    meta: { silent: true },
    mutationFn: () => post<{ appointment: { date: string; time: string; service: string; firstName: string } }>(`/api/public/booking/${slug}`, { service, date: day, time, ...who, email: who.email || undefined, consent, website: website || undefined }),
    onSuccess: (r) => setDone(r.appointment),
    onError: (e) => {
      if (e instanceof ApiError && e.code === 'slot_taken') {
        setTime(null);
        void slots.refetch();
        setErrors({ form: t('booking.taken') });
      } else if (e instanceof ApiError && e.fields) setErrors(e.fields);
      else setErrors({ form: t('booking.error') });
    },
  });
  const reset = () => {
    setService(null);
    setDate(null);
    setTime(null);
    setWho({ firstName: '', lastName: '', phone: '', email: '' });
    setConsent(false);
    setErrors({});
    setDone(null);
  };
  // On the shop's tablet: back to the start 25 seconds after a booking.
  useEffect(() => {
    if (!done || !tablet) return;
    const id = window.setTimeout(reset, 25_000);
    return () => window.clearTimeout(id);
  }, [done, tablet]);
  const fmtDay = useMemo(() => new Intl.DateTimeFormat('it-IT', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }), []);
  const fmtLong = useMemo(() => new Intl.DateTimeFormat('it-IT', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }), []);
  const ok = service && day && time && who.firstName.trim() && who.lastName.trim() && who.phone.replace(/\D/g, '').length >= 6 && consent;

  return (
    <div className={cn('min-h-dvh bg-[radial-gradient(120%_60%_at_50%_0%,color-mix(in_srgb,var(--accent)_10%,var(--bg)),var(--bg)_70%)]', tablet && 'text-[17px]')}>
      <div className="mx-auto grid max-w-2xl gap-5 px-4 py-6 sm:py-10">
        <header className="flex items-center gap-3">
          <img src="/brand/otofarma-logo.png" alt="Otofarma" className="h-9 w-auto" onError={(e) => (e.currentTarget.style.display = 'none')} />
        </header>
        {isLoading ? (
          <div className="card h-64 animate-pulse" />
        ) : error || !data ? (
          <div className="card grid gap-2 p-6 text-center">
            <h1 className="text-[20px] font-semibold">{t('booking.notFoundTitle')}</h1>
            <p className="text-muted">{t('booking.notFoundBody')}</p>
          </div>
        ) : done ? (
          <div className="card grid justify-items-center gap-3 p-8 text-center">
            <span className="grid size-16 place-items-center rounded-full bg-success-soft text-success">
              <Check className="size-8" />
            </span>
            <h1 className="text-[24px] font-semibold">{t('booking.doneTitle', { name: done.firstName })}</h1>
            <p className="text-[17px]">
              <b>{t(`agenda.service.${done.service}`)}</b>
              <br />
              <span className="capitalize">{fmtLong.format(new Date(`${done.date}T12:00:00Z`))}</span> · {t('booking.at')} <b>{done.time}</b>
            </p>
            <p className="text-muted">{t('booking.doneBody', { shop: data.shop.name })}</p>
            {data.shop.phone && (
              <p className="flex items-center gap-1.5 text-[14px] text-muted">
                <Phone className="size-4" />
                {t('booking.changeCall', { phone: data.shop.phone })}
              </p>
            )}
            <div className="mt-2 flex flex-wrap justify-center gap-2">
              {/* On the patient's own phone: put the appointment in their calendar. Not on the shop's tablet. */}
              {!tablet && (
                <Button variant="primary" onClick={() => downloadIcs(done, data.shop, t(`agenda.service.${done.service}`), data.services.find((x) => x.key === done.service)?.minutes ?? 30)}>
                  <CalendarPlus />
                  {t('booking.addToCalendar')}
                </Button>
              )}
              <Button variant="secondary" onClick={reset}>
                {t('booking.another')}
              </Button>
            </div>
            {tablet && <p className="text-[12px] text-subtle">{t('booking.tabletReset')}</p>}
          </div>
        ) : (
          <>
            <section className="card grid gap-1 p-5">
              <p className="text-[12px] font-bold uppercase tracking-[0.14em] text-accent-text">{t('booking.kicker')}</p>
              <h1 className="text-[24px] font-semibold leading-tight">{data.shop.name}</h1>
              {data.shop.address && (
                <p className="flex items-center gap-1.5 text-[14px] text-muted">
                  <MapPin className="size-4" />
                  {data.shop.address}
                </p>
              )}
            </section>

            <section className="card grid gap-3 p-5">
              <h2 className="text-[17px] font-semibold">{t('booking.step1')}</h2>
              <div className="grid gap-2 sm:grid-cols-2">
                {data.services.map((s) => {
                  const Icon = ICON[s.key] ?? Ear;
                  return (
                    <button
                      key={s.key}
                      type="button"
                      onClick={() => {
                        setService(s.key);
                        setTime(null);
                      }}
                      className={cn('flex items-start gap-3 rounded-2xl border p-4 text-left transition-colors', service === s.key ? 'border-accent bg-accent-soft ring-2 ring-accent/30' : 'border-line bg-surface hover:bg-surface-2')}
                    >
                      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent text-accent-fg">
                        <Icon className="size-5" />
                      </span>
                      <span className="grid gap-0.5">
                        <span className="font-semibold">{t(`agenda.service.${s.key}`)}</span>
                        <span className="text-[13px] text-muted">{t(`booking.desc.${s.key}`)}</span>
                        <span className="text-[15px] font-semibold">{s.perArea ? t('agenda.perArea', { price: money(s.priceCents) }) : money(s.priceCents)}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>

            {service && (
              <section className="card grid gap-3 p-5">
                <h2 className="text-[17px] font-semibold">{t('booking.step2')}</h2>
                <div className="scroll-thin -mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
                  {data.days.map((d) => (
                    <button
                      key={d.date}
                      type="button"
                      disabled={!d.open}
                      onClick={() => {
                        setDate(d.date);
                        setTime(null);
                      }}
                      className={cn('grid h-16 min-w-[76px] shrink-0 place-items-center rounded-xl border px-2 text-[13px] capitalize', d.date === day ? 'border-accent bg-accent text-accent-fg' : 'border-line bg-surface hover:bg-surface-2', !d.open && 'cursor-not-allowed opacity-40')}
                    >
                      <span>{fmtDay.format(new Date(`${d.date}T12:00:00Z`))}</span>
                      {d.holiday && <span className="text-[10.5px] normal-case">{t('agenda.holidayShort')}</span>}
                    </button>
                  ))}
                </div>
                {slots.isLoading ? (
                  <p className="text-muted">{t('booking.loading')}</p>
                ) : !slots.data?.times.length ? (
                  <p className="text-muted">{t('booking.noTimes')}</p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {slots.data.times.map((x) => (
                      <button key={x} type="button" onClick={() => setTime(x)} className={cn('h-11 min-w-[76px] rounded-xl border px-3 font-medium tabular-nums', time === x ? 'border-accent bg-accent text-accent-fg' : 'border-line bg-surface hover:bg-surface-2')}>
                        {x}
                      </button>
                    ))}
                  </div>
                )}
              </section>
            )}

            {service && time && (
              <section className="card grid gap-4 p-5">
                <h2 className="text-[17px] font-semibold">{t('booking.step3')}</h2>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label={t('patients.firstName')} required error={errors.firstName}>{(id) => <Input id={id} autoComplete="given-name" value={who.firstName} onChange={(e) => setWho({ ...who, firstName: e.target.value })} />}</Field>
                  <Field label={t('patients.lastName')} required error={errors.lastName}>{(id) => <Input id={id} autoComplete="family-name" value={who.lastName} onChange={(e) => setWho({ ...who, lastName: e.target.value })} />}</Field>
                  <Field label={t('patients.phone')} required error={errors.phone}>{(id) => <Input id={id} type="tel" autoComplete="tel" value={who.phone} onChange={(e) => setWho({ ...who, phone: e.target.value })} />}</Field>
                  <Field label={t('booking.emailOptional')} error={errors.email}>{(id) => <Input id={id} type="email" autoComplete="email" value={who.email} onChange={(e) => setWho({ ...who, email: e.target.value })} />}</Field>
                </div>
                {/* Left empty by people; robots fill it in. */}
                <input type="text" tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} className="absolute -left-[9999px] h-0 w-0 opacity-0" aria-hidden />
                <label className="flex cursor-pointer items-start gap-3 text-[14px]">
                  <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-1 size-5 shrink-0 accent-[var(--accent)]" />
                  <span>{t('booking.consent', { shop: data.shop.name })}</span>
                </label>
                <div className="rounded-xl bg-surface-2 p-3 text-[14px]">
                  <b>{t(`agenda.service.${service}`)}</b> · <span className="capitalize">{day ? fmtLong.format(new Date(`${day}T12:00:00Z`)) : ''}</span> · {t('booking.at')} <b>{time}</b> · {(() => {
                    const x = data.services.find((s) => s.key === service);
                    return x?.perArea ? t('agenda.perArea', { price: money(x.priceCents) }) : money(x?.priceCents);
                  })()}
                  <p className="mt-1 text-[12.5px] text-muted">{t('booking.payAtShop')}</p>
                </div>
                {errors.form && <p className="text-[14px] text-danger">{errors.form}</p>}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Button variant="ghost" onClick={() => setTime(null)}>
                    <ArrowLeft />
                    {t('booking.changeTime')}
                  </Button>
                  <Button variant="primary" size="lg" disabled={!ok} loading={book.isPending} onClick={() => book.mutate()}>
                    <CalendarCheck />
                    {t('booking.confirm')}
                  </Button>
                </div>
              </section>
            )}
          </>
        )}
        <p className="text-center text-[12px] text-subtle">{t('booking.footer')}</p>
      </div>
    </div>
  );
}

/** An .ics file the phone opens in its calendar app (Italian time, with the shop's address and a reminder). */
function downloadIcs(b: { date: string; time: string }, shop: { name: string; address?: string | null; phone?: string | null }, title: string, minutes: number) {
  const [h, m] = b.time.split(':').map(Number) as [number, number];
  const end = h * 60 + m + minutes;
  const stamp = (d: string, mins: number) => `${d.replace(/-/g, '')}T${String(Math.floor(mins / 60)).padStart(2, '0')}${String(mins % 60).padStart(2, '0')}00`;
  const esc = (v: string) => v.replace(/[\\,;]/g, (c) => `\\${c}`).replace(/\n/g, '\\n');
  const now = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Otofarma//Prenotazioni//IT',
    'BEGIN:VEVENT',
    `UID:${b.date}-${b.time.replace(':', '')}-${Math.random().toString(36).slice(2)}@otofarma`,
    `DTSTAMP:${now}`,
    `DTSTART;TZID=Europe/Rome:${stamp(b.date, h * 60 + m)}`,
    `DTEND;TZID=Europe/Rome:${stamp(b.date, end)}`,
    `SUMMARY:${esc(`${title} · ${shop.name}`)}`,
    shop.address ? `LOCATION:${esc(shop.address)}` : '',
    `DESCRIPTION:${esc(`Porta la tessera sanitaria.${shop.phone ? ` Per cambiare: ${shop.phone}` : ''}`)}`,
    'BEGIN:VALARM',
    'TRIGGER:-PT2H',
    'ACTION:DISPLAY',
    `DESCRIPTION:${esc(title)}`,
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ]
    .filter(Boolean)
    .join('\r\n');
  const url = URL.createObjectURL(new Blob([ics], { type: 'text/calendar;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = 'appuntamento-otofarma.ics';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
