import {
  BUSINESS_TYPES_WITH_DETAIL,
  HEALTHCARE_BUSINESS_TYPES,
  INTAKE_BEST_TIME,
  INTAKE_BUSINESS_TYPES,
  INTAKE_INTERESTS,
  INTAKE_PREMISES,
  INTAKE_SHOPS,
  INTAKE_SPACE,
  INTAKE_SPACE_TYPES,
  INTAKE_STAFF,
  INTAKE_TIMING,
  INTAKE_YEARS,
  PROVINCES_BY_REGION,
  isValidCodiceFiscale,
  isValidPartitaIva,
} from '@oto/shared';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  ArrowRight,
  BadgeEuro,
  Building2,
  Check,
  CheckCircle2,
  CircleHelp,
  DoorOpen,
  Handshake,
  Hash,
  Info,
  Lock,
  MailCheck,
  Send,
  ShieldCheck,
  Store,
  UserCheck,
  XCircle,
  type LucideIcon,
} from 'lucide-react';
import { AnimatePresence, m as motion } from 'motion/react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams, useSearchParams } from 'react-router-dom';
import { BrandLogo } from '@/components/layout/brand';
import { Button } from '@/components/ui/button';
import { Field, Input, Select, Textarea } from '@/components/ui/input';
import { Avatar, Skeleton } from '@/components/ui/misc';
import { Dialog } from '@/components/ui/overlay';
import { ApiError, get, post } from '@/lib/api';
import { dateTime } from '@/lib/format';
import i18n from '@/lib/i18n';
import { useTheme } from '@/lib/theme';
import { cn } from '@/lib/utils';

interface FormInfo {
  link: string | null;
  contact: { name: string; avatarUrl: string | null } | null;
  /** The privacy notice written by head office, shown before sending (absent when none is written yet). */
  privacy: { body: string; version: number } | null;
  /** Present on a personal link sent by head office: the person's details are filled in already. */
  invite?: { token: string; state: 'open' | 'completed' | 'expired'; firstName: string; lastName: string; email: string; phone: string | null; company: string | null; locale: 'it' | 'en' };
}
interface SentInfo {
  reference?: string;
  submittedAt?: string;
  confirmationEmail?: { status: string; to: string | null };
}

const INTEREST_ICONS: Record<string, LucideIcon> = { sell: BadgeEuro, franchise: Handshake, hosted: Building2, info: Info };
const SPACE_ICONS: Record<string, LucideIcon> = { dedicated: DoorOpen, entire: Store, none: XCircle, tbd: CircleHelp };
const OTHER_TYPES = INTAKE_BUSINESS_TYPES.filter((b) => !HEALTHCARE_BUSINESS_TYPES.includes(b));
const HEALTH_TYPES = INTAKE_BUSINESS_TYPES.filter((b) => HEALTHCARE_BUSINESS_TYPES.includes(b));

const empty = {
  // Section A: the company
  name: '',
  businessType: '',
  businessTypeOther: '',
  ownerFirstName: '',
  ownerLastName: '',
  vatNumber: '',
  taxCode: '',
  address: '',
  town: '',
  province: '',
  postcode: '',
  companyEmail: '',
  companyPhone: '',
  // Section B: available space
  space: '',
  spaceType: '',
  spaceTypeOther: '',
  spaceArea: '',
  premisesArea: '',
  // Section C: contact person for the negotiation
  firstName: '',
  lastName: '',
  phone: '',
  email: '',
  // Optional questions at the end
  interests: [] as string[],
  timing: '',
  yearsOpen: '',
  staff: '',
  shops: '',
  premises: '',
  bestTime: '',
  message: '',
  website: '',
};
type Values = typeof empty;
type Errors = Partial<Record<keyof Values, string>>;

const STEPS = ['company', 'location', 'space', 'contact', 'more'] as const;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const phoneOk = (p: string) => !p.trim() || ((p.match(/\d/g)?.length ?? 0) >= 6 && /^[+\d][\d\s./-]{5,}$/.test(p.trim()));
const areaOk = (a: string) => !a || (Number(a) >= 1 && Number(a) <= 100_000);

/** Every field is optional (brief, section 3): only what is filled in is checked, and only its format. */
function validate(step: number, v: Values): Errors {
  const e: Errors = {};
  if (step === 0) {
    if (v.vatNumber.trim() && !isValidPartitaIva(v.vatNumber)) e.vatNumber = 'vat';
    const cf = v.taxCode.trim().toUpperCase();
    if (cf && !isValidCodiceFiscale(cf) && !isValidPartitaIva(cf)) e.taxCode = 'taxCode';
  }
  if (step === 1) {
    if (v.postcode.trim() && !/^\d{5}$/.test(v.postcode.trim())) e.postcode = 'postcode';
    if (v.companyEmail.trim() && !EMAIL.test(v.companyEmail.trim())) e.companyEmail = 'email';
    if (!phoneOk(v.companyPhone)) e.companyPhone = 'phone';
  }
  if (step === 2) {
    if (!areaOk(v.spaceArea)) e.spaceArea = 'area';
    if (!areaOk(v.premisesArea)) e.premisesArea = 'area';
  }
  if (step === 3) {
    if (v.email.trim() && !EMAIL.test(v.email.trim())) e.email = 'email';
    if (!phoneOk(v.phone)) e.phone = 'phone';
  }
  return e;
}

/** The answers as the server expects them; empty fields are left out. */
function toBody(v: Values) {
  const s = (x: string) => x.trim() || undefined;
  const n = (x: string) => (x ? Number(x) : undefined);
  return {
    shop: {
      name: s(v.name),
      businessType: v.businessType || undefined,
      businessTypeOther: BUSINESS_TYPES_WITH_DETAIL.includes(v.businessType) ? s(v.businessTypeOther) : undefined,
      ownerFirstName: s(v.ownerFirstName),
      ownerLastName: s(v.ownerLastName),
      vatNumber: s(v.vatNumber),
      taxCode: s(v.taxCode.toUpperCase()),
      email: s(v.companyEmail),
      phone: s(v.companyPhone),
      yearsOpen: v.yearsOpen || undefined,
      staff: v.staff || undefined,
      shops: v.shops || undefined,
      premises: v.premises || undefined,
    },
    location: { address: s(v.address), postcode: s(v.postcode), town: s(v.town), province: v.province || undefined },
    space: {
      availability: v.space || undefined,
      type: v.space === 'dedicated' ? v.spaceType || undefined : undefined,
      typeOther: v.space === 'dedicated' && v.spaceType === 'other' ? s(v.spaceTypeOther) : undefined,
      areaM2: v.space === 'dedicated' ? n(v.spaceArea) : undefined,
      premisesAreaM2: v.space === 'entire' ? n(v.premisesArea) : undefined,
    },
    contact: { firstName: s(v.firstName), lastName: s(v.lastName), phone: s(v.phone), email: s(v.email), bestTime: v.bestTime || undefined },
    interest: { options: v.interests, timing: v.timing || undefined, message: s(v.message) },
  };
}

/**
 * The Otofarma Holding preliminary registration form ("modulo clienti"): businesses describe themselves and are
 * registered as a new deal. No sign-in, every field optional, Italian unless the visitor switches to English.
 */
export function ClientFormPage() {
  const { t } = useTranslation();
  const { slug, token } = useParams();
  const [params] = useSearchParams();
  const { appearance } = useTheme();
  const [lang, setLang] = useState<'it' | 'en'>(params.get('lang') === 'en' ? 'en' : 'it');
  const started = useRef(Date.now());
  const top = useRef<HTMLDivElement>(null);
  const [step, setStep] = useState(0);
  const [dir, setDir] = useState(1);
  const [v, setV] = useState<Values>(empty);
  const [errors, setErrors] = useState<Errors>({});
  const [sending, setSending] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [sent, setSent] = useState<SentInfo | null>(null);
  const [privacyOpen, setPrivacyOpen] = useState(false);

  // The page speaks its own language without touching the visitor's saved preference.
  useEffect(() => {
    void i18n.changeLanguage(lang);
  }, [lang]);
  useEffect(() => () => void i18n.changeLanguage(appearance.locale), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    document.title = `${t('form.pageTitle')} · Otofarma Holding`;
  }, [t, lang]);

  const info = useQuery({
    queryKey: ['public-form', token ?? null, slug ?? null],
    queryFn: () => get<FormInfo>(`/api/public/form${token ? `?invite=${encodeURIComponent(token)}` : slug ? `?link=${encodeURIComponent(slug)}` : ''}`),
    retry: false,
    meta: { silent: true },
  });
  const invite = info.data?.invite ?? null;
  const [inviteState, setInviteState] = useState<'open' | 'completed' | 'expired' | null>(null);
  const prefilled = useRef(false);
  // A personal link opens with the person's details already in place, in the language they were invited in.
  useEffect(() => {
    if (!invite || prefilled.current) return;
    prefilled.current = true;
    setInviteState(invite.state);
    if (!params.get('lang')) setLang(invite.locale === 'en' ? 'en' : 'it');
    setV((p) => ({ ...p, firstName: invite.firstName, lastName: invite.lastName, email: invite.email, phone: invite.phone ?? p.phone, name: invite.company ?? p.name }));
  }, [invite, params]);

  const set = <K extends keyof Values>(k: K, value: Values[K]) => {
    setV((p) => ({ ...p, [k]: value }));
    if (errors[k]) setErrors((e) => ({ ...e, [k]: undefined }));
  };
  const err = (k: keyof Values) => (errors[k] ? t(`form.error.${errors[k]}`) : undefined);
  const scrollTop = () => top.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  const focusError = () => requestAnimationFrame(() => document.querySelector<HTMLElement>('[aria-invalid="true"], [data-invalid="true"]')?.focus());

  const go = (to: number) => {
    setDir(to > step ? 1 : -1);
    setStep(to);
    scrollTop();
  };
  const next = () => {
    const e = validate(step, v);
    setErrors(e);
    if (Object.keys(e).length) return focusError();
    go(step + 1);
  };

  const submit = async () => {
    // A format problem on an earlier step takes the visitor back there.
    for (let i = 0; i < STEPS.length; i++) {
      const e = validate(i, v);
      if (Object.keys(e).length) {
        setErrors(e);
        if (i !== step) go(i);
        return focusError();
      }
    }
    if (!info.data) return;
    setSending(true);
    setFailure(null);
    try {
      const res = await post<SentInfo>('/api/public/form', {
        link: info.data.link ?? undefined,
        invite: invite?.token,
        ...toBody(v),
        privacyVersion: info.data.privacy?.version,
        website: v.website,
        elapsedMs: Date.now() - started.current,
        locale: lang,
      });
      setSent(res ?? {});
      scrollTop();
    } catch (x) {
      if (x instanceof ApiError && x.code === 'already_completed') setInviteState('completed');
      else if (x instanceof ApiError && x.status === 410) setInviteState('expired');
      else if (x instanceof ApiError && x.status === 429) setFailure(t('form.failure.tooMany'));
      else if (x instanceof ApiError && x.status === 400) setFailure(t('form.failure.check'));
      else setFailure(t('form.failure.generic'));
    } finally {
      setSending(false);
    }
  };

  const contact = info.data?.contact;
  const ownerKnown = !!(v.ownerFirstName.trim() || v.ownerLastName.trim());
  const copyOwner = () =>
    setV((p) => ({
      ...p,
      firstName: p.ownerFirstName,
      lastName: p.ownerLastName,
      phone: p.phone || p.companyPhone,
      email: p.email || p.companyEmail,
    }));

  return (
    <div className="min-h-dvh bg-bg">
      {/* Brand band with Miko's welcome (brief, section 2) */}
      <div className="relative overflow-hidden bg-[oklch(0.2_0.05_150)] text-white">
        <div aria-hidden className="pointer-events-none absolute -left-24 -top-32 size-[420px] rounded-full bg-[oklch(0.55_0.16_150/0.55)] blur-[90px]" />
        <div aria-hidden className="pointer-events-none absolute -right-20 top-10 size-[360px] rounded-full bg-[oklch(0.55_0.12_230/0.45)] blur-[90px]" />
        <div aria-hidden className="pointer-events-none absolute inset-0 opacity-[0.07] [background-image:linear-gradient(#fff_1px,transparent_1px),linear-gradient(90deg,#fff_1px,transparent_1px)] [background-size:44px_44px]" />
        <header className="relative mx-auto flex max-w-3xl items-center justify-between px-5 pt-5">
          <BrandLogo tone="white" className="h-8 sm:h-9" />
          <div className="flex rounded-full bg-white/10 p-0.5 text-xs font-semibold backdrop-blur" role="radiogroup" aria-label={t('appearance.language')}>
            {(['it', 'en'] as const).map((l) => (
              <button key={l} type="button" role="radio" aria-checked={lang === l} onClick={() => setLang(l)} className={cn('rounded-full px-3 py-1.5 transition-colors', lang === l ? 'bg-white text-[oklch(0.25_0.06_150)]' : 'text-white/80 hover:text-white')}>
                {l.toUpperCase()}
              </button>
            ))}
          </div>
        </header>
        <div className="relative mx-auto max-w-3xl px-5 pb-24 pt-10 sm:pt-14">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-white/70">{invite ? t('form.invite.eyebrow') : t('form.eyebrow')}</p>
          <h1 className="mt-3 max-w-2xl text-[30px] font-semibold leading-[1.08] tracking-[-0.02em] sm:text-[42px]">{t('form.title')}</h1>
          <p className="mt-2 max-w-2xl text-lg font-medium text-[oklch(0.85_0.09_150)] sm:text-xl">{t('form.tagline')}</p>
          {invite && <p className="mt-5 max-w-2xl text-[15px] font-semibold text-white">{t('form.invite.greeting', { name: `${invite.firstName} ${invite.lastName}`.trim() })}</p>}
          <div className="mt-4 grid max-w-2xl gap-3 text-[15px] leading-relaxed text-white/80">
            <p>{t('form.intro.p1')}</p>
            <p>{t('form.intro.p2')}</p>
          </div>
          {contact && (
            <div className="mt-6 inline-flex items-center gap-3 rounded-full bg-white/10 py-1.5 pl-1.5 pr-4 backdrop-blur">
              <Avatar name={contact.name} src={contact.avatarUrl} size={34} className="ring-2 ring-white/40" />
              <span className="text-sm">
                <span className="text-white/70">{t('form.yourContact')}</span> <span className="font-semibold">{contact.name}</span>
              </span>
            </div>
          )}
        </div>
      </div>

      <main ref={top} className="relative mx-auto -mt-16 max-w-3xl scroll-mt-4 px-4 pb-16 sm:px-5">
        <div className="card overflow-hidden shadow-[0_30px_80px_-30px_rgba(0,40,20,0.35)]">
          {info.isLoading ? (
            <div className="grid gap-4 p-6">
              <Skeleton className="h-6 w-48" />
              <Skeleton className="h-32" />
              <Skeleton className="h-32" />
            </div>
          ) : info.isError ? (
            <div className="grid justify-items-center gap-3 px-6 py-16 text-center">
              <Lock className="size-8 text-subtle" />
              <p className="text-lg font-semibold">{t('form.unavailableTitle')}</p>
              <p className="max-w-sm text-sm text-muted">{t('form.unavailableBody')}</p>
            </div>
          ) : inviteState === 'completed' && !sent ? (
            <InviteClosed kind="completed" name={invite?.firstName ?? ''} contact={contact ?? null} />
          ) : inviteState === 'expired' ? (
            <InviteClosed kind="expired" name={invite?.firstName ?? ''} contact={contact ?? null} />
          ) : sent ? (
            <Success
              sent={sent}
              contact={contact ?? null}
              onAgain={
                invite
                  ? undefined
                  : () => {
                      setV(empty);
                      setStep(0);
                      setSent(null);
                      started.current = Date.now();
                    }
              }
            />
          ) : (
            <>
              {step === 0 && (
                <div className="grid gap-2 border-b border-line bg-accent-soft/40 px-5 py-4 text-sm leading-relaxed text-fg sm:px-8">
                  <p>{t('form.intro.p3')}</p>
                  <p className="text-muted">{t('form.intro.p4')}</p>
                </div>
              )}
              <Stepper step={step} onJump={(i) => i < step && go(i)} />
              <div className="relative">
                <AnimatePresence mode="wait" initial={false} custom={dir}>
                  <motion.section
                    key={step}
                    custom={dir}
                    initial={{ opacity: 0, x: dir * 28 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: dir * -28 }}
                    transition={{ duration: 0.22, ease: [0.2, 0.7, 0.2, 1] }}
                    className="grid gap-6 px-5 pb-6 pt-6 sm:px-8"
                    aria-labelledby="form-step-title"
                  >
                    <div>
                      <h2 id="form-step-title" className="text-xl font-semibold tracking-[-0.01em]">
                        {t(`form.step.${STEPS[step]}.title`)}
                      </h2>
                      <p className="mt-1 text-sm text-muted">{t(`form.step.${STEPS[step]}.body`)}</p>
                    </div>

                    {step === 0 && (
                      <>
                        <Field label={t('form.f.name')}>
                          {(id, d) => <Input id={id} aria-describedby={d} value={v.name} onChange={(e) => set('name', e.target.value)} placeholder={t('form.ph.name')} autoComplete="organization" />}
                        </Field>
                        <Field label={t('form.f.businessType')}>
                          {(id, d) => (
                            <Select id={id} aria-describedby={d} value={v.businessType} onChange={(e) => set('businessType', e.target.value)}>
                              <option value="">{t('form.ph.businessType')}</option>
                              <optgroup label={t('form.group.healthcare')}>
                                {HEALTH_TYPES.map((b) => (
                                  <option key={b} value={b}>
                                    {t(`businessType.${b}`)}
                                  </option>
                                ))}
                              </optgroup>
                              <optgroup label={t('form.group.other')}>
                                {OTHER_TYPES.map((b) => (
                                  <option key={b} value={b}>
                                    {t(`businessType.${b}`)}
                                  </option>
                                ))}
                              </optgroup>
                            </Select>
                          )}
                        </Field>
                        <Reveal show={BUSINESS_TYPES_WITH_DETAIL.includes(v.businessType)}>
                          <Field label={t('form.f.businessTypeOther')}>
                            {(id, d) => <Input id={id} aria-describedby={d} value={v.businessTypeOther} onChange={(e) => set('businessTypeOther', e.target.value.slice(0, 120))} placeholder={t('form.ph.businessTypeOther')} autoFocus />}
                          </Field>
                        </Reveal>
                        <div className="grid gap-5 sm:grid-cols-2">
                          <Field label={t('form.f.ownerFirstName')}>
                            {(id, d) => <Input id={id} aria-describedby={d} value={v.ownerFirstName} onChange={(e) => set('ownerFirstName', e.target.value)} autoComplete="given-name" />}
                          </Field>
                          <Field label={t('form.f.ownerLastName')}>
                            {(id, d) => <Input id={id} aria-describedby={d} value={v.ownerLastName} onChange={(e) => set('ownerLastName', e.target.value)} autoComplete="family-name" />}
                          </Field>
                        </div>
                        <div className="grid gap-5 sm:grid-cols-2">
                          <Field label={t('form.f.vat')} error={err('vatNumber')}>
                            {(id, d) => <Input id={id} aria-describedby={d} aria-invalid={!!errors.vatNumber} inputMode="numeric" value={v.vatNumber} onChange={(e) => set('vatNumber', e.target.value)} placeholder="01234567890" maxLength={16} />}
                          </Field>
                          <Field label={t('form.f.taxCode')} hint={t('form.hint.taxCode')} error={err('taxCode')}>
                            {(id, d) => <Input id={id} aria-describedby={d} aria-invalid={!!errors.taxCode} value={v.taxCode} onChange={(e) => set('taxCode', e.target.value.toUpperCase())} placeholder="RSSMRA80A01F839X" maxLength={16} autoCapitalize="characters" />}
                          </Field>
                        </div>
                      </>
                    )}

                    {step === 1 && (
                      <>
                        <Field label={t('form.f.address')}>
                          {(id, d) => <Input id={id} aria-describedby={d} value={v.address} onChange={(e) => set('address', e.target.value)} placeholder={t('form.ph.address')} autoComplete="street-address" />}
                        </Field>
                        <div className="grid gap-5 sm:grid-cols-[1fr_140px]">
                          <Field label={t('form.f.town')}>
                            {(id, d) => <Input id={id} aria-describedby={d} value={v.town} onChange={(e) => set('town', e.target.value)} placeholder={t('form.ph.town')} autoComplete="address-level2" />}
                          </Field>
                          <Field label={t('form.f.postcode')} error={err('postcode')}>
                            {(id, d) => <Input id={id} aria-describedby={d} aria-invalid={!!errors.postcode} inputMode="numeric" value={v.postcode} onChange={(e) => set('postcode', e.target.value.replace(/\D/g, '').slice(0, 5))} placeholder="80100" autoComplete="postal-code" />}
                          </Field>
                        </div>
                        <Field label={t('form.f.province')}>
                          {(id, d) => (
                            <Select id={id} aria-describedby={d} value={v.province} onChange={(e) => set('province', e.target.value)}>
                              <option value="">{t('form.ph.province')}</option>
                              {PROVINCES_BY_REGION.map((g) => (
                                <optgroup key={g.region} label={g.region}>
                                  {g.provinces.map((p) => (
                                    <option key={p.code} value={p.code}>
                                      {p.name} ({p.code})
                                    </option>
                                  ))}
                                </optgroup>
                              ))}
                            </Select>
                          )}
                        </Field>
                        <div className="grid gap-5 sm:grid-cols-2">
                          <Field label={t('form.f.companyEmail')} error={err('companyEmail')}>
                            {(id, d) => <Input id={id} aria-describedby={d} aria-invalid={!!errors.companyEmail} type="email" inputMode="email" value={v.companyEmail} onChange={(e) => set('companyEmail', e.target.value)} placeholder={t('form.ph.email')} autoComplete="email" />}
                          </Field>
                          <Field label={t('form.f.companyPhone')} error={err('companyPhone')}>
                            {(id, d) => <Input id={id} aria-describedby={d} aria-invalid={!!errors.companyPhone} type="tel" inputMode="tel" value={v.companyPhone} onChange={(e) => set('companyPhone', e.target.value)} placeholder="081 123 4567" autoComplete="tel" />}
                          </Field>
                        </div>
                      </>
                    )}

                    {step === 2 && (
                      <>
                        <Group label={t('form.f.space')}>
                          <div className="grid gap-2.5">
                            {INTAKE_SPACE.map((id) => {
                              const Icon = SPACE_ICONS[id]!;
                              const on = v.space === id;
                              return (
                                <Tile key={id} selected={on} onClick={() => set('space', on ? '' : id)} className="min-h-[60px] flex-row justify-start gap-3 text-left">
                                  <span className={cn('grid size-9 shrink-0 place-items-center rounded-xl', on ? 'bg-accent text-accent-fg' : 'bg-surface-2 text-muted')}>
                                    <Icon className="size-[18px]" />
                                  </span>
                                  <span className="pr-6 text-sm font-semibold">{t(`form.space.${id}`)}</span>
                                </Tile>
                              );
                            })}
                          </div>
                        </Group>
                        <Reveal show={v.space === 'dedicated'}>
                          <div className="grid gap-5 rounded-2xl border border-line bg-surface-2/40 p-4 sm:p-5">
                            <Chips label={t('form.f.spaceType')} options={INTAKE_SPACE_TYPES} value={v.spaceType} onChange={(x) => set('spaceType', x)} prefix="form.spaceType" />
                            <Reveal show={v.spaceType === 'other'}>
                              <Field label={t('form.f.spaceTypeOther')}>
                                {(id, d) => <Textarea id={id} aria-describedby={d} rows={2} value={v.spaceTypeOther} onChange={(e) => set('spaceTypeOther', e.target.value.slice(0, 200))} placeholder={t('form.ph.spaceTypeOther')} />}
                              </Field>
                            </Reveal>
                            <Field label={t('form.f.spaceArea')} hint={t('form.hint.spaceArea')} error={err('spaceArea')}>
                              {(id, d) => <AreaInput id={id} describedBy={d} invalid={!!errors.spaceArea} value={v.spaceArea} onChange={(x) => set('spaceArea', x)} />}
                            </Field>
                          </div>
                        </Reveal>
                        <Reveal show={v.space === 'entire'}>
                          <div className="rounded-2xl border border-line bg-surface-2/40 p-4 sm:p-5">
                            <Field label={t('form.f.premisesArea')} hint={t('form.hint.premisesArea')} error={err('premisesArea')}>
                              {(id, d) => <AreaInput id={id} describedBy={d} invalid={!!errors.premisesArea} value={v.premisesArea} onChange={(x) => set('premisesArea', x)} />}
                            </Field>
                          </div>
                        </Reveal>
                      </>
                    )}

                    {step === 3 && (
                      <>
                        {ownerKnown && (
                          <button
                            type="button"
                            onClick={copyOwner}
                            className="flex w-fit items-center gap-2 rounded-full border border-line bg-surface px-3.5 py-2 text-sm font-medium transition-colors hover:border-accent hover:text-accent-text"
                          >
                            <UserCheck className="size-4" />
                            {t('form.sameAsOwner')}
                          </button>
                        )}
                        <div className="grid gap-5 sm:grid-cols-2">
                          <Field label={t('form.f.firstName')}>
                            {(id, d) => <Input id={id} aria-describedby={d} value={v.firstName} onChange={(e) => set('firstName', e.target.value)} autoComplete="given-name" />}
                          </Field>
                          <Field label={t('form.f.lastName')}>
                            {(id, d) => <Input id={id} aria-describedby={d} value={v.lastName} onChange={(e) => set('lastName', e.target.value)} autoComplete="family-name" />}
                          </Field>
                        </div>
                        <div className="grid gap-5 sm:grid-cols-2">
                          <Field label={t('form.f.phone')} error={err('phone')}>
                            {(id, d) => <Input id={id} aria-describedby={d} aria-invalid={!!errors.phone} type="tel" inputMode="tel" value={v.phone} onChange={(e) => set('phone', e.target.value)} placeholder="+39 333 123 4567" autoComplete="tel" />}
                          </Field>
                          <Field label={t('form.f.email')} error={err('email')}>
                            {(id, d) => <Input id={id} aria-describedby={d} aria-invalid={!!errors.email} type="email" inputMode="email" value={v.email} onChange={(e) => set('email', e.target.value)} placeholder={t('form.ph.email')} autoComplete="email" />}
                          </Field>
                        </div>
                      </>
                    )}

                    {step === 4 && (
                      <>
                        <Group label={t('form.f.interests')} hint={t('form.hint.interests')}>
                          <div className="grid gap-2.5 sm:grid-cols-2">
                            {INTAKE_INTERESTS.map((id) => {
                              const Icon = INTEREST_ICONS[id]!;
                              const on = v.interests.includes(id);
                              return (
                                <Tile key={id} selected={on} multi onClick={() => set('interests', on ? v.interests.filter((x) => x !== id) : [...v.interests, id])} className="flex-row items-start text-left">
                                  <span className={cn('grid size-10 shrink-0 place-items-center rounded-xl', on ? 'bg-accent text-accent-fg' : 'bg-surface-2 text-muted')}>
                                    <Icon className="size-5" />
                                  </span>
                                  <span className="grid gap-0.5">
                                    <span className="text-sm font-semibold">{t(`form.interest.${id}.title`)}</span>
                                    <span className="text-xs leading-snug text-muted">{t(`form.interest.${id}.body`)}</span>
                                  </span>
                                </Tile>
                              );
                            })}
                          </div>
                        </Group>
                        <Chips label={t('form.f.timing')} options={INTAKE_TIMING} value={v.timing} onChange={(x) => set('timing', x)} prefix="form.timing" />
                        <div className="grid gap-5 sm:grid-cols-2">
                          <Chips label={t('form.f.yearsOpen')} options={INTAKE_YEARS} value={v.yearsOpen} onChange={(x) => set('yearsOpen', x)} prefix="form.years" />
                          <Chips label={t('form.f.staff')} options={INTAKE_STAFF} value={v.staff} onChange={(x) => set('staff', x)} prefix="form.staff" />
                          <Chips label={t('form.f.shops')} options={INTAKE_SHOPS} value={v.shops} onChange={(x) => set('shops', x)} prefix="form.shops" />
                          <Chips label={t('form.f.premises')} options={INTAKE_PREMISES} value={v.premises} onChange={(x) => set('premises', x)} prefix="form.premises" />
                        </div>
                        <Chips label={t('form.f.bestTime')} options={INTAKE_BEST_TIME} value={v.bestTime} onChange={(x) => set('bestTime', x)} prefix="form.bestTime" />
                        <Field label={t('form.f.message')} hint={t('form.hint.message')}>
                          {(id, d) => <Textarea id={id} aria-describedby={d} rows={4} value={v.message} onChange={(e) => set('message', e.target.value.slice(0, 2000))} placeholder={t('form.ph.message')} />}
                        </Field>

                        <Summary v={v} />

                        {info.data?.privacy && (
                          <p className="flex items-start gap-2.5 rounded-2xl border border-line bg-surface-2/50 p-4 text-sm leading-relaxed">
                            <ShieldCheck className="mt-0.5 size-4 shrink-0 text-accent-text" />
                            <span>
                              {t('form.privacyBefore')}{' '}
                              <button type="button" className="font-semibold text-accent-text underline underline-offset-2" onClick={() => setPrivacyOpen(true)}>
                                {t('form.readPrivacy')}
                              </button>
                              .
                            </span>
                          </p>
                        )}
                        {/* Left empty by people; robots tend to fill it in. */}
                        <input type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" value={v.website} onChange={(e) => set('website', e.target.value)} className="absolute -left-[9999px] h-px w-px opacity-0" />
                        {failure && (
                          <p role="alert" className="rounded-xl bg-danger-soft px-4 py-3 text-sm font-medium text-danger">
                            {failure}
                          </p>
                        )}
                      </>
                    )}
                  </motion.section>
                </AnimatePresence>
              </div>

              <div className="sticky bottom-0 flex items-center justify-between gap-3 border-t border-line bg-surface/95 px-5 py-4 backdrop-blur sm:px-8">
                {step > 0 ? (
                  <Button variant="ghost" onClick={() => go(step - 1)} disabled={sending} aria-label={t('form.back')} className="shrink-0">
                    <ArrowLeft />
                    <span className="hidden sm:inline">{t('form.back')}</span>
                  </Button>
                ) : (
                  <span className="flex items-center gap-1.5 text-xs text-subtle">
                    <ShieldCheck className="size-4 shrink-0" />
                    {t('form.minutes')}
                  </span>
                )}
                {step < STEPS.length - 1 ? (
                  <Button variant="primary" size="lg" onClick={next}>
                    {t('form.next')}
                    <ArrowRight />
                  </Button>
                ) : (
                  <Button variant="primary" size="lg" onClick={submit} loading={sending} className="h-auto min-h-11 min-w-0 flex-1 whitespace-normal py-2.5 leading-tight sm:flex-none">
                    <Send />
                    {t('form.send')}
                  </Button>
                )}
              </div>
            </>
          )}
        </div>

        <footer className="mt-8 grid gap-1 text-center text-xs text-subtle">
          <p>Otofarma S.p.A. · Viale Antonio Gramsci 17/B, 80122 Napoli · P.IVA 08431301210</p>
          {info.data?.privacy && (
            <button type="button" className="justify-self-center underline underline-offset-2 hover:text-fg" onClick={() => setPrivacyOpen(true)}>
              {t('form.privacyTitle')}
            </button>
          )}
        </footer>
      </main>

      <Dialog open={privacyOpen} onOpenChange={setPrivacyOpen} title={t('form.privacyTitle')} size="lg" footer={<Button variant="primary" onClick={() => setPrivacyOpen(false)}>{t('common.close')}</Button>}>
        {info.data?.privacy && <PrivacyText body={info.data.privacy.body} />}
      </Dialog>
    </div>
  );
}

/** Steps as a progress bar; a step already done can be clicked to go back to it. */
function Stepper({ step, onJump }: { step: number; onJump: (i: number) => void }) {
  const { t } = useTranslation();
  return (
    <div className="border-b border-line px-5 pb-4 pt-5 sm:px-8">
      <div className="flex items-center justify-between text-xs font-medium text-muted">
        <span>{t('form.stepOf', { n: step + 1, total: STEPS.length })}</span>
        <span className="font-semibold text-fg">{t(`form.step.${STEPS[step]}.short`)}</span>
      </div>
      <ol className="mt-3 grid grid-cols-5 gap-1.5">
        {STEPS.map((s, i) => (
          <li key={s}>
            <button
              type="button"
              tabIndex={i < step ? 0 : -1}
              aria-label={t(`form.step.${s}.short`)}
              onClick={() => onJump(i)}
              className={cn('block h-1.5 w-full overflow-hidden rounded-full bg-surface-3', i < step ? 'cursor-pointer' : 'cursor-default')}
            >
              <motion.span className="block h-full rounded-full bg-accent" initial={false} animate={{ width: i <= step ? '100%' : '0%' }} transition={{ duration: 0.35 }} />
            </button>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** Extra questions that appear only after the answer that needs them (brief, section 3: conditional fields). */
function Reveal({ show, children }: { show: boolean; children: ReactNode }) {
  return (
    <AnimatePresence initial={false}>
      {show && (
        <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} transition={{ duration: 0.22 }} className="-m-1 overflow-hidden p-1">
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/** Square meters: digits only, with the unit shown inside the field. */
function AreaInput({ id, describedBy, invalid, value, onChange }: { id: string; describedBy?: string; invalid: boolean; value: string; onChange: (v: string) => void }) {
  return (
    <div className="relative max-w-[220px]">
      <Input id={id} aria-describedby={describedBy} aria-invalid={invalid} inputMode="numeric" value={value} onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="20" className="pr-12" />
      <span className="pointer-events-none absolute inset-y-0 right-3.5 grid place-items-center text-sm text-muted">m²</span>
    </div>
  );
}

function Summary({ v }: { v: Values }) {
  const { t } = useTranslation();
  const rows = useMemo(() => {
    const join = (...p: string[]) => p.map((x) => x.trim()).filter(Boolean).join(' · ');
    const space = v.space
      ? join(t(`form.space.${v.space}`), v.space === 'dedicated' && v.spaceType ? t(`form.spaceType.${v.spaceType}`) : '', v.space === 'dedicated' && v.spaceArea ? `${v.spaceArea} m²` : '', v.space === 'entire' && v.premisesArea ? `${v.premisesArea} m²` : '')
      : '';
    return (
      [
        [t('form.summary.company'), join(v.name, v.businessType ? t(`businessType.${v.businessType}`) : '', `${v.ownerFirstName} ${v.ownerLastName}`)],
        [t('form.summary.where'), join(v.address, `${v.town}${v.province ? ` (${v.province})` : ''}`)],
        [t('form.summary.space'), space],
        [t('form.summary.contact'), join(`${v.firstName} ${v.lastName}`, v.phone, v.email)],
      ] as [string, string][]
    ).filter(([, val]) => val);
  }, [v, t]);
  return (
    <div className="rounded-2xl border border-line">
      <p className="border-b border-line px-4 py-2.5 text-xs font-semibold uppercase tracking-wide text-subtle">{t('form.summary.title')}</p>
      {rows.length ? (
        <dl className="grid gap-2 px-4 py-3 text-sm">
          {rows.map(([k, val]) => (
            <div key={k} className="grid gap-0.5 sm:grid-cols-[120px_1fr] sm:gap-3">
              <dt className="text-muted">{k}</dt>
              <dd className="break-words font-medium">{val}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="px-4 py-3 text-sm text-muted">{t('form.summary.empty')}</p>
      )}
    </div>
  );
}

/** The confirmation page (brief, section 9), with the registration reference and the time it was received. */
function Success({ sent, contact, onAgain }: { sent: SentInfo; contact: FormInfo['contact']; onAgain?: () => void }) {
  const { t } = useTranslation();
  const emailed = sent.confirmationEmail?.status === 'sent' && sent.confirmationEmail.to;
  return (
    <div className="grid justify-items-center gap-6 px-6 py-12 text-center sm:px-12">
      <motion.div initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: 'spring', stiffness: 260, damping: 18 }} className="grid size-20 place-items-center rounded-full bg-success-soft text-success">
        <CheckCircle2 className="size-10" />
      </motion.div>
      <div className="grid max-w-xl gap-3">
        <h2 className="text-2xl font-semibold tracking-[-0.01em] sm:text-[28px] sm:leading-tight">{t('form.done.title')}</h2>
        <p className="text-[15px] leading-relaxed text-muted">{t('form.done.p1')}</p>
        <p className="text-[15px] leading-relaxed text-muted">{t('form.done.p2')}</p>
      </div>
      {sent.reference && (
        <div className="grid w-full max-w-md gap-1 rounded-2xl border border-accent/30 bg-accent-soft/50 px-5 py-4">
          <span className="flex items-center justify-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-accent-text">
            <Hash className="size-3.5" />
            {t('form.done.reference')}
          </span>
          <span className="font-mono text-2xl font-bold tracking-wide">{sent.reference}</span>
          {sent.submittedAt && <span className="text-xs text-muted">{t('form.done.sentAt', { when: dateTime(sent.submittedAt) })}</span>}
        </div>
      )}
      {emailed && (
        <p className="flex items-center gap-2 text-sm font-medium text-success">
          <MailCheck className="size-4 shrink-0" />
          {t('form.done.emailSent', { email: sent.confirmationEmail!.to })}
        </p>
      )}
      <div className="grid max-w-xl gap-3 text-left">
        {(['p3', 'p4', 'p5'] as const).map((k) => (
          <p key={k} className="flex items-start gap-3 text-[15px] leading-relaxed">
            <Check className="mt-1 size-4 shrink-0 text-accent-text" />
            <span>{t(`form.done.${k}`)}</span>
          </p>
        ))}
      </div>
      <div className="grid gap-0.5">
        <p className="text-base font-bold tracking-wide">{t('form.done.signature')}</p>
        <p className="text-sm italic text-muted">{t('form.done.motto')}</p>
      </div>
      {contact && (
        <div className="flex items-center gap-3 rounded-full bg-surface-2 py-1.5 pl-1.5 pr-4 text-sm">
          <Avatar name={contact.name} src={contact.avatarUrl} size={32} />
          <span>
            {t('form.done.contact')} <span className="font-semibold">{contact.name}</span>
          </span>
        </div>
      )}
      {onAgain && (
        <Button variant="ghost" onClick={onAgain}>
          {t('form.done.again')}
        </Button>
      )}
    </div>
  );
}

function Group({ label, required, error, hint, children }: { label: string; required?: boolean; error?: string; hint?: string; children: ReactNode }) {
  return (
    <fieldset className="grid gap-2" data-invalid={!!error}>
      <legend className="mb-2 text-[13px] font-medium">
        {label}
        {required && <span className="ml-0.5 text-danger" aria-hidden>*</span>}
      </legend>
      {children}
      {hint && !error && <p className="text-xs text-subtle">{hint}</p>}
      {error && <p className="text-xs font-medium text-danger">{error}</p>}
    </fieldset>
  );
}

function Tile({ selected, onClick, children, invalid, multi, className }: { selected: boolean; onClick: () => void; children: ReactNode; invalid?: boolean; multi?: boolean; className?: string }) {
  return (
    <button
      type="button"
      role={multi ? 'checkbox' : 'radio'}
      aria-checked={selected}
      onClick={onClick}
      className={cn(
        'relative flex min-h-[88px] flex-col items-center justify-center gap-2 rounded-2xl border p-3.5 text-center transition-[border-color,background-color,box-shadow,transform] duration-150 active:scale-[0.98]',
        selected ? 'border-accent bg-accent-soft text-accent-text shadow-[0_0_0_3px_var(--accent-soft)]' : invalid ? 'border-danger/60' : 'border-line hover:border-line-strong hover:bg-surface-2/60',
        className,
      )}
    >
      {children}
      {selected && (
        <span className="absolute right-2 top-2 grid size-5 place-items-center rounded-full bg-accent text-accent-fg">
          <Check className="size-3" />
        </span>
      )}
    </button>
  );
}

function Chips({ label, options, value, onChange, prefix, required, error }: { label: string; options: readonly string[]; value: string; onChange: (v: string) => void; prefix: string; required?: boolean; error?: string }) {
  const { t } = useTranslation();
  return (
    <Group label={label} required={required} error={error}>
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={label}>
        {options.map((o) => (
          <button
            key={o}
            type="button"
            role="radio"
            aria-checked={value === o}
            onClick={() => onChange(value === o && !required ? '' : o)}
            className={cn(
              'min-h-10 rounded-full border px-4 text-[13px] font-medium transition-colors',
              value === o ? 'border-accent bg-accent text-accent-fg' : error ? 'border-danger/60' : 'border-line bg-surface hover:border-line-strong',
            )}
          >
            {t(`${prefix}.${o}`)}
          </button>
        ))}
      </div>
    </Group>
  );
}

/** A personal link that was already used, or has expired. */
function InviteClosed({ kind, name, contact }: { kind: 'completed' | 'expired'; name: string; contact: FormInfo['contact'] }) {
  const { t } = useTranslation();
  return (
    <div className="grid justify-items-center gap-5 px-6 py-14 text-center sm:px-10">
      <div className={cn('grid size-20 place-items-center rounded-full', kind === 'completed' ? 'bg-success-soft text-success' : 'bg-warning-soft text-[color-mix(in_oklch,var(--warning)_75%,var(--fg))]')}>
        {kind === 'completed' ? <CheckCircle2 className="size-10" /> : <Lock className="size-9" />}
      </div>
      <div className="grid gap-2">
        <h2 className="text-2xl font-semibold tracking-[-0.01em]">{kind === 'completed' ? t('form.invite.completedTitle', { name }) : t('form.invite.expiredTitle')}</h2>
        <p className="mx-auto max-w-md text-[15px] text-muted">{kind === 'completed' ? t('form.invite.completedBody') : t('form.invite.expiredBody')}</p>
      </div>
      {contact && (
        <div className="flex items-center gap-3 rounded-full bg-surface-2 py-1.5 pl-1.5 pr-4 text-sm">
          <Avatar name={contact.name} src={contact.avatarUrl} size={32} />
          <span>
            {t('form.done.contact')} <span className="font-semibold">{contact.name}</span>
          </span>
        </div>
      )}
    </div>
  );
}

/** The privacy notice as written by HQ: "# " lines are headings, blank lines separate paragraphs. */
function PrivacyText({ body }: { body: string }) {
  return (
    <div className="grid gap-3 text-sm leading-relaxed">
      {body.split(/\n\s*\n/).map((block, i) => {
        const [first, ...rest] = block.trim().split('\n');
        if (first?.startsWith('# ')) {
          return (
            <div key={i}>
              <h3 className="font-semibold">{first.slice(2)}</h3>
              {rest.length > 0 && <p className="mt-1 text-muted">{rest.join(' ')}</p>}
            </div>
          );
        }
        return (
          <p key={i} className="text-muted">
            {block.trim()}
          </p>
        );
      })}
    </div>
  );
}
