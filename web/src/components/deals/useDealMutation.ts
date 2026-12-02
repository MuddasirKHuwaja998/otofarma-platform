import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ApiError } from '@/lib/api';
import i18n from '@/lib/i18n';

/**
 * Wraps a deal command: refreshes the deal, lists and home afterwards, and explains
 * blocked actions (with the unmet requirements) or conflicts (record changed) clearly.
 */
export function useDealMutation<TVars = void, TRes = unknown>(dealId: string, fn: (v: TVars) => Promise<TRes>, opts: { success?: string; onSuccess?: (r: TRes) => void } = {}) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    meta: { silent: true },
    onSuccess: (r) => {
      if (opts.success) toast.success(opts.success);
      opts.onSuccess?.(r);
    },
    onError: (e) => {
      if (!(e instanceof ApiError)) return toast.error(i18n.t('errors.generic'));
      if (e.code === 'invalid' && e.fields && Object.keys(e.fields).length) return; // shown on the form
      if (e.code === 'conflict') return toast.error(i18n.t('errors.conflict'), { description: i18n.t('errors.conflictBody') });
      const unmet = e.details?.unmet;
      if (unmet?.length) {
        return toast.error(e.message, { description: unmet.map((u) => `• ${i18n.t(`gate.${u.code}`, { defaultValue: u.message, count: u.count })}`).join('\n'), duration: 9000 });
      }
      toast.error(e.message);
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ['deal', dealId] });
      void qc.invalidateQueries({ queryKey: ['deals'] });
      void qc.invalidateQueries({ queryKey: ['home'] });
      void qc.invalidateQueries({ queryKey: ['notifications'] });
    },
  });
}
