import { PageHeader } from '../../components/PageHeader';

/** Title and tabs of the canteen and the daycare (US-38 to US-40). */
export function CanteenHeader({ titleKey, introKey }: { titleKey: string; introKey: string }) {
  return (
    <PageHeader
      titleKey={titleKey}
      introKey={introKey}
      tabsLabelKey="canteen.tabs.label"
      tabs={[
        { to: '/canteen', labelKey: 'canteen.tabs.day', end: true },
        { to: '/canteen/subscriptions', labelKey: 'canteen.tabs.subscriptions' },
        { to: '/canteen/reports', labelKey: 'canteen.tabs.reports' },
        { to: '/canteen/tariffs', labelKey: 'canteen.tabs.tariffs' },
      ]}
    />
  );
}
