import { useQueryClient } from '@tanstack/react-query';
import { ArrowRight, FileSignature, FileText, Lock, PenLine, Plus, Trash2, Upload } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Field, Input, Select } from '@/components/ui/input';
import { EmptyState, Section } from '@/components/ui/misc';
import { Dialog } from '@/components/ui/overlay';
import { ApiError, newIdempotencyKey, post } from '@/lib/api';
import { date, money } from '@/lib/format';
import { useMeta } from '@/lib/session';
import { cn } from '@/lib/utils';
import { OfferStatusBadge } from '../chips';
import type { DealDetail } from '../types';
import { MAX_MB, pickFile, uploadDocument } from '../upload';
import { useDealMutation } from '../useDealMutation';

export function OffersTab({ data }: { data: DealDetail }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [signing, setSigning] = useState(false);
  const p = data.permissions;
  const stage = data.deal.stage;
  const inProgress = data.offers.some((o) => ['draft', 'submitted'].includes(o.status));
  const canPrepare = p.prepareOffer && ['offer', 'final_agreement'].includes(stage) && !inProgress && data.offers.length === 0;
  const latestFA = data.offers.filter((o) => o.kind === 'final_agreement').sort((a, b) => b.versionNo - a.versionNo)[0];
  const canSign = p.sign && stage === 'final_agreement' && latestFA && ['approved', 'issued'].includes(latestFA.status) && data.offers[0]?.id === latestFA.id;
  const latest = data.offers[0];
  const needsNewKind = p.prepareOffer && stage === 'final_agreement' && latest && latest.kind !== 'final_agreement' && !inProgress;

  return (
    <div className="grid gap-5">
      {!data.visibility.terms && (
        <div className="flex items-center gap-3 rounded-[var(--radius)] border border-line bg-surface-2 px-4 py-3 text-sm text-muted">
          <Lock className="size-4" />
          {t('offers.restricted')}
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">{t('offers.intro')}</p>
        <div className="flex gap-2">
          {canSign && (
            <Button variant="primary" onClick={() => setSigning(true)}>
              <FileSignature />
              {t('offers.recordSigning')}
            </Button>
          )}
          {(canPrepare || needsNewKind) && (
            <Button variant={canSign ? 'secondary' : 'primary'} onClick={() => navigate(`/hq/deals/${data.deal.id}/offers/new`)}>
              <Plus />
              {stage === 'final_agreement' ? t('offers.prepareAgreement') : t('offers.prepare')}
            </Button>
          )}
        </div>
      </div>
      {!data.offers.length ? (
        <EmptyState icon={<FileText className="size-5" />} title={t('offers.emptyTitle')} body={['offer', 'final_agreement'].includes(stage) ? t('offers.emptyBodyReady') : t('offers.emptyBody')} />
      ) : (
        <ol className="relative grid gap-3 before:absolute before:bottom-6 before:left-[19px] before:top-6 before:w-px before:bg-line">
          {data.offers.map((o, i) => (
            <li key={o.id} className="relative flex gap-4">
              <span className={cn('relative z-10 grid size-10 shrink-0 place-items-center rounded-full border-2 bg-surface text-[13px] font-bold tabular', i === 0 ? 'border-accent text-accent-text' : 'border-line text-muted')}>v{o.versionNo}</span>
              <Link to={data.visibility.terms ? `/hq/offers/${o.id}` : '#'} className={cn('card flex flex-1 flex-wrap items-center gap-4 p-4', data.visibility.terms && 'hover-lift')} onClick={(e) => !data.visibility.terms && e.preventDefault()}>
                <div className="grid min-w-0 flex-1 gap-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">{o.title}</span>
                    <OfferStatusBadge status={o.status} />
                  </div>
                  <span className="text-xs text-muted">
                    {t(`offerKind.${o.kind}`)}
                    {o.validUntil ? ` · ${t('offers.validUntil', { date: date(o.validUntil) })}` : ''}
                    {o.issuedAt ? ` · ${t('offers.issuedOn', { date: date(o.issuedAt) })}` : ''}
                    {o.issuedTo?.length ? ` · ${o.issuedTo.join(', ')}` : ''}
                  </span>
                  {o.changeSummary && <span className="text-xs italic text-muted">“{o.changeSummary}”</span>}
                </div>
                {o.agreedPriceCents !== undefined && <span className="text-lg font-semibold tabular">{money(o.agreedPriceCents)}</span>}
                {data.visibility.terms && <ArrowRight className="size-4 text-subtle" />}
              </Link>
            </li>
          ))}
        </ol>
      )}
      {data.signatories.length > 0 && (
        <Section title={t('offers.signatories')}>
          <ul className="grid gap-2 sm:grid-cols-2">
            {data.signatories.map((s) => (
              <li key={s.id} className="flex items-center gap-3 rounded-xl border border-line px-3 py-2 text-sm">
                <PenLine className="size-4 text-accent-text" />
                <span className="grid">
                  <span className="font-medium">{s.name}</span>
                  <span className="text-xs text-muted">
                    {s.capacity} · {t(`side.${s.side}`)} · {date(s.signedOn)}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </Section>
      )}
      {canSign && latestFA && <SignDialog open={signing} onOpenChange={setSigning} data={data} versionId={latestFA.id} />}
    </div>
  );
}

interface SignatoryDraft {
  partyId: string;
  name: string;
  capacity: string;
  side: 'seller' | 'otofarma';
  signedOn: string;
}
interface ConditionDraft {
  description: string;
  ownerId: string;
  dueOn: string;
  mandatory: boolean;
}

function SignDialog({ open, onOpenChange, data, versionId }: { open: boolean; onOpenChange: (o: boolean) => void; data: DealDetail; versionId: string }) {
  const { t } = useTranslation();
  const { data: meta } = useMeta();
  const qc = useQueryClient();
  const today = new Date().toISOString().slice(0, 10);
  const signedDoc = data.documents.find((d) => d.kind === 'signed_agreement' && d.offerVersionId === versionId);
  const [signedOn, setSignedOn] = useState(today);
  const [signatories, setSignatories] = useState<SignatoryDraft[]>([]);
  const [conditions, setConditions] = useState<ConditionDraft[]>([]);
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    if (!open) return;
    setSignedOn(today);
    setSignatories([
      ...data.parties.filter((p) => p.role === 'authorised_signatory').map((p) => ({ partyId: p.id, name: p.name, capacity: p.capacity ?? '', side: 'seller' as const, signedOn: today })),
      { partyId: '', name: '', capacity: '', side: 'otofarma', signedOn: today },
    ]);
    setConditions([]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const sign = useDealMutation(
    data.deal.id,
    () =>
      post(
        `/api/deals/${data.deal.id}/sign`,
        {
          lockVersion: data.deal.lockVersion,
          offerVersionId: versionId,
          signedOn,
          signatories: signatories.filter((s) => s.name.trim()).map((s) => ({ ...s, partyId: s.partyId || null })),
          conditions: conditions.filter((c) => c.description.trim() && c.ownerId).map((c) => ({ ...c, dueOn: c.dueOn || null })),
        },
        newIdempotencyKey(),
      ),
    { success: t('offers.signedToast'), onSuccess: () => onOpenChange(false) },
  );

  const doUpload = async () => {
    const file = await pickFile();
    if (!file) return;
    if (file.size > MAX_MB * 1024 * 1024) return toast.error(t('documents.tooLarge', { mb: MAX_MB }));
    setUploading(true);
    try {
      await uploadDocument(data.deal.id, file, { kind: 'signed_agreement', offerVersionId: versionId, title: t('offers.executedAgreement') });
      toast.success(t('documents.uploaded', { name: file.name }));
      await qc.invalidateQueries({ queryKey: ['deal', data.deal.id] });
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : t('errors.generic'));
    } finally {
      setUploading(false);
    }
  };

  const updSig = (i: number, patch: Partial<SignatoryDraft>) => setSignatories((p) => p.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const updCond = (i: number, patch: Partial<ConditionDraft>) => setConditions((p) => p.map((c, j) => (j === i ? { ...c, ...patch } : c)));

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      size="xl"
      title={t('offers.recordSigning')}
      description={t('offers.signBody')}
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>{t('common.cancel')}</Button>
          <Button variant="primary" loading={sign.isPending} onClick={() => sign.mutate()}>
            <FileSignature />
            {t('offers.confirmSigning')}
          </Button>
        </>
      }
    >
      <div className="grid gap-6">
        <section className="grid gap-3">
          <h3 className="label-caps">1 · {t('offers.executedAgreement')}</h3>
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-line p-3">
            <FileText className="size-5 text-subtle" />
            <span className="flex-1 text-sm">{signedDoc ? signedDoc.filename : t('offers.noSignedCopy')}</span>
            <Button variant={signedDoc ? 'ghost' : 'primary'} size="sm" loading={uploading} onClick={doUpload}>
              <Upload />
              {signedDoc ? t('offers.replace') : t('documents.upload')}
            </Button>
          </div>
          <Field label={t('offers.signedOn')} className="max-w-[220px]">{(id) => <Input id={id} type="date" max={today} value={signedOn} onChange={(e) => setSignedOn(e.target.value)} />}</Field>
        </section>
        <section className="grid gap-3">
          <h3 className="label-caps">2 · {t('offers.signatories')}</h3>
          {signatories.map((s, i) => (
            <div key={i} className="grid gap-2 rounded-xl border border-line p-3 sm:grid-cols-[1.2fr_1.2fr_0.8fr_0.9fr_auto]">
              <Input aria-label={t('common.name')} placeholder={t('common.name')} value={s.name} onChange={(e) => updSig(i, { name: e.target.value })} disabled={!!s.partyId} />
              <Input aria-label={t('parties.capacity')} placeholder={t('parties.capacity')} value={s.capacity} onChange={(e) => updSig(i, { capacity: e.target.value })} />
              <Select aria-label={t('offers.side')} value={s.side} onChange={(e) => updSig(i, { side: e.target.value as 'seller' | 'otofarma' })}>
                <option value="seller">{t('side.seller')}</option>
                <option value="otofarma">{t('side.otofarma')}</option>
              </Select>
              <Input aria-label={t('offers.signedOn')} type="date" value={s.signedOn} onChange={(e) => updSig(i, { signedOn: e.target.value })} />
              <Button variant="ghost" size="icon" aria-label={t('common.remove')} onClick={() => setSignatories((p) => p.filter((_, j) => j !== i))} disabled={!!s.partyId}>
                <Trash2 />
              </Button>
            </div>
          ))}
          <Button variant="ghost" size="sm" className="justify-self-start" onClick={() => setSignatories((p) => [...p, { partyId: '', name: '', capacity: '', side: 'otofarma', signedOn }])}>
            <Plus />
            {t('offers.addSignatory')}
          </Button>
        </section>
        <section className="grid gap-3">
          <h3 className="label-caps">3 · {t('offers.remainingConditions')}</h3>
          <p className="text-xs text-muted">{t('offers.conditionsHint')}</p>
          {conditions.map((c, i) => (
            <div key={i} className="grid gap-2 rounded-xl border border-line p-3 sm:grid-cols-[2fr_1fr_0.9fr_0.8fr_auto]">
              <Input aria-label={t('offers.condition')} placeholder={t('offers.condition')} value={c.description} onChange={(e) => updCond(i, { description: e.target.value })} />
              <Select aria-label={t('deals.owner')} value={c.ownerId} onChange={(e) => updCond(i, { ownerId: e.target.value })}>
                <option value="">{t('deals.owner')}</option>
                {meta?.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </Select>
              <Input aria-label={t('deals.due')} type="date" value={c.dueOn} onChange={(e) => updCond(i, { dueOn: e.target.value })} />
              <Select aria-label={t('deal.mandatory')} value={c.mandatory ? 'yes' : 'no'} onChange={(e) => updCond(i, { mandatory: e.target.value === 'yes' })}>
                <option value="yes">{t('deal.mandatory')}</option>
                <option value="no">{t('offers.optional')}</option>
              </Select>
              <Button variant="ghost" size="icon" aria-label={t('common.remove')} onClick={() => setConditions((p) => p.filter((_, j) => j !== i))}>
                <Trash2 />
              </Button>
            </div>
          ))}
          <Button variant="ghost" size="sm" className="justify-self-start" onClick={() => setConditions((p) => [...p, { description: '', ownerId: data.deal.ownerId ?? '', dueOn: '', mandatory: true }])}>
            <Plus />
            {t('offers.addCondition')}
          </Button>
        </section>
      </div>
    </Dialog>
  );
}
