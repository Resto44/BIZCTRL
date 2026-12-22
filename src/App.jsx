import React, { lazy, Suspense } from 'react';
import GoogleAnalytics from '@/components/AnalyticsConsent';
import TikTokPixel from '@/components/TikTokPixel';
import {recoverModuleLoad} from '@/lib/moduleLoadRecovery';
import {withStartupDeadline} from '@/lib/startupReadDeadline';
import StartupLoadingScene from '@/components/StartupLoadingScene';
import RouteLoadingFallback from '@/components/RouteLoadingFallback';
import { hasERPWorkspaceMounted } from '@/lib/erpBootDisplayState';
import {verifiedERPRootHome} from '@/lib/rootEntryDecision';
import { QueryClientProvider } from '@tanstack/react-query'
import { queryClientInstance } from '@/lib/query-client'
import { BrowserRouter as Router, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import Navigate from '@/components/layout/WorkspaceNavigate';
import PageNotFound from './lib/PageNotFound';
import { AuthProvider, useAuth } from '@/lib/AuthContext';
import UserNotRegisteredError from '@/components/UserNotRegisteredError';
import { LanguageProvider, useLanguage } from '@/lib/LanguageContext';
import { SubscriptionProvider, useSubscription } from '@/lib/SubscriptionContext';
import { RoleProvider } from '@/lib/RoleContext';
import RoleGuard from '@/components/rbac/RoleGuard';
import ERPRoleGuard from '@/components/rbac/ERPRoleGuard';
import { TenantProvider, useTenant } from '@/lib/TenantContext';
import { BranchScopeProvider } from '@/lib/BranchScopeContext';
import { RetailInventoryScopeProvider } from '@/lib/RetailInventoryScopeContext';
const RetailInventoryRoute = lazy(() => import('@/components/retail-inventory/RetailInventoryRoute'));
import { WorkspaceCustomizationProvider } from '@/lib/WorkspaceCustomizationContext';
import { SalesClosingCustomizationProvider } from '@/lib/SalesClosingCustomizationContext';
import { BusinessModeProvider } from '@/lib/BusinessModeContext';
import { NotificationProvider } from '@/lib/NotificationContext';
import { useRole, ROLES, ROLE_HOME, NON_OWNER_ROLES } from '@/lib/RoleContext';
import { Toaster } from 'sonner';
import { supabase } from '@/api/supabaseClient';

// Public/customer entry does not need the authenticated sidebar, tour or alerts.
const AppLayout = lazy(() => import('@/components/layout/AppLayout'));
import PaywallScreen from '@/components/subscription/PaywallScreen';
import FeatureRouteGuard from '@/components/subscription/FeatureRouteGuard';
import SubscriptionErrorBoundary from '@/components/subscription/SubscriptionErrorBoundary';

// Load the four control tabs together on first use so switching between them
// never requests another route chunk. Other portals do not download POS code.
let retailControlModule;
const loadRetailControl = () => retailControlModule ||= import('@/pages/retail/pos/controlRoutes');
const POSExecutiveDashboard = lazy(() => loadRetailControl().then(module => ({ default: module.POSExecutiveDashboard })));
const POSBranchDevices = lazy(() => loadRetailControl().then(module => ({ default: module.POSBranchDevices })));
const POSTerminalAccount = lazy(() => loadRetailControl().then(module => ({ default: module.POSTerminalAccount })));
const POSAuditCenter = lazy(() => loadRetailControl().then(module => ({ default: module.POSAuditCenter })));
const RetailCashier = lazy(() => import('@/pages/retail/pos/RetailCashier'));
const CustomerDisplay = lazy(() => import('@/pages/retail/pos/CustomerDisplay'));
const RestaurantCustomerDisplay = lazy(() => import('@/pages/restaurant/RestaurantCustomerDisplay'));
const RestaurantPOS = lazy(() => import('@/pages/restaurant/RestaurantPOS'));
const KitchenDisplayERP = lazy(() => import('@/pages/restaurant/KitchenDisplayERP'));
const PrinterManagementERP = lazy(() => import('@/pages/PrinterManagementERP'));
const CustomerTrackingDisplay = lazy(() => import('@/pages/restaurant/CustomerTrackingDisplay'));
import RetailPOSPortalGuard from '@/components/retail-pos/RetailPOSPortalGuard';
import UniversalTouchPOSRoute from '@/components/pos-touch/UniversalTouchPOSRoute';

// ── Lazy-loaded pages (code splitting) ───────────────────────────────────────
const Dashboard           = lazy(() => import('./pages/Dashboard'));
// Legacy role portals removed — replaced by ERP dashboards
const ExecutiveCommandCenter = lazy(() => import('./pages/ExecutiveCommandCenter'));
const OwnerDashboard         = lazy(() => import('./pages/OwnerDashboard'));
const CashRegisterCenter     = lazy(() => import('./pages/CashRegisterCenter'));
// Legacy dashboard variants removed — canonical ERP pages used instead
const PromotionsV2           = lazy(() => import('./pages/PromotionsV2'));
const LoyaltyProgramV2       = lazy(() => import('./pages/LoyaltyProgramV2'));
const DriverManagement       = lazy(() => import('./pages/DriverManagement'));
const CustomerManagement     = lazy(() => import('./pages/CustomerManagement'));
const BranchCommandCenter    = lazy(() => import('./pages/BranchCommandCenter'));
const InventoryCommandCenter = lazy(() => import('./pages/InventoryCommandCenter'));
const SmartAlertCenter       = lazy(() => import('./pages/SmartAlertCenter'));
const AIBusinessCopilot      = lazy(() => import('./pages/AIBusinessCopilot'));
const BICenter               = lazy(() => import('./pages/BICenter'));

const Sales               = lazy(() => import('./pages/Sales'));
const SalesInvoices       = lazy(() => import('./pages/SalesInvoices'));
const Purchases           = lazy(() => import('./pages/Purchases'));
const Expenses            = lazy(() => import('@/pages/Expenses'));
const ProductManagement   = lazy(() => import('@/pages/ProductManagement'));
const BrandAnalyticsPage  = lazy(() => import('@/pages/BrandAnalyticsPage'));
const Inventory           = lazy(() => import('@/pages/Inventory'));
const InventoryTransfer   = lazy(() => import('@/pages/InventoryTransfer'));
const InventoryWaste      = lazy(() => import('@/pages/InventoryWaste'));
const InventoryForecast   = lazy(() => import('@/pages/InventoryForecast'));

const Suppliers           = lazy(() => import('@/pages/Suppliers'));
const PurchaseOrders      = lazy(() => import('@/pages/PurchaseOrders'));
const ProcurementDashboard = lazy(() => import('@/pages/ProcurementDashboard'));
const EnterprisePurchaseCommandCenter = lazy(() => import('@/pages/EnterprisePurchaseCommandCenter'));
const SupplierLedger      = lazy(() => import('@/pages/SupplierLedger'));

const Reports             = lazy(() => import('@/pages/Reports'));
const SalesDashboard      = lazy(() => import('@/pages/SalesDashboard'));
const ProfitLoss          = lazy(() => import('@/pages/ProfitLoss'));
const CashFlow            = lazy(() => import('@/pages/CashFlow'));
const OracleAnalytics     = lazy(() => import('@/pages/OracleAnalytics'));
const BalanceSheet        = lazy(() => import('@/pages/BalanceSheet'));
const BranchAnalytics     = lazy(() => import('@/pages/BranchAnalytics'));
const CEODashboard        = lazy(() => import('@/pages/CEODashboard'));
const PriceOptimization   = lazy(() => import('@/pages/PriceOptimization'));
const ActivityLogs        = lazy(() => import('@/pages/ActivityLogs'));
const ScheduledReports    = lazy(() => import('@/pages/ScheduledReports'));

const EmployeeManagementCenter = lazy(() => import('@/pages/EmployeeManagementCenter'));
const EmployeeControl     = lazy(() => import('@/pages/EmployeeControl'));
const EmployeeAttendance  = lazy(() => import('@/pages/EmployeeAttendance'));
const Payroll             = lazy(() => import('@/pages/Payroll'));

const Treasury            = lazy(() => import('@/pages/Treasury'));
const CustomerPortal = lazy(() => import('@/pages/CustomerPortal'));
const PartnerPortal = lazy(() => import('@/pages/PartnerPortal'));
const SponsorTreasury     = lazy(() => import('@/pages/SponsorTreasury'));
const DebtManagement      = lazy(() => import('@/pages/DebtManagement'));
const NetworkManagement   = lazy(() => import('@/pages/NetworkManagement'));

const LoyaltyProgram      = lazy(() => import('@/pages/LoyaltyProgram'));

const SettingsPage        = lazy(() => import('@/pages/SettingsPage'));
const FinanceTaxSettings  = lazy(() => import('@/pages/FinanceTaxSettings'));
const UsersAccessSettings = lazy(() => import('@/pages/UsersAccessSettings'));
const AutomationSecuritySettings = lazy(() => import('@/pages/AutomationSecuritySettings'));
const CustomizeWorkspace  = lazy(() => import('@/pages/CustomizeWorkspace'));
const BrandSettings       = lazy(() => import('@/pages/BrandSettings'));
const BranchManagement    = lazy(() => import('@/pages/BranchManagement'));
const RolePermissionCenter = lazy(() => import('@/pages/RolePermissionCenter'));
const RestaurantManager   = lazy(() => import('@/pages/RestaurantManager'));

const EnterpriseCategoryManager = lazy(() => import('@/components/categories/CategoryManager'));
const ApprovalPolicy      = lazy(() => import('@/pages/ApprovalPolicy'));
const OwnerApprovalCenter = lazy(() => import('@/pages/OwnerApprovalCenter'));
const SalesClosingCustomization = lazy(() => import('@/pages/SalesClosingCustomization'));
const SalesSourceManagement = lazy(() => import('@/pages/SalesSourceManagement'));
const TelegramSettings    = lazy(() => import('@/pages/TelegramSettings'));
const Billing             = lazy(() => import('@/pages/Billing'));
const Support             = lazy(() => import('@/pages/Support'));
const Help = lazy(() => import('@/pages/Help'));
const PlatformOwnerPortal = lazy(() => import('@/pages/PlatformOwnerPortal'));
const PlatformOwnerLogin  = lazy(() => import('@/pages/PlatformOwnerLogin'));
const PlatformOwnerPasswordChange = lazy(() => import('@/pages/PlatformOwnerPasswordChange'));

const Tasks               = lazy(() => import('@/pages/Tasks'));
const NotificationCenter  = lazy(() => import('@/pages/NotificationCenter'));
const StaffUpload         = lazy(() => import('@/pages/StaffUpload'));
const StaffInvitations    = lazy(() => import('@/pages/StaffInvitations'));

const Onboarding          = lazy(() => import('@/pages/Onboarding'));

// ── Retail Mode Exclusive Modules ────────────────────────────────────────────
const BarcodeScanner      = lazy(() => import('@/pages/retail/BarcodeScanner'));
const SKUManagement       = lazy(() => import('@/pages/retail/SKUManagement'));
const ProductVariants     = lazy(() => import('@/pages/retail/ProductVariants'));
const BatchTracking       = lazy(() => import('@/pages/retail/BatchTracking'));
const ExpiryTracking      = lazy(() => import('@/pages/retail/ExpiryTracking'));
const SerialNumbers       = lazy(() => import('@/pages/retail/SerialNumbers'));

// Load marketing, policies and registration only on their own routes.
const LandingPage = lazy(() => import('@/pages/LandingPage'));
const PublicDemoCatalog = lazy(() => import('@/pages/PublicDemoCatalog'));
const TermsPage = lazy(() => import('@/pages/PublicPages').then(m => ({ default: m.TermsPage })));
const PrivacyPage = lazy(() => import('@/pages/PublicPages').then(m => ({ default: m.PrivacyPage })));
const RefundPage = lazy(() => import('@/pages/PublicPages').then(m => ({ default: m.RefundPage })));
const ContactPage = lazy(() => import('@/pages/PublicPages').then(m => ({ default: m.ContactPage })));
// AuthPage removed — replaced by ERPLogin
import ERPLogin               from '@/pages/ERPLogin';
const ERPRegister = lazy(() => import('@/pages/ERPRegister'));
const BillingVisualHarness = import.meta.env.DEV ? lazy(() => import('@/pages/dev/BillingVisualHarness')) : null;
// Legacy invite pages removed — all redirected to ERP portals

// ── Legacy pages removed — replaced by ERP portals ─────────────────────────
// ── NEW ERP Multi-Tenant Portals ─────────────────────────────────────────────
const ManagerDashboardERP   = lazy(() => import('@/pages/ManagerDashboardERP'));
const EmployeeDashboardERP  = lazy(() => import('@/pages/EmployeeDashboardERP'));
const SupplierPortalERP     = lazy(() => import('@/pages/SupplierPortalERP'));
const DriverDashboardERP    = lazy(() => import('@/pages/DriverDashboardERP'));
const PortalOrderDispatch    = lazy(() => import('@/pages/PortalOrderDispatch'));

// ── Shared page loading fallback ─────────────────────────────────────────────
const PageLoader = () => {
  const { lang = 'en' } = useLanguage();
  const [stalled, setStalled] = React.useState(false);
  React.useEffect(() => {
    const handle = setTimeout(() => setStalled(true), 12000);
    return () => clearTimeout(handle);
  }, []);
  if (stalled) {
    const copy = lang === 'fa'
      ? { title: 'بارگذاری برنامه متوقف شده', hint: 'ممکن است اتصال یا فایل‌های نسخه جدید در مرورگر گیر کرده باشند. معلومات شما تغییر نکرده است.', retry: 'بارگذاری دوباره', login: 'صفحه ورود' }
      : lang === 'ar'
        ? { title: 'توقف تحميل التطبيق', hint: 'قد يكون الاتصال أو تحميل ملفات الإصدار الجديد عالقاً. لم تتغير بياناتك.', retry: 'إعادة التحميل', login: 'صفحة الدخول' }
        : { title: 'App loading has stalled', hint: 'The connection or new app files may be stuck. Your records have not been changed.', retry: 'Reload app', login: 'Sign-in page' };
    return <div role="alert" data-testid="erp-startup-stalled" className="flex min-h-dvh w-full items-center justify-center bg-background p-5">
      <div className="w-full max-w-sm rounded-xl border bg-card p-5 text-center shadow-sm">
        <h2 className="text-base font-bold">{copy.title}</h2>
        <p className="mt-2 text-sm text-muted-foreground">{copy.hint}</p>
        <div className="mt-4 flex flex-wrap justify-center gap-2">
          <button type="button" className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground" onClick={() => window.location.reload()}>{copy.retry}</button>
          <a className="rounded-lg border px-4 py-2 text-sm font-semibold" href={`/erp-login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`}>{copy.login}</a>
        </div>
      </div>
    </div>;
  }
  // Branded full-viewport splash is permitted only before the ERP shell has ever mounted.
  // Internal lazy route changes must never flash the launch scene or shrink to 52svh.
  return !hasERPWorkspaceMounted()
    ? <StartupLoadingScene lang={lang} />
    : <RouteLoadingFallback fullPage />;
};

// Reuse the same CSS-only visual for ERP auth / restaurant / subscription reads,
// without changing any request deadline, permission check or redirect.
function StartupGateLoader() {
  const { lang = 'en' } = useLanguage();
  return hasERPWorkspaceMounted()
    ? <RouteLoadingFallback fullPage />
    : <StartupLoadingScene lang={lang} />;
}

// Never mistake an unavailable authorization read for an empty business or
// expired subscription. Provide a retry without clearing local user preferences.
function PortalStartupRecovery({ onRetry }) {
  const { lang } = useLanguage();
  const copy = lang === 'ar'
    ? { title: 'تعذر تحميل بوابة ERP', detail: 'تعذر التحقق من بيانات المؤسسة أو الاشتراك. لم تتغير صلاحياتك أو بياناتك.', retry: 'إعادة المحاولة' }
    : lang === 'fa'
      ? { title: 'بارگذاری پورتل ERP انجام نشد', detail: 'تأیید رستوران یا اشتراک از سرور موفق نبود. اطلاعات و صلاحیت شما تغییر نکرده است.', retry: 'تلاش دوباره' }
      : { title: 'ERP portal temporarily unavailable', detail: 'Business or subscription verification did not complete. Your data and permissions are unchanged.', retry: 'Retry connection' };
  return (
    <main role="alert" className="flex min-h-[60dvh] flex-col items-center justify-center gap-3 p-6 text-center">
      <p className="text-base font-bold text-foreground">{copy.title}</p>
      <p className="max-w-md text-sm text-muted-foreground">{copy.detail}</p>
      <button type="button" onClick={() => onRetry?.()} className="min-h-11 rounded-xl bg-primary px-5 py-2 text-sm font-bold text-primary-foreground">{copy.retry}</button>
    </main>
  );
}

// ── Route-level error boundary ────────────────────────────────────────────────
class RouteErrorBoundary extends React.Component {
  constructor(props) { super(props); this.state = { hasError: false, error: null }; }
  static getDerivedStateFromError(error) { return { hasError: true, error }; }
  componentDidCatch(error, info) {
    if (recoverModuleLoad(error)) return;
    console.error('[RouteErrorBoundary]', error, info);
    try {
      sessionStorage.setItem('bizctrl:last-route-error', JSON.stringify({
        message: error?.message || String(error),
        path: window.location.pathname,
        occurredAt: new Date().toISOString(),
      }));
    } catch {
      // Diagnostics must never replace the original recovery screen.
    }
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="flex flex-col items-center justify-center min-h-[50vh] text-center p-8">
          <p className="text-muted-foreground mb-4">This page failed to load.</p>
          <button
            className="px-4 py-2 bg-primary text-primary-foreground rounded-md text-sm font-medium"
            onClick={() => window.location.reload()}
          >Try Again</button>
          {this.state.error?.message ? (
            <p className="mt-4 max-w-lg break-words text-xs text-muted-foreground" role="alert">
              {this.state.error.message}
            </p>
          ) : null}
        </div>
      );
    }
    return this.props.children;
  }
}

// ── Onboarding gate ───────────────────────────────────────────────────────────
function OnboardingGate({ children }) {
  const { restaurants, loadingRestaurants, restaurantLoadError, refetchRestaurants } = useTenant();
  const { user, isLoadingAuth } = useAuth();
  const location = window.location;

  // Block rendering until both auth AND restaurant data are ready
  if (isLoadingAuth || loadingRestaurants) {
    return (
      <StartupGateLoader />
    );
  }

  if (restaurantLoadError) return <PortalStartupRecovery onRetry={refetchRestaurants} />;

  // Non-owner ERP roles must never be redirected to onboarding
  const restrictedRole = NON_OWNER_ROLES.has(user?.role);
  if (restrictedRole) return children;

  const isOwner = user?.role === ROLES.OWNER || !user?.role;
  const needsOnboarding = isOwner && restaurants.length === 0;
  const onOnboardingPage = location.pathname === '/onboarding';

  if (needsOnboarding && !onOnboardingPage) return <Navigate to="/onboarding" replace />;
  if (!needsOnboarding && onOnboardingPage) return <Navigate to="/owner-command-center" replace />;

  return children;
}

// Employees use their personal workspace, never the manager kiosk or task editor.
function EmployeeWorkspaceRoute({ children }) {
  const { role } = useRole();
  return role === ROLES.EMPLOYEE ? <EmployeeDashboardERP /> : children;
}

// ── Role-based home redirect ──────────────────────────────────────────────────
function RoleHomeRedirect() {
  const navigate = useNavigate();
  const { role } = useRole();
  const { restaurants, loadingRestaurants } = useTenant();
  // Use ROLE_HOME directly — all roles now have explicit non-root paths
  const home = ROLE_HOME[role] || '/owner-command-center';

  React.useEffect(() => {
    if (loadingRestaurants) return;
    if (restaurants.length === 0) return;
    const currentPath = window.location.pathname;
    // Redirect from root or auth to the role's home page
    if (currentPath === '/' || currentPath === '/auth' || currentPath === '/erp-login' || currentPath === '/dashboard') {
      navigate(home, { replace: true });
    }
  }, [home, loadingRestaurants, navigate, restaurants.length]);
  return null;
}

// ── Subscribed routes (all protected pages) ───────────────────────────────────
const SubscribedRoutes = () => {
  const { isActive, loading, error: subscriptionError, summary, refresh } = useSubscription();
  const { loadingRestaurants, restaurantLoadError, refetchRestaurants } = useTenant();

  if (loading || loadingRestaurants) {
    return (
      <StartupGateLoader />
    );
  }

  if (restaurantLoadError) return <PortalStartupRecovery onRetry={refetchRestaurants} />;
  if (!isActive && subscriptionError && !summary?.found) {
    return <PortalStartupRecovery onRetry={refresh} />;
  }

  if (!isActive) {
    return (
      <Suspense fallback={<PageLoader />}>
        <Routes>
          <Route path="/onboarding" element={<Onboarding onComplete={() => window.location.replace('/owner-command-center')} />} />
          <Route element={<AppLayout />}>
            <Route path="/billing" element={<SubscriptionErrorBoundary><Billing /></SubscriptionErrorBoundary>} />
          </Route>
          <Route path="*" element={<PaywallScreen />} />
        </Routes>
      </Suspense>
    );
  }

  return (
    <RouteErrorBoundary>
    <OnboardingGate>
    <Suspense fallback={<PageLoader />}>
    <Routes>
      <Route path="/onboarding" element={<Onboarding onComplete={() => window.location.replace('/owner-command-center')} />} />
      <Route element={<AppLayout />}>
        {/* ── Primary owner dashboard (canonical entry point) ── */}
        <Route path="/owner-command-center" element={<RoleGuard permission="viewReports"><OwnerDashboard /></RoleGuard>} />

        {/* ── Legacy dashboard (manager workspace + first-time owner) ── */}
        <Route path="/dashboard" element={<RoleGuard permission="viewReports"><Dashboard /></RoleGuard>} />

        {/* ── Executive analytics view ── */}
        <Route path="/executive-command-center" element={<RoleGuard permission="viewReports"><ExecutiveCommandCenter /></RoleGuard>} />

        <Route path="/staff-upload" element={<RoleGuard permission="uploadSales"><StaffUpload /></RoleGuard>} />
        <Route path="/staff-invitations" element={<RoleGuard permission="manageUsers"><StaffInvitations /></RoleGuard>} />

        {/* ── Core Operations ── */}
        <Route path="/sales" element={<RoleGuard permission="viewSales"><Sales /></RoleGuard>} />
        <Route path="/sales/invoices" element={<RoleGuard permission="viewSales"><SalesInvoices /></RoleGuard>} />
        <Route path="/purchases" element={<RoleGuard permission="viewPurchases"><Purchases /></RoleGuard>} />
        <Route path="/expenses" element={<RoleGuard permission="viewExpenses"><Expenses /></RoleGuard>} />

        {/* ── Procurement ── */}
        <Route path="/procurement-dashboard" element={<RoleGuard permission="viewPurchases"><ProcurementDashboard /></RoleGuard>} />
        <Route path="/enterprise-purchases" element={<RoleGuard permission="viewPurchases"><EnterprisePurchaseCommandCenter /></RoleGuard>} />
        <Route path="/supplier-ledger" element={<RoleGuard permission="viewSuppliers"><SupplierLedger /></RoleGuard>} />
        <Route path="/purchase-orders" element={<RoleGuard permission="viewSuppliers"><PurchaseOrders /></RoleGuard>} />
        <Route path="/suppliers" element={<RoleGuard permission="viewSuppliers"><Suppliers /></RoleGuard>} />

        {/* ── Inventory ── */}
        <Route path="/product-management" element={<RoleGuard permission="viewInventory"><ProductManagement /></RoleGuard>} />
        <Route path="/brand-analytics" element={<ERPRoleGuard allowedRoles={['owner']}><RoleGuard permission="viewInventory"><BrandAnalyticsPage /></RoleGuard></ERPRoleGuard>} />
        <Route path="/products" element={<Navigate to="/product-management" replace />} />
        <Route path="/inventory" element={<RoleGuard permission="viewInventory"><RetailInventoryRoute page="overview" fallback={<Inventory />} /></RoleGuard>} />
        <Route path="/inventory/stock" element={<RoleGuard permission="viewInventory"><RetailInventoryRoute page="stock" /></RoleGuard>} />
        <Route path="/inventory/operations" element={<RoleGuard permission="viewInventory"><RetailInventoryRoute page="operations" /></RoleGuard>} />
        <Route path="/inventory/control" element={<RoleGuard permission="viewInventory"><RetailInventoryRoute page="control" /></RoleGuard>} />
        <Route path="/inventory-transfers" element={<RoleGuard permission="viewInventory"><RetailInventoryRoute page="operations" fallback={<InventoryTransfer />} /></RoleGuard>} />
        <Route path="/inventory-waste" element={<RoleGuard permission="viewInventory"><RetailInventoryRoute page="control" fallback={<InventoryWaste />} /></RoleGuard>} />
        <Route path="/inventory-forecast" element={<RoleGuard permission="viewInventory"><RetailInventoryRoute page="operations" fallback={<InventoryForecast />} /></RoleGuard>} />

        {/* ── Analytics & Reports ── */}
        <Route path="/reports" element={<RoleGuard permission="viewReports"><Reports /></RoleGuard>} />
        <Route path="/sales-dashboard" element={<RoleGuard permission="viewReports"><SalesDashboard /></RoleGuard>} />
        <Route path="/profit-loss" element={<RoleGuard permission="viewReports"><ProfitLoss /></RoleGuard>} />
        <Route path="/cashflow" element={<RoleGuard permission="viewReports"><FeatureRouteGuard feature="cashflow_forecast"><CashFlow /></FeatureRouteGuard></RoleGuard>} />
        <Route path="/oracle-analytics" element={<RoleGuard permission="viewReports"><FeatureRouteGuard feature="advanced_analytics"><OracleAnalytics /></FeatureRouteGuard></RoleGuard>} />
        <Route path="/balance-sheet" element={<RoleGuard permission="viewReports"><BalanceSheet /></RoleGuard>} />
        <Route path="/branch-analytics" element={<RoleGuard permission="viewReports"><FeatureRouteGuard feature="advanced_analytics"><BranchAnalytics /></FeatureRouteGuard></RoleGuard>} />
        <Route path="/ceo-dashboard" element={<RoleGuard permission="viewReports"><FeatureRouteGuard feature="advanced_analytics"><CEODashboard /></FeatureRouteGuard></RoleGuard>} />
        <Route path="/price-optimization" element={<RoleGuard permission="viewReports"><FeatureRouteGuard feature="advanced_analytics"><PriceOptimization /></FeatureRouteGuard></RoleGuard>} />
        <Route path="/activity-logs" element={<RoleGuard permission="viewActivityLogs"><ActivityLogs /></RoleGuard>} />
        <Route path="/scheduled-reports" element={<RoleGuard permission="exportPDF"><FeatureRouteGuard feature="scheduled_reports"><ScheduledReports /></FeatureRouteGuard></RoleGuard>} />

        {/* ── People ── */}
        <Route path="/employees" element={<RoleGuard permission="viewEmployees"><EmployeeManagementCenter /></RoleGuard>} />
        <Route path="/employee-control" element={<RoleGuard permission="viewEmployeeControl"><EmployeeControl /></RoleGuard>} />
        <Route path="/employee-attendance" element={<RoleGuard permission="recordAttendance"><EmployeeWorkspaceRoute><EmployeeAttendance /></EmployeeWorkspaceRoute></RoleGuard>} />
        <Route path="/staff-attendance" element={<RoleGuard permission="viewStaffAttendance"><EmployeeWorkspaceRoute><EmployeeAttendance /></EmployeeWorkspaceRoute></RoleGuard>} />
        <Route path="/payroll" element={<RoleGuard permission="viewPayroll"><Payroll /></RoleGuard>} />

        {/* ── Finance ── */}
        <Route path="/treasury" element={<RoleGuard permission="viewTreasury"><Treasury /></RoleGuard>} />
        <Route path="/wallet-banking" element={<RoleGuard permission="viewSponsorTreasury"><SponsorTreasury /></RoleGuard>} />
        <Route path="/sponsor-treasury" element={<RoleGuard permission="viewSponsorTreasury"><SponsorTreasury /></RoleGuard>} />
        <Route path="/debts" element={<RoleGuard permission="viewDebts"><DebtManagement /></RoleGuard>} />
        <Route path="/debt-management" element={<RoleGuard permission="viewDebts"><DebtManagement /></RoleGuard>} />
        <Route path="/network-management" element={<RoleGuard permission="viewNetworkAccounts"><FeatureRouteGuard feature="network_management"><NetworkManagement /></FeatureRouteGuard></RoleGuard>} />
        {/* Legacy redirects */}
        <Route path="/network-accounts" element={<RoleGuard permission="viewNetworkAccounts"><FeatureRouteGuard feature="network_management"><NetworkManagement /></FeatureRouteGuard></RoleGuard>} />
        <Route path="/network-analytics" element={<RoleGuard permission="viewNetworkAccounts"><FeatureRouteGuard feature="network_management"><NetworkManagement /></FeatureRouteGuard></RoleGuard>} />
        <Route path="/network-hub" element={<RoleGuard permission="viewNetworkAccounts"><FeatureRouteGuard feature="network_management"><NetworkManagement /></FeatureRouteGuard></RoleGuard>} />

        {/* ── Configuration ── */}
        <Route path="/settings" element={<RoleGuard permission="manageSettings"><SettingsPage /></RoleGuard>} />
        <Route path="/settings/finance" element={<RoleGuard permission="manageSettings"><FinanceTaxSettings /></RoleGuard>} />
        <Route path="/settings/access" element={<RoleGuard permission="manageSettings"><UsersAccessSettings /></RoleGuard>} />
        <Route path="/settings/automation" element={<RoleGuard permission="manageSettings"><AutomationSecuritySettings /></RoleGuard>} />
        <Route path="/customize-workspace" element={<CustomizeWorkspace />} />
        <Route path="/brand" element={<RoleGuard permission="viewBrandSettings"><BrandSettings /></RoleGuard>} />
        <Route path="/restaurants" element={<RoleGuard permission="viewBrandSettings"><RestaurantManager /></RoleGuard>} />
        <Route path="/branch-management" element={<RoleGuard permission="viewBrandSettings"><BranchManagement /></RoleGuard>} />
        <Route path="/role-permissions" element={<RoleGuard permission="manageBranches"><RolePermissionCenter /></RoleGuard>} />

        <Route path="/approval-policy" element={<RoleGuard permission="viewBrandSettings"><ApprovalPolicy /></RoleGuard>} />
        <Route path="/approval-center" element={<Navigate to="/erp-approval-center" replace />} />
        <Route path="/sales-sources" element={<RoleGuard permission="viewSales"><SalesSourceManagement /></RoleGuard>} />
        <Route path="/sales-source-management" element={<RoleGuard permission="viewSales"><SalesSourceManagement /></RoleGuard>} />
        <Route path="/sales-closing-customization" element={<RoleGuard permission="manageSettings"><SalesClosingCustomization /></RoleGuard>} />
        <Route path="/telegram-settings" element={<RoleGuard permission="viewBrandSettings"><TelegramSettings /></RoleGuard>} />
        <Route path="/billing" element={<RoleGuard permission="viewBilling"><SubscriptionErrorBoundary><Billing /></SubscriptionErrorBoundary></RoleGuard>} />
        <Route path="/notifications" element={<RoleGuard permission="viewAlerts"><NotificationCenter /></RoleGuard>} />
        <Route path="/alerts" element={<RoleGuard permission="viewAlerts"><SmartAlertCenter /></RoleGuard>} />
        <Route path="/tasks" element={<RoleGuard permission="viewTasks"><EmployeeWorkspaceRoute><Tasks /></EmployeeWorkspaceRoute></RoleGuard>} />
        <Route path="/support" element={<Support />} />
        <Route path="/super-admin" element={<Navigate to="/platform-owner/login" replace />} />

        {/* ── NEW ERP Role Portals — strict role-based access control ── */}
        <Route path="/gm-dashboard" element={<Navigate to="/manager-dashboard" replace />} />
        <Route path="/manager-dashboard" element={<ERPRoleGuard allowedRoles={['manager']}><ManagerDashboardERP /></ERPRoleGuard>} />
        <Route path="/employee-dashboard" element={<ERPRoleGuard allowedRoles={['employee']}><EmployeeDashboardERP /></ERPRoleGuard>} />
        <Route path="/supplier-portal" element={<ERPRoleGuard allowedRoles={['supplier']}><SupplierPortalERP /></ERPRoleGuard>} />
        <Route path="/driver-dashboard" element={<ERPRoleGuard allowedRoles={['driver']}><DriverDashboardERP /></ERPRoleGuard>} />
        <Route path="/portal-order-entry" element={<PortalOrderDispatch />} />
        <Route path="/erp-approval-center" element={<RoleGuard permission="manageSettings"><OwnerApprovalCenter /></RoleGuard>} />
        {/* ── Legacy role portals — redirect to new ERP dashboards ── */}
        <Route path="/employee-portal" element={<Navigate to="/employee-dashboard" replace />} />
        <Route path="/sponsor-dashboard" element={<Navigate to="/partner-portal" replace />} />
        <Route path="/customer-dashboard" element={<Navigate to="/erp-login" replace />} />

        {/* ── Enterprise Modules ── */}
        <Route path="/cash-register" element={<RoleGuard permission="viewSales"><CashRegisterCenter /></RoleGuard>} />
        <Route path="/promotions" element={<RoleGuard permission="viewSales"><PromotionsV2 /></RoleGuard>} />
        <Route path="/loyalty-v2" element={<RoleGuard permission="viewDebts"><LoyaltyProgramV2 /></RoleGuard>} />
        <Route path="/driver-management" element={<RoleGuard permission="viewEmployees"><FeatureRouteGuard feature="driver_analytics"><DriverManagement /></FeatureRouteGuard></RoleGuard>} />
        <Route path="/customer-management" element={<RoleGuard permission="viewDebts"><CustomerManagement /></RoleGuard>} />
        <Route path="/branch-command-center" element={<RoleGuard permission="viewReports"><BranchCommandCenter /></RoleGuard>} />
        <Route path="/inventory-command-center" element={<RoleGuard permission="viewInventory"><RetailInventoryRoute page="overview" fallback={<InventoryCommandCenter />} /></RoleGuard>} />
        <Route path="/smart-alerts" element={<Navigate to="/alerts" replace />} />
        <Route path="/ai-copilot" element={<RoleGuard permission="viewReports"><FeatureRouteGuard feature="ai_copilot"><AIBusinessCopilot /></FeatureRouteGuard></RoleGuard>} />
        <Route path="/bi-center" element={<RoleGuard permission="viewReports"><FeatureRouteGuard feature="advanced_analytics"><BICenter /></FeatureRouteGuard></RoleGuard>} />
        <Route path="/customer-portal" element={<RoleGuard permission="viewDebts"><Navigate to="/customer-management" replace /></RoleGuard>} />
        <Route path="/loyalty-program" element={<RoleGuard permission="viewDebts"><LoyaltyProgram /></RoleGuard>} />

        {/* ── Short aliases — redirect to new ERP dashboards ── */}
        <Route path="/employee" element={<Navigate to="/employee-dashboard" replace />} />
        <Route path="/customer" element={<Navigate to="/erp-login" replace />} />

        {/* ══════════════════════════════════════════════════════════════════════
            RETAIL MODE EXCLUSIVE ROUTES
            These routes are accessible to all authenticated users but the pages
            themselves enforce Retail Mode via useBusinessMode() guard.
        ══════════════════════════════════════════════════════════════════════ */}
        <Route path="/retail/barcode"  element={<RoleGuard permission="viewInventory"><RetailInventoryRoute page="stock" scanOnOpen fallback={<BarcodeScanner />} /></RoleGuard>} />
        <Route path="/retail/sku"      element={<RoleGuard permission="viewInventory"><SKUManagement /></RoleGuard>} />
        <Route path="/retail/variants" element={<RoleGuard permission="viewInventory"><ProductVariants /></RoleGuard>} />
        <Route path="/retail/batches"  element={<RoleGuard permission="viewInventory"><RetailInventoryRoute page="control" fallback={<BatchTracking />} /></RoleGuard>} />
        <Route path="/retail/expiry"   element={<RoleGuard permission="viewInventory"><RetailInventoryRoute page="control" fallback={<ExpiryTracking />} /></RoleGuard>} />
        <Route path="/retail/serials"  element={<RoleGuard permission="viewInventory"><SerialNumbers /></RoleGuard>} />
        <Route path="/pos" element={<RoleGuard permission="uploadSales"><UniversalTouchPOSRoute /></RoleGuard>} />
        <Route path="/pos/stock" element={<RoleGuard permission="viewInventory"><RetailInventoryRoute page="stock" /></RoleGuard>} />
        <Route path="/retail/pos-control" element={<RoleGuard permission="viewSales"><RetailPOSPortalGuard><POSExecutiveDashboard /></RetailPOSPortalGuard></RoleGuard>} />
        <Route path="/retail/pos-branches" element={<RoleGuard permission="viewSales"><RetailPOSPortalGuard><POSBranchDevices /></RetailPOSPortalGuard></RoleGuard>} />
        <Route path="/retail/pos-device" element={<RoleGuard permission="viewSales"><RetailPOSPortalGuard><POSTerminalAccount /></RetailPOSPortalGuard></RoleGuard>} />
        <Route path="/retail/pos-audit" element={<RoleGuard permission="viewSales"><RetailPOSPortalGuard><POSAuditCenter /></RetailPOSPortalGuard></RoleGuard>} />
        <Route path="/retail/cashier" element={<RoleGuard permission="uploadSales"><RetailPOSPortalGuard><RetailCashier /></RetailPOSPortalGuard></RoleGuard>} />
        <Route path="/restaurant/pos" element={<RoleGuard permission="viewSales"><RestaurantPOS /></RoleGuard>} />
        <Route path="/restaurant/kitchen" element={<RoleGuard permission="viewOrders"><KitchenDisplayERP /></RoleGuard>} />
        <Route path="/printer-management" element={<PrinterManagementERP />} />

      </Route>
      <Route path="*" element={<PageNotFound />} />
    </Routes>
    </Suspense>
    </OnboardingGate>
    </RouteErrorBoundary>
  );
};

// Legacy invitation routes may preserve a token, but can never apply a role or tenant from the browser.
function LegacyInvitationRedirect() {
  const location = useLocation();
  const query = new URLSearchParams(location.search);
  const token = query.get('token') || query.get('invite_token');
  return <Navigate to={token ? `/erp-register?token=${encodeURIComponent(token)}` : '/erp-register'} replace />;
}

// ── Platform Owner recovery callback preservation ─────────────────────────────
// Hosted Auth can return a recovery grant to the canonical root when a redirect
// is normalized. Only the server-authorized Platform Owner session is moved to
// the password-setup route; ordinary users remain on their own recovery flow.
function PlatformOwnerRecoveryCallbackRouter() {
  const platformUser = React.useRef(/** @type {string|null|undefined} */ (undefined));
  const navigate = useNavigate();
  const location = useLocation();

  React.useEffect(() => {
    let cancelled = false;
    const query = new URLSearchParams(location.search);
    const fragment = new URLSearchParams(location.hash.replace(/^#/, ''));
    const recoveryCallbackHint = query.has('code') || query.get('type') === 'recovery' || fragment.get('type') === 'recovery';

    const routeAuthorizedOwnerRecovery = async (session) => {
      if (!session?.access_token) return;
      try {
        const { data: snapshot, error } = await supabase.rpc('platform_owner_session_snapshot');
        if (!error && snapshot?.authenticated && snapshot?.authorized && !cancelled) {
          navigate('/platform-owner/new-owner-setup', { replace: true });
        }
      } catch {
        // The dedicated setup page retains its own recovery-session validation.
        // A transient callback check must never grant or remove any access.
      }
    };

    if (recoveryCallbackHint) {
      void supabase.auth.getSession().then(({ data }) => routeAuthorizedOwnerRecovery(data?.session));
    }

    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      // The platform route has no ERP provider. Drop its private queries on
      // logout or account switch, including changes made in another tab.
      const id = session?.user?.id || null;
      const switched = platformUser.current !== undefined && platformUser.current !== id;
      platformUser.current = id;
      if (event === 'SIGNED_OUT' || switched) {
        queryClientInstance.removeQueries({ queryKey: ['platform-owner'] });
        if (/^\/platform-owner(?:\/|$)/.test(location.pathname) &&
            !/^\/platform-owner\/(login|recover|new-owner-setup)(?:\/|$)/.test(location.pathname)) {
          navigate('/platform-owner/login', { replace: true });
        }
      }
      if (event === 'PASSWORD_RECOVERY') setTimeout(() => { if (!cancelled) void routeAuthorizedOwnerRecovery(session); }, 0);
    });

    return () => {
      cancelled = true;
      listener.subscription.unsubscribe();
    };
  }, [location.hash, location.search, location.pathname, navigate]);

  return null;
}

// ── Root Platform Owner entry resolution ─────────────────────────────────────
// The public landing page remains public. Only a live Supabase session that the
// server resolves to the active Platform Owner record may enter the control plane.
function RootEntryRoute() {
  const navigate = useNavigate();
  const location = useLocation();
  const checkoutPlanId = new URLSearchParams(location.search).get('checkout_plan');
  const [decision, setDecision] = React.useState('checking');
  const [attempt, setAttempt] = React.useState(0);

  React.useEffect(() => {
    let cancelled = false;

    const resolve = async () => {
      setDecision('checking');
      if (checkoutPlanId) {
        if (!cancelled) setDecision('public');
        return;
      }
      try {
        const { data: sessionData, error: sessionError } = await withStartupDeadline(supabase.auth.getSession(), 9000, 'ROOT_GET_SESSION_TIMEOUT');
        if (cancelled) return;
        if (sessionError) throw sessionError;
        const session = sessionData?.session;
        if (!session?.access_token || !session?.user?.id) {
          if (!cancelled) setDecision('public');
          return;
        }

        // A persisted browser session never selects a destination by itself. Auth
        // verifies the token first, then the server resolves the owner record.
        const { data: userData, error: userError } = await withStartupDeadline(supabase.auth.getUser(session.access_token), 9000, 'ROOT_VERIFY_USER_TIMEOUT');
        if (cancelled) return;
        if (userError) throw userError;
        if (userData?.user?.id !== session.user.id) {
          await supabase.auth.signOut({ scope: 'local' });
          if (!cancelled) setDecision('public');
          return;
        }

        // Resolve both server authorities independently. ERP users must not be
        // blocked by a transient failure of the separate Platform Owner RPC.
        // The ERP context is canonical: no browser-stored role is trusted.
        // Start the ERP read before waiting for the Owner lookup, so a
        // 9-second timeout cannot turn into two serial 9-second waits on iOS.
        const erpContextLookup = withStartupDeadline(
          supabase.rpc('erp_get_session_context'), 9000, 'ROOT_ERP_AUTHORIZATION_TIMEOUT'
        ).catch(error => ({ data: null, error }));
        const { data: snapshot, error: snapshotError } = await withStartupDeadline(supabase.rpc('platform_owner_session_snapshot'), 9000, 'ROOT_OWNER_AUTHORIZATION_TIMEOUT')
          .catch(error => ({ data: null, error }));

        // Preserve Platform Owner's priority, including MFA. The check is
        // authoritative and never inferred from client metadata or ERP role.
        if (cancelled) return;
        if (!snapshotError && snapshot?.authenticated && snapshot.authorized) {
          navigate(snapshot.mfa_required && !snapshot.mfa_verified ? '/platform-owner/login' : '/platform-owner', { replace: true });
          return;
        }

        const { data: erpContext, error: erpError } = await erpContextLookup;
        if (cancelled) return;
        const erpHome = !erpError ? verifiedERPRootHome(erpContext, ROLE_HOME) : null;
        if (erpHome) {
          navigate(erpHome, { replace: true });
          return;
        }

        // A verified live non-owner session can use the ERP login screen to
        // retry its membership check, but no ERP route is granted without a
        // successful canonical session-context result.
        if (!snapshotError && snapshot?.authenticated) {
          navigate('/erp-login', { replace: true });
          return;
        }

        // Both independent authorization lookups failed: retain a retryable
        // fail-closed screen and a direct link to the protected ERP sign-in.
        throw snapshotError || erpError || new Error('ROOT_AUTHORIZATION_UNAVAILABLE');
      } catch {
        // Do not silently downgrade a live but unresolved session to public.
        // The user may retry the authoritative authorization lookup in place.
        if (!cancelled) setDecision('authorization-error');
      }
    };

    resolve();
    return () => { cancelled = true; };
  }, [attempt, checkoutPlanId, navigate]);

  if (decision === 'checking') return <PageLoader />;
  if (decision === 'authorization-error') {
    return <main className="grid min-h-screen place-items-center bg-slate-950 p-6 text-slate-100"><section className="max-w-md rounded-2xl border border-slate-700 bg-slate-900 p-6 text-center"><h1 className="text-xl font-bold">Authorization check unavailable</h1><p className="mt-3 text-sm leading-6 text-slate-300">Your active session could not be validated for routing. No access has been granted or removed. Retry the server authorization check.</p><button type="button" className="mt-5 min-h-11 rounded-lg bg-cyan-400 px-4 py-2 text-sm font-semibold text-slate-950" onClick={() => setAttempt((value) => value + 1)}>Retry authorization check</button><p className="mt-4 text-xs text-slate-400">ERP users can open the secure login directly, without changing or resetting their account.</p><a href="/erp-login" className="mt-3 inline-flex min-h-11 items-center justify-center rounded-lg border border-slate-600 px-4 py-2 text-sm font-semibold text-white">Open ERP login / ورود به ERP</a></section></main>;
  }
  // Pricing needs the ERP identity only once the public page is selected.
  return <AuthProvider><LandingPage /></AuthProvider>;
}

// ── Authenticated app shell ───────────────────────────────────────────────────
const AuthenticatedApp = () => {
  const { isLoadingAuth, authError, user, navigateToLogin, checkUserAuth } = useAuth();
  const [timedOut, setTimedOut] = React.useState(false);

  React.useEffect(() => {
    const t = setTimeout(() => setTimedOut(true), 10000);
    return () => clearTimeout(t);
  }, []);

  // Wait for auth to finish before deciding whether to redirect. Navigation must
  // run in an effect, never during render, to avoid React state-update warnings.
  const noUser = !isLoadingAuth && !user && !authError;
  const requiresLogin = noUser || authError?.type === 'auth_required';
  React.useEffect(() => {
    if (requiresLogin) navigateToLogin();
  }, [navigateToLogin, requiresLogin]);

  if (requiresLogin) return null;

  if (isLoadingAuth && timedOut) {
    return (
      <div className="fixed inset-0 flex flex-col items-center justify-center gap-4 p-8 text-center">
        <p className="text-lg font-semibold text-foreground">App is taking too long to load</p>
        <p className="text-sm text-muted-foreground">This may be a network or session issue.</p>
        <button
          className="px-4 py-2 bg-primary text-primary-foreground rounded-md text-sm font-medium"
          onClick={checkUserAuth}
        >Retry authorization</button>
      </div>
    );
  }

  if (isLoadingAuth) {
    return (
      <StartupGateLoader />
    );
  }

  if (authError) {
    if (authError.type === 'network_unavailable') return <PortalStartupRecovery onRetry={checkUserAuth} />;
    if (authError.type === 'user_not_registered') return <UserNotRegisteredError />;
  }

  return (
    <RoleProvider>
      <TenantProvider>
        <BranchScopeProvider>
        <RetailInventoryScopeProvider>
          <SubscriptionProvider>
            <WorkspaceCustomizationProvider>
              <SalesClosingCustomizationProvider>
                <BusinessModeProvider>
                  <NotificationProvider>
                    <RoleHomeRedirect />
                    <SubscribedRoutes />
                  </NotificationProvider>
                </BusinessModeProvider>
              </SalesClosingCustomizationProvider>
            </WorkspaceCustomizationProvider>
          </SubscriptionProvider>
        </RetailInventoryScopeProvider>
        </BranchScopeProvider>
      </TenantProvider>
    </RoleProvider>
  );
};

// Install guidance only on entry pages. Mount after initial React routing, not
// inside preboot HTML, so it never interrupts the branded startup screen.
const PublicPWAInstallBanner = lazy(() => import('@/components/pwa/PWAInstallBanner'));
function PublicInstallEntry() {
  const { pathname } = useLocation();
  // The home route resolves authentication first; showing the popup there would
  // cover the branded startup during slow session checks. PublicLayout owns the
  // landing-page popup once marketing is actually rendered.
  if (pathname !== '/erp-login') return null;
  return <Suspense fallback={null}><PublicPWAInstallBanner autoOpen /></Suspense>;
}

// ── Root app ──────────────────────────────────────────────────────────────────
// Customer Portal authenticates against its own verified customer invite.
// Running the ERP AuthProvider here triggers an unrelated ERP user lookup
// (and can clear the customer's shared query cache). Protected paths retain the
// original ERP provider and all existing role/tenant guards.
function StandaloneCustomerAuthBoundary({ children }) {
  const { pathname } = useLocation();
  // These exact public routes resolve their own sessions. A protected
  // destination always mounts a fresh AuthProvider before rendering its guards.
  const path = pathname.replace(/\/+$/, '');
  // The platform console verifies its own session and MFA independently.
  if (path === '/platform-owner' || path.startsWith('/platform-owner/')) return children;
  if (pathname === '/' || ['/erp-login', '/wallet-portal', '/partner-portal'].includes(path)) return children;
  return pathname.replace(/\/+$/, '') === '/customer-portal'
    ? children
    : <AuthProvider>{children}</AuthProvider>;
}

function App() {
  return (
    <QueryClientProvider client={queryClientInstance}>
      <LanguageProvider>
        <Router>
          <GoogleAnalytics />
          <TikTokPixel />
          <StandaloneCustomerAuthBoundary>
              <PlatformOwnerRecoveryCallbackRouter />
              <Suspense fallback={<PageLoader />}>
              <Routes>
              {/* ── NEW ERP Unified Auth (primary entry points) ── */}
              <Route path="/sponsor-dashboard" element={<Navigate to="/partner-portal" replace />} />
              <Route path="/customer-portal" element={<Suspense fallback={<PageLoader />}><CustomerPortal /></Suspense>} />
              <Route path="/wallet-portal" element={<Suspense fallback={<PageLoader />}><PartnerPortal /></Suspense>} />
              <Route path="/partner-portal" element={<Suspense fallback={<PageLoader />}><PartnerPortal /></Suspense>} />
              <Route path="/erp-login" element={<ERPLogin />} />
              <Route path="/erp-register" element={<ERPRegister />} />
              <Route path="/platform-owner/login" element={<Suspense fallback={<PageLoader />}><PlatformOwnerLogin /></Suspense>} />
              <Route path="/platform-owner/recover" element={<Suspense fallback={<PageLoader />}><PlatformOwnerLogin /></Suspense>} />
              <Route path="/platform-owner/new-owner-setup" element={<Suspense fallback={<PageLoader />}><PlatformOwnerLogin /></Suspense>} />
              <Route path="/platform-owner/change-password" element={<Suspense fallback={<PageLoader />}><PlatformOwnerPasswordChange /></Suspense>} />
              <Route path="/platform-owner/*" element={<Suspense fallback={<PageLoader />}><PlatformOwnerPortal /></Suspense>} />
              {import.meta.env.DEV && BillingVisualHarness && <Route path="/__test/billing" element={<Suspense fallback={<PageLoader />}><BillingVisualHarness /></Suspense>} />}
              {/* ── Legacy auth routes — all redirect to unified ERP login ── */}
              <Route path="/auth" element={<Navigate to="/erp-login" replace />} />
              <Route path="/invite" element={<LegacyInvitationRedirect />} />
              <Route path="/manager-invite" element={<LegacyInvitationRedirect />} />
              <Route path="/auth/invite" element={<LegacyInvitationRedirect />} />
              <Route path="/auth/manager-login" element={<Navigate to="/erp-login?role=manager" replace />} />
              <Route path="/auth/activate" element={<LegacyInvitationRedirect />} />
              <Route path="/employee-invite" element={<LegacyInvitationRedirect />} />
              <Route path="/auth/employee-login" element={<Navigate to="/erp-login?role=employee" replace />} />
              <Route path="/supplier-registration" element={<LegacyInvitationRedirect />} />
              {/* ── Public marketing and policy pages ── */}
              <Route path="/" element={<RootEntryRoute />} />
              <Route path="/demo" element={<PublicDemoCatalog />} />
              <Route path="/terms" element={<TermsPage />} />
              <Route path="/privacy" element={<PrivacyPage />} />
              <Route path="/refund" element={<RefundPage />} />
              <Route path="/contact" element={<ContactPage />} />
              <Route path="/help" element={<Suspense fallback={<PageLoader />}><Help /></Suspense>} />
              <Route path="/retail/customer-display" element={<CustomerDisplay />} />
              <Route path="/restaurant/customer-display" element={<RestaurantCustomerDisplay />} />
              <Route path="/restaurant/customer-tracking" element={<CustomerTrackingDisplay />} />
              {/* All authenticated routes */}
              <Route path="*" element={<AuthenticatedApp />} />
            </Routes>
            </Suspense>
            <Toaster />
            <PublicInstallEntry />
          </StandaloneCustomerAuthBoundary>
        </Router>
      </LanguageProvider>
    </QueryClientProvider>
  );
}

export default App;
