import { ExternalLink, FileText, Image as ImageIcon, Paperclip, Trash2 } from 'lucide-react';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { screenTest } from '@oto/shared/screening';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/input';
import { useConfirm } from '@/components/ui/overlay';
import { api, ApiError, del } from '@/lib/api';
import { attachmentProblem, checkAttachments, warmS112Report } from '@/lib/s112Report';
import type { Checkup } from './checkup';

const ACCEPT = '.pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png';

/**
 * "Esami e documenti" of Miko's app: PDF, JPG or PNG reports attached to the whole check-up or to one test (at most 5
 * files and 20 pages, 10 MB each). His own code checks them, with his messages, and counts their pages; the report then
 * holds every page as an image ("ALLEGATO 01 / 02 · PAG. 01 / 03"), and each test's card counts its documents.
 */
export function CheckupFiles({ c, hq, onChange }: { c: Checkup; hq?: boolean; onChange?: (x: { checkup: Checkup }) => void }) {
  const { t } = useTranslation();
  const confirm = useConfirm();
  const input = useRef<HTMLInputElement>(null);
  const [scope, setScope] = useState('');
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const editable = !hq && c.can.edit;
  const files = c.files ?? [];
  if (!editable && !files.length) return null;
  const base = `${hq ? '/api/hq' : '/api/centre'}/checkups/${c.id}`;
  const scopeName = (s: string | null) => (s ? (screenTest(s)?.name ?? s) : t('checkup.filesWhole'));

  /** His messages, as his app shows them (Italian), or in English. */
  const his = (msg: string): string => {
    const tooLong = /^Il PDF ha (\d+) pagine\. Restano (\d+)/.exec(msg);
    if (tooLong) return t('checkup.filesErr.tooLong', { pages: Number(tooLong[1]), left: Number(tooLong[2]) });
    const known: [RegExp, string][] = [
      [/^Puoi inserire fino a 5 documenti/, t('checkup.filesErr.docs')],
      [/^Scegli un file non vuoto/, t('checkup.filesErr.size')],
      [/^Hai raggiunto le 20 pagine/, t('checkup.filesErr.full')],
      [/^Questo documento è già presente/, t('checkup.filesErr.duplicate')],
      [/^Formato non compatibile/, t('checkup.filesErr.format')],
      [/^Le immagini occupano troppa memoria/, t('checkup.filesErr.memory')],
      [/^Il PDF richiede una password/, t('checkup.filesErr.password')],
      [/^Documento non leggibile/, t('checkup.filesErr.unreadable')],
      [/^Il documento è vuoto/, t('checkup.filesErr.empty')],
      [/^Modulo dinamico/, t('checkup.filesErr.xfa')],
      [/^Pagina troppo grande/, t('checkup.filesErr.bigPage')],
      [/^Immagine non leggibile/, t('checkup.filesErr.image')],
    ];
    return known.find(([re]) => re.test(msg))?.[1] ?? msg;
  };
  const problem = (e: unknown) => {
    const mine = attachmentProblem(e);
    if (mine) return his(mine);
    if (e instanceof ApiError) {
      const code = (e.details as { code?: string }[] | undefined)?.[0]?.code;
      if (code === 'files_max') return t('checkup.filesErr.docs');
      if (code === 'pages_max') return t('checkup.filesErr.full');
      if (code === 'file_duplicate') return t('checkup.filesErr.duplicate');
      if (code === 'checkup_closed') return t('checkup.filesErr.closed');
      if (e.status === 0) return e.message;
    }
    return t('checkup.filesErr.upload');
  };

  const attach = async (list: FileList | null) => {
    const chosen = Array.from(list ?? []);
    if (input.current) input.current.value = '';
    if (!chosen.length || busy) return;
    setBusy(true);
    let added = 0;
    try {
      // His checks first (all the chosen files together, as in his app), then each file is kept.
      const pages = await checkAttachments(chosen, scope, files.map((f) => f.pages));
      for (const [i, file] of chosen.entries()) {
        const form = new FormData();
        form.append('scope', scope);
        form.append('pages', String(pages[i]));
        form.append('name', file.name);
        form.append('file', file);
        onChange?.(await api<{ checkup: Checkup }>(`${base}/files`, { form }));
        added++;
      }
      toast.success(t('checkup.filesAdded', { count: added }));
    } catch (e) {
      if (added) toast.success(t('checkup.filesAdded', { count: added }));
      toast.error(problem(e));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string, name: string) => {
    if (!(await confirm({ title: t('checkup.filesRemoveQ'), body: name, confirmLabel: t('checkup.filesRemove'), danger: true }))) return;
    setRemoving(id);
    try {
      onChange?.(await del<{ checkup: Checkup }>(`${base}/files/${id}`));
    } catch (e) {
      toast.error(problem(e));
    } finally {
      setRemoving(null);
    }
  };

  return (
    <section className="card overflow-hidden" aria-labelledby={`files-${c.id}`}>
      <header className="flex flex-wrap items-start gap-3 border-b border-line px-[var(--pad-card)] py-4">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent-text">
          <Paperclip className="size-4" />
        </span>
        <div className="grid min-w-0 flex-1 gap-0.5">
          <h2 id={`files-${c.id}`} className="text-[15px] font-semibold">
            {t('checkup.filesTitle')}
          </h2>
          <p className="text-[12.5px] text-muted">{t('checkup.filesHint')}</p>
        </div>
        {editable && (
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            {c.tests.length > 0 && (
              <Select aria-label={t('checkup.filesScope')} value={scope} onChange={(e) => setScope(e.target.value)} className="min-w-0 flex-1 sm:w-56 sm:flex-none">
                <option value="">{t('checkup.filesWhole')}</option>
                {c.tests.map((id) => (
                  <option key={id} value={id}>
                    {screenTest(id)?.name ?? id}
                  </option>
                ))}
              </Select>
            )}
            <Button variant="secondary" loading={busy} disabled={files.length >= 5} onClick={() => input.current?.click()} onPointerEnter={warmS112Report} onFocus={warmS112Report}>
              <Paperclip />
              {busy ? t('checkup.filesReading') : t('checkup.filesAttach')}
            </Button>
            <input ref={input} hidden type="file" multiple accept={ACCEPT} onChange={(e) => void attach(e.target.files)} />
          </div>
        )}
      </header>
      {editable && <p className="px-[var(--pad-card)] pt-3 text-[12.5px] leading-snug text-muted">{t('checkup.filesNote')}</p>}
      {files.length > 0 && (
        <ul className="divide-y divide-line">
          {files.map((f) => (
            <li key={f.id} className="flex flex-wrap items-center gap-3 px-[var(--pad-card)] py-3">
              <span className="grid size-[30px] shrink-0 place-items-center rounded-lg bg-surface-2 text-muted">{f.mime === 'application/pdf' ? <FileText className="size-4" /> : <ImageIcon className="size-4" />}</span>
              <span className="grid min-w-0 flex-1">
                <span className="truncate text-[14px] font-medium" title={f.name}>
                  {f.name}
                </span>
                <span className="text-[12px] text-subtle">
                  {scopeName(f.scope)} · {t('checkup.filesPages', { count: f.pages })}
                  {f.addedByName ? ` · ${f.addedByName}` : ''}
                </span>
              </span>
              <span className="flex items-center gap-1">
                <Button variant="ghost" size="sm" asChild>
                  <a href={`${base}/files/${f.id}`} target="_blank" rel="noreferrer">
                    <ExternalLink />
                    {t('checkup.filesOpen')}
                  </a>
                </Button>
                {editable && (
                  <Button variant="ghost" size="sm" loading={removing === f.id} onClick={() => void remove(f.id, f.name)} aria-label={`${t('checkup.filesRemove')} · ${f.name}`}>
                    <Trash2 />
                    <span className="max-sm:sr-only">{t('checkup.filesRemove')}</span>
                  </Button>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      {files.length > 0 && <p className="border-t border-line px-[var(--pad-card)] py-3 text-[12.5px] text-muted">{editable ? t('checkup.filesCheck') : t('checkup.filesInReport')}</p>}
      {editable && !files.length && <div className="h-3" aria-hidden />}
    </section>
  );
}
