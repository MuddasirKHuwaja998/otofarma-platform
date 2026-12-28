import { useQuery } from '@tanstack/react-query';
import {
  CalendarDays,
  Euro,
  ArrowRight,
  AudioLines,
  BarChart3,
  Banknote,
  CalendarClock,
  Clock,
  Ear,
  Eye,
  LayoutGrid,
  Factory,
  FilePenLine,
  Plus,
  FileWarning,
  FlaskConical,
  Inbox,
  PackageCheck,
  Send,
  ShoppingBag,
  Stethoscope,
  Truck,
  UserPlus,
  Video,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { m as motion } from 'motion/react';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';
import type { FacilityModule, ReservationStatus } from '@oto/shared';
import { fullName, PatientInitials } from '@/components/care/patients';
import { ReservationStatusBadge } from '@/components/care/reservations';
import { OutcomeBadge, TeleStatusBadge } from '@/components/care/result';
import { StartScreeningDialog } from '@/components/care/start';
import type { ConsultRow, ScreeningRow } from '@/components/care/types';
import { LocationStatusBadge } from '@/components/supplies/shared';
import { Button } from '@/components/ui/button';
import { CountUp, Skeleton } from '@/components/ui/misc';
import { get } from '@/lib/api';
import { dateTime, money, relative } from '@/lib/format';
import { useSession } from '@/lib/session';
import { cn, firstName } from '@/lib/utils';

interface Dashboard {
  location: { id: string; code: string; name: string; status: string; town: string; province: string | null };
  can: { patients: boolean; audiotest: boolean; tele: boolean; reservations: boolean; commissions: boolean };
  protocol: { approved: boolean; version: number } | null;
  stats: {
    screenings: number | null;
    screeningsMonth: number | null;
    screeningsRefer: number | null;
    teleCompleted: number | null;
    teleOpen: number | null;
    patients: number | null;
    reservations: number | null;
    reservationsOpen: number | null;
    reservationsAction: number | null;
    docsRequired: number | null;
    readyForDelivery: number | null;
    awaitingDelivery: number | null;
    delivered: number | null;
    sold: number | null;
    awaitingDevices: number | null;
    deliveredDevices: number | null;
    commissionsAccrued: number | null;
    commissionsAwaiting: number | null;
    commissionsExpected: number | null;
    commissionsPaid: number | null;
  };
  recentScreenings: ScreeningRow[];
  upcomingTele: ConsultRow[];
  openReservations: { id: string; number: string | null; status: ReservationStatus; totalCents: number; statusChangedAt: string; products: string[]; sides: (string | null)[]; patient: ScreeningRow['patient'] }[];
}

interface MaterialsSummary {
  incoming: unknown[];
  counts: { waiting: number; approved: number; delivered: number };
}

/** Module colours from Miko's mockup: teal, blue, green, slate, bronze, green. */
const MODULES: { id: FacilityModule; icon: LucideIcon; hue: string; to?: string }[] = [
  { id: 'audiotest', icon: Ear, hue: 'oklch(0.55 0.1 205)', to: '/centre/audiotest' },
  { id: 'reservations', icon: FilePenLine, hue: 'oklch(0.5 0.13 255)', to: '/centre/reservations' },
  { id: 'tele', icon: Video, hue: 'oklch(0.55 0.1 175)', to: '/centre/tele' },
  { id: 'sales', icon: ShoppingBag, hue: 'oklch(0.56 0.06 265)', to: '/centre/sales' },
  { id: 'deliveries', icon: PackageCheck, hue: 'oklch(0.6 0.1 65)', to: '/centre/deliveries' },
  { id: 'commissions', icon: Wallet, hue: 'oklch(0.52 0.11 155)', to: '/centre/commissions' },
];

/** The patient's journey in Miko's ten steps; the first eight work today. */
const JOURNEY: { id: string; icon: LucideIcon; live: boolean }[] = [
  { id: 'register', icon: UserPlus, live: true },
  { id: 'audiotest', icon: Ear, live: true },
  { id: 'result', icon: BarChart3, live: true },
  { id: 'tele', icon: Video, live: true },
  { id: 'reservation', icon: FilePenLine, live: true },
  { id: 'transmit', icon: Send, live: true },
  { id: 'production', icon: Factory, live: true },
  { id: 'delivery', icon: PackageCheck, live: true },
  { id: 'accrual', icon: Wallet, live: true },
  { id: 'payout', icon: Banknote, live: true },
];

/** An affiliated facility's home: its modules, today's figures and what needs attention. */
export function FacilityHome() {
  const { t } = useTranslation();
  const { data: s } = useSession();
  const navigate = useNavigate();
  const [startOpen, setStartOpen] = useState(false);
  const { data, isLoading } = useQuery({ queryKey: ['centre-dashboard'], queryFn: () => get<Dashboard>('/api/centre/dashboard'), refetchInterval: 60_000 });
  const { data: mat } = useQuery({ queryKey: ['centre-home'], queryFn: () => get<MaterialsSummary>('/api/centre/home') });
  const hour = new Date().getHours();
  const greet = hour < 12 ? t('home.morning') : hour < 18 ? t('home.afternoon') : t('home.evening');

  if (isLoading || !data) {
    return (
      <div className="grid gap-6">
        <Skeleton className="h-28 rounded-[var(--radius)]" />
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-28 rounded-[var(--radius)]" />
          ))}
        </div>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <Skeleton key={i} className="h-44 rounded-[var(--radius)]" />
          ))}
        </div>
      </div>
    );
  }
  const st = data.stats;
  const blocked = data.location.status === 'suspended' || data.location.status === 'closed';
  const live = (id: FacilityModule) => (id === 'audiotest' ? data.can.audiotest : id === 'tele' ? data.can.tele : id === 'reservations' || id === 'sales' || id === 'deliveries' ? data.can.reservations : id === 'commissions' ? data.can.commissions : false);
  const moduleStat: Partial<Record<FacilityModule, string>> = {
    audiotest: st.screenings !== null ? t('facility.moduleStat.audiotest', { count: st.screenings }) : undefined,
    tele: st.teleOpen !== null ? t('facility.moduleStat.tele', { count: st.teleOpen }) : undefined,
    reservations: st.reservationsOpen !== null ? t('facility.moduleStat.reservations', { count: st.reservationsOpen }) : undefined,
    sales: st.sold !== null ? t('facility.moduleStat.sales', { count: st.sold }) : undefined,
    deliveries: st.readyForDelivery ? t('facility.moduleStat.deliveriesReady', { count: st.readyForDelivery }) : st.awaitingDevices !== null ? t('facility.moduleStat.deliveries', { count: st.awaitingDevices }) : undefined,
    commissions: st.commissionsAccrued !== null ? t('facility.moduleStat.commissions', { amount: money(st.commissionsAccrued) }) : undefined,
  };

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-7">
      {/* Facility header with Otofarma Holding branding */}
      <section className="card relative overflow-hidden p-5 sm:p-6 animate-fade-in">
        <div className="pointer-events-none absolute -right-20 -top-24 size-72 rounded-full bg-[radial-gradient(closest-side,color-mix(in_oklch,oklch(0.55_0.1_205)_22%,transparent),transparent)]" />
        <div className="relative flex flex-wrap items-center gap-4">
          <span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-[oklch(0.32_0.06_230)] text-white shadow-md">
            <AudioLines className="size-7" />
          </span>
          <div className="grid min-w-0 flex-1 gap-0.5">
            <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-[oklch(0.5_0.09_215)] dark:text-[oklch(0.78_0.08_205)]">Otofarma Holding · {t('facility.brandSub')}</p>
            <h1 className="text-[24px] font-semibold leading-tight tracking-[-0.02em] sm:text-[28px]">
              {greet}, {firstName(s?.user?.name)}
            </h1>
            <p className="flex flex-wrap items-center gap-2 text-sm text-muted">
              <span className="font-medium text-fg">{data.location.name}</span>
              <span className="text-subtle">·</span> {data.location.code}
              <LocationStatusBadge status={data.location.status} />
            </p>
          </div>
        </div>
      </section>

      {blocked && <div className="rounded-2xl border border-danger/30 bg-danger-soft px-4 py-3 text-sm text-danger">{t('centre.blocked')}</div>}
      {data.protocol && !data.protocol.approved && (
        <p className="-mt-3 flex items-start gap-2.5 rounded-xl border border-warning/40 bg-warning-soft px-4 py-3 text-[13px] leading-snug text-[oklch(0.42_0.1_70)] dark:text-warning">
          <FlaskConical className="mt-0.5 size-4 shrink-0" />
          {t('facility.trialBanner')}
        </p>
      )}

      {!!st.docsRequired && (
        <Link to="/centre/reservations?view=action" className="-mt-3 flex items-center gap-3 rounded-xl border border-warning/50 bg-warning-soft px-4 py-3 text-[13.5px] font-medium text-[oklch(0.42_0.1_70)] transition-colors hover:bg-[color-mix(in_oklch,var(--warning-soft)_80%,var(--warning))] dark:text-warning">
          <FileWarning className="size-5 shrink-0" />
          <span className="flex-1">{t('facility.docsRequiredBanner', { count: st.docsRequired })}</span>
          <ArrowRight className="size-4 shrink-0" />
        </Link>
      )}
      {!!st.readyForDelivery && (
        <Link to="/centre/deliveries" className="-mt-3 flex items-center gap-3 rounded-xl border border-success/40 bg-success-soft px-4 py-3 text-[13.5px] font-medium text-success transition-colors hover:brightness-[0.98]">
          <PackageCheck className="size-5 shrink-0" />
          <span className="flex-1">{t('facility.readyBanner', { count: st.readyForDelivery })}</span>
          <ArrowRight className="size-4 shrink-0" />
        </Link>
      )}

      {/* Telemedicina first and highlighted (Miko, December 2026): the tests and remote visits the shop offers. */}
      {(data.can.audiotest || data.can.tele) && !blocked && (
        <section aria-labelledby="telemed" className="relative overflow-hidden rounded-[var(--radius)] border border-accent/35 bg-[linear-gradient(135deg,color-mix(in_srgb,var(--accent)_10%,var(--surface)),var(--surface)_75%)] p-4 sm:p-5">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <span className="grid size-8 place-items-center rounded-lg bg-accent text-accent-fg">
              <Stethoscope className="size-4" />
            </span>
            <h2 id="telemed" className="text-[17px] font-semibold tracking-[-0.01em]">{t('facility.telemed.title')}</h2>
            <span className="text-[13px] text-muted">{t('facility.telemed.body')}</span>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-4">
            {data.can.audiotest && (
              <TeleTile icon={Ear} title={t('facility.telemed.audiotest')} body={t('facility.telemed.audiotestBody')} onClick={() => setStartOpen(true)} primary />
            )}
            {data.can.audiotest && <TeleTile icon={Eye} title={t('facility.telemed.vista')} body={t('facility.telemed.vistaBody')} to="/centre/vista?new=1" />}
            {data.can.audiotest && <TeleTile icon={LayoutGrid} title={t('facility.telemed.checkup')} body={t('facility.telemed.checkupBody')} to="/centre/screening112?new=1" />}
            {data.can.tele && <TeleTile icon={Video} title={t('facility.telemed.tele')} body={t('facility.telemed.teleBody')} to="/centre/tele" />}
          </div>
          <TodayStrip />
        </section>
      )}

      {/* The ODIENS contract, right under Telemedicina: the way to book hearing aids for a patient. */}
      {data.can.reservations && !blocked && (
        <section aria-labelledby="odiens" className="relative overflow-hidden rounded-[var(--radius)] border border-[oklch(0.5_0.13_255/0.35)] bg-[linear-gradient(135deg,oklch(0.5_0.13_255/0.10),var(--surface)_75%)] p-4 sm:p-5">
          <div className="flex flex-wrap items-center gap-4">
            <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-[oklch(0.5_0.13_255)] text-white shadow-sm">
              <FilePenLine className="size-6" />
            </span>
            <div className="grid min-w-0 flex-1 gap-0.5">
              <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-[oklch(0.5_0.12_255)] dark:text-[oklch(0.8_0.08_255)]">{t('facility.odiens.kicker')}</p>
              <h2 id="odiens" className="text-[17px] font-semibold tracking-[-0.01em]">{t('facility.odiens.title')}</h2>
              <p className="text-[13px] text-muted">{t('facility.odiens.body')}</p>
              <p className="text-[12px] text-subtle">{t('facility.odiens.steps')}</p>
            </div>
            <div className="flex w-full flex-wrap gap-2 sm:w-auto">
              <Button variant="primary" asChild className="flex-1 sm:flex-none">
                <Link to="/centre/reservations?new=1">
                  <Plus />
                  {t('facility.odiens.new')}
                </Link>
              </Button>
              <Button variant="secondary" asChild className="flex-1 sm:flex-none">
                <Link to="/centre/reservations">{t('facility.odiens.list')}</Link>
              </Button>
            </div>
          </div>
        </section>
      )}

      {/* Operational overview */}
      <section className="grid gap-3">
        <h2 className="label-caps px-0.5">{t('facility.overview')}</h2>
        <div className={cn('grid grid-cols-2 gap-3 sm:gap-4', data.can.reservations ? 'lg:grid-cols-4' : 'xl:grid-cols-4')}>
          <Stat label={t('facility.stat.screenings')} value={st.screenings} sub={st.screeningsMonth !== null ? t('facility.stat.thisMonth', { count: st.screeningsMonth }) : undefined} icon={Ear} hue="oklch(0.55 0.1 205)" to="/centre/audiotest" />
          <Stat label={t('facility.stat.tele')} value={st.teleCompleted} sub={st.teleOpen ? t('facility.stat.teleOpen', { count: st.teleOpen }) : t('facility.stat.teleNone')} icon={Video} hue="oklch(0.55 0.1 175)" to="/centre/tele" delay={0.05} />
          <Stat label={t('facility.stat.refer')} value={st.screeningsRefer} sub={t('facility.stat.referSub')} icon={CalendarClock} hue="oklch(0.66 0.15 70)" to="/centre/audiotest" delay={0.1} />
          <Stat label={t('facility.stat.patients')} value={st.patients} sub={t('facility.stat.patientsSub')} icon={UserPlus} hue="oklch(0.56 0.06 265)" to="/centre/patients" delay={0.15} />
          {data.can.reservations && (
            <>
              <Stat label={t('facility.stat.reservations')} value={st.reservationsOpen} sub={st.reservationsAction ? t('facility.stat.toComplete', { count: st.reservationsAction }) : t('facility.stat.sentTotal', { count: st.reservations ?? 0 })} icon={FilePenLine} hue="oklch(0.5 0.13 255)" to="/centre/reservations" delay={0.2} />
              <Stat label={t('facility.stat.sold')} value={st.sold} sub={t('facility.stat.soldSub')} icon={ShoppingBag} hue="oklch(0.56 0.06 265)" to="/centre/sales" delay={0.25} />
              <Stat label={t('facility.stat.awaitingDelivery')} value={st.awaitingDevices} sub={st.readyForDelivery ? t('facility.stat.readyNow', { count: st.readyForDelivery }) : t('facility.stat.awaitingSub')} icon={Truck} hue="oklch(0.6 0.1 65)" to="/centre/deliveries?view=transit" delay={0.3} />
              <Stat label={t('facility.stat.delivered')} value={st.deliveredDevices} sub={t('facility.stat.deliveredSub', { count: st.delivered ?? 0 })} icon={PackageCheck} hue="oklch(0.52 0.11 155)" to="/centre/deliveries?view=delivered" delay={0.35} />
            </>
          )}
        </div>
        {data.can.commissions && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:gap-4">
            <>
              <Stat label={t('facility.stat.commissionsEarned')} value={st.commissionsAccrued} money sub={st.commissionsExpected ? t('facility.stat.commissionsExpected', { amount: money(st.commissionsExpected) }) : t('facility.stat.commissionsYear')} icon={Wallet} hue="oklch(0.52 0.11 155)" to="/centre/commissions" delay={0.4} />
              <Stat label={t('facility.stat.commissionsAwaiting')} value={st.commissionsAwaiting} money sub={t('facility.stat.commissionsAwaitingSub')} icon={Clock} hue="oklch(0.5 0.13 255)" to="/centre/commissions?status=approved" delay={0.45} />
              <Stat label={t('facility.stat.commissionsPaid')} value={st.commissionsPaid} money sub={t('facility.stat.commissionsYear')} icon={Banknote} hue="oklch(0.55 0.1 205)" to="/centre/commissions?tab=payments" delay={0.5} />
            </>
          </div>
        )}
      </section>

      {/* Operational modules */}
      <section className="grid gap-3">
        <h2 className="label-caps px-0.5">{t('facility.modules')}</h2>
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3">
          {MODULES.map((mod, i) => (
            <ModuleCard key={mod.id} n={i + 1} mod={mod} live={live(mod.id)} stat={moduleStat[mod.id]} onOpen={() => mod.to && navigate(mod.to)} delay={i * 0.04} />
          ))}
        </div>
      </section>

      {/* Recent work */}
      <div className="grid gap-4 lg:grid-cols-2">
        {data.can.reservations && data.openReservations.length > 0 && (
          <div className="lg:col-span-2">
            <ListCard title={t('facility.openReservations')} icon={FilePenLine} to="/centre/reservations" empty="">
              {data.openReservations.map((r) => (
                <Link key={r.id} to={`/centre/reservations/${r.id}`} className="group flex items-center gap-3 rounded-xl px-3 py-2.5 transition-colors hover:bg-surface-2">
                  <PatientInitials p={r.patient} size={34} />
                  <span className="grid min-w-0 flex-1">
                    <span className="truncate text-sm font-medium">{fullName(r.patient)}</span>
                    <span className="truncate text-xs text-muted">
                      {r.number ?? t('res.draftNumber')} · {r.products.join(', ') || t('res.noLinesShort')}
                    </span>
                  </span>
                  <span className="hidden text-sm font-semibold tabular-nums sm:block">{money(r.totalCents)}</span>
                  <ReservationStatusBadge status={r.status} />
                </Link>
              ))}
            </ListCard>
          </div>
        )}
        {data.can.audiotest && (
          <ListCard title={t('facility.recentScreenings')} icon={Ear} to="/centre/audiotest" empty={t('facility.noScreenings')}>
            {data.recentScreenings.map((r) => (
              <Link key={r.id} to={`/centre/audiotest/${r.id}`} className="group flex items-center gap-3 rounded-xl px-3 py-2.5 transition-colors hover:bg-surface-2">
                <PatientInitials p={r.patient} size={34} />
                <span className="grid min-w-0 flex-1">
                  <span className="truncate text-sm font-medium">{fullName(r.patient)}</span>
                  <span className="truncate text-xs text-muted">
                    {r.number} · {relative(r.completedAt)}
                  </span>
                </span>
                <OutcomeBadge outcome={r.outcome} />
              </Link>
            ))}
          </ListCard>
        )}
        {data.can.tele && (
          <ListCard title={t('facility.teleUpcoming')} icon={Video} to="/centre/tele" empty={t('facility.noTele')}>
            {data.upcomingTele.map((c) => (
              <Link key={c.id} to={`/centre/tele/${c.id}`} className="group flex items-center gap-3 rounded-xl px-3 py-2.5 transition-colors hover:bg-surface-2">
                <PatientInitials p={c.patient} size={34} />
                <span className="grid min-w-0 flex-1">
                  <span className="truncate text-sm font-medium">{fullName(c.patient)}</span>
                  <span className="truncate text-xs text-muted">
                    {c.number} · {c.scheduledAt ? dateTime(c.scheduledAt) : c.kind === 'immediate' ? t('tele.kind.immediate') : c.preferredAt ? t('tele.preferredShort', { when: dateTime(c.preferredAt) }) : '—'}
                  </span>
                </span>
                <TeleStatusBadge status={c.status} />
              </Link>
            ))}
          </ListCard>
        )}
      </div>

      {/* The patient's journey */}
      <section className="card p-[var(--pad-card)]">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="text-[15px] font-semibold">{t('facility.journeyTitle')}</h2>
            <p className="text-[13px] text-muted">{t('facility.journeyBody')}</p>
          </div>
        </div>
        <ol className="scroll-thin -mx-1 flex snap-x gap-2 overflow-x-auto px-1 pb-1 focus-visible:outline-2 focus-visible:outline-accent" tabIndex={0} aria-label={t('facility.journeyTitle')}>
          {JOURNEY.map((j, i) => {
            const Icon = j.icon;
            return (
              <li key={j.id} className={cn('flex min-w-[132px] snap-start flex-col gap-2 rounded-xl border p-3', j.live ? 'border-line bg-surface' : 'border-dashed border-line bg-surface-2/50 opacity-70')}>
                <span className="flex items-center justify-between">
                  <span className={cn('grid size-8 place-items-center rounded-lg', j.live ? 'bg-accent-soft text-accent-text' : 'bg-surface-3 text-subtle')}>
                    <Icon className="size-4" />
                  </span>
                  <span className="text-[11px] font-semibold tabular-nums text-subtle">{String(i + 1).padStart(2, '0')}</span>
                </span>
                <span className="text-[13px] font-semibold leading-tight">{t(`facility.journey.${j.id}.title`)}</span>
                <span className="text-[11.5px] leading-snug text-muted">{j.live ? t(`facility.journey.${j.id}.body`) : t('facility.soon')}</span>
              </li>
            );
          })}
        </ol>
      </section>

      {/* Materials for the shop */}
      {mat && (
        <section className="card flex flex-wrap items-center gap-x-6 gap-y-3 p-[var(--pad-card)]">
          <div className="flex items-center gap-3">
            <span className="grid size-10 place-items-center rounded-xl bg-surface-3 text-muted">
              <Inbox className="size-5" />
            </span>
            <div>
              <p className="text-[15px] font-semibold">{t('centre.nav.materials')}</p>
              <p className="text-[13px] text-muted">{t('facility.materialsBody')}</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2 text-[13px]">
            <Link to="/centre/requests?status=open" className="flex items-center gap-1.5 rounded-full border border-line px-3 py-1.5 hover:bg-surface-2">
              <Truck className="size-3.5 text-accent-text" />
              {t('facility.materialsIncoming', { count: mat.incoming.length })}
            </Link>
            <Link to="/centre/requests?status=submitted" className="flex items-center gap-1.5 rounded-full border border-line px-3 py-1.5 hover:bg-surface-2">
              <Inbox className="size-3.5 text-subtle" />
              {t('facility.materialsWaiting', { count: mat.counts.waiting })}
            </Link>
          </div>
          <Button variant="ghost" size="sm" className="ml-auto" asChild>
            <Link to="/centre/requests">
              {t('common.viewAll')}
              <ArrowRight />
            </Link>
          </Button>
        </section>
      )}

      <StartScreeningDialog open={startOpen} onOpenChange={setStartOpen} />
    </div>
  );
}

/** One telemedicine service: a big, clear button. */
function TeleTile({ icon: Icon, title, body, to, onClick, primary }: { icon: LucideIcon; title: string; body: string; to?: string; onClick?: () => void; primary?: boolean }) {
  const inner = (
    <>
      <span className={cn('grid size-11 shrink-0 place-items-center rounded-xl', primary ? 'bg-accent text-accent-fg' : 'bg-accent-soft text-accent-text')}>
        <Icon className="size-5" />
      </span>
      <span className="grid min-w-0 flex-1 gap-0.5 text-left">
        <span className="text-[15px] font-semibold">{title}</span>
        <span className="text-[12.5px] leading-snug text-muted">{body}</span>
      </span>
      <ArrowRight className="size-4 shrink-0 text-subtle transition-transform group-hover:translate-x-0.5" />
    </>
  );
  const cls = 'group flex items-center gap-3 rounded-xl border border-line bg-surface p-4 shadow-sm transition-colors hover:border-accent/50 hover:bg-surface-2';
  return to ? (
    <Link to={to} className={cls}>
      {inner}
    </Link>
  ) : (
    <button type="button" onClick={onClick} className={cls}>
      {inner}
    </button>
  );
}

function Stat({ label, value, sub, icon: Icon, hue, to, delay = 0, money: isMoney }: { label: string; value: number | null; sub?: string; icon: LucideIcon; hue: string; to: string; delay?: number; money?: boolean }) {
  return (
    <Link to={to}>
      <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay, duration: 0.35 }} className="card hover-lift group relative h-full overflow-hidden p-4 sm:p-5">
        <div className="pointer-events-none absolute -right-6 -top-6 size-24 rounded-full opacity-[0.12] blur-xl transition-opacity group-hover:opacity-25" style={{ background: hue }} />
        <div className="flex items-start justify-between gap-2">
          <span className="text-[13px] font-medium leading-snug text-muted">{label}</span>
          <span className="grid size-8 shrink-0 place-items-center rounded-lg" style={{ background: `color-mix(in oklch, ${hue} 16%, transparent)`, color: hue }}>
            <Icon className="size-4" />
          </span>
        </div>
        <div className={cn('mt-3 truncate font-semibold leading-none tracking-[-0.03em] tabular-nums', isMoney ? 'text-[22px] sm:text-[26px]' : 'text-[32px]')}>{value === null ? '—' : <CountUp value={value} format={isMoney ? (n) => money(Math.round(n)) : undefined} />}</div>
        {sub && <p className="mt-1.5 truncate text-xs text-subtle">{sub}</p>}
      </motion.div>
    </Link>
  );
}

function ModuleCard({ n, mod, live, stat, onOpen, delay }: { n: number; mod: (typeof MODULES)[number]; live: boolean; stat?: string; onOpen: () => void; delay: number }) {
  const { t } = useTranslation();
  const Icon = mod.icon;
  return (
    <motion.button
      type="button"
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay, duration: 0.35 }}
      onClick={live ? onOpen : undefined}
      disabled={!live}
      aria-label={`${t(`facility.module.${mod.id}.title`)}${live ? '' : ` — ${t('facility.soon')}`}`}
      className={cn('card group relative flex min-h-[176px] flex-col items-start gap-3 overflow-hidden p-4 text-left sm:min-h-[196px] sm:p-5', live ? 'hover-lift cursor-pointer' : 'cursor-default')}
    >
      <div className="flex w-full items-start justify-between">
        <span className={cn('grid size-12 place-items-center rounded-2xl text-white shadow-sm transition-transform sm:size-14', live && 'group-hover:scale-105', !live && 'opacity-55 saturate-50')} style={{ background: mod.hue }}>
          <Icon className="size-6 sm:size-7" strokeWidth={1.9} />
        </span>
        <span className="text-[15px] font-medium tabular-nums text-subtle sm:text-[17px]">{String(n).padStart(2, '0')}</span>
      </div>
      <div className={cn('grid gap-1', !live && 'opacity-60')}>
        <span className="text-[16px] font-semibold leading-snug tracking-tight sm:text-[19px]">{t(`facility.module.${mod.id}.title`)}</span>
        <span className="text-[12.5px] leading-snug text-muted sm:text-[14px]">{t(`facility.module.${mod.id}.body`)}</span>
      </div>
      <div className="mt-auto flex w-full items-center justify-between gap-2">
        {live ? (
          <>
            <span className="truncate text-xs font-medium text-subtle">{stat}</span>
            <ArrowRight className="size-5 shrink-0 text-muted transition-transform group-hover:translate-x-1 group-hover:text-fg" />
          </>
        ) : (
          <span className="rounded-md bg-surface-3 px-2 py-0.5 text-[11px] font-semibold text-subtle">{t('facility.soon')}</span>
        )}
      </div>
    </motion.button>
  );
}

function ListCard({ title, icon: Icon, to, empty, children }: { title: string; icon: LucideIcon; to: string; empty: string; children: ReactNode[] }) {
  const { t } = useTranslation();
  return (
    <section className="card">
      <header className="flex items-center gap-2.5 border-b border-line px-[var(--pad-card)] py-3.5">
        <Icon className="size-4 text-accent-text" />
        <h2 className="text-[15px] font-semibold">{title}</h2>
        <Link to={to} className="ml-auto text-xs font-medium text-accent-text hover:underline">
          {t('common.viewAll')}
        </Link>
      </header>
      <div className="grid gap-0.5 p-2">{children.length ? children : <p className="px-3 py-8 text-center text-sm text-muted">{empty}</p>}</div>
    </section>
  );
}

/** Under the Telemedicina tiles: today's appointments and the prices (test €20, with the doctor €49). */
function TodayStrip() {
  const { t } = useTranslation();
  const { data } = useQuery({ queryKey: ['agenda', 'base'], queryFn: () => get<{ today: string; items: { status: string }[] }>('/api/centre/agenda?days=1') });
  const n = data?.items.filter((a) => !['cancelled', 'no_show'].includes(a.status)).length;
  return (
    <div className="mt-3 flex flex-wrap gap-2">
      <Link to="/centre/agenda" className="inline-flex items-center gap-2 rounded-full border border-line bg-surface px-3.5 py-2 text-[13px] font-medium hover:bg-surface-2">
        <CalendarDays className="size-4 text-accent-text" />
        {n === undefined ? t('facility.telemed.agenda') : t('facility.telemed.agendaToday', { count: n })}
      </Link>
      <Link to="/centre/incassi" className="inline-flex items-center gap-2 rounded-full border border-line bg-surface px-3.5 py-2 text-[13px] font-medium hover:bg-surface-2">
        <Euro className="size-4 text-accent-text" />
        {t('facility.telemed.prices', { test: money(2000), bundle: money(4900) })}
        <span className="text-muted max-sm:hidden">· {t('facility.telemed.pricesArea', { price: money(2000) })}</span>
      </Link>
    </div>
  );
}
