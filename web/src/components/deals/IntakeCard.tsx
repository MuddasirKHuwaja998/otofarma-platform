import { useQuery } from '@tanstack/react-query';
import { ClipboardList, MailCheck, MailWarning, MailX } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Badge } from '@/components/ui/badge';
import { Section } from '@/components/ui/misc';
import { get } from '@/lib/api';
import { dateTime } from '@/lib/format';

/** The answers as the form sent them. Older registrations used fewer fields, so everything is optional here. */
interface Payload {
  shop?: {
    name?: string;
    businessType?: string;
    businessTypeOther?: string;
    ownerFirstName?: string;
    ownerLastName?: string;
    vatNumber?: string;
    taxCode?: string;
    email?: string;
    phone?: string;
    yearsOpen?: string;
    staff?: string;
    shops?: string;
    floorArea?: number;
    premises?: string;
  };
  location?: { address?: string; postcode?: string; town?: string; province?: string };
  space?: { availability?: string; type?: string; typeOther?: string; areaM2?: number; premisesAreaM2?: number };
  contact?: { firstName?: string; lastName?: string; phone?: string; email?: string; role?: string; bestTime?: string };
  interest?: { options?: string[]; timing?: string; message?: string };
  locale?: string;
}
interface Submission {
  payload: Payload;
  createdAt: string;
  reference: string;
  confirmationEmail: { status: string | null; to: string | null; error: string | null };
}

const join = (...parts: (string | undefined | null)[]) => parts.filter(Boolean).join(' ') || undefined;

/** Everything the business told us through the registration form, shown on the deal it created. */
export function IntakeCard({ dealId }: { dealId: string }) {
  const { t } = useTranslation();
  const { data } = useQuery({ queryKey: ['deal-intake', dealId], queryFn: () => get<{ submission: Submission | null }>(`/api/deals/${dealId}/intake`) });
  const s = data?.submission;
  if (!s) return null;
  const { shop = {}, location = {}, space = {}, contact = {}, interest = {} } = s.payload;

  const type = shop.businessType ? join(t(`businessType.${shop.businessType}`), shop.businessTypeOther && `· ${shop.businessTypeOther}`) : undefined;
  const spaceKind = space.type === 'other' && space.typeOther ? space.typeOther : space.type ? t(`form.spaceType.${space.type}`) : undefined;
  type Row = [string, string | undefined];
  const groups = (
    [
    {
      title: t('form.step.company.title'),
      rows: [
        [t('form.f.businessType'), type],
        [t('intake.owner'), join(shop.ownerFirstName, shop.ownerLastName)],
        [t('form.f.vat'), shop.vatNumber],
        [t('form.f.taxCode'), shop.taxCode],
        [t('form.f.companyEmail'), shop.email],
        [t('form.f.companyPhone'), shop.phone],
        [t('form.summary.where'), join(location.address && `${location.address},`, location.postcode, location.town, location.province && `(${location.province})`)],
      ],
    },
    {
      title: t('form.step.space.title'),
      rows: [
        [t('form.step.space.short'), space.availability ? t(`form.space.${space.availability}`) : undefined],
        [t('form.f.spaceType'), space.availability === 'dedicated' ? spaceKind : undefined],
        [t('form.f.spaceArea'), space.availability === 'dedicated' && space.areaM2 ? `${space.areaM2} m²` : undefined],
        [t('form.f.premisesArea'), space.availability === 'entire' && space.premisesAreaM2 ? `${space.premisesAreaM2} m²` : shop.floorArea ? `${shop.floorArea} m²` : undefined],
      ],
    },
    {
      title: t('form.step.contact.title'),
      rows: [
        [t('form.summary.contact'), join(contact.firstName, contact.lastName)],
        [t('form.f.phone'), contact.phone],
        [t('form.f.email'), contact.email],
        [t('form.f.role'), contact.role && t(`form.role.${contact.role}`)],
        [t('form.f.bestTime'), contact.bestTime && t(`form.bestTime.${contact.bestTime}`)],
      ],
    },
    {
      title: t('intake.more'),
      rows: [
        [t('form.f.timing'), interest.timing && t(`form.timing.${interest.timing}`)],
        [t('form.f.yearsOpen'), shop.yearsOpen && t(`form.years.${shop.yearsOpen}`)],
        [t('form.f.staff'), shop.staff && t(`form.staff.${shop.staff}`)],
        [t('form.f.shops'), shop.shops && t(`form.shops.${shop.shops}`)],
        [t('form.f.premises'), shop.premises && t(`form.premises.${shop.premises}`)],
      ],
    },
    ] as { title: string; rows: Row[] }[]
  )
    .map((g) => ({ ...g, rows: g.rows.filter(([, v]) => v) }))
    .filter((g) => g.rows.length);

  const mail = s.confirmationEmail;
  const mailLine =
    mail.status === 'sent'
      ? { icon: MailCheck, tone: 'text-success', text: t('intake.emailSent', { email: mail.to ?? '' }) }
      : mail.status === 'failed'
        ? { icon: MailWarning, tone: 'text-danger', text: t('intake.emailFailed', { error: mail.error ?? '' }) }
        : mail.status === 'not_configured'
          ? { icon: MailX, tone: 'text-muted', text: t('intake.emailOff') }
          : mail.status === 'no_address'
            ? { icon: MailX, tone: 'text-muted', text: t('intake.emailNone') }
            : null;

  return (
    <Section
      title={
        <span className="flex items-center gap-2">
          <ClipboardList className="size-4 text-accent-text" />
          {t('intake.title')}
        </span>
      }
      description={`${t('intake.body', { when: dateTime(s.createdAt) })} · ${t('intake.reference', { ref: s.reference })}`}
    >
      <div className="grid gap-5">
        {!!interest.options?.length && (
          <div className="flex flex-wrap gap-1.5">
            {interest.options.map((o) => (
              <Badge key={o} tone="accent">
                {t(`form.interest.${o}.title`)}
              </Badge>
            ))}
          </div>
        )}
        <div className="grid gap-5 lg:grid-cols-2">
          {groups.map((g) => (
            <div key={g.title} className="grid content-start gap-2">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-subtle">{g.title}</p>
              <dl className="grid gap-x-5 gap-y-2.5 text-sm sm:grid-cols-2">
                {g.rows.map(([k, v]) => (
                  <div key={k} className="min-w-0">
                    <dt className="text-xs text-muted">{k}</dt>
                    <dd className="break-words font-medium">{v}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ))}
        </div>
        {interest.message && <blockquote className="rounded-xl border-l-4 border-accent bg-surface-2/60 px-4 py-3 text-sm italic">“{interest.message}”</blockquote>}
        {mailLine && (
          <p className={`flex items-center gap-2 text-xs ${mailLine.tone}`}>
            <mailLine.icon className="size-3.5 shrink-0" />
            {mailLine.text}
          </p>
        )}
      </div>
    </Section>
  );
}
