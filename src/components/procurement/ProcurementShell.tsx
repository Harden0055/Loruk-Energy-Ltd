import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Bell,
  BookOpen,
  Building2,
  CarFront,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  FileText,
  HandCoins,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Package,
  PlusCircle,
  Receipt,
  Search,
  Settings,
  ShoppingCart,
  Sun,
  Truck,
  Users,
  X,
} from 'lucide-react';
import FireLEIcon from '../FireLEIcon';
import { useAuth } from '../../lib/auth';
import { useTheme } from '../../lib/theme';
import { ProcNavigate, ProcPage, ProcRoute } from './procNav';
import { useProcurementData } from './ProcurementContext';
import {
  getQuantityReconciliation,
  todayIso,
} from '../../lib/procurementLogic';

interface NavItemDef {
  page: ProcPage;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

interface NavGroupDef {
  id: string;
  label: string;
  items: NavItemDef[];
}

const NAV_GROUPS: NavGroupDef[] = [
  {
    id: 'overview',
    label: 'Overview',
    items: [{ page: 'overview', label: 'Dashboard', icon: LayoutDashboard }],
  },
  {
    id: 'vendors',
    label: 'Vendors',
    items: [{ page: 'vendors', label: 'Vendors', icon: Building2 }],
  },
  {
    id: 'buying',
    label: 'Buying',
    items: [
      { page: 'purchaseOrders', label: 'Purchase Orders', icon: ShoppingCart },
      { page: 'purchaseInvoices', label: 'Purchase Invoices', icon: Receipt },
      { page: 'purchaseReceipts', label: 'Purchase Receipts', icon: Package },
    ],
  },
  {
    id: 'transport',
    label: 'Transport',
    items: [
      { page: 'transporters', label: 'Transporters', icon: Truck },
      { page: 'trucks', label: 'Trucks', icon: CarFront },
      { page: 'drivers', label: 'Drivers', icon: Users },
      { page: 'loading', label: 'Loading and Dispatch', icon: Package },
    ],
  },
  {
    id: 'reconciliation',
    label: 'Reconciliation',
    items: [
      { page: 'qtyRecon', label: 'Quantity Reconciliation', icon: CheckCircle2 },
      { page: 'bankRecon', label: 'Bank Reconciliation', icon: CreditCard },
    ],
  },
  {
    id: 'payments',
    label: 'Payments',
    items: [{ page: 'payments', label: 'Payments', icon: HandCoins }],
  },
  {
    id: 'vendorAccounts',
    label: 'Vendor Accounts',
    items: [
      { page: 'vendorLedgers', label: 'Vendor Ledgers', icon: BookOpen },
      { page: 'vendorStatements', label: 'Vendor Statements', icon: FileText },
    ],
  },
  {
    id: 'reports',
    label: 'Reports',
    items: [{ page: 'reports', label: 'Reports', icon: BarChart3 }],
  },
  {
    id: 'settings',
    label: 'Settings',
    items: [{ page: 'settings', label: 'Settings', icon: Settings }],
  },
];

const PAGE_TO_NAV: Record<ProcPage, ProcPage> = {
  overview: 'overview',
  vendors: 'vendors',
  vendorDetail: 'vendors',
  purchaseOrders: 'purchaseOrders',
  purchaseOrderDetail: 'purchaseOrders',
  purchaseInvoices: 'purchaseInvoices',
  purchaseInvoiceDetail: 'purchaseInvoices',
  purchaseReceipts: 'purchaseReceipts',
  purchaseReceiptDetail: 'purchaseReceipts',
  transporters: 'transporters',
  trucks: 'trucks',
  drivers: 'drivers',
  loading: 'loading',
  loadingDetail: 'loading',
  qtyRecon: 'qtyRecon',
  bankRecon: 'bankRecon',
  payments: 'payments',
  vendorLedgers: 'vendorLedgers',
  vendorStatements: 'vendorStatements',
  reports: 'reports',
  settings: 'settings',
};

interface SearchResult {
  key: string;
  kind: string;
  label: string;
  sub?: string;
  page: ProcPage;
  params?: Record<string, any>;
  icon: React.ComponentType<{ className?: string }>;
}

export default function ProcurementShell({
  route,
  onNavigate,
  onExit,
  children,
}: {
  route: ProcRoute;
  onNavigate: ProcNavigate;
  onExit?: () => void;
  children: React.ReactNode;
}) {
  const { user, logout } = useAuth();
  const { colorMode, toggleColorMode } = useTheme();
  const {
    vendors,
    orders,
    invoices,
    receipts,
    loadingRecords,
    payments,
    settings,
  } = useProcurementData();

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [searchQuery, setSearchQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [openMenu, setOpenMenu] = useState<'notifications' | 'profile' | null>(null);
  const searchRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const activeNavPage = PAGE_TO_NAV[route.page];
  const activeGroup = NAV_GROUPS.find(g => g.items.some(i => i.page === activeNavPage));

  useEffect(() => {
    if (!activeGroup) return;
    setCollapsedGroups(prev => (prev[activeGroup.id] ? { ...prev, [activeGroup.id]: false } : prev));
  }, [activeGroup?.id]);

  useEffect(() => {
    const onClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (searchRef.current && !searchRef.current.contains(target)) setSearchFocused(false);
      if (menuRef.current && !menuRef.current.contains(target)) setOpenMenu(null);
    };
    document.addEventListener('mousedown', onClickOutside);
    return () => document.removeEventListener('mousedown', onClickOutside);
  }, []);

  const navigate: ProcNavigate = (page, params) => {
    onNavigate(page, params);
    setSidebarOpen(false);
    setSearchFocused(false);
    setSearchQuery('');
    setOpenMenu(null);
  };

  // ---------------- BREADCRUMBS ----------------
  const breadcrumbs = useMemo<{ label: string; onClick?: () => void }[]>(() => {
    const base = (label: string, page: ProcPage) => [{ label, onClick: () => navigate(page) }];
    switch (route.page) {
      case 'overview':
        return [{ label: 'Overview' }];
      case 'vendors':
        return [{ label: 'Vendors' }];
      case 'vendorDetail': {
        const vendor = vendors.find(v => v.id === route.params?.id);
        return [...base('Vendors', 'vendors'), { label: vendor?.name || 'Vendor' }];
      }
      case 'purchaseOrders':
        return [...base('Buying', 'purchaseOrders'), { label: 'Purchase Orders' }];
      case 'purchaseOrderDetail': {
        const order = orders.find(o => o.id === route.params?.id);
        return [...base('Purchase Orders', 'purchaseOrders'), { label: order?.number || 'Order' }];
      }
      case 'purchaseInvoices':
        return [...base('Buying', 'purchaseInvoices'), { label: 'Purchase Invoices' }];
      case 'purchaseInvoiceDetail': {
        const inv = invoices.find(i => i.id === route.params?.id);
        return [...base('Purchase Invoices', 'purchaseInvoices'), { label: inv?.number || 'Invoice' }];
      }
      case 'purchaseReceipts':
        return [...base('Buying', 'purchaseReceipts'), { label: 'Purchase Receipts' }];
      case 'purchaseReceiptDetail': {
        const rec = receipts.find(r => r.id === route.params?.id);
        return [...base('Purchase Receipts', 'purchaseReceipts'), { label: rec?.number || 'Receipt' }];
      }
      case 'transporters':
        return [...base('Transport', 'transporters'), { label: 'Transporters' }];
      case 'trucks':
        return [...base('Transport', 'trucks'), { label: 'Trucks' }];
      case 'drivers':
        return [...base('Transport', 'drivers'), { label: 'Drivers' }];
      case 'loading':
        return [...base('Transport', 'loading'), { label: 'Loading and Dispatch' }];
      case 'loadingDetail': {
        const rec = loadingRecords.find(l => l.id === route.params?.id);
        return [...base('Loading and Dispatch', 'loading'), { label: rec?.number || 'Loading Record' }];
      }
      case 'qtyRecon':
        return [...base('Reconciliation', 'qtyRecon'), { label: 'Quantity Reconciliation' }];
      case 'bankRecon':
        return [...base('Reconciliation', 'bankRecon'), { label: 'Bank Reconciliation' }];
      case 'payments':
        return [{ label: 'Payments' }];
      case 'vendorLedgers':
        return [...base('Vendor Accounts', 'vendorLedgers'), { label: 'Vendor Ledgers' }];
      case 'vendorStatements':
        return [...base('Vendor Accounts', 'vendorStatements'), { label: 'Vendor Statements' }];
      case 'reports':
        return [{ label: 'Reports' }];
      case 'settings':
        return [{ label: 'Settings' }];
      default:
        return [];
    }
  }, [route, vendors, orders, invoices, receipts, loadingRecords]);

  // ---------------- GLOBAL SEARCH ----------------
  const searchResults = useMemo<SearchResult[]>(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    const results: SearchResult[] = [];
    const vendorName = (id?: string) => vendors.find(v => v.id === id)?.name || 'Unknown vendor';

    vendors
      .filter(v => `${v.name} ${v.code} ${v.phone || ''} ${v.email || ''}`.toLowerCase().includes(q))
      .slice(0, 4)
      .forEach(v =>
        results.push({
          key: `v-${v.id}`,
          kind: 'Vendor',
          label: v.name,
          sub: v.code,
          page: 'vendorDetail',
          params: { id: v.id },
          icon: Building2,
        })
      );
    orders
      .filter(o => `${o.number} ${vendorName(o.vendorId)} ${o.reference || ''}`.toLowerCase().includes(q))
      .slice(0, 4)
      .forEach(o =>
        results.push({
          key: `po-${o.id}`,
          kind: 'Purchase Order',
          label: o.number,
          sub: vendorName(o.vendorId),
          page: 'purchaseOrderDetail',
          params: { id: o.id },
          icon: ShoppingCart,
        })
      );
    invoices
      .filter(i => `${i.number} ${i.supplierInvoiceNumber || ''} ${vendorName(i.vendorId)}`.toLowerCase().includes(q))
      .slice(0, 4)
      .forEach(i =>
        results.push({
          key: `inv-${i.id}`,
          kind: 'Purchase Invoice',
          label: i.number,
          sub: vendorName(i.vendorId),
          page: 'purchaseInvoiceDetail',
          params: { id: i.id },
          icon: Receipt,
        })
      );
    receipts
      .filter(r => `${r.number} ${vendorName(r.vendorId)}`.toLowerCase().includes(q))
      .slice(0, 3)
      .forEach(r =>
        results.push({
          key: `rec-${r.id}`,
          kind: 'Purchase Receipt',
          label: r.number,
          sub: vendorName(r.vendorId),
          page: 'purchaseReceiptDetail',
          params: { id: r.id },
          icon: Package,
        })
      );
    loadingRecords
      .filter(l => `${l.number} ${l.destination || ''} ${vendorName(l.vendorId)}`.toLowerCase().includes(q))
      .slice(0, 3)
      .forEach(l =>
        results.push({
          key: `ld-${l.id}`,
          kind: 'Loading Record',
          label: l.number,
          sub: l.destination || undefined,
          page: 'loadingDetail',
          params: { id: l.id },
          icon: Truck,
        })
      );
    payments
      .filter(p => `${p.number} ${p.reference || ''} ${vendorName(p.vendorId)}`.toLowerCase().includes(q))
      .slice(0, 3)
      .forEach(p =>
        results.push({
          key: `pay-${p.id}`,
          kind: 'Vendor Payment',
          label: p.number,
          sub: vendorName(p.vendorId),
          page: 'payments',
          params: {},
          icon: HandCoins,
        })
      );
    return results.slice(0, 12);
  }, [searchQuery, vendors, orders, invoices, receipts, loadingRecords, payments]);

  // ---------------- NOTIFICATIONS ----------------
  const notifications = useMemo(() => {
    const items: { key: string; title: string; sub: string; page: ProcPage; params?: any; tone: 'amber' | 'rose' | 'sky' }[] = [];
    orders
      .filter(o => o.status === 'Pending Approval')
      .forEach(o =>
        items.push({
          key: `n-po-${o.id}`,
          title: `${o.number} awaiting approval`,
          sub: `${vendors.find(v => v.id === o.vendorId)?.name || 'Vendor'} · ${settings.currency} ${Number(o.total || 0).toLocaleString()}`,
          page: 'purchaseOrderDetail',
          params: { id: o.id },
          tone: 'amber',
        })
      );
    invoices
      .filter(i => i.status === 'Pending Approval')
      .forEach(i =>
        items.push({
          key: `n-inv-${i.id}`,
          title: `${i.number} awaiting approval`,
          sub: `${vendors.find(v => v.id === i.vendorId)?.name || 'Vendor'} · ${settings.currency} ${Number(i.total || 0).toLocaleString()}`,
          page: 'purchaseInvoiceDetail',
          params: { id: i.id },
          tone: 'amber',
        })
      );
    const today = todayIso();
    invoices
      .filter(
        i =>
          ['Submitted', 'Partially Paid'].includes(i.status) &&
          !!i.dueDate &&
          i.dueDate < today &&
          Number(i.paidAmount || 0) < Number(i.total || 0) - 0.01
      )
      .slice(0, 5)
      .forEach(i =>
        items.push({
          key: `n-od-${i.id}`,
          title: `${i.number} is overdue`,
          sub: `Due ${i.dueDate} · outstanding ${settings.currency} ${(Number(i.total || 0) - Number(i.paidAmount || 0)).toLocaleString()}`,
          page: 'purchaseInvoiceDetail',
          params: { id: i.id },
          tone: 'rose',
        })
      );
    const reconRows = getQuantityReconciliation(orders, receipts, invoices, vendors);
    const discrepancies = reconRows.filter(r => r.hasDiscrepancy);
    if (discrepancies.length > 0) {
      items.push({
        key: 'n-qty',
        title: `${discrepancies.length} quantity discrepanc${discrepancies.length === 1 ? 'y' : 'ies'}`,
        sub: 'Ordered vs received vs invoiced quantities differ',
        page: 'qtyRecon',
        tone: 'amber',
      });
    }
    const pendingCount =
      payments.filter(p => p.status === 'Draft').length +
      receipts.filter(r => r.status === 'Draft').length;
    if (pendingCount > 0) {
      items.push({
        key: 'n-drafts',
        title: `${pendingCount} draft document${pendingCount === 1 ? '' : 's'} pending submission`,
        sub: 'Draft receipts or payments need to be submitted',
        page: payments.filter(p => p.status === 'Draft').length ? 'payments' : 'purchaseReceipts',
        tone: 'sky',
      });
    }
    return items;
  }, [orders, invoices, receipts, payments, vendors, settings.currency]);

  const accentStyle = {
    '--proc-accent': settings.brandAccent || '#34D399',
  } as React.CSSProperties;

  const goSearch = (result: SearchResult) => {
    navigate(result.page, result.params);
  };

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full">
      <div className="flex items-center justify-between px-4 py-4 border-b proc-divider">
        <div className="min-w-0">
          <p className="text-[10px] font-extrabold uppercase tracking-[0.16em] proc-muted">Workspace</p>
          <p className="text-base font-extrabold proc-text truncate">Procurement</p>
        </div>
        <button
          type="button"
          className="lg:hidden proc-btn proc-btn-ghost !p-1.5"
          onClick={() => setSidebarOpen(false)}
          aria-label="Close navigation"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
      <nav className="flex-1 overflow-y-auto proc-scroll px-3 py-3 space-y-1">
        {NAV_GROUPS.map(group => {
          const collapsed = !!collapsedGroups[group.id];
          return (
            <div key={group.id} className="pb-1">
              <button
                type="button"
                className="proc-nav-group-btn"
                onClick={() => setCollapsedGroups(prev => ({ ...prev, [group.id]: !prev[group.id] }))}
                aria-expanded={!collapsed}
              >
                <span className="flex-1 text-left">{group.label}</span>
                {collapsed ? <ChevronRight className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>
              {!collapsed && (
                <div className="mt-0.5 space-y-0.5">
                  {group.items.map(item => {
                    const Icon = item.icon;
                    const active = activeNavPage === item.page;
                    return (
                      <button
                        key={item.page}
                        type="button"
                        className={`proc-nav-item ${active ? 'proc-nav-item-active' : ''}`}
                        onClick={() => navigate(item.page)}
                      >
                        <Icon className="w-4 h-4 shrink-0" />
                        <span className="truncate">{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </nav>
      <div className="p-3 border-t proc-divider">
        {onExit && (
          <button type="button" className="proc-nav-item" onClick={onExit}>
            <ChevronLeft className="w-4 h-4" />
            <span>Back to main app</span>
          </button>
        )}
        <p className="text-[10px] proc-muted px-2 pt-2 leading-relaxed">
          {settings.companyName}
          <br />
          Procurement workspace
        </p>
      </div>
    </div>
  );

  return (
    <div className="proc-shell flex h-screen w-full overflow-hidden" style={accentStyle}>
      {/* Desktop sidebar */}
      <aside className="proc-sidebar hidden lg:flex flex-col w-64 shrink-0">{renderSidebarContent()}</aside>

      {/* Mobile sidebar drawer */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-[100] lg:hidden flex">
          <aside className="proc-sidebar w-72 max-w-[82vw] h-full shadow-2xl">{renderSidebarContent()}</aside>
          <div className="flex-1 bg-black/60 backdrop-blur-sm" onClick={() => setSidebarOpen(false)} />
        </div>
      )}

      {/* Main column */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="proc-topbar shrink-0">
          <div className="flex items-center gap-2 md:gap-3 px-3 md:px-5 h-16">
            <button
              type="button"
              className="lg:hidden proc-btn proc-btn-ghost !p-2"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open navigation"
            >
              <Menu className="w-4 h-4" />
            </button>

            <button type="button" className="flex items-center gap-2.5 shrink-0" onClick={() => navigate('overview')}>
              <span className="w-9 h-9 rounded-xl bg-slate-900 dark:bg-white/5 border proc-border flex items-center justify-center overflow-hidden">
                {settings.logoUrl ? (
                  <img
                    src={settings.logoUrl}
                    alt={settings.companyName}
                    className="w-7 h-7 object-contain"
                  />
                ) : (
                  <FireLEIcon className="w-7 h-7" />
                )}
              </span>
              <span className="hidden sm:block text-left leading-tight">
                <span className="block text-sm font-extrabold proc-text">{settings.companyName}</span>
                <span className="block text-[10px] font-bold uppercase tracking-[0.14em] proc-muted">
                  Procurement
                </span>
              </span>
            </button>

            {/* Desktop search */}
            <div ref={searchRef} className="relative hidden sm:block flex-1 max-w-md ml-2">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 proc-muted pointer-events-none" />
              <input
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                onFocus={() => setSearchFocused(true)}
                onKeyDown={e => {
                  if (e.key === 'Enter' && searchResults[0]) goSearch(searchResults[0]);
                  if (e.key === 'Escape') setSearchFocused(false);
                }}
                placeholder="Search orders, invoices, vendors…"
                className="proc-input !pl-9 !py-1.5"
              />
              {searchFocused && searchQuery.trim() && (
                <div className="absolute left-0 right-0 mt-1.5 proc-panel !rounded-xl overflow-hidden z-50 max-h-96 overflow-y-auto proc-scroll">
                  {searchResults.length === 0 ? (
                    <p className="px-4 py-4 text-xs proc-muted">No matches found.</p>
                  ) : (
                    searchResults.map(r => {
                      const Icon = r.icon;
                      return (
                        <button
                          key={r.key}
                          type="button"
                          onMouseDown={e => e.preventDefault()}
                          onClick={() => goSearch(r)}
                          className="w-full flex items-center gap-3 px-3.5 py-2.5 hover:bg-[var(--proc-hover)] text-left border-b proc-divider last:border-b-0"
                        >
                          <Icon className="w-4 h-4 proc-accent shrink-0" />
                          <span className="min-w-0 flex-1">
                            <span className="block text-sm font-semibold proc-text truncate">{r.label}</span>
                            {r.sub && <span className="block text-[11px] proc-muted truncate">{r.sub}</span>}
                          </span>
                          <span className="text-[10px] font-bold uppercase tracking-wider proc-muted shrink-0">
                            {r.kind}
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>
              )}
            </div>

            <div className="flex-1 sm:hidden" />

            <div ref={menuRef} className="flex items-center gap-1.5 shrink-0 relative">
              <button
                type="button"
                onClick={toggleColorMode}
                className="proc-btn proc-btn-ghost !p-2 hidden md:inline-flex"
                title={colorMode === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
                aria-label="Toggle color mode"
              >
                {colorMode === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>

              <button
                type="button"
                className="proc-btn proc-btn-ghost !p-2 relative"
                onClick={() => setOpenMenu(prev => (prev === 'notifications' ? null : 'notifications'))}
                aria-label="Notifications"
              >
                <Bell className="w-4 h-4" />
                {notifications.length > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[17px] h-[17px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-extrabold flex items-center justify-center">
                    {notifications.length > 9 ? '9+' : notifications.length}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => setOpenMenu(prev => (prev === 'profile' ? null : 'profile'))}
                className="flex items-center gap-2 pl-1 pr-2 py-1 rounded-xl border proc-border hover:bg-[var(--proc-hover)] transition-colors"
                aria-label="User profile"
              >
                <span className="w-8 h-8 rounded-lg proc-accent-soft flex items-center justify-center text-xs font-extrabold">
                  {(user?.displayName || user?.email || 'U').slice(0, 1).toUpperCase()}
                </span>
                <span className="hidden md:block text-left leading-tight max-w-[120px]">
                  <span className="block text-xs font-bold proc-text truncate">
                    {user?.displayName || 'Procurement User'}
                  </span>
                  <span className="block text-[10px] proc-muted truncate">{user?.email || 'Signed in'}</span>
                </span>
                <ChevronDown className="w-3.5 h-3.5 proc-muted hidden md:block" />
              </button>

              {openMenu === 'notifications' && (
                <div className="absolute right-0 top-12 w-[310px] max-w-[86vw] proc-panel !rounded-xl overflow-hidden z-50">
                  <div className="px-4 py-3 border-b proc-divider flex items-center justify-between">
                    <p className="text-sm font-bold proc-text">Notifications</p>
                    <span className="text-[11px] proc-muted">{notifications.length} item(s)</span>
                  </div>
                  <div className="max-h-80 overflow-y-auto proc-scroll">
                    {notifications.length === 0 ? (
                      <p className="px-4 py-6 text-xs proc-muted text-center">You're all caught up.</p>
                    ) : (
                      notifications.slice(0, 10).map(n => (
                        <button
                          key={n.key}
                          type="button"
                          onClick={() => navigate(n.page, n.params)}
                          className="w-full text-left px-4 py-3 hover:bg-[var(--proc-hover)] border-b proc-divider last:border-b-0"
                        >
                          <div className="flex items-start gap-2">
                            <span
                              className={`mt-1.5 w-2 h-2 rounded-full shrink-0 ${
                                n.tone === 'rose'
                                  ? 'bg-rose-500'
                                  : n.tone === 'amber'
                                    ? 'bg-amber-500'
                                    : 'bg-sky-500'
                              }`}
                            />
                            <span className="min-w-0">
                              <span className="block text-xs font-semibold proc-text">{n.title}</span>
                              <span className="block text-[11px] proc-muted mt-0.5">{n.sub}</span>
                            </span>
                          </div>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}

              {openMenu === 'profile' && (
                <div className="absolute right-0 top-12 w-64 proc-panel !rounded-xl overflow-hidden z-50">
                  <div className="px-4 py-3 border-b proc-divider">
                    <p className="text-sm font-bold proc-text truncate">{user?.displayName || 'Procurement User'}</p>
                    <p className="text-xs proc-muted truncate">{user?.email || 'Signed in'}</p>
                  </div>
                  <div className="p-1.5">
                    {onExit && (
                      <button
                        type="button"
                        onClick={() => {
                          setOpenMenu(null);
                          onExit();
                        }}
                        className="proc-nav-item !text-xs"
                      >
                        <ChevronLeft className="w-4 h-4" />
                        Back to main app
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setOpenMenu(null);
                        navigate('settings');
                      }}
                      className="proc-nav-item !text-xs"
                    >
                      <Settings className="w-4 h-4" />
                      Procurement settings
                    </button>
                    <button
                      type="button"
                      onClick={toggleColorMode}
                      className="proc-nav-item !text-xs"
                    >
                      {colorMode === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
                      {colorMode === 'dark' ? 'Light mode' : 'Dark mode'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setOpenMenu(null);
                        logout();
                      }}
                      className="proc-nav-item !text-xs"
                    >
                      <LogOut className="w-4 h-4" />
                      Sign out
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Mobile search row */}
          <div className="sm:hidden px-3 pb-3">
            <div className="relative">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 proc-muted pointer-events-none" />
              <input
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                onFocus={() => setSearchFocused(true)}
                placeholder="Search procurement…"
                className="proc-input !pl-9 !py-1.5"
              />
              {searchFocused && searchQuery.trim() && (
                <div className="absolute left-0 right-0 mt-1.5 proc-panel !rounded-xl overflow-hidden z-50 max-h-80 overflow-y-auto proc-scroll">
                  {searchResults.length === 0 ? (
                    <p className="px-4 py-4 text-xs proc-muted">No matches found.</p>
                  ) : (
                    searchResults.map(r => {
                      const Icon = r.icon;
                      return (
                        <button
                          key={r.key}
                          type="button"
                          onClick={() => goSearch(r)}
                          className="w-full flex items-center gap-2.5 px-3.5 py-2.5 hover:bg-[var(--proc-hover)] text-left border-b proc-divider last:border-b-0"
                        >
                          <Icon className="w-4 h-4 proc-accent shrink-0" />
                          <span className="min-w-0 flex-1">
                            <span className="block text-sm font-semibold proc-text truncate">{r.label}</span>
                            {r.sub && <span className="block text-[11px] proc-muted truncate">{r.sub}</span>}
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Breadcrumbs */}
        <div className="proc-breadcrumbs shrink-0 flex items-center gap-1.5 px-4 md:px-6 py-2 text-xs border-b proc-divider bg-[var(--proc-panel)] overflow-x-auto">
          <button type="button" onClick={() => navigate('overview')} className="proc-muted hover:text-[var(--proc-accent)] font-semibold shrink-0">
            Procurement
          </button>
          {breadcrumbs.map((crumb, idx) => (
            <React.Fragment key={`${crumb.label}-${idx}`}>
              <ChevronRight className="w-3.5 h-3.5 proc-muted shrink-0 opacity-60" />
              {crumb.onClick ? (
                <button
                  type="button"
                  onClick={crumb.onClick}
                  className="proc-muted hover:text-[var(--proc-accent)] font-semibold shrink-0"
                >
                  {crumb.label}
                </button>
              ) : (
                <span className="proc-text font-bold truncate max-w-[220px]">{crumb.label}</span>
              )}
            </React.Fragment>
          ))}
        </div>

        <main className="flex-1 overflow-y-auto proc-scroll p-4 md:p-6">{children}</main>
      </div>
    </div>
  );
}
