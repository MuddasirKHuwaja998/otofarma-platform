import { useQuery } from '@tanstack/react-query';
import { ClipboardList } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Badge } from '@/components/ui/badge';
import { Section } from '@/components/ui/misc';
import { get } from '@/lib/api';
import { dateTime } from '@/lib/format';

interface Payload {
  shop: { yearsOpen?: string; staff?: string; shops?: string; floorArea?: number; premises?: string };
  contact: { role?: string; bestTime?: string };
  interest: { options: string[]; timing: string; message?: string };
  locale?: string;
}

/** What the shop owner told us through the client form, shown on the deal they created. */
export function IntakeCard({ dealId }: { dealId: string }) {
  const { t } = useTranslation();
  const { data } = useQuery({ queryKey: ['deal-intake', dealId], queryFn: () => get<{ submission: { payload: Payload; createdAt: string } | null }>(`/api/deals/${dealId}/intake`) });
  const s = data?.submission;
  if (!s) return null;
  const p = s.payload;
  const facts: [string, string | undefined][] = [
    [t('form.f.yearsOpen'), p.shop.yearsOpen && t(`form.years.${p.shop.yearsOpen}`)],
    [t('form.f.staff'), p.shop.staff && t(`form.staff.${p.shop.staff}`)],
    [t('form.f.shops'), p.shop.shops && t(`form.shops.${p.shop.shops}`)],
    [t('form.f.floorArea'), p.shop.floorArea ? `${p.shop.floorArea} m²` : undefined],
    [t('form.f.premises'), p.shop.premises && t(`form.premises.${p.shop.premises}`)],
    [t('form.f.role'), p.contact.role && t(`form.role.${p.contact.role}`)],
    [t('form.f.bestTime'), p.contact.bestTime && t(`form.bestTime.${p.contact.bestTime}`)],
    [t('form.f.timing'), t(`form.timing.${p.interest.timing}`)],
  ];
  return (
    <Section
      title={
        <span className="flex items-center gap-2">
          <ClipboardList className="size-4 text-accent-text" />
          {t('intake.title')}
        </span>
      }
      description={t('intake.body', { when: dateTime(s.createdAt) })}
    >
      <div className="grid gap-4">
        <div className="flex flex-wrap gap-1.5">
          {p.interest.options.map((o) => (
            <Badge key={o} tone="accent">{t(`form.interest.${o}.title`)}</Badge>
          ))}
        </div>
        <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
          {facts
            .filter(([, v]) => v)
            .map(([k, v]) => (
              <div key={k}>
                <dt className="text-xs text-muted">{k}</dt>
                <dd className="font-medium">{v}</dd>
              </div>
            ))}
        </dl>
        {p.interest.message && (
          <blockquote className="rounded-xl border-l-4 border-accent bg-surface-2/60 px-4 py-3 text-sm italic">“{p.interest.message}”</blockquote>
        )}
      </div>
    </Section>
  );
}
