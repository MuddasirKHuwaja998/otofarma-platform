import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Check, CopyPlus, FileDown, FileText, Pencil, Send, ShieldCheck, Undo2, X } from 'lucide-react';
import { m as motion } from 'motion/react';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field, Input, Textarea } from '@/components/ui/input';
import { DefinitionList, Section, Skeleton } from '@/components/ui/misc';
import { Dialog } from '@/components/ui/overlay';
import { ApiError, get, newIdempotencyKey, post } from '@/lib/api';
import { date, dateTime, money, percentBp } from '@/lib/format';
import { cn } from '@/lib/utils';
import { OfferStatusBadge } from './chips';

export interface OfferResponse {
  version: {
    id: string;
    dealId: string;
    versionNo: number;
    kind: string;
    status: string;
    title: string;
    validUntil: string | null;
    acquisitionType: string;
    percentAcquiredBp: number | null;
    fixedConsiderationCents: number;
    payableToSellersCents: number;
    payableTreatment: string;
    debtAssumedCents: number;
    debtTreatment: string;
    agreedPriceCents: number;
    terms: string | null;
    changeSummary: string | null;
    mandate: string | null;
    decisionNote: string | null;
    issuedTo: string[] | null;
    lockVersion: number;
    createdAt: string;
    submittedAt: string | null;
    decidedAt: string | null;
    issuedAt: string | null;
    submittedByName: string | null;
    decidedByName: string | null;
    issuedByName: string | null;
    createdByName: string | null;
    designatedApproverName: string | null;
    sites: { id: string; label: string; addressLine: string; city: string }[];
    obligations: { id: string; type: string; description: string | null; payer: string; payee: string; basis: string; amountCents: number | null; percentBp: number | null; frequency: string; startOn: string | null; endOn: string | null }[];
    payments: { id: string; kind: string; description: string | null; amountCents: number; dueOn: string | null; milestone: string | null }[];
    payFigures: { id: string; personLabel: string; figureKind: string; amountCents: number; frequency: string }[];
    payrollVisible: boolean;
    approvals: { id: string; status: string; approverName: string | null; createdAt: string; decidedAt: string | null; comment: string | null }[];
    pdf: { id: string; filename: string } | null;
    cashByPeriod: { period: string; amountCents: number }[];
  };
  deal: { id: string; number: string; name: string; stage: string; lockVersion: number };
  previous: { id: string; versionNo: number; status: string } | null;
  diff: { field: string; label: string; from: string | null; to: string | null; material: boolean }[];
  isLatest: boolean;
  permissions: { edit: boolean; submit: boolean; withdraw: boolean; decide: boolean; issue: boolean; revise: boolean };
}

export function useOffer(id: string | undefined) {
  return useQuery({ queryKey: ['offer', id], queryFn: () => get<OfferResponse>(`/api/offers/${id}`), enabled: !!id });
}

/** Dates in diff values arrive as ISO (2026-12-22); show them in the reader's format. */
const showValue = (v: string) => v.replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, (iso) => date(iso));

export function DiffList({ diff, previousNo }: { diff: OfferResponse['diff']; previousNo: number }) {
  const { t } = useTranslation();
  if (!diff.length) return <p className="text-sm text-muted">{t('offerView.noChanges', { n: previousNo })}</p>;
  return (
    <ul className="grid gap-2">
      {diff.map((d, i) => (
        <motion.li key={`${d.field}-${i}`} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.03 }} className="grid items-center gap-2 rounded-xl border border-line px-3 py-2.5 text-sm sm:grid-cols-[minmax(200px,240px)_1fr]">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium">{t(`diffField.${d.field}`, { defaultValue: d.label })}</span>
            {d.material && <Badge tone="warning">{t('offerView.material')}</Badge>}
          </div>
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            {d.from !== null && <span className="rounded-md bg-danger-soft px-2 py-0.5 text-danger line-through decoration-danger/50">{d.from ? showValue(d.from) : '—'}</span>}
            {d.from !== null && d.to !== null && <ArrowRight className="size-3.5 shrink-0 text-subtle" aria-hidden />}
            {d.to !== null && <span className="rounded-md bg-success-soft px-2 py-0.5 font-medium text-success">{d.to ? showValue(d.to) : '—'}</span>}
          </div>
        </motion.li>
      ))}
    </ul>
  );
}

function Money({ label, cents, note, strong }: { label: string; cents: number; note?: ReactNode; strong?: boolean }) {
  return (
    <div className={cn('flex items-center justify-between gap-3 py-2', strong && 'border-t border-line pt-3')}>
      <span className={cn('text-sm', strong ? 'font-semibold' : 'text-muted')}>
        {label}
        {note && <span className="ml-2 text-xs text-subtle">{note}</span>}
      </span>
      <span className={cn('tabular', strong ? 'text-lg font-semibold' : 'text-sm font-medium')}>{money(cents)}</span>
    </div>
  );
}

export function OfferView({ id, compact, onDecided }: { id: string; compact?: boolean; onDecided?: () => void }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { data, isLoading } = useOffer(id);
  const [busy, setBusy] = useState<string | null>(null);
  const [dialog, setDialog] = useState<null | 'issue' | 'revise' | 'reject'>(null);
  const [comment, setComment] = useState('');
  const [recipients, setRecipients] = useState('');
  const [summary, setSummary] = useState('');

  if (isLoading || !data) {
    return (
      <div className="grid gap-4">
        <Skeleton className="h-8 w-2/3" />
        <Skeleton className="h-40 rounded-[var(--radius)]" />
        <Skeleton className="h-40 rounded-[var(--radius)]" />
      </div>
    );
  }
  const v = data.version;
  const p = data.permissions;

  const run = async (key: string, fn: () => Promise<unknown>, success: string) => {
    setBusy(key);
    try {
      const res = await fn();
      toast.success(success);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['offer'] }),
        qc.invalidateQueries({ queryKey: ['deal', v.dealId] }),
        qc.invalidateQueries({ queryKey: ['approvals'] }),
        qc.invalidateQueries({ queryKey: ['home'] }),
      ]);
      return res;
    } catch (e) {
      if (e instanceof ApiError) toast.error(e.code === 'conflict' ? t('errors.conflict') : e.message);
      return null;
    } finally {
      setBusy(null);
    }
  };

  const decide = async (decision: 'approve' | 'reject') => {
    const res = await run(decision, () => post(`/api/offers/${v.id}/decide`, { lockVersion: v.lockVersion, decision, comment: comment || undefined }, newIdempotencyKey()), decision === 'approve' ? t('offerView.approvedToast') : t('offerView.rejectedToast'));
    if (res) {
      setDialog(null);
      setComment('');
      onDecided?.();
    }
  };

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="grid gap-1.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="grid size-9 place-items-center rounded-full border-2 border-accent text-[13px] font-bold text-accent-text tabular">v{v.versionNo}</span>
            <h2 className={cn('font-semibold tracking-[-0.015em]', compact ? 'text-lg' : 'text-[22px]')}>{v.title}</h2>
            <OfferStatusBadge status={v.status} />
          </div>
          <p className="text-[13px] text-muted">
            {t(`offerKind.${v.kind}`)} · <Link to={`/hq/deals/${data.deal.id}?tab=offers`} className="font-medium text-fg hover:underline">{data.deal.number} {data.deal.name}</Link>
            {v.validUntil ? ` · ${t('offers.validUntil', { date: date(v.validUntil) })}` : ''}
          </p>
          {v.changeSummary && <p className="text-[13px] italic text-muted">“{v.changeSummary}”</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" asChild>
            <a href={`/api/offers/${v.id}/pdf`} target="_blank" rel="noreferrer">
              <FileDown />
              {v.pdf ? t('offerView.issuedPdf') : t('offerView.draftPdf')}
            </a>
          </Button>
          {p.edit && (
            <Button variant="secondary" onClick={() => navigate(`/hq/offers/${v.id}/edit`)}>
              <Pencil />
              {t('common.edit')}
            </Button>
          )}
          {p.revise && (
            <Button variant="secondary" onClick={() => setDialog('revise')}>
              <CopyPlus />
              {t('offerView.revise')}
            </Button>
          )}
          {p.withdraw && (
            <Button variant="ghost" loading={busy === 'withdraw'} onClick={() => run('withdraw', () => post(`/api/offers/${v.id}/withdraw`, { lockVersion: v.lockVersion }), t('offerView.withdrawn'))}>
              <Undo2 />
              {t('offerView.withdraw')}
            </Button>
          )}
          {p.submit && (
            <Button variant="primary" loading={busy === 'submit'} onClick={() => run('submit', () => post(`/api/offers/${v.id}/submit`, { lockVersion: v.lockVersion }, newIdempotencyKey()), t('offerView.submitted'))}>
              <Send />
              {t('offerView.submit')}
            </Button>
          )}
          {p.issue && (
            <Button variant="primary" onClick={() => setDialog('issue')}>
              <Send />
              {t('offerView.issue')}
            </Button>
          )}
        </div>
      </div>

      {p.decide && (
        <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="card accent-glow flex flex-wrap items-center gap-4 p-4">
          <span className="grid size-10 place-items-center rounded-full bg-accent-soft text-accent-text">
            <ShieldCheck className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="font-semibold">{t('offerView.decisionNeeded')}</p>
            <p className="text-[13px] text-muted">{t('offerView.decisionBody', { name: v.submittedByName, mandate: v.mandate })}</p>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setDialog('reject')}>
              <X />
              {t('offerView.reject')}
            </Button>
            <Button variant="primary" loading={busy === 'approve'} onClick={() => decide('approve')}>
              <Check />
              {t('offerView.approve')}
            </Button>
          </div>
        </motion.div>
      )}

      {data.previous && (
        <Section title={t('offerView.changesSince', { n: data.previous.versionNo })} description={t('offerView.changesBody')}>
          <DiffList diff={data.diff} previousNo={data.previous.versionNo} />
        </Section>
      )}

      <div className={cn('grid gap-5', !compact && 'xl:grid-cols-2')}>
        <Section title={t('offerView.price')}>
          <div className="grid">
            <Money label={t('editor.fixed')} cents={v.fixedConsiderationCents} />
            {v.payableToSellersCents > 0 && <Money label={t('editor.payable')} cents={v.payableToSellersCents} note={t(`treatment.${v.payableTreatment}`)} />}
            {v.debtAssumedCents > 0 && <Money label={t('editor.debt')} cents={v.debtAssumedCents} note={t(`treatment.${v.debtTreatment}`)} />}
            <Money label={t('editor.agreedPrice')} cents={v.agreedPriceCents} strong note={v.acquisitionType === 'share' ? percentBp(v.percentAcquiredBp) : t(`acquisitionType.${v.acquisitionType}`)} />
          </div>
        </Section>
        <Section title={t('offerView.approval')}>
          <DefinitionList
            items={[
              { label: t('offerView.mandate'), value: v.mandate ?? '—', full: true },
              { label: t('offerView.designatedApprover'), value: v.designatedApproverName ?? '—' },
              { label: t('offerView.preparedBy'), value: `${v.createdByName ?? '—'} · ${date(v.createdAt)}` },
              { label: t('offerView.submitted'), value: v.submittedAt ? `${v.submittedByName} · ${dateTime(v.submittedAt)}` : '—' },
              { label: t('offerView.decided'), value: v.decidedAt ? `${v.decidedByName} · ${dateTime(v.decidedAt)}` : '—' },
              { label: t('offerView.issued'), value: v.issuedAt ? `${dateTime(v.issuedAt)}${v.issuedTo?.length ? ` · ${v.issuedTo.join(', ')}` : ''}` : '—', full: true },
              ...(v.decisionNote ? [{ label: t('offerView.decisionNote'), value: v.decisionNote, full: true }] : []),
            ]}
          />
        </Section>
      </div>

      <Section title={t('editor.sites')}>
        <ul className="grid gap-2 sm:grid-cols-2">
          {v.sites.map((s) => (
            <li key={s.id} className="rounded-xl border border-line px-3 py-2 text-sm">
              <span className="font-medium">{s.label}</span>
              <span className="block text-xs text-muted">{s.addressLine}, {s.city}</span>
            </li>
          ))}
        </ul>
      </Section>

      {v.obligations.length > 0 && (
        <Section title={t('editor.obligations')}>
          <div className="scroll-thin overflow-x-auto">
            <table className="w-full min-w-[620px] text-sm">
              <thead>
                <tr className="text-left text-xs text-subtle">
                  <th className="pb-2 font-semibold">{t('editor.obligationType')}</th>
                  <th className="pb-2 font-semibold">{t('editor.payer')} → {t('editor.payee')}</th>
                  <th className="pb-2 font-semibold">{t('editor.amount')}</th>
                  <th className="pb-2 font-semibold">{t('editor.frequency')}</th>
                  <th className="pb-2 font-semibold">{t('editor.period')}</th>
                </tr>
              </thead>
              <tbody>
                {v.obligations.map((o) => (
                  <tr key={o.id} className="border-t border-line">
                    <td className="py-2 font-medium">{t(`obligation.${o.type}`)}{o.description && <span className="block text-xs font-normal text-muted">{o.description}</span>}</td>
                    <td className="py-2">{o.payer} → {o.payee}</td>
                    <td className="py-2 tabular">{o.basis === 'percent_of_revenue' ? `${percentBp(o.percentBp)} ${t('offerView.ofRevenue')}` : money(o.amountCents)}</td>
                    <td className="py-2">{t(`frequency.${o.frequency}`)}</td>
                    <td className="py-2 text-muted">{date(o.startOn)} – {o.endOn ? date(o.endOn) : t('offerView.open')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>
      )}

      {v.payments.length > 0 && (
        <Section title={t('editor.payments')}>
          <div className="grid gap-5 lg:grid-cols-[1fr_260px]">
            <table className="w-full text-sm">
              <tbody>
                {v.payments.map((p2) => (
                  <tr key={p2.id} className="border-b border-line last:border-0">
                    <td className="py-2 font-medium">{t(`paymentKind.${p2.kind}`)}</td>
                    <td className="py-2 text-muted">{p2.milestone ?? '—'}</td>
                    <td className="py-2 text-muted">{date(p2.dueOn)}</td>
                    <td className="py-2 text-right tabular font-medium">{money(p2.amountCents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="rounded-xl bg-surface-2 p-3">
              <p className="label-caps mb-2">{t('offerView.cashByPeriod')}</p>
              {(() => {
                const max = Math.max(...v.cashByPeriod.map((c) => c.amountCents), 1);
                return v.cashByPeriod.map((c) => (
                  <div key={c.period} className="mb-2 grid gap-1">
                    <div className="flex justify-between text-xs">
                      <span className="text-muted">{c.period === 'Unscheduled' ? t('offerView.unscheduled') : c.period}</span>
                      <span className="font-medium tabular">{money(c.amountCents, { compact: true })}</span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-surface-3">
                      <motion.div className="h-full rounded-full bg-accent" initial={{ width: 0 }} animate={{ width: `${(c.amountCents / max) * 100}%` }} transition={{ duration: 0.5 }} />
                    </div>
                  </div>
                ));
              })()}
            </div>
          </div>
        </Section>
      )}

      {v.payrollVisible && v.payFigures.length > 0 && (
        <Section title={t('editor.pay')} description={t('offerView.payBody')}>
          <table className="w-full text-sm">
            <tbody>
              {v.payFigures.map((f) => (
                <tr key={f.id} className="border-b border-line last:border-0">
                  <td className="py-2 font-medium">{f.personLabel}</td>
                  <td className="py-2 text-muted">{t(`payFigure.${f.figureKind}`)}</td>
                  <td className="py-2 text-muted">{t(`frequency.${f.frequency}`)}</td>
                  <td className="py-2 text-right tabular font-medium">{money(f.amountCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
      )}

      {v.terms && (
        <Section title={t('editor.otherTerms')}>
          <p className="whitespace-pre-wrap text-sm leading-relaxed">{v.terms}</p>
        </Section>
      )}

      {v.pdf && (
        <a href={`/api/documents/${v.pdf.id}`} className="card hover-lift flex items-center gap-3 p-4 text-sm">
          <FileText className="size-5 text-accent-text" />
          <span className="flex-1 font-medium">{v.pdf.filename}</span>
          <FileDown className="size-4 text-subtle" />
        </a>
      )}

      <Dialog
        open={dialog === 'reject'}
        onOpenChange={(o) => setDialog(o ? 'reject' : null)}
        title={t('offerView.rejectTitle')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setDialog(null)}>{t('common.cancel')}</Button>
            <Button variant="danger" loading={busy === 'reject'} disabled={comment.trim().length < 3} onClick={() => decide('reject')}>{t('offerView.reject')}</Button>
          </>
        }
      >
        <Field label={t('offerView.rejectReason')}>{(fid) => <Textarea id={fid} value={comment} onChange={(e) => setComment(e.target.value)} autoFocus />}</Field>
      </Dialog>

      <Dialog
        open={dialog === 'issue'}
        onOpenChange={(o) => setDialog(o ? 'issue' : null)}
        title={t('offerView.issueTitle')}
        description={t('offerView.issueBody')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setDialog(null)}>{t('common.cancel')}</Button>
            <Button
              variant="primary"
              loading={busy === 'issue'}
              disabled={!recipients.trim()}
              onClick={async () => {
                const res = await run('issue', () => post(`/api/offers/${v.id}/issue`, { lockVersion: v.lockVersion, recipients: recipients.split(/[,\n;]/).map((r) => r.trim()).filter(Boolean) }, newIdempotencyKey()), t('offerView.issuedToast'));
                if (res) setDialog(null);
              }}
            >
              <Send />
              {t('offerView.issue')}
            </Button>
          </>
        }
      >
        <Field label={t('offerView.recipients')} hint={t('offerView.recipientsHint')}>{(fid, h) => <Textarea id={fid} aria-describedby={h} value={recipients} onChange={(e) => setRecipients(e.target.value)} rows={3} autoFocus />}</Field>
      </Dialog>

      <Dialog
        open={dialog === 'revise'}
        onOpenChange={(o) => setDialog(o ? 'revise' : null)}
        title={t('offerView.reviseTitle', { n: v.versionNo + 1 })}
        description={t('offerView.reviseBody')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setDialog(null)}>{t('common.cancel')}</Button>
            <Button
              variant="primary"
              loading={busy === 'revise'}
              disabled={summary.trim().length < 3}
              onClick={async () => {
                const res = (await run('revise', () => post<{ id: string }>(`/api/offers/${v.id}/revise`, { changeSummary: summary }), t('offerView.revisionCreated'))) as { id: string } | null;
                if (res) {
                  setDialog(null);
                  navigate(`/hq/offers/${res.id}/edit`);
                }
              }}
            >
              <CopyPlus />
              {t('offerView.createRevision')}
            </Button>
          </>
        }
      >
        <Field label={t('editor.changeSummary')}>{(fid) => <Input id={fid} value={summary} onChange={(e) => setSummary(e.target.value)} placeholder={t('offerView.revisePlaceholder')} autoFocus />}</Field>
      </Dialog>
    </div>
  );
}
