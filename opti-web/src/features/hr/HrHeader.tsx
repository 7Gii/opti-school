import { PageHeader } from '../../components/PageHeader';

/** Title and tabs of the HR screens: rules, schedules, history of the changes. */
export function HrHeader({ titleKey, introKey }: { titleKey: string; introKey: string }) {
  return (
    <PageHeader
      titleKey={titleKey}
      introKey={introKey}
      tabsLabelKey="hr.tabs.label"
      tabs={[
        { to: '/hr', labelKey: 'hr.tabs.rules', end: true },
        { to: '/hr/schedules', labelKey: 'hr.tabs.schedules' },
        { to: '/hr/changes', labelKey: 'hr.tabs.changes' },
      ]}
    />
  );
}
