import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Send, Zap } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Field, Input, Select, Textarea } from '@/components/ui/input';
import { Checkbox, Skeleton } from '@/components/ui/misc';
import { Dialog } from '@/components/ui/overlay';
import { ApiError, get, post } from '@/lib/api';
import { cn } from '@/lib/utils';
import { LinePicker, useHqCatalogue, type CatalogueItem, type DraftLine } from './shared';

interface ShopOption {
  id: string;
  code: string;
  name: string;
  town: string;
  status: string;
}

/**
 * Ask for materials. The shop orders for itself; head office picks the shop and can approve at once.
 */
export function NewRequestDialog({ open, onOpenChange, mode, locationId: fixedLocation }: { open: boolean; onOpenChange: (o: boolean) => void; mode: 'hq' | 'centre'; locationId?: string }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const hqItems = useHqCatalogue(open && mode === 'hq');
  const centreItems = useQuery({
    queryKey: ['centre-catalogue'],
    queryFn: () => get<{ items: CatalogueItem[] }>('/api/centre/catalogue').then((r) => r.items),
    enabled: open && mode === 'centre',
  });
  const shops = useQuery({
    queryKey: ['locations', 'picker'],
    queryFn: () => get<{ items: ShopOption[] }>('/api/locations').then((r) => r.items.filter((l) => l.status !== 'closed' && l.status !== 'suspended')),
    enabled: open && mode === 'hq' && !fixedLocation,
  });
  const catalogue = (mode === 'hq' ? hqItems.data : centreItems.data) ?? [];
  const loading = mode === 'hq' ? hqItems.isLoading : centreItems.isLoading;
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [locationId, setLocationId] = useState(fixedLocation ?? '');
  const [priority, setPriority] = useState<'normal' | 'urgent'>('normal');
  const [neededBy, setNeededBy] = useState('');
  const [note, setNote] = useState('');
  const [approve, setApprove] = useState(true);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const reset = () => {
    setLines([]);
    setPriority('normal');
    setNeededBy('');
    setNote('');
    setErrors({});
    if (!fixedLocation) setLocationId('');
  };

  const create = useMutation({
    mutationFn: () =>
      post<{ id: string; number: string }>(mode === 'hq' ? '/api/supply-requests' : '/api/centre/requests', {
        ...(mode === 'hq' ? { locationId, approve } : {}),
        priority,
        neededBy: neededBy || null,
        note: note || null,
        lines: lines.map((l) => ({ itemId: l.item.id, quantity: l.quantity })),
      }),
    onSuccess: (r) => {
      toast.success(t(mode === 'hq' && approve ? 'supply.createdApproved' : 'supply.created', { number: r.number }));
      void qc.invalidateQueries({ queryKey: ['supply-requests'] });
      void qc.invalidateQueries({ queryKey: ['centre-home'] });
      void qc.invalidateQueries({ queryKey: ['home'] });
      onOpenChange(false);
      reset();
      navigate(mode === 'hq' ? `/hq/requests/${r.id}` : `/centre/requests/${r.id}`);
    },
    onError: (e) => {
      if (e instanceof ApiError) {
        setErrors(e.fields ?? {});
        toast.error(e.message);
      }
    },
  });

  const units = lines.reduce((s, l) => s + l.quantity, 0);
  const valid = lines.length > 0 && (mode === 'centre' || !!locationId);

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      size="xl"
      title={mode === 'hq' ? t('supply.newForShop') : t('supply.newTitle')}
      description={mode === 'hq' ? t('supply.newForShopBody') : t('supply.newBody')}
      footer={
        <>
          <span className="mr-auto self-center text-sm text-muted">{lines.length ? t('supply.summary', { lines: lines.length, units }) : ''}</span>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>{t('common.cancel')}</Button>
          <Button variant="primary" loading={create.isPending} disabled={!valid} onClick={() => create.mutate()}>
            <Send />
            {mode === 'hq' && approve ? t('supply.createApproved') : t('supply.sendRequest')}
          </Button>
        </>
      }
    >
      <div className="grid gap-5">
        {mode === 'hq' && !fixedLocation && (
          <Field label={t('supply.forShop')} error={errors.locationId} required>
            {(id) => (
              <Select id={id} value={locationId} onChange={(e) => setLocationId(e.target.value)}>
                <option value="">{t('supply.chooseShop')}</option>
                {shops.data?.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} · {s.town} ({s.code})
                  </option>
                ))}
              </Select>
            )}
          </Field>
        )}
        {loading ? (
          <Skeleton className="h-72 rounded-xl" />
        ) : catalogue.length === 0 ? (
          <p className="rounded-xl border border-dashed border-line px-4 py-8 text-center text-sm text-muted">{mode === 'hq' ? t('supply.catalogueEmptyHq') : t('supply.catalogueEmptyShop')}</p>
        ) : (
          <LinePicker catalogue={catalogue} lines={lines} setLines={setLines} error={errors.lines} showStock={mode === 'hq'} />
        )}
        <div className="grid gap-4 sm:grid-cols-[auto_200px_minmax(0,1fr)]">
          <Field label={t('supply.priorityLabel')}>
            {() => (
              <div className="flex gap-1.5">
                {(['normal', 'urgent'] as const).map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setPriority(p)}
                    aria-pressed={priority === p}
                    className={cn(
                      'inline-flex h-[var(--control-h)] items-center gap-1.5 rounded-[10px] border px-3 text-sm font-medium transition-colors',
                      priority === p ? (p === 'urgent' ? 'border-danger bg-danger-soft text-danger' : 'border-accent bg-accent-soft text-accent-text') : 'border-line text-muted hover:text-fg',
                    )}
                  >
                    {p === 'urgent' && <Zap className="size-3.5" />}
                    {t(`supply.priority.${p}`)}
                  </button>
                ))}
              </div>
            )}
          </Field>
          <Field label={t('supply.neededBy')}>{(id) => <Input id={id} type="date" value={neededBy} onChange={(e) => setNeededBy(e.target.value)} />}</Field>
          <Field label={t('supply.noteLabel')}>{(id) => <Textarea id={id} rows={1} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('supply.notePh')} />}</Field>
        </div>
        {mode === 'hq' && <Checkbox checked={approve} onCheckedChange={setApprove} label={t('supply.approveNow')} />}
      </div>
    </Dialog>
  );
}
