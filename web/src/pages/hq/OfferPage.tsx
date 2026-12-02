import { ChevronRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router-dom';
import { OfferView, useOffer } from '@/components/deals/OfferView';

export function OfferPage() {
  const { t } = useTranslation();
  const { id } = useParams();
  const { data } = useOffer(id);
  return (
    <div className="grid gap-5">
      <nav className="flex items-center gap-1.5 text-[13px] text-muted" aria-label={t('common.breadcrumb')}>
        <Link to="/hq/deals" className="hover:text-fg">{t('nav.deals')}</Link>
        <ChevronRight className="size-3.5" />
        {data && (
          <>
            <Link to={`/hq/deals/${data.deal.id}?tab=offers`} className="hover:text-fg">{data.deal.name}</Link>
            <ChevronRight className="size-3.5" />
            <span className="text-fg">v{data.version.versionNo}</span>
          </>
        )}
      </nav>
      {id && <OfferView id={id} />}
    </div>
  );
}
