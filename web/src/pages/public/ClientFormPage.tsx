import {
  INTAKE_BEST_TIME,
  INTAKE_INTERESTS,
  INTAKE_PREMISES,
  INTAKE_ROLES,
  INTAKE_SHOPS,
  INTAKE_STAFF,
  INTAKE_TIMING,
  INTAKE_YEARS,
  PROVINCES_BY_REGION,
  PROVINCE_REGION,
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
  Ear,
  Glasses,
  Handshake,
  Info,
  Lock,
  Pill,
  Send,
  ShieldCheck,
  Store,
  type LucideIcon,
} from 'lucide-react';
import { AnimatePresence, m as motion } from 'motion/react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams, useSearchParams } from 'react-router-dom';
import { BrandLogo } from '@/components/layout/brand';
import { Button } from '@/components/ui/button';
import { Field, Input, Select, Textarea } from '@/components/ui/input';
import { Avatar, Checkbox, Skeleton } from '@/components/ui/misc';
import { Dialog } from '@/components/ui/overlay';
import { ApiError, get, post } from '@/lib/api';
import i18n from '@/lib/i18n';
import { useTheme } from '@/lib/theme';
import { cn } from '@/lib/utils';

interface FormInfo {
  link: string | null;
  contact: { name: string; avatarUrl: string | null } | null;
  privacy: { body: string; version: number };
  /** Present on a personal link sent by head office: the person's details are filled in already. */
  invite?: { token: string; state: 'open' | 'completed' | 'expired'; firstName: string; lastName: string; email: string; phone: string | null; company: string | null; locale: 'it' | 'en' };
}

const BUSINESS: { id: string; icon: LucideIcon }[] = [
  { id: 'hearing_care', icon: Ear },
  { id: 'optical', icon: Glasses },
  { id: 'pharmacy_point', icon: Pill },
  { id: 'other_retail', icon: Store },
];
const INTEREST_ICONS: Record<string, LucideIcon> = { sell: BadgeEuro, franchise: Handshake, hosted: Building2, info: Info };

const empty = {
  name: '',
  businessType: '',
  vatNumber: '',
  yearsOpen: '',
  staff: '',
  shops: '',
  floorArea: '',
  premises: '',
  address: '',
  postcode: '',
  town: '',
  province: '',
  firstName: '',
  lastName: '',
  role: '',
  phone: '',
  email: '',
  bestTime: '',
  interests: [] as string[],
  timing: '',
  message: '',
  consent: false,
  website: '',
};
type Values = typeof empty;
type Errors = Partial<Record<keyof Values, string>>;

const STEPS = ['shop', 'location', 'contact', 'interest'] as const;

/** Which fields each step checks before moving on. */
function validate(step: number, v: Values): Errors {
  const e: Errors = {};
  if (step === 0) {
    if (v.name.trim().length < 2) e.name = 'required';
    if (!v.businessType) e.businessType = 'choose';
    if (v.vatNumber.trim() && !isValidPartitaIva(v.vatNumber)) e.vatNumber = 'vat';
    if (v.floorArea && !(Number(v.floorArea) >= 5 && Number(v.floorArea) <= 20000)) e.floorArea = 'area';
  }
  if (step === 1) {
    if (v.address.trim().length < 3) e.address = 'required';
    if (v.town.trim().length < 2) e.town = 'required';
    if (!(v.province in PROVINCE_REGION)) e.province = 'choose';
    if (v.postcode.trim() && !/^\d{5}$/.test(v.postcode.trim())) e.postcode = 'postcode';
  }
  if (step === 2) {
    if (!v.firstName.trim()) e.firstName = 'required';
    if (!v.lastName.trim()) e.lastName = 'required';
    if (!v.role) e.role = 'choose';
    if ((v.phone.match(/\d/g)?.length ?? 0) < 6) e.phone = 'phone';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.email.trim())) e.email = 'email';
  }
  if (step === 3) {
    if (!v.interests.length) e.interests = 'chooseOne';
    if (!v.timing) e.timing = 'choose';
    if (!v.consent) e.consent = 'consent';
  }
  return e;
}

/**
 * The public client form ("modulo clienti"): shop owners describe their business and are registered
 * as a new prospect in the CRM. No sign-in; Italian unless the visitor switches to English.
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
  const [done, setDone] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);

  // The page speaks its own language without touching the visitor's saved preference.
  useEffect(() => {
    void i18n.changeLanguage(lang);
  }, [lang]);
  useEffect(() => () => void i18n.changeLanguage(appearance.locale), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    document.title = `${t('form.pageTitle')} · Otofarma`;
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

  const next = () => {
    const e = validate(step, v);
    setErrors(e);
    if (Object.keys(e).length) {
      requestAnimationFrame(() => document.querySelector<HTMLElement>('[aria-invalid="true"], [data-invalid="true"]')?.focus());
      return;
    }
    setDir(1);
    setStep((s) => s + 1);
    scrollTop();
  };
  const back = () => {
    setDir(-1);
    setStep((s) => s - 1);
    scrollTop();
  };

  const submit = async () => {
    const e = validate(3, v);
    setErrors(e);
    if (Object.keys(e).length || !info.data) return;
    setSending(true);
    setFailure(null);
    try {
      await post('/api/public/form', {
        link: info.data.link ?? undefined,
        invite: invite?.token,
        shop: {
          name: v.name.trim(),
          businessType: v.businessType,
          vatNumber: v.vatNumber.trim() || undefined,
          yearsOpen: v.yearsOpen || undefined,
          staff: v.staff || undefined,
          shops: v.shops || undefined,
          floorArea: v.floorArea ? Number(v.floorArea) : undefined,
          premises: v.premises || undefined,
        },
        location: { address: v.address.trim(), postcode: v.postcode.trim(), town: v.town.trim(), province: v.province },
        contact: { firstName: v.firstName.trim(), lastName: v.lastName.trim(), role: v.role, phone: v.phone.trim(), email: v.email.trim(), bestTime: v.bestTime || undefined },
        interest: { options: v.interests, timing: v.timing, message: v.message.trim() || undefined },
        consent: true,
        privacyVersion: info.data.privacy.version,
        website: v.website,
        elapsedMs: Date.now() - started.current,
        locale: lang,
      });
      setDone(true);
      scrollTop();
    } catch (x) {
      if (x instanceof ApiError && x.code === 'already_completed') setInviteState('completed');
      else if (x instanceof ApiError && x.status === 410) setInviteState('expired');
      else if (x instanceof ApiError && x.status === 409) setFailure(t('form.failure.privacy'));
      else if (x instanceof ApiError && x.status === 429) setFailure(t('form.failure.tooMany'));
      else if (x instanceof ApiError && x.status === 400) setFailure(t('form.failure.check'));
      else setFailure(t('form.failure.generic'));
    } finally {
      setSending(false);
    }
  };

  const contact = info.data?.contact;

  return (
    <div className="min-h-dvh bg-bg">
      {/* Brand band */}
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
          <h1 className="mt-3 max-w-xl text-[30px] font-semibold leading-[1.1] tracking-[-0.02em] sm:text-[40px]">{invite ? t('form.invite.title', { name: invite.firstName }) : t('form.title')}</h1>
          <p className="mt-3 max-w-xl text-[15px] leading-relaxed text-white/80">{invite ? t('form.invite.subtitle') : t('form.subtitle')}</p>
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
          ) : inviteState === 'completed' && !done ? (
            <InviteClosed kind="completed" name={invite?.firstName ?? ''} contact={contact ?? null} />
          ) : inviteState === 'expired' ? (
            <InviteClosed kind="expired" name={invite?.firstName ?? ''} contact={contact ?? null} />
          ) : done ? (
            <Success name={v.firstName.trim()} contact={contact ?? null} onAgain={invite ? undefined : () => { setV(empty); setStep(0); setDone(false); started.current = Date.now(); }} />
          ) : (
            <>
              <Stepper step={step} />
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
                      <h2 id="form-step-title" className="text-xl font-semibold tracking-[-0.01em]">{t(`form.step.${STEPS[step]}.title`)}</h2>
                      <p className="mt-1 text-sm text-muted">{t(`form.step.${STEPS[step]}.body`)}</p>
                    </div>

                    {step === 0 && (
                      <>
                        <Field label={t('form.f.name')} required error={err('name')}>
                          {(id, d) => <Input id={id} aria-describedby={d} aria-invalid={!!errors.name} value={v.name} onChange={(e) => set('name', e.target.value)} placeholder={t('form.ph.name')} autoComplete="organization" />}
                        </Field>
                        <Group label={t('form.f.businessType')} required error={err('businessType')}>
                          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                            {BUSINESS.map(({ id, icon: Icon }) => (
                              <Tile key={id} selected={v.businessType === id} onClick={() => set('businessType', id)} invalid={!!errors.businessType}>
                                <Icon className="size-6" />
                                <span className="text-[13px] font-semibold leading-tight">{t(`form.business.${id}`)}</span>
                              </Tile>
                            ))}
                          </div>
                        </Group>
                        <div className="grid gap-5 sm:grid-cols-2">
                          <Field label={t('form.f.vat')} hint={t('form.hint.vat')} error={err('vatNumber')}>
                            {(id, d) => <Input id={id} aria-describedby={d} aria-invalid={!!errors.vatNumber} inputMode="numeric" value={v.vatNumber} onChange={(e) => set('vatNumber', e.target.value)} placeholder="01234567890" maxLength={16} />}
                          </Field>
                          <Field label={t('form.f.floorArea')} error={err('floorArea')}>
                            {(id, d) => <Input id={id} aria-describedby={d} aria-invalid={!!errors.floorArea} inputMode="numeric" value={v.floorArea} onChange={(e) => set('floorArea', e.target.value.replace(/\D/g, ''))} placeholder="60" />}
                          </Field>
                        </div>
                        <Chips label={t('form.f.yearsOpen')} options={INTAKE_YEARS} value={v.yearsOpen} onChange={(x) => set('yearsOpen', x)} prefix="form.years" />
                        <Chips label={t('form.f.staff')} options={INTAKE_STAFF} value={v.staff} onChange={(x) => set('staff', x)} prefix="form.staff" />
                        <div className="grid gap-5 sm:grid-cols-2">
                          <Chips label={t('form.f.shops')} options={INTAKE_SHOPS} value={v.shops} onChange={(x) => set('shops', x)} prefix="form.shops" />
                          <Chips label={t('form.f.premises')} options={INTAKE_PREMISES} value={v.premises} onChange={(x) => set('premises', x)} prefix="form.premises" />
                        </div>
                      </>
                    )}

                    {step === 1 && (
                      <>
                        <Field label={t('form.f.address')} required error={err('address')}>
                          {(id, d) => <Input id={id} aria-describedby={d} aria-invalid={!!errors.address} value={v.address} onChange={(e) => set('address', e.target.value)} placeholder={t('form.ph.address')} autoComplete="street-address" />}
                        </Field>
                        <div className="grid gap-5 sm:grid-cols-[1fr_140px]">
                          <Field label={t('form.f.town')} required error={err('town')}>
                            {(id, d) => <Input id={id} aria-describedby={d} aria-invalid={!!errors.town} value={v.town} onChange={(e) => set('town', e.target.value)} placeholder={t('form.ph.town')} autoComplete="address-level2" />}
                          </Field>
                          <Field label={t('form.f.postcode')} error={err('postcode')}>
                            {(id, d) => <Input id={id} aria-describedby={d} aria-invalid={!!errors.postcode} inputMode="numeric" value={v.postcode} onChange={(e) => set('postcode', e.target.value.replace(/\D/g, '').slice(0, 5))} placeholder="80100" autoComplete="postal-code" />}
                          </Field>
                        </div>
                        <Field label={t('form.f.province')} required error={err('province')}>
                          {(id, d) => (
                            <Select id={id} aria-describedby={d} aria-invalid={!!errors.province} value={v.province} onChange={(e) => set('province', e.target.value)}>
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
                      </>
                    )}

                    {step === 2 && (
                      <>
                        <div className="grid gap-5 sm:grid-cols-2">
                          <Field label={t('form.f.firstName')} required error={err('firstName')}>
                            {(id, d) => <Input id={id} aria-describedby={d} aria-invalid={!!errors.firstName} value={v.firstName} onChange={(e) => set('firstName', e.target.value)} autoComplete="given-name" />}
                          </Field>
                          <Field label={t('form.f.lastName')} required error={err('lastName')}>
                            {(id, d) => <Input id={id} aria-describedby={d} aria-invalid={!!errors.lastName} value={v.lastName} onChange={(e) => set('lastName', e.target.value)} autoComplete="family-name" />}
                          </Field>
                        </div>
                        <Chips label={t('form.f.role')} required options={INTAKE_ROLES} value={v.role} onChange={(x) => set('role', x)} prefix="form.role" error={err('role')} />
                        <div className="grid gap-5 sm:grid-cols-2">
                          <Field label={t('form.f.phone')} required error={err('phone')}>
                            {(id, d) => <Input id={id} aria-describedby={d} aria-invalid={!!errors.phone} type="tel" inputMode="tel" value={v.phone} onChange={(e) => set('phone', e.target.value)} placeholder="+39 333 123 4567" autoComplete="tel" />}
                          </Field>
                          <Field label={t('form.f.email')} required error={err('email')}>
                            {(id, d) => <Input id={id} aria-describedby={d} aria-invalid={!!errors.email} type="email" inputMode="email" value={v.email} onChange={(e) => set('email', e.target.value)} placeholder="nome@esempio.it" autoComplete="email" />}
                          </Field>
                        </div>
                        <Chips label={t('form.f.bestTime')} options={INTAKE_BEST_TIME} value={v.bestTime} onChange={(x) => set('bestTime', x)} prefix="form.bestTime" />
                      </>
                    )}

                    {step === 3 && (
                      <>
                        <Group label={t('form.f.interests')} required error={err('interests')} hint={t('form.hint.interests')}>
                          <div className="grid gap-2.5 sm:grid-cols-2">
                            {INTAKE_INTERESTS.map((id) => {
                              const Icon = INTEREST_ICONS[id]!;
                              const on = v.interests.includes(id);
                              return (
                                <Tile key={id} selected={on} multi invalid={!!errors.interests} onClick={() => set('interests', on ? v.interests.filter((x) => x !== id) : [...v.interests, id])} className="flex-row items-start text-left">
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
                        <Chips label={t('form.f.timing')} required options={INTAKE_TIMING} value={v.timing} onChange={(x) => set('timing', x)} prefix="form.timing" error={err('timing')} />
                        <Field label={t('form.f.message')} hint={t('form.hint.message')}>
                          {(id, d) => <Textarea id={id} aria-describedby={d} rows={4} value={v.message} onChange={(e) => set('message', e.target.value.slice(0, 2000))} placeholder={t('form.ph.message')} />}
                        </Field>

                        <Summary v={v} />

                        <div className={cn('flex items-start gap-3 rounded-2xl border p-4', errors.consent ? 'border-danger bg-danger-soft/40' : 'border-line bg-surface-2/50')}>
                          <Checkbox id="consent" checked={v.consent} onCheckedChange={(c) => set('consent', c)} invalid={!!errors.consent} className="mt-0.5 size-5" />
                          <label htmlFor="consent" className="text-sm leading-relaxed">
                            {t('form.consent')}{' '}
                            <button type="button" className="font-semibold text-accent-text underline underline-offset-2" onClick={() => setPrivacyOpen(true)}>
                              {t('form.readPrivacy')}
                            </button>
                            {errors.consent && <span className="mt-1 block text-xs font-medium text-danger">{t('form.error.consent')}</span>}
                          </label>
                        </div>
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
                  <Button variant="ghost" onClick={back} disabled={sending}>
                    <ArrowLeft />
                    {t('form.back')}
                  </Button>
                ) : (
                  <span className="flex items-center gap-1.5 text-xs text-subtle">
                    <ShieldCheck className="size-4" />
                    {t('form.minutes')}
                  </span>
                )}
                {step < STEPS.length - 1 ? (
                  <Button variant="primary" size="lg" onClick={next}>
                    {t('form.next')}
                    <ArrowRight />
                  </Button>
                ) : (
                  <Button variant="primary" size="lg" onClick={submit} loading={sending}>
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
          {info.data && (
            <button type="button" className="justify-self-center underline underline-offset-2 hover:text-fg" onClick={() => setPrivacyOpen(true)}>
              {t('form.privacyTitle')}
            </button>
          )}
        </footer>
      </main>

      <Dialog open={privacyOpen} onOpenChange={setPrivacyOpen} title={t('form.privacyTitle')} size="lg" footer={<Button variant="primary" onClick={() => setPrivacyOpen(false)}>{t('common.close')}</Button>}>
        {info.data && <PrivacyText body={info.data.privacy.body} />}
      </Dialog>
    </div>
  );
}

function Stepper({ step }: { step: number }) {
  const { t } = useTranslation();
  return (
    <div className="border-b border-line px-5 pb-4 pt-5 sm:px-8">
      <div className="flex items-center justify-between text-xs font-medium text-muted">
        <span>{t('form.stepOf', { n: step + 1, total: STEPS.length })}</span>
        <span className="font-semibold text-fg">{t(`form.step.${STEPS[step]}.short`)}</span>
      </div>
      <ol className="mt-3 grid grid-cols-4 gap-1.5" aria-hidden>
        {STEPS.map((s, i) => (
          <li key={s} className="h-1.5 overflow-hidden rounded-full bg-surface-3">
            <motion.span className="block h-full rounded-full bg-accent" initial={false} animate={{ width: i <= step ? '100%' : '0%' }} transition={{ duration: 0.35 }} />
          </li>
        ))}
      </ol>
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

function Summary({ v }: { v: Values }) {
  const { t } = useTranslation();
  const rows = useMemo(
    () => [
      [t('form.summary.shop'), `${v.name}${v.businessType ? ` · ${t(`form.business.${v.businessType}`)}` : ''}`],
      [t('form.summary.where'), `${v.address}, ${v.town} (${v.province})`],
      [t('form.summary.contact'), `${v.firstName} ${v.lastName} · ${v.phone} · ${v.email}`],
    ],
    [v, t],
  );
  return (
    <div className="rounded-2xl border border-line">
      <p className="border-b border-line px-4 py-2.5 text-xs font-semibold uppercase tracking-wide text-subtle">{t('form.summary.title')}</p>
      <dl className="grid gap-2 px-4 py-3 text-sm">
        {rows.map(([k, val]) => (
          <div key={k} className="grid gap-0.5 sm:grid-cols-[120px_1fr] sm:gap-3">
            <dt className="text-muted">{k}</dt>
            <dd className="break-words font-medium">{val}</dd>
          </div>
        ))}
      </dl>
    </div>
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

function Success({ name, contact, onAgain }: { name: string; contact: FormInfo['contact']; onAgain?: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="grid justify-items-center gap-5 px-6 py-14 text-center sm:px-10">
      <motion.div initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: 'spring', stiffness: 260, damping: 18 }} className="grid size-20 place-items-center rounded-full bg-success-soft text-success">
        <CheckCircle2 className="size-10" />
      </motion.div>
      <div className="grid gap-2">
        <h2 className="text-2xl font-semibold tracking-[-0.01em]">{t('form.done.title', { name })}</h2>
        <p className="mx-auto max-w-md text-[15px] text-muted">{t('form.done.body')}</p>
      </div>
      <ol className="grid w-full max-w-md gap-3 text-left">
        {(['one', 'two', 'three'] as const).map((k, i) => (
          <li key={k} className="flex items-start gap-3 rounded-2xl border border-line p-3.5">
            <span className="grid size-7 shrink-0 place-items-center rounded-full bg-accent-soft text-xs font-bold text-accent-text">{i + 1}</span>
            <span className="text-sm">{t(`form.done.${k}`)}</span>
          </li>
        ))}
      </ol>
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
