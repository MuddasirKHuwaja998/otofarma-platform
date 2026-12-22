import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/misc';
import { ApiError, get, post } from '@/lib/api';
import { firstName } from '@/lib/utils';
import { AuthLayout } from './AuthLayout';

export function InvitePage() {
  const { t } = useTranslation();
  const { token = '' } = useParams();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { data, error, isLoading } = useQuery({ queryKey: ['invite', token], queryFn: () => get<{ email: string; name: string; role: string }>(`/api/auth/invite/${token}`), retry: false });
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (password !== confirm) return setErr(t('invite.mismatch'));
    setBusy(true);
    setErr(null);
    try {
      await post('/api/auth/accept-invite', { token, password });
      await qc.invalidateQueries({ queryKey: ['session'] });
      navigate('/', { replace: true });
    } catch (e2) {
      setErr(e2 instanceof ApiError ? (e2.fields?.password ?? e2.message) : t('errors.generic'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout>
      {isLoading ? (
        <div className="grid gap-3">
          <Skeleton className="h-8 w-2/3" />
          <Skeleton className="h-4 w-full" />
        </div>
      ) : error || !data ? (
        <>
          <h1 className="text-2xl font-semibold">{t('invite.invalidTitle')}</h1>
          <p className="mt-2 text-sm text-muted">{t('invite.invalidBody')}</p>
        </>
      ) : (
        <>
          <h1 className="text-[26px] font-semibold tracking-[-0.02em]">{t('invite.title', { name: firstName(data.name) })}</h1>
          <p className="mt-1.5 text-sm text-muted">{t('invite.body', { role: t(`role.${data.role}`), email: data.email })}</p>
          <form onSubmit={submit} className="mt-8 grid gap-4">
            <Field label={t('invite.password')} hint={t('invite.passwordHint')}>
              {(id, d) => <Input id={id} aria-describedby={d} type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />}
            </Field>
            <Field label={t('invite.confirm')} error={err ?? undefined}>
              {(id, d) => <Input id={id} aria-describedby={d} type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} aria-invalid={!!err || undefined} />}
            </Field>
            <Button type="submit" variant="primary" size="lg" loading={busy} disabled={password.length < 10}>
              {t('invite.create')}
            </Button>
          </form>
        </>
      )}
    </AuthLayout>
  );
}
