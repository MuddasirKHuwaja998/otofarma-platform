import { useInfiniteQuery } from '@tanstack/react-query';
import { FileClock, Filter } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/input';
import { Avatar, EmptyState, PageHeader, Skeleton } from '@/components/ui/misc';
import { get, qs } from '@/lib/api';
import { dateTime } from '@/lib/format';

interface AuditRow {
  id: number;
  occurredAt: string;
  actorName: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  summary: string | null;
  data: Record<string, unknown> | null;
  ip: string | null;
}

const TYPES = ['user', 'patient', 'reservation', 'screening', 'vision_screening', 'checkup', 'tele_consult', 'appointment', 'telemed_charge', 'location', 'supply_request', 'commission', 'deal', 'offer_version', 'diligence_item', 'document', 'party', 'deal_site', 'assignment', 'invitation', 'approval_rule', 'checklist_template', 'doc_template', 'region', 'brand', 'audit'];

/** "patient.record_viewed" → "Paziente · scheda aperta"; an unknown code reads as words ("item.starter added"). */
function useActionLabel() {
  const { t, i18n } = useTranslation();
  return (code: string) => {
    const [area = '', ...rest] = code.split('.');
    const verb = rest.join('_');
    const a = i18n.exists(`auditArea.${area}`) ? t(`auditArea.${area}`) : area.replace(/_/g, ' ');
    const v = i18n.exists(`auditVerb.${verb}`) ? t(`auditVerb.${verb}`) : verb.replace(/_/g, ' ');
    return v ? `${a} · ${v}` : a;
  };
}

export function AuditPage() {
  const { t } = useTranslation();
  const label = useActionLabel();
  const [entityType, setEntityType] = useState('');
  const { data, isLoading, fetchNextPage, hasNextPage, isFetchingNextPage } = useInfiniteQuery({
    queryKey: ['audit', entityType],
    initialPageParam: undefined as number | undefined,
    queryFn: ({ pageParam }) => get<AuditRow[]>(`/api/admin/audit${qs({ entityType: entityType || undefined, before: pageParam, limit: 50 })}`),
    getNextPageParam: (last) => (last.length === 50 ? last[last.length - 1]!.id : undefined),
  });
  const rows = data?.pages.flat() ?? [];
  return (
    <div className="grid gap-5">
      <PageHeader title={t('nav.audit')} subtitle={t('audit.subtitle')} />
      <div className="flex items-center gap-2">
        <Filter className="size-4 text-subtle" />
        <Select value={entityType} onChange={(e) => setEntityType(e.target.value)} className="w-auto min-w-[200px]" aria-label={t('audit.type')}>
          <option value="">{t('audit.allTypes')}</option>
          {TYPES.map((x) => <option key={x} value={x}>{t(`entity.${x}`, { defaultValue: x.replace(/_/g, ' ') })}</option>)}
        </Select>
      </div>
      {isLoading ? (
        <Skeleton className="h-96 rounded-[var(--radius)]" />
      ) : !rows.length ? (
        <EmptyState icon={<FileClock className="size-5" />} title={t('audit.empty')} />
      ) : (
        <div className="card overflow-hidden">
          {/* Phones: one card per entry instead of a wide table. */}
          <ul className="divide-y divide-line sm:hidden">
            {rows.map((r) => (
              <li key={r.id} className="grid gap-1.5 px-4 py-3">
                <div className="flex items-center justify-between gap-2">
                  <Badge tone={r.action.includes('failed') || r.action.includes('revoked') ? 'danger' : r.action.includes('approved') ? 'success' : 'neutral'}>{label(r.action)}</Badge>
                  <span className="shrink-0 text-[12px] text-muted tabular">{dateTime(r.occurredAt)}</span>
                </div>
                <p className="text-[13px]">
                  <span className="font-medium">{r.actorName ?? t('audit.system')}</span>
                  <span className="text-muted"> · {t(`entity.${r.entityType}`, { defaultValue: r.entityType.replace(/_/g, ' ') })}{r.summary ? ` · ${r.summary}` : ''}</span>
                </p>
              </li>
            ))}
          </ul>
          <div className="scroll-thin hidden overflow-x-auto focus-visible:outline-2 focus-visible:outline-accent sm:block" tabIndex={0} role="region" aria-label={t('nav.audit')}>
            <table className="w-full min-w-[900px] text-sm">
              <thead className="border-b border-line bg-surface-2/60 text-left text-xs text-subtle">
                <tr>
                  <th className="px-4 py-3 font-semibold">{t('audit.when')}</th>
                  <th className="px-4 py-3 font-semibold">{t('audit.who')}</th>
                  <th className="px-4 py-3 font-semibold">{t('audit.action')}</th>
                  <th className="px-4 py-3 font-semibold">{t('audit.record')}</th>
                  <th className="px-4 py-3 font-semibold">{t('audit.details')}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="border-b border-line last:border-0 align-top">
                    <td className="whitespace-nowrap px-4 py-[var(--row-y)] text-muted tabular">{dateTime(r.occurredAt)}</td>
                    <td className="px-4 py-[var(--row-y)]">
                      {r.actorName ? (
                        <span className="flex items-center gap-2 whitespace-nowrap"><Avatar name={r.actorName} size={22} />{r.actorName}</span>
                      ) : (
                        <span className="text-subtle">{t('audit.system')}</span>
                      )}
                      {r.ip && <span className="mt-0.5 block font-mono text-[11px] text-subtle">{r.ip}</span>}
                    </td>
                    <td className="px-4 py-[var(--row-y)]">
                      <Badge tone={r.action.includes('failed') || r.action.includes('revoked') ? 'danger' : r.action.includes('approved') ? 'success' : 'neutral'}>{label(r.action)}</Badge>
                      <span className="mt-1 block font-mono text-[10.5px] text-subtle" translate="no">{r.action}</span>
                    </td>
                    <td className="min-w-[280px] px-4 py-[var(--row-y)] text-muted">{t(`entity.${r.entityType}`, { defaultValue: r.entityType.replace(/_/g, ' ') })}{r.summary ? ` · ${r.summary}` : ''}</td>
                    <td className="w-[220px] max-w-[260px] px-4 py-[var(--row-y)]">
                      {r.data && <code className="block truncate rounded bg-surface-2 px-2 py-1 text-[11.5px] text-muted" title={JSON.stringify(r.data)}>{JSON.stringify(r.data)}</code>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {hasNextPage && (
            <div className="border-t border-line p-3 text-center">
              <Button variant="ghost" loading={isFetchingNextPage} onClick={() => fetchNextPage()}>{t('audit.loadMore')}</Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
