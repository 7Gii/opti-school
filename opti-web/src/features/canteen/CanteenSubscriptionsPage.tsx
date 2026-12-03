import { hasPermission, useSession } from '../auth/session';
import { SubscriptionsPanel } from '../services/SubscriptionsPanel';
import { useActiveYear } from '../structure/structure-api';
import { CanteenHeader } from './CanteenHeader';

/** Subscriptions to the canteen and the daycare of the year (US-39). */
export function CanteenSubscriptionsPage() {
  const me = useSession((state) => state.me);
  const year = useActiveYear();
  return (
    <div className="flex flex-col gap-6">
      <CanteenHeader
        titleKey="canteen.subscriptions.title"
        introKey="canteen.subscriptions.intro"
      />
      {year ? (
        <SubscriptionsPanel
          yearId={year.schoolYearId}
          services={['CANTEEN', 'DAYCARE']}
          canManage={hasPermission(me, 'CANTEEN_MANAGE') && year.status !== 'CLOSED'}
        />
      ) : null}
    </div>
  );
}
