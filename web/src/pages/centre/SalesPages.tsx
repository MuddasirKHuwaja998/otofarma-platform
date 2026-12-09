import { useTranslation } from 'react-i18next';
import { DeliveriesBoard, SalesBoard } from '@/components/care/sales';
import { PageHeader } from '@/components/ui/misc';

/** Module 04: every hearing aid sale of the facility (brief 7). */
export function SalesPage() {
  const { t } = useTranslation();
  return (
    <div className="grid grid-cols-[minmax(0,1fr)]">
      <PageHeader eyebrow={t('facility.module.sales.title')} title={t('sales.title')} subtitle={t('sales.subtitle')} />
      <SalesBoard hq={false} />
    </div>
  );
}

/** Module 05: hearing aids on their way, ready to hand over and delivered (brief 8). */
export function DeliveriesPage() {
  const { t } = useTranslation();
  return (
    <div className="grid grid-cols-[minmax(0,1fr)]">
      <PageHeader eyebrow={t('facility.module.deliveries.title')} title={t('delivery.title')} subtitle={t('delivery.subtitle')} />
      <DeliveriesBoard hq={false} />
    </div>
  );
}
