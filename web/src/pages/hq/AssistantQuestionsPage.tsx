import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, MessageCircleQuestion, Mic, ThumbsDown } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { EmptyState, PageHeader } from '@/components/ui/misc';
import { get, post } from '@/lib/api';
import { dateTime } from '@/lib/format';
import { cn } from '@/lib/utils';

interface Item {
  normalized: string;
  text: string;
  count: number;
  last: string;
  outcomes: string[];
  unhelpful: number;
  voice: number;
  entryId: string | null;
  entryTitle: string | null;
  resolved: boolean;
}
interface Data {
  knowledge: { entries: number; questions: number };
  stats: { total: number; answered: number; unanswered: number; helpful: number; unhelpful: number };
  items: Item[];
}

/**
 * What people asked Oto and it could not answer well (no answer, only suggestions, or 👎): the list that tells head
 * office which answers to add to the knowledge base (server/assets/assistant/kb).
 */
export function AssistantQuestionsPage() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [view, setView] = useState<'open' | 'all'>('open');
  const { data, isLoading } = useQuery({ queryKey: ['assistant-questions', view], queryFn: () => get<Data>(`/api/assistant/questions?view=${view}`) });
  const resolve = useMutation({
    mutationFn: (normalized: string[]) => post('/api/assistant/questions/resolve', { normalized }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['assistant-questions'] }),
  });
  const st = data?.stats;
  const rate = st && st.total ? Math.round((st.answered / st.total) * 100) : null;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <PageHeader eyebrow="Oto" title={t('assistantQ.title')} subtitle={t('assistantQ.subtitle')} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          [t('assistantQ.statAsked'), st?.total ?? '—'],
          [t('assistantQ.statAnswered'), rate === null ? '—' : `${rate}%`],
          [t('assistantQ.statUnanswered'), st?.unanswered ?? '—'],
          [t('assistantQ.statKnowledge'), data ? t('assistantQ.knowledge', { entries: data.knowledge.entries, questions: data.knowledge.questions }) : '—'],
        ].map(([label, value]) => (
          <div key={String(label)} className="card grid gap-1 p-4">
            <span className="text-[12px] text-muted">{label}</span>
            <span className="text-[20px] font-semibold tabular-nums">{value}</span>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {(['open', 'all'] as const).map((v) => (
          <button key={v} type="button" onClick={() => setView(v)} className={cn('h-9 rounded-full border px-4 text-[13px] font-medium', view === v ? 'border-accent bg-accent text-accent-fg' : 'border-line bg-surface hover:bg-surface-2')}>
            {t(`assistantQ.view.${v}`)}
          </button>
        ))}
        <span className="text-[12.5px] text-muted">{t('assistantQ.hint')}</span>
      </div>
      {isLoading ? (
        <div className="card h-48 animate-pulse" />
      ) : !data?.items.length ? (
        <EmptyState icon={<MessageCircleQuestion />} title={t('assistantQ.emptyTitle')} body={t('assistantQ.emptyBody')} />
      ) : (
        <ul className="card divide-y divide-line">
          {data.items.map((x) => (
            <li key={x.normalized} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <div className="grid min-w-0 flex-1 gap-1">
                <p className="break-words text-[14px] font-medium">“{x.text}”</p>
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-muted">
                  <span>{t('assistantQ.times', { count: x.count })}</span>
                  <span>· {dateTime(x.last)}</span>
                  {x.outcomes.includes('unanswered') && <Badge tone="danger">{t('assistantQ.outcome.unanswered')}</Badge>}
                  {(x.outcomes.includes('suggested') || x.outcomes.includes('clarify')) && <Badge tone="warning">{t('assistantQ.outcome.suggested')}</Badge>}
                  {x.unhelpful > 0 && (
                    <Badge tone="danger" className="gap-1">
                      <ThumbsDown className="size-3" />
                      {x.unhelpful}
                    </Badge>
                  )}
                  {x.voice > 0 && (
                    <Badge tone="neutral" className="gap-1">
                      <Mic className="size-3" />
                      {x.voice}
                    </Badge>
                  )}
                  {x.entryTitle && <span>· {t('assistantQ.answeredWith', { title: x.entryTitle })}</span>}
                </p>
              </div>
              {!x.resolved && (
                <Button size="sm" variant="secondary" onClick={() => resolve.mutate([x.normalized])} loading={resolve.isPending && resolve.variables?.[0] === x.normalized}>
                  <Check />
                  {t('assistantQ.resolve')}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
