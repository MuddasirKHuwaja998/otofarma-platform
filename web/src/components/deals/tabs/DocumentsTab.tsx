import { Download, Eye, File, FileImage, FileSpreadsheet, FileText, Lock, Upload } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field, Input, Select } from '@/components/ui/input';
import { EmptyState } from '@/components/ui/misc';
import { Dialog } from '@/components/ui/overlay';
import { date } from '@/lib/format';
import { bytes } from '@/lib/utils';
import type { DealDetail } from '../types';
import { ACCEPT, MAX_MB, documentUrl, uploadDocument } from '../upload';
import { useDealMutation } from '../useDealMutation';

function iconFor(mime: string) {
  if (mime.startsWith('image/')) return FileImage;
  if (mime.includes('spreadsheet')) return FileSpreadsheet;
  if (mime.includes('pdf') || mime.includes('word')) return FileText;
  return File;
}

export function DocumentsTab({ data }: { data: DealDetail }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [docClass, setDocClass] = useState('general');
  const [dragOver, setDragOver] = useState(false);
  const allowed = data.visibility.docClasses;
  const upload = useDealMutation(data.deal.id, () => uploadDocument(data.deal.id, file!, { title: title || undefined, docClass, kind: 'other' }), {
    success: t('documents.uploadedShort'),
    onSuccess: () => {
      setOpen(false);
      setFile(null);
      setTitle('');
    },
  });
  const choose = (f: File | null) => {
    if (!f) return;
    if (f.size > MAX_MB * 1024 * 1024) return toast.error(t('documents.tooLarge', { mb: MAX_MB }));
    setFile(f);
    setTitle(f.name.replace(/\.[^.]+$/, ''));
    setOpen(true);
  };

  return (
    <div className="grid gap-4">
      {data.permissions.upload && (
        <label
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            choose(e.dataTransfer.files?.[0] ?? null);
          }}
          className={`flex cursor-pointer flex-col items-center gap-2 rounded-[var(--radius)] border-2 border-dashed px-6 py-8 text-center transition-colors ${dragOver ? 'border-accent bg-accent-soft' : 'border-line hover:border-line-strong hover:bg-surface-2/50'}`}
        >
          <span className="grid size-11 place-items-center rounded-2xl bg-accent-soft text-accent-text">
            <Upload className="size-5" />
          </span>
          <span className="text-sm font-medium">{t('documents.drop')}</span>
          <span className="text-xs text-subtle">{t('documents.allowed', { mb: MAX_MB })}</span>
          <input type="file" accept={ACCEPT} className="sr-only" onChange={(e) => choose(e.target.files?.[0] ?? null)} />
        </label>
      )}
      {!data.documents.length ? (
        <EmptyState icon={<FileText className="size-5" />} title={t('documents.empty')} />
      ) : (
        <div className="card overflow-hidden">
          <ul>
            {data.documents.map((d) => {
              const Icon = iconFor(d.mime);
              const viewable = d.mime === 'application/pdf' || d.mime.startsWith('image/');
              return (
                <li key={d.id} className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-[var(--row-y)] last:border-0">
                  <span className="grid size-9 place-items-center rounded-lg bg-surface-2 text-muted">
                    <Icon className="size-4" />
                  </span>
                  <div className="grid min-w-0 flex-1">
                    <span className="truncate text-sm font-medium">{d.title}</span>
                    <span className="truncate text-xs text-subtle">
                      {d.filename} · {bytes(d.sizeBytes)} · {date(d.uploadedAt)} · {d.uploaderName ?? '—'}
                    </span>
                  </div>
                  <Badge tone="neutral">{t(`docKind.${d.kind}`)}</Badge>
                  {d.docClass !== 'general' && (
                    <Badge tone="warning">
                      <Lock className="size-3" />
                      {t(`docClass.${d.docClass}`)}
                    </Badge>
                  )}
                  {d.version > 1 && <Badge tone="outline">v{d.version}</Badge>}
                  <div className="flex gap-1">
                    {viewable && (
                      <Button variant="ghost" size="icon-sm" asChild>
                        <a href={documentUrl(d.id, true)} target="_blank" rel="noreferrer" aria-label={t('documents.view')}>
                          <Eye />
                        </a>
                      </Button>
                    )}
                    <Button variant="ghost" size="icon-sm" asChild>
                      <a href={documentUrl(d.id)} aria-label={t('documents.download')}>
                        <Download />
                      </a>
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title={t('documents.upload')}
        description={file?.name}
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>{t('common.cancel')}</Button>
            <Button variant="primary" loading={upload.isPending} onClick={() => upload.mutate()}>{t('documents.upload')}</Button>
          </>
        }
      >
        <div className="grid gap-4">
          <Field label={t('documents.title')}>{(id) => <Input id={id} value={title} onChange={(e) => setTitle(e.target.value)} />}</Field>
          <Field label={t('documents.section')} hint={t('documents.sectionHint')}>
            {(id, h) => (
              <Select id={id} aria-describedby={h} value={docClass} onChange={(e) => setDocClass(e.target.value)}>
                {allowed.map((c) => <option key={c} value={c}>{t(`docClass.${c}`)}</option>)}
              </Select>
            )}
          </Field>
        </div>
      </Dialog>
    </div>
  );
}
