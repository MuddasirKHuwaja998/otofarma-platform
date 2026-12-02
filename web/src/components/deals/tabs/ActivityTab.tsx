import { ArrowRightLeft, Gavel, Mail, MessageSquare, Phone, Settings2, Users } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Input, Select, Textarea } from '@/components/ui/input';
import { EmptyState } from '@/components/ui/misc';
import { post } from '@/lib/api';
import { dateTime, fromDateTimeInput, relative, toDateTimeInput } from '@/lib/format';
import { message } from '@/lib/messages';
import { cn } from '@/lib/utils';
import type { DealDetail } from '../types';
import { useDealMutation } from '../useDealMutation';

const ICONS: Record<string, typeof Phone> = { call: Phone, meeting: Users, email: Mail, note: MessageSquare, decision: Gavel, stage_change: ArrowRightLeft, system: Settings2 };
const TONES: Record<string, string> = {
  call: 'bg-accent-soft text-accent-text',
  meeting: 'bg-accent-soft text-accent-text',
  email: 'bg-accent-soft text-accent-text',
  note: 'bg-surface-3 text-muted',
  decision: 'bg-warning-soft text-[color-mix(in_oklch,var(--warning)_75%,var(--fg))]',
  stage_change: 'bg-success-soft text-success',
  system: 'bg-surface-3 text-subtle',
};

export function ActivityTab({ data }: { data: DealDetail }) {
  const { t } = useTranslation();
  const [kind, setKind] = useState('call');
  const [body, setBody] = useState('');
  const [when, setWhen] = useState(toDateTimeInput(new Date()));
  const [filter, setFilter] = useState<'all' | 'people' | 'system'>('all');
  const log = useDealMutation(data.deal.id, () => post(`/api/deals/${data.deal.id}/activities`, { kind, body, occurredAt: fromDateTimeInput(when) }), {
    success: t('activity.logged'),
    onSuccess: () => {
      setBody('');
      setWhen(toDateTimeInput(new Date()));
    },
  });
  const items = data.activities.filter((a) => filter === 'all' || (filter === 'system' ? ['system', 'stage_change'].includes(a.kind) : !['system', 'stage_change'].includes(a.kind)));

  return (
    <div className="grid gap-5">
      {data.permissions.edit && (
        <div className="card p-4">
          <div className="grid gap-3">
            <div className="flex flex-wrap gap-2">
              {(['call', 'meeting', 'email', 'note', 'decision'] as const).map((k) => {
                const Icon = ICONS[k]!;
                return (
                  <button key={k} onClick={() => setKind(k)} className={cn('flex items-center gap-1.5 rounded-full border px-3 py-1 text-[13px] font-medium transition-colors', kind === k ? 'border-accent bg-accent-soft text-accent-text' : 'border-line text-muted hover:text-fg')} aria-pressed={kind === k}>
                    <Icon className="size-3.5" />
                    {t(`activityKind.${k}`)}
                  </button>
                );
              })}
            </div>
            <Textarea value={body} onChange={(e) => setBody(e.target.value)} placeholder={t('activity.placeholder')} rows={3} aria-label={t('activity.placeholder')} />
            <div className="flex flex-wrap items-center justify-between gap-3">
              <Input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} className="w-auto" aria-label={t('activity.when')} />
              <Button variant="primary" disabled={body.trim().length < 2} loading={log.isPending} onClick={() => log.mutate()}>
                {t('activity.log')}
              </Button>
            </div>
          </div>
        </div>
      )}
      <div className="flex items-center justify-between">
        <h3 className="text-[15px] font-semibold">{t('activity.history')}</h3>
        <Select value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)} className="w-auto" aria-label={t('activity.filter')}>
          <option value="all">{t('activity.all')}</option>
          <option value="people">{t('activity.people')}</option>
          <option value="system">{t('activity.system')}</option>
        </Select>
      </div>
      {!items.length ? (
        <EmptyState title={t('activity.empty')} />
      ) : (
        <ol className="relative grid gap-1 before:absolute before:bottom-3 before:left-[15px] before:top-3 before:w-px before:bg-line">
          {items.map((a) => {
            const Icon = ICONS[a.kind] ?? Settings2;
            return (
              <li key={a.id} className="relative flex gap-3 py-2">
                <span className={cn('relative z-10 grid size-8 shrink-0 place-items-center rounded-full ring-4 ring-bg', TONES[a.kind])}>
                  <Icon className="size-3.5" />
                </span>
                <div className="grid min-w-0 gap-0.5 pt-1">
                  <p className="text-sm">{message('log', a.data?.msg, a.data?.params, a.body)}</p>
                  <p className="text-xs text-subtle" title={dateTime(a.occurredAt)}>
                    {t(`activityKind.${a.kind}`)} · {a.actorName ?? t('activity.systemActor')} · {relative(a.occurredAt)}
                  </p>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
