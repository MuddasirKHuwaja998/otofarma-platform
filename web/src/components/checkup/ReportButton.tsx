import { Download, ExternalLink, FileText, Share2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { makeS112Report, warmS112Report } from '@/lib/s112Report';
import type { Checkup } from './checkup';

interface Ready {
  key: string;
  url: string;
  file: string;
  share: File | null;
}

/** A phone or tablet: its browser may not show a PDF in a tab opened beforehand, so the report waits for a tap there. */
const touch = () => typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches === true;

/**
 * "Report per il medico (PDF)": the report made by Miko's own report code, identical to his offline app's. On a computer
 * it opens in a new tab; on a phone, Apri / Condividi / Scarica, as in his app. If the browser cannot make it, the
 * platform's simpler PDF opens instead.
 */
export function S112ReportButton({ c, hq, preview }: { c: Checkup; hq?: boolean; preview?: boolean }) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState<Ready | null>(null);
  const urls = useRef<string[]>([]);
  useEffect(
    () => () => {
      for (const u of urls.current) URL.revokeObjectURL(u);
    },
    [],
  );
  const fallback = `${hq ? '/api/hq' : '/api/centre'}/checkups/${c.id}/report.pdf`;
  // The same results give the same report: made once, opened again at once.
  const key = JSON.stringify([c.id, c.status, c.tests, Object.entries(c.results).map(([id, r]) => [id, r?.doneAt]), (c.files ?? []).map((f) => f.id)]);
  const current = ready?.key === key ? ready : null;

  const make = async (): Promise<Ready | null> => {
    if (!c.patient) return null;
    setBusy(true);
    try {
      const r = await makeS112Report({ id: c.id, files: c.files, number: c.number, completed: c.status === 'completed', tests: c.tests, results: c.results, person: c.person as unknown as Record<string, unknown>, patient: c.patient }, hq);
      const url = URL.createObjectURL(r.blob);
      urls.current.push(url);
      let share: File | null = null;
      try {
        const f = new File([r.blob], r.file, { type: 'application/pdf' });
        if (typeof navigator.share === 'function' && navigator.canShare?.({ files: [f] })) share = f;
      } catch {
        /* no sharing of files here */
      }
      const out = { key, url, file: r.file, share };
      setReady(out);
      return out;
    } catch {
      return null;
    } finally {
      setBusy(false);
    }
  };

  const open = async () => {
    if (busy) return;
    if (current) {
      window.open(current.url, '_blank');
      return;
    }
    if (touch()) {
      // Made first; the buttons to open, share or save it appear (a tap on them is the phone's go-ahead).
      const r = await make();
      if (!r) {
        if (c.patient) toast(t('checkup.reportFallback'));
        window.open(fallback, '_blank', 'noopener');
      }
      return;
    }
    // Opened within the click (browsers block a tab opened later), then pointed at the PDF when it is ready.
    const w = window.open('', '_blank');
    if (w) {
      try {
        w.document.title = t('checkup.reportPdf');
        w.document.body.innerHTML = `<p style="font:16px/1.5 system-ui,sans-serif;padding:28px;color:#13343b">${t('checkup.reportPreparing')}</p>`;
      } catch {
        /* a tab we cannot write to: it still receives the PDF */
      }
    }
    const r = await make();
    if (r) {
      if (w && !w.closed) w.location.href = r.url;
      else window.open(r.url, '_blank');
      return;
    }
    if (c.patient) toast(t('checkup.reportFallback'));
    if (w && !w.closed) w.location.href = fallback;
    else window.open(fallback, '_blank', 'noopener');
  };

  const share = async (f: File) => {
    try {
      await navigator.share({ files: [f], title: f.name });
    } catch {
      /* closed without sharing */
    }
  };

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <Button variant={preview ? 'ghost' : 'primary'} onClick={() => void open()} onPointerEnter={warmS112Report} onFocus={warmS112Report} loading={busy}>
        {current && touch() ? <ExternalLink /> : <FileText />}
        {current && touch() ? t('checkup.reportOpen') : preview ? t('checkup.previewReport') : t('checkup.reportPdf')}
      </Button>
      {current?.share && (
        <Button variant="ghost" onClick={() => void share(current.share!)}>
          <Share2 />
          {t('checkup.reportShare')}
        </Button>
      )}
      {current && (
        <Button variant="ghost" asChild>
          <a href={current.url} download={current.file}>
            <Download />
            {t('checkup.reportDownload')}
          </a>
        </Button>
      )}
    </span>
  );
}
