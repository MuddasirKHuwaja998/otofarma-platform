import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Euro } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { ChargeStatus, PayButtons, type Charge } from '@/components/telemed/ChargeCard';
import { EmptyState, PageHeader } from '@/components/ui/misc';
import { get } from '@/lib/api';
import { dateTime, money } from '@/lib/format';
import { cn } from '@/lib/utils';

interface Totals {
  dueCents: number;
  dueCount: number;
  todayCents: number;
  monthCents: number;
  monthTests: number;
}

/** Telemedicine prices and what the shop has collected (Miko, December 2026: €20 / +€29 / €49). */
export function ChargesPage() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [view, setView] = useState<'due' | 'paid' | 'all'>('due');
  const { data, isLoading } = useQuery({ queryKey: ['telemed-charges', view], queryFn: () => get<{ items: Charge[]; totals: Totals }>(`/api/centre/telemed/charges?view=${view}`) });
  const refresh = () => void qc.invalidateQueries({ queryKey: ['telemed-charges'] });
  const tt = data?.totals;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <PageHeader eyebrow={t('centre.nav.telemedicine')} title={t('telemed.pageTitle')} subtitle={t('telemed.pageSubtitle')} />
      <section className="card grid gap-3 p-5 sm:grid-cols-3">
        {[
          [t('telemed.priceTest'), money(2000), t('telemed.priceTestHint')],
          [t('telemed.priceConsult'), `+ ${money(2900)}`, t('telemed.priceConsultHint')],
          [t('telemed.priceBundle'), money(4900), t('telemed.priceBundleHint')],
        ].map(([label, price, hint]) => (
          <div key={label} className="grid gap-0.5 rounded-xl bg-surface-2 p-4">
            <span className="text-[13px] text-muted">{label}</span>
            <span className="text-[24px] font-semibold tabular-nums">{price}</span>
            <span className="text-[12px] text-subtle">{hint}</span>
          </div>
        ))}
      </section>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          [t('telemed.totDue'), tt ? money(tt.dueCents) : '—', tt ? t('telemed.dueItems', { count: tt.dueCount }) : ''],
          [t('telemed.totToday'), tt ? money(tt.todayCents) : '—', ''],
          [t('telemed.totMonth'), tt ? money(tt.monthCents) : '—', ''],
          [t('telemed.totTests'), tt ? String(tt.monthTests) : '—', ''],
        ].map(([label, value, sub]) => (
          <div key={label} className="card grid gap-1 p-4">
            <span className="text-[12px] text-muted">{label}</span>
            <span className="text-[20px] font-semibold tabular-nums">{value}</span>
            {sub && <span className="text-[12px] text-subtle">{sub}</span>}
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        {(['due', 'paid', 'all'] as const).map((v) => (
          <button key={v} type="button" onClick={() => setView(v)} className={cn('h-9 rounded-full border px-4 text-[13px] font-medium', view === v ? 'border-accent bg-accent text-accent-fg' : 'border-line bg-surface hover:bg-surface-2')}>
            {t(`telemed.view.${v}`)}
          </button>
        ))}
      </div>
      {isLoading ? (
        <div className="card h-40 animate-pulse" />
      ) : !data?.items.length ? (
        <EmptyState icon={<Euro />} title={t('telemed.emptyTitle')} body={t('telemed.emptyBody')} />
      ) : (
        <ul className="card divide-y divide-line">
          {data.items.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <div className="grid min-w-0 flex-1 gap-0.5">
                <Link to={`/centre/patients/${c.patient.id}`} className="truncate text-[14px] font-medium hover:underline">
                  {c.patient.firstName} {c.patient.lastName} <span className="text-[12px] font-normal text-subtle">{c.patient.code}</span>
                </Link>
                <span className="text-[12.5px] text-muted">
                  {c.checkupId ? (
                    <Link to={`/centre/screening112/${c.checkupId}`} className="hover:underline">
                      Screening 112{c.areaName ? ` · ${c.areaName}` : ''}
                    </Link>
                  ) : (
                    t(`telemed.service.${c.service}`)
                  )}{' '}
                  · {dateTime(c.createdAt)}
                  {c.note ? ` · ${c.note}` : ''}
                </span>
              </div>
              <span className="w-20 text-right text-[15px] font-semibold tabular-nums">{money(c.amountCents)}</span>
              <ChargeStatus c={c} />
              <PayButtons c={c} onDone={refresh} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
