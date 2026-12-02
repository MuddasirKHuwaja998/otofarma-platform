import { ArrowLeft, Compass } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { BrandLogo } from '@/components/layout/brand';
import { Button } from '@/components/ui/button';

export function NotFound({ standalone }: { standalone?: boolean }) {
  const { t } = useTranslation();
  const body = (
    <div className="mx-auto grid max-w-md justify-items-center gap-4 py-20 text-center">
      <div className="relative grid size-16 place-items-center rounded-3xl bg-accent-soft text-accent-text">
        <Compass className="size-7" />
        <span className="absolute -right-2 -top-2 rounded-full bg-surface px-2 py-0.5 text-[11px] font-bold text-muted shadow-sm">404</span>
      </div>
      <h1 className="text-2xl font-semibold tracking-[-0.02em]">{t('notFound.title')}</h1>
      <p className="text-sm text-muted">{t('notFound.body')}</p>
      <Button asChild variant="primary">
        <Link to="/"><ArrowLeft />{t('notFound.back')}</Link>
      </Button>
    </div>
  );
  if (!standalone) return body;
  return (
    <div className="grid min-h-dvh grid-rows-[auto_1fr] bg-bg">
      <header className="px-6 py-4"><BrandLogo /></header>
      <main className="grid place-items-center px-5">{body}</main>
    </div>
  );
}
