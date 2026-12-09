import { Info, Landmark, ListOrdered } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import {
  AgreementList,
  CommissionFigures,
  CommissionFilters,
  CommissionTable,
  EarningsChart,
  ListSkeleton,
  NoCommissionAccess,
  PaymentsTable,
  periodText,
  StatementMenu,
  useCommissionAccess,
  useCommissionFilters,
  useCommissions,
  withLang,
} from '@/components/care/commissions';
import { EmptyReservations } from '@/components/care/reservations';
import { Button } from '@/components/ui/button';
import { PageHeader, Skeleton } from '@/components/ui/misc';
import { TabPanel, Tabs } from '@/components/ui/overlay';

/**
 * Module 06 for the facility: what it has earned and will earn, the payments received and its agreement, all read
 * only (brief 9.4: the facility cannot change anything). Shop staff do not reach this page; the manager does.
 */
export function CommissionsPage() {
  return useCommissionAccess('commission.view') ? <CommissionsBody /> : <NoCommissionAccess hq={false} />;
}

function CommissionsBody() {
  const { t } = useTranslation();
  const { f, set, query, active, clear } = useCommissionFilters(false);
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'payments' ? 'payments' : 'transactions';
  const { data, isLoading, isFetching } = useCommissions('/api/centre/commissions', query, 'centre');
  const year = data?.year ?? (Number(f.year) || new Date().getFullYear());
  const period = periodText(year, f.month);
  const statement = (format: 'pdf' | 'xlsx') => withLang('/api/centre/commissions/statement', { ...query, year: String(year) }, format);
  const setTab = (v: string) => {
    const next = new URLSearchParams(params);
    if (v === 'payments') next.set('tab', 'payments');
    else next.delete('tab');
    setParams(next, { replace: true });
  };

  return (
    <div className="grid grid-cols-[minmax(0,1fr)]">
      <PageHeader
        eyebrow={t('facility.module.commissions.title')}
        title={t('commission.title')}
        subtitle={t('commission.subtitle')}
        actions={<StatementMenu href={statement} label={t('commission.statementFor', { period })} hint={t('commission.statementHint')} size="md" disabled={!data?.summary.total} />}
      />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
        <CommissionFigures s={data?.summary} status={f.status} onStatus={(v) => set({ status: v })} periodLabel={period} />

        <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
          {data ? <EarningsChart perf={data.performance} onYear={(y) => set({ year: String(y) })} /> : <Skeleton className="h-[330px] rounded-[var(--radius)]" />}
          {data?.agreement ? <AgreementList items={data.agreement} /> : <Skeleton className="h-[330px] rounded-[var(--radius)]" />}
        </div>

        <div className="flex items-start gap-3 rounded-xl border border-line bg-surface-2/60 px-4 py-3 text-[13px] text-muted">
          <Info className="mt-0.5 size-4 shrink-0 text-accent-text" />
          <p>{t('commission.howItWorks')}</p>
        </div>

        <Tabs
          value={tab}
          onValueChange={setTab}
          tabs={[
            { value: 'transactions', label: <span className="flex items-center gap-2"><ListOrdered className="size-4" />{t('commission.tabs.transactions')}</span>, count: data?.summary.total },
            { value: 'payments', label: <span className="flex items-center gap-2"><Landmark className="size-4" />{t('commission.tabs.payments')}</span>, count: data?.payments?.length },
          ]}
        >
          <TabPanel value="transactions">
            <section className="card overflow-hidden">
              <CommissionFilters f={f} set={set} active={active} clear={clear} year={year} years={data?.performance.years.map((y) => y.year) ?? []} busy={isFetching && !isLoading} />
              {isLoading ? (
                <ListSkeleton />
              ) : !data?.items.length ? (
                <EmptyReservations
                  title={active ? t('commission.noMatch') : t('commission.empty', { period })}
                  body={active ? undefined : t('commission.emptyBody')}
                  action={active ? <Button variant="secondary" size="sm" onClick={clear}>{t('sales.clearAll')}</Button> : undefined}
                />
              ) : (
                <CommissionTable items={data.items} hq={false} />
              )}
              {!!data?.more && <p className="border-t border-line px-[var(--pad-card)] py-2.5 text-center text-xs text-muted">{t('commission.more', { count: data.more })}</p>}
            </section>
          </TabPanel>
          <TabPanel value="payments">
            <section className="card overflow-hidden">
              <header className="flex flex-wrap items-center gap-2 border-b border-line px-[var(--pad-card)] py-3">
                <h2 className="text-[15px] font-semibold">{t('commission.paymentsTitle')}</h2>
                <span className="text-[13px] text-muted">{t('commission.paymentsHint')}</span>
              </header>
              {data?.payments ? <PaymentsTable payments={data.payments} hq={false} /> : <ListSkeleton />}
            </section>
          </TabPanel>
        </Tabs>
      </div>
    </div>
  );
}
