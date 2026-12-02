import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ShieldCheck, Smartphone } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/misc';
import { ApiError, post } from '@/lib/api';
import { useSession } from '@/lib/session';
import { AuthLayout } from './AuthLayout';

/** Two-step sign-in: verify an enabled authenticator, or set one up when the role requires it. */
export function MfaPage() {
  const { t } = useTranslation();
  const { data: s, isLoading } = useSession();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [setup, setSetup] = useState<{ secret: string; qr: string } | null>(null);
  const enrol = !!s?.mfa?.enrolmentRequired || (!!s?.user && !s.mfa?.enabled);

  const start = useMutation({ mutationFn: () => post<{ secret: string; qr: string }>('/api/auth/mfa/setup'), onSuccess: setSetup, meta: { silent: true } });
  useEffect(() => {
    if (s?.user && !s.mfa?.enabled && !setup && !start.isPending) start.mutate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s?.user, s?.mfa?.enabled]);

  if (isLoading) return null;
  if (!s?.user) return <Navigate to="/signin" replace />;
  if (s.mfa?.enabled && s.mfa.verified && !s.mfa.enrolmentRequired) return <Navigate to="/" replace />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await post(enrol ? '/api/auth/mfa/confirm' : '/api/auth/mfa/verify', { code });
      await qc.invalidateQueries({ queryKey: ['session'] });
      navigate('/', { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('errors.generic'));
      setCode('');
    }
  };

  return (
    <AuthLayout>
      <div className="mb-6 grid size-12 place-items-center rounded-2xl bg-accent-soft text-accent-text">{enrol ? <Smartphone className="size-6" /> : <ShieldCheck className="size-6" />}</div>
      <h1 className="text-[26px] font-semibold tracking-[-0.02em]">{enrol ? t('mfa.setupTitle') : t('mfa.verifyTitle')}</h1>
      <p className="mt-1.5 text-sm text-muted">{enrol ? t('mfa.setupBody') : t('mfa.verifyBody')}</p>
      {enrol && (
        <div className="mt-6 flex items-center gap-5 rounded-2xl border border-line bg-surface p-4">
          {setup ? <img src={setup.qr} alt={t('mfa.qrAlt')} className="size-[132px] rounded-lg bg-white p-1.5" /> : <Skeleton className="size-[132px]" />}
          <div className="grid min-w-0 gap-1.5 text-sm">
            <p className="font-medium">{t('mfa.scan')}</p>
            <p className="text-xs text-muted">{t('mfa.manual')}</p>
            <code className="break-all rounded-lg bg-surface-2 px-2 py-1.5 text-xs tabular">{setup?.secret ?? '…'}</code>
          </div>
        </div>
      )}
      <form onSubmit={submit} className="mt-6 grid gap-4">
        <Field label={t('mfa.code')} error={error ?? undefined}>
          {(id, d) => (
            <Input
              id={id}
              aria-describedby={d}
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
              className="h-12 text-center text-xl font-semibold tracking-[0.5em] tabular"
              autoFocus
              aria-invalid={!!error || undefined}
            />
          )}
        </Field>
        <Button type="submit" variant="primary" size="lg" disabled={code.length !== 6}>
          {enrol ? t('mfa.turnOn') : t('mfa.verify')}
        </Button>
        <Button
          type="button"
          variant="ghost"
          onClick={async () => {
            await post('/api/auth/logout');
            qc.clear();
            navigate('/signin');
          }}
        >
          {t('auth.signOut')}
        </Button>
      </form>
    </AuthLayout>
  );
}
