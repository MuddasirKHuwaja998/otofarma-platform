import { Camera, Minus, Plus, Trash2, Upload } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type WheelEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Avatar } from '@/components/ui/misc';
import { Dialog, useConfirm } from '@/components/ui/overlay';
import { ApiError, api } from '@/lib/api';
import { useRefreshPeople } from '@/lib/session';

/** Photos are cropped square and saved small: enough for a sharp 96 px avatar on high-density screens. */
const OUTPUT = 192;
const VIEW = 280;
const MAX_ZOOM = 4;
const MAX_INPUT_MB = 20;
// The guide circle is exactly the round avatar: what is inside it is what people will see.
const RING = VIEW / 2;
const RING_MASK = `radial-gradient(circle at center, transparent ${RING - 0.5}px, #000 ${RING + 0.5}px)`;

interface Picked {
  url: string;
  img: HTMLImageElement;
}

/** Profile photo with upload, crop and remove. Used on the account page. */
export function PhotoEditor({ name, src }: { name: string; src: string | null }) {
  const { t } = useTranslation();
  const confirm = useConfirm();
  const refresh = useRefreshPeople();
  const input = useRef<HTMLInputElement>(null);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [busy, setBusy] = useState(false);

  const choose = () => input.current?.click();

  const onFile = (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) return void toast.error(t('account.photoUnsupported'));
    if (file.size > MAX_INPUT_MB * 1024 * 1024) return void toast.error(t('account.photoTooLarge', { mb: MAX_INPUT_MB }));
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => setPicked({ url, img });
    img.onerror = () => {
      URL.revokeObjectURL(url);
      toast.error(t('account.photoUnsupported'));
    };
    img.src = url;
  };

  const close = () => {
    if (picked) URL.revokeObjectURL(picked.url);
    setPicked(null);
  };

  const save = async (blob: Blob) => {
    setBusy(true);
    try {
      const form = new FormData();
      form.append('file', blob, 'photo.jpg');
      await api('/api/me/avatar', { method: 'PUT', form });
      await refresh();
      toast.success(t('account.photoSaved'));
      close();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : t('errors.generic'));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!(await confirm({ title: t('account.removePhotoTitle'), body: t('account.removePhotoBody'), confirmLabel: t('account.removePhoto'), danger: true }))) return;
    try {
      await api('/api/me/avatar', { method: 'DELETE' });
      await refresh();
      toast.success(t('account.photoRemoved'));
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : t('errors.generic'));
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-5">
      <button type="button" onClick={choose} className="group relative rounded-full focus-visible:outline-offset-4" aria-label={src ? t('account.changePhoto') : t('account.uploadPhoto')}>
        <Avatar name={name} src={src} size={84} className="text-[30px] shadow-sm" />
        <span className="absolute inset-0 grid place-items-center rounded-full bg-black/45 text-white opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
          <Camera className="size-6" />
        </span>
      </button>
      <div className="grid gap-2">
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" onClick={choose}>
            <Upload />
            {src ? t('account.changePhoto') : t('account.uploadPhoto')}
          </Button>
          {src && (
            <Button variant="ghost" size="sm" onClick={remove}>
              <Trash2 />
              {t('account.removePhoto')}
            </Button>
          )}
        </div>
        <p className="max-w-sm text-xs text-subtle">{t('account.photoBody')}</p>
      </div>
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
        className="hidden"
        onChange={(e) => {
          onFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      <Dialog open={!!picked} onOpenChange={(o) => !o && close()} title={t('account.cropTitle')} description={t('account.cropBody')} size="sm">
        {picked && <Cropper img={picked.img} busy={busy} onCancel={close} onSave={save} />}
      </Dialog>
    </div>
  );
}

/** Square crop with a round guide: drag to move, slider, wheel or keys to zoom. */
function Cropper({ img, busy, onCancel, onSave }: { img: HTMLImageElement; busy: boolean; onCancel: () => void; onSave: (b: Blob) => void }) {
  const { t } = useTranslation();
  const base = Math.max(VIEW / img.naturalWidth, VIEW / img.naturalHeight);
  const [zoom, setZoom] = useState(1);
  const scale = base * zoom;
  const clamp = useCallback(
    (x: number, y: number, s: number) => ({
      x: Math.min(0, Math.max(VIEW - img.naturalWidth * s, x)),
      y: Math.min(0, Math.max(VIEW - img.naturalHeight * s, y)),
    }),
    [img],
  );
  const [pos, setPos] = useState(() => ({ x: (VIEW - img.naturalWidth * base) / 2, y: (VIEW - img.naturalHeight * base) / 2 }));
  const drag = useRef<{ px: number; py: number; x: number; y: number } | null>(null);

  // Zoom around the centre of the frame.
  const zoomTo = (next: number) => {
    const z = Math.min(MAX_ZOOM, Math.max(1, next));
    const s2 = base * z;
    const cx = (VIEW / 2 - pos.x) / scale;
    const cy = (VIEW / 2 - pos.y) / scale;
    setPos(clamp(VIEW / 2 - cx * s2, VIEW / 2 - cy * s2, s2));
    setZoom(z);
  };

  useEffect(() => setPos((p) => clamp(p.x, p.y, scale)), [scale, clamp]);

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { px: e.clientX, py: e.clientY, x: pos.x, y: pos.y };
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (d) setPos(clamp(d.x + e.clientX - d.px, d.y + e.clientY - d.py, scale));
  };
  const onWheel = (e: WheelEvent<HTMLDivElement>) => zoomTo(zoom - e.deltaY * 0.0015);
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = 12;
    const moves: Record<string, [number, number]> = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
    if (moves[e.key]) {
      e.preventDefault();
      setPos(clamp(pos.x + moves[e.key]![0], pos.y + moves[e.key]![1], scale));
    } else if (e.key === '+' || e.key === '=') zoomTo(zoom + 0.2);
    else if (e.key === '-') zoomTo(zoom - 0.2);
  };

  const exportPhoto = () => {
    const canvas = document.createElement('canvas');
    canvas.width = OUTPUT;
    canvas.height = OUTPUT;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, OUTPUT, OUTPUT);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, -pos.x / scale, -pos.y / scale, VIEW / scale, VIEW / scale, 0, 0, OUTPUT, OUTPUT);
    canvas.toBlob((b) => b && onSave(b), 'image/jpeg', 0.9);
  };

  return (
    <div className="grid justify-items-center gap-5">
      <div
        className="relative cursor-grab touch-none overflow-hidden rounded-2xl bg-surface-3 outline-none active:cursor-grabbing focus-visible:ring-2 focus-visible:ring-accent"
        style={{ width: VIEW, height: VIEW }}
        tabIndex={0}
        role="application"
        aria-label={t('account.cropBody')}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
        onWheel={onWheel}
        onKeyDown={onKey}
      >
        <img
          src={img.src}
          alt=""
          draggable={false}
          className="pointer-events-none absolute left-0 top-0 max-w-none origin-top-left select-none"
          style={{ width: img.naturalWidth, height: img.naturalHeight, transform: `translate(${pos.x}px, ${pos.y}px) scale(${scale})` }}
        />
        {/* Round guide: the area outside the circle is dimmed. */}
        <div className="pointer-events-none absolute inset-0 bg-black/45" style={{ maskImage: RING_MASK, WebkitMaskImage: RING_MASK }} />
        <div className="pointer-events-none absolute inset-0 rounded-full ring-2 ring-inset ring-white/85" />
      </div>
      <div className="flex w-full items-center gap-3">
        <Button variant="ghost" size="icon-sm" onClick={() => zoomTo(zoom - 0.25)} aria-label={t('account.zoomOut')} disabled={zoom <= 1}>
          <Minus />
        </Button>
        <input
          type="range"
          min={1}
          max={MAX_ZOOM}
          step={0.01}
          value={zoom}
          onChange={(e) => zoomTo(Number(e.target.value))}
          aria-label={t('account.zoom')}
          className="h-1.5 flex-1 cursor-pointer accent-[var(--accent)]"
        />
        <Button variant="ghost" size="icon-sm" onClick={() => zoomTo(zoom + 0.25)} aria-label={t('account.zoomIn')} disabled={zoom >= MAX_ZOOM}>
          <Plus />
        </Button>
      </div>
      <div className="flex w-full justify-end gap-2">
        <Button variant="ghost" onClick={onCancel} disabled={busy}>
          {t('common.cancel')}
        </Button>
        <Button variant="primary" onClick={exportPhoto} loading={busy}>
          {t('account.savePhoto')}
        </Button>
      </div>
    </div>
  );
}
