import { AlertTriangle, CalendarClock, Clock, Copy, FileWarning, Hourglass, ShieldCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Badge, type Tone } from '@/components/ui/badge';
import { Tooltip } from '@/components/ui/misc';

export const STAGE_TONE: Record<string, Tone> = {
  prospect: 'neutral',
  qualified: 'accent',
  due_diligence: 'accent',
  offer: 'warning',
  final_agreement: 'warning',
  signed: 'success',
  closed_won: 'success',
  on_hold: 'outline',
  closed_lost: 'danger',
};

/** Stage colour used for board columns and progress bars. */
export const STAGE_HUE: Record<string, string> = {
  prospect: 'oklch(0.7 0.02 262)',
  qualified: 'oklch(0.65 0.12 230)',
  due_diligence: 'oklch(0.62 0.14 262)',
  offer: 'oklch(0.72 0.14 70)',
  final_agreement: 'oklch(0.68 0.15 45)',
  signed: 'oklch(0.65 0.14 152)',
  closed_won: 'oklch(0.58 0.15 152)',
  on_hold: 'oklch(0.6 0.02 262)',
  closed_lost: 'oklch(0.6 0.18 25)',
};

export function StageBadge({ stage }: { stage: string }) {
  const { t } = useTranslation();
  return (
    <Badge tone={STAGE_TONE[stage] ?? 'neutral'} dot>
      {t(`stage.${stage}`)}
    </Badge>
  );
}

const HEALTH: Record<string, { tone: Tone; icon: typeof Clock }> = {
  overdue: { tone: 'danger', icon: Clock },
  stale: { tone: 'warning', icon: Hourglass },
  awaiting_approval: { tone: 'accent', icon: ShieldCheck },
  blocking_items: { tone: 'warning', icon: FileWarning },
  duplicate: { tone: 'danger', icon: Copy },
  offer_expiring: { tone: 'warning', icon: CalendarClock },
  offer_expired: { tone: 'danger', icon: AlertTriangle },
};

export function HealthChips({ flags, compact }: { flags: string[]; compact?: boolean }) {
  const { t } = useTranslation();
  if (!flags.length) return null;
  return (
    <div className="flex flex-wrap gap-1">
      {flags.map((f) => {
        const h = HEALTH[f];
        if (!h) return null;
        const Icon = h.icon;
        return compact ? (
          <Tooltip key={f} content={t(`health.${f}`)}>
            <span className="inline-flex">
              <Badge tone={h.tone} className="px-1.5">
                <Icon className="size-3" aria-label={t(`health.${f}`)} />
              </Badge>
            </span>
          </Tooltip>
        ) : (
          <Badge key={f} tone={h.tone}>
            <Icon className="size-3" aria-hidden />
            {t(`health.${f}`)}
          </Badge>
        );
      })}
    </div>
  );
}

const DILIGENCE_TONE: Record<string, Tone> = {
  requested: 'neutral',
  received: 'accent',
  under_review: 'warning',
  accepted: 'success',
  rejected: 'danger',
  waived: 'outline',
};

export function DiligenceBadge({ status }: { status: string }) {
  const { t } = useTranslation();
  return (
    <Badge tone={DILIGENCE_TONE[status] ?? 'neutral'} dot>
      {t(`diligence.status.${status}`)}
    </Badge>
  );
}

const OFFER_TONE: Record<string, Tone> = {
  draft: 'neutral',
  submitted: 'warning',
  approved: 'success',
  rejected: 'danger',
  issued: 'accent',
  superseded: 'outline',
};

export function OfferStatusBadge({ status }: { status: string }) {
  const { t } = useTranslation();
  return (
    <Badge tone={OFFER_TONE[status] ?? 'neutral'} dot>
      {t(`offer.status.${status}`)}
    </Badge>
  );
}
