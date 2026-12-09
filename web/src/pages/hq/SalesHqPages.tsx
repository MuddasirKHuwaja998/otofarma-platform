import { useTranslation } from 'react-i18next';
import { DeliveriesBoard, SalesBoard } from '@/components/care/sales';
import { PageHeader } from '@/components/ui/misc';

/** Head office: sales across the network, facility by facility (brief 10). */
export function SalesHqPage() {
  const { t } = useTranslation();
  return (
    <div className="grid grid-cols-[minmax(0,1fr)]">
      <PageHeader eyebrow={t('nav.contractsArea')} title={t('nav.sales')} subtitle={t('sales.subtitleHq')} />
      <SalesBoard hq />
    </div>
  );
}

/** Head office: production and deliveries across the network. */
export function DeliveriesHqPage() {
  const { t } = useTranslation();
  return (
    <div className="grid grid-cols-[minmax(0,1fr)]">
      <PageHeader eyebrow={t('nav.contractsArea')} title={t('nav.deliveries')} subtitle={t('delivery.subtitleHq')} />
      <DeliveriesBoard hq />
    </div>
  );
}
