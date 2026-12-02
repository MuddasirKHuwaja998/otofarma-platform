import { useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Eye, EyeOff, Sparkles } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/input';
import { Avatar } from '@/components/ui/misc';
import { ApiError, post } from '@/lib/api';
import { useSession } from '@/lib/session';
import { AuthLayout } from './AuthLayout';

export function SignInPage() {
  const { t } = useTranslation();
  const { data: session } = useSession();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  if (session?.user && !(session.mfa?.enabled && !session.mfa.verified)) return <Navigate to={params.get('next') || '/'} replace />;

  const signIn = async (e?: FormEvent, creds?: { email: string; password: string }) => {
    e?.preventDefault();
    const c = creds ?? { email, password };
    setBusy(c.email);
    setError(null);
    try {
      const res = await post<{ mfaRequired: boolean }>('/api/auth/login', c);
      await qc.invalidateQueries({ queryKey: ['session'] });
      // Only same-site paths are accepted as a return address.
      const next = params.get('next');
      const safeNext = next && next.startsWith('/') && !next.startsWith('//') ? next : '/';
      navigate(res.mfaRequired ? '/mfa' : safeNext, { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('errors.generic'));
    } finally {
      setBusy(null);
    }
  };

  return (
    <AuthLayout>
      <h1 className="text-[28px] font-semibold tracking-[-0.025em]">{t('auth.welcome')}</h1>
      <p className="mt-1.5 text-sm text-muted">{t('auth.signInSubtitle')}</p>
      <form onSubmit={signIn} className="mt-8 grid gap-4" noValidate>
        <Field label={t('auth.email')}>
          {(id) => <Input id={id} type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus />}
        </Field>
        <Field label={t('auth.password')}>
          {(id) => (
            <div className="relative">
              <Input id={id} type={show ? 'text' : 'password'} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required className="pr-10" />
              <button type="button" onClick={() => setShow((s) => !s)} className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-subtle hover:text-fg" aria-label={show ? t('auth.hidePassword') : t('auth.showPassword')}>
                {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </button>
            </div>
          )}
        </Field>
        {error && (
          <p role="alert" className="rounded-xl border border-danger/30 bg-danger-soft px-3.5 py-2.5 text-sm font-medium text-danger animate-fade-in">
            {error}
          </p>
        )}
        <Button type="submit" variant="primary" size="lg" loading={busy === email && !!email} disabled={!email || !password} className="mt-1">
          {t('auth.signIn')}
          <ArrowRight />
        </Button>
      </form>

      {session?.demo && !!session.demoAccounts?.length && (
        <div className="mt-10">
          <div className="mb-3 flex items-center gap-2">
            <Sparkles className="size-4 text-accent-text" />
            <p className="text-sm font-semibold">{t('auth.demoTitle')}</p>
          </div>
          <p className="mb-3 text-xs text-muted">{t('auth.demoBody')}</p>
          <div className="grid gap-2 sm:grid-cols-2">
            {session.demoAccounts.map((a) => (
              <button
                key={a.email}
                onClick={() => signIn(undefined, { email: a.email, password: session.demoPassword ?? '' })}
                disabled={!!busy}
                className="hover-lift group flex items-center gap-2.5 rounded-xl border border-line bg-surface px-3 py-2.5 text-left disabled:opacity-60"
              >
                <Avatar name={a.name} src={a.avatarUrl} size={34} />
                <span className="grid min-w-0 leading-tight">
                  <span className="truncate text-[13px] font-semibold">{a.name}</span>
                  <span className="line-clamp-2 text-[11.5px] text-muted">{(a.roles?.length ? a.roles : [a.role]).map((r) => t(`role.${r}`)).join(' · ')}</span>
                </span>
                {busy === a.email && <span className="ml-auto size-3.5 animate-spin rounded-full border-2 border-accent border-r-transparent" />}
              </button>
            ))}
          </div>
        </div>
      )}
    </AuthLayout>
  );
}
