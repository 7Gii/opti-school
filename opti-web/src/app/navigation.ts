import { type ComponentType } from 'react';

import {
  AcademicsIcon,
  AccountsIcon,
  CanteenIcon,
  ClassesIcon,
  ClockIcon,
  ExpensesIcon,
  FeesIcon,
  GalleryIcon,
  HomeIcon,
  HrRulesIcon,
  MandateIcon,
  PaymentsIcon,
  PayrollIcon,
  RecoveryIcon,
  StaffIcon,
  StudentsIcon,
  TransportIcon,
} from '../icons';

/**
 * The two blocks of the menu: what the school does every day, and what it sets once and comes
 * back to now and then (classes, fees, HR rules, mandates, accounts).
 */
export type NavGroup = 'DAILY' | 'SETTINGS';
export const NAV_GROUPS: NavGroup[] = ['DAILY', 'SETTINGS'];

export interface NavItem {
  path: string;
  /** Block of the menu the entry shows in; an entry without one is of every day. */
  group?: NavGroup;
  labelKey: string;
  icon: ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
  /** Permission that shows the entry; the server decides again on every call. */
  permission?: string;
  /** Lot of delivery-plan.md that brings the module; absent once the screen exists. */
  plannedLot?: string;
}

/** An entry with its place in the order of the application, before the account arranges it. */
export interface RankedNavItem extends NavItem {
  defaultRank: number;
}

// The menu is built from the permissions returned by GET /me (rules.md section 12): an entry
// without the permission, or whose module is off for the school, is not shown.
export const NAV_ITEMS: NavItem[] = [
  { path: '/', labelKey: 'nav.home', icon: HomeIcon },
  // Sections and classes: not for a driver nor a non-teaching employee, who work on no class.
  {
    path: '/classes',
    group: 'SETTINGS',
    permission: 'CLASS_READ',
    labelKey: 'nav.classes',
    icon: ClassesIcon,
  },
  {
    path: '/students',
    permission: 'STUDENT_READ',
    labelKey: 'nav.students',
    icon: StudentsIcon,
  },
  {
    path: '/fees',
    group: 'SETTINGS',
    permission: 'FEE_READ',
    labelKey: 'nav.fees',
    icon: FeesIcon,
  },
  {
    path: '/payments',
    permission: 'PAYMENT_READ',
    labelKey: 'nav.payments',
    icon: PaymentsIcon,
  },
  {
    path: '/recovery',
    permission: 'RECOVERY_READ',
    labelKey: 'nav.recovery',
    icon: RecoveryIcon,
  },
  {
    path: '/academics',
    permission: 'ACADEMICS_READ',
    labelKey: 'nav.academics',
    icon: AcademicsIcon,
  },
  {
    path: '/expenses',
    permission: 'EXPENSE_READ',
    labelKey: 'nav.expenses',
    icon: ExpensesIcon,
  },
  {
    path: '/staff',
    permission: 'STAFF_READ',
    labelKey: 'nav.staff',
    icon: StaffIcon,
  },
  {
    path: '/payroll',
    permission: 'PAYROLL_READ',
    labelKey: 'nav.payroll',
    icon: PayrollIcon,
  },
  // Every member of the staff clocks in; the office reads the history from the same entry.
  {
    path: '/clock',
    permission: 'CLOCK_SELF',
    labelKey: 'nav.clock',
    icon: ClockIcon,
  },
  {
    path: '/hr',
    group: 'SETTINGS',
    permission: 'HR_RULES_READ',
    labelKey: 'nav.hr',
    icon: HrRulesIcon,
  },
  {
    path: '/mandates',
    group: 'SETTINGS',
    permission: 'MANDATE_READ',
    labelKey: 'nav.mandates',
    icon: MandateIcon,
  },
  // Who signs in to the school and with which roles: for whoever manages the accounts.
  {
    path: '/accounts',
    group: 'SETTINGS',
    permission: 'USER_MANAGE',
    labelKey: 'nav.accounts',
    icon: AccountsIcon,
  },
  {
    path: '/canteen',
    permission: 'CANTEEN_READ',
    labelKey: 'nav.canteen',
    icon: CanteenIcon,
  },
  {
    path: '/gallery',
    permission: 'GALLERY_READ',
    labelKey: 'nav.gallery',
    icon: GalleryIcon,
  },
  // Manages the transport, or shows a driver its own routes.
  {
    path: '/transport',
    permission: 'TRANSPORT_READ',
    labelKey: 'nav.transport',
    icon: TransportIcon,
  },
];

/** Block of an entry. */
export const groupOf = (item: NavItem): NavGroup => item.group ?? 'DAILY';

/**
 * Entries the account may open, in the order it chose (US-03): the paths it ordered first, the
 * others after them in the order of the application. Hiding is left to the caller, so the
 * organiser can still list the hidden entries; so is the split in blocks: the order holds
 * inside each block.
 */
export function arrangeMenu(
  items: NavItem[],
  order: string[],
  hasPermission: (permission: string) => boolean,
): RankedNavItem[] {
  const rank = (path: string): number => {
    const index = order.indexOf(path);
    return index === -1 ? order.length : index;
  };
  return items
    .map((item, defaultRank) => ({ ...item, defaultRank }))
    .filter((item) => !item.permission || hasPermission(item.permission))
    .sort((a, b) => rank(a.path) - rank(b.path) || a.defaultRank - b.defaultRank);
}
