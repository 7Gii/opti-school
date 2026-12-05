import { createBrowserRouter, Navigate } from 'react-router';

import { AppShell } from '../components/AppShell';
import { AccountsPage } from '../features/accounts/AccountsPage';
import { AtlasInvitationPage } from '../features/atlas/AtlasInvitationPage';
import { AtlasLoginPage } from '../features/atlas/AtlasLoginPage';
import { AtlasOperatorsPage } from '../features/atlas/AtlasOperatorsPage';
import {
  AtlasForgotPasswordPage,
  AtlasResetPasswordPage,
} from '../features/atlas/AtlasPasswordPages';
import { AtlasRatesPage } from '../features/atlas/AtlasRatesPage';
import { AtlasSchoolPage } from '../features/atlas/AtlasSchoolPage';
import { AtlasSchoolsPage } from '../features/atlas/AtlasSchoolsPage';
import { AtlasShell } from '../features/atlas/AtlasShell';
import { AtlasStoragePage } from '../features/atlas/AtlasStoragePage';
import { AtlasThemesPage } from '../features/atlas/AtlasThemesPage';
import { ForgotPasswordPage } from '../features/auth/ForgotPasswordPage';
import { LoginPage } from '../features/auth/LoginPage';
import { RequireSession } from '../features/auth/RequireSession';
import { SetPasswordPage } from '../features/auth/SetPasswordPage';
import { FeesPage } from '../features/fees/FeesPage';
import { WaiversPage } from '../features/fees/WaiversPage';
import { AcademicSettingsPage } from '../features/academics/AcademicSettingsPage';
import { AttendancePage } from '../features/academics/AttendancePage';
import { GradesPage } from '../features/academics/GradesPage';
import { ResultsPage } from '../features/academics/ResultsPage';
import { ExpenseAnalysisPage } from '../features/expenses/ExpenseAnalysisPage';
import { ExpensesPage } from '../features/expenses/ExpensesPage';
import { ExpenseTypesPage } from '../features/expenses/ExpenseTypesPage';
import { CashPage } from '../features/payments/CashPage';
import { QuickPaymentPage } from '../features/payments/QuickPaymentPage';
import { ReceiptsPage } from '../features/payments/ReceiptsPage';
import { RecoveryPage } from '../features/recovery/RecoveryPage';
import { HomePage } from '../features/home/HomePage';
import { PlaceholderPage } from '../features/placeholder/PlaceholderPage';
import { RegisterPage } from '../features/register/RegisterPage';
import { StructurePage } from '../features/structure/StructurePage';
import { AdvancesPage } from '../features/payroll/AdvancesPage';
import { PayrollPage } from '../features/payroll/PayrollPage';
import { StaffPage } from '../features/staff/StaffPage';
import { ClockHistoryPage } from '../features/clock/ClockHistoryPage';
import { ClockQrPage } from '../features/clock/ClockQrPage';
import { ClockScanPage } from '../features/clock/ClockScanPage';
import { MyClockPage } from '../features/clock/MyClockPage';
import { HrRulesPage } from '../features/hr/HrRulesPage';
import { RuleChangesPage } from '../features/hr/RuleChangesPage';
import { SchedulesPage } from '../features/hr/SchedulesPage';
import { MandatesPage } from '../features/mandates/MandatesPage';
import { CanteenDayPage } from '../features/canteen/CanteenDayPage';
import { CanteenSubscriptionsPage } from '../features/canteen/CanteenSubscriptionsPage';
import { CanteenTariffsPage } from '../features/canteen/CanteenTariffsPage';
import { ParentReportsPage } from '../features/canteen/ParentReportsPage';
import { FleetPage } from '../features/transport/FleetPage';
import { GalleryPage } from '../features/gallery/GalleryPage';
import { RoutesPage } from '../features/transport/RoutesPage';
import { TransportPage } from '../features/transport/TransportPage';
import { ConditionalPassesPage } from '../features/students/ConditionalPassesPage';
import { EnrollmentPage } from '../features/students/EnrollmentPage';
import { ImportPage } from '../features/students/ImportPage';
import { ReenrollmentPage } from '../features/students/ReenrollmentPage';
import { StudentPage } from '../features/students/StudentPage';
import { StudentsPage } from '../features/students/StudentsPage';
import { MessagingSettingsPage } from '../features/settings/MessagingSettingsPage';
import { SchoolSettingsPage } from '../features/settings/SchoolSettingsPage';
import { SettingsPage } from '../features/settings/SettingsPage';
import { NAV_ITEMS } from './navigation';

export const router = createBrowserRouter([
  // Atlas, the console of the platform operators, stands outside the shell of the schools.
  { path: 'atlas/login', element: <AtlasLoginPage /> },
  { path: 'atlas/invitation', element: <AtlasInvitationPage /> },
  { path: 'atlas/forgot-password', element: <AtlasForgotPasswordPage /> },
  { path: 'atlas/reset-password', element: <AtlasResetPasswordPage /> },
  {
    path: 'atlas',
    element: <AtlasShell />,
    children: [
      { index: true, element: <AtlasSchoolsPage /> },
      { path: 'schools/:schoolId', element: <AtlasSchoolPage /> },
      { path: 'themes', element: <AtlasThemesPage /> },
      { path: 'rates', element: <AtlasRatesPage /> },
      { path: 'storage', element: <AtlasStoragePage /> },
      { path: 'operators', element: <AtlasOperatorsPage /> },
    ],
  },
  { path: 'login', element: <LoginPage /> },
  // Address of the sign-in of one school, sent in its e-mails (decision of 05/12/2026).
  { path: 'ecole/:code', element: <LoginPage /> },
  { path: 'register', element: <RegisterPage /> },
  { path: 'forgot-password', element: <ForgotPasswordPage /> },
  { path: 'set-password', element: <SetPasswordPage /> },
  {
    // The school screens open to a signed-in account only.
    element: <RequireSession />,
    children: [
      // The screen of the entrance shows the QR code of the day full screen, without the shell.
      { path: 'clock/qr', element: <ClockQrPage /> },
      {
        element: <AppShell />,
        children: [
          { index: true, element: <HomePage /> },
          { path: 'settings', element: <SettingsPage /> },
          { path: 'settings/school', element: <SchoolSettingsPage /> },
          { path: 'settings/messaging', element: <MessagingSettingsPage /> },
          { path: 'classes', element: <StructurePage /> },
          { path: 'fees', element: <FeesPage /> },
          { path: 'fees/waivers', element: <WaiversPage /> },
          { path: 'payments', element: <QuickPaymentPage /> },
          { path: 'payments/receipts', element: <ReceiptsPage /> },
          { path: 'payments/cash', element: <CashPage /> },
          { path: 'recovery', element: <RecoveryPage /> },
          { path: 'expenses', element: <ExpensesPage /> },
          { path: 'expenses/analysis', element: <ExpenseAnalysisPage /> },
          { path: 'expenses/types', element: <ExpenseTypesPage /> },
          { path: 'staff', element: <StaffPage /> },
          { path: 'payroll', element: <PayrollPage /> },
          { path: 'payroll/advances', element: <AdvancesPage /> },
          { path: 'clock', element: <MyClockPage /> },
          { path: 'clock/scan', element: <ClockScanPage /> },
          { path: 'clock/history', element: <ClockHistoryPage /> },
          { path: 'hr', element: <HrRulesPage /> },
          { path: 'hr/schedules', element: <SchedulesPage /> },
          { path: 'hr/changes', element: <RuleChangesPage /> },
          { path: 'mandates', element: <MandatesPage /> },
          { path: 'accounts', element: <AccountsPage /> },
          { path: 'canteen', element: <CanteenDayPage /> },
          { path: 'canteen/subscriptions', element: <CanteenSubscriptionsPage /> },
          { path: 'canteen/reports', element: <ParentReportsPage /> },
          { path: 'canteen/tariffs', element: <CanteenTariffsPage /> },
          { path: 'transport', element: <TransportPage /> },
          { path: 'transport/routes', element: <RoutesPage /> },
          { path: 'transport/fleet', element: <FleetPage /> },
          { path: 'gallery', element: <GalleryPage /> },
          // Former address of the services, before the canteen and the transport had theirs.
          { path: 'services', element: <Navigate to="/canteen" replace /> },
          { path: 'students', element: <StudentsPage /> },
          { path: 'students/new', element: <EnrollmentPage /> },
          { path: 'students/import', element: <ImportPage /> },
          { path: 'students/reenrollment', element: <ReenrollmentPage /> },
          { path: 'students/conditional-passes', element: <ConditionalPassesPage /> },
          { path: 'academics', element: <GradesPage /> },
          { path: 'academics/results', element: <ResultsPage /> },
          { path: 'academics/attendance', element: <AttendancePage /> },
          { path: 'academics/settings', element: <AcademicSettingsPage /> },
          { path: 'students/:studentId', element: <StudentPage /> },
          // Former address of the appearance page.
          { path: 'appearance', element: <Navigate to="/settings" replace /> },
          ...NAV_ITEMS.filter((item) => item.plannedLot).map((item) => ({
            path: item.path.slice(1),
            element: <PlaceholderPage lot={item.plannedLot ?? ''} />,
          })),
        ],
      },
    ],
  },
]);
