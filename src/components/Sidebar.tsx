import React, { useState, useRef, useMemo } from 'react';
import { 
  LayoutDashboard, 
  Users, 
  Truck, 
  DollarSign, 
  FileText, 
  Settings, 
  LogOut, 
  Fuel, 
  BookOpen, 
  CarFront, 
  MapPin, 
  BotMessageSquare, 
  Box, 
  PanelLeftClose, 
  X,
  ChevronDown,
  Sparkles,
  Flame,
  PlusCircle,
  CheckCircle2,
  CreditCard,
  History,
  ShieldCheck,
  Building2,
  Tag,
  BarChart3,
  Layers,
  Database,
  ArrowRight,
  ClipboardList,
  ShoppingBag,
  ShoppingCart,
  Receipt,
  HandCoins,
  Banknote,
  Smartphone,
  MapPinned,
  Package,
  LayoutGrid,
  TrendingUp,
  Moon,
  Sun,
} from 'lucide-react';
import { useAuth } from '../lib/auth';
import { cn } from '../lib/utils';
import { useTheme } from '../lib/theme';
import { useCustomers, useCustomerStations } from '../lib/db';
import FireLEIcon from './FireLEIcon';
export interface SubPageItem {
  id: string;
  label: string;
  icon?: React.ComponentType<{ className?: string }>;
  page: string;
  params?: any;
  badge?: string;
  badgeColor?: string;
}

export interface NavParentItem {
  id: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: string;
  subPages: SubPageItem[];
}

interface SidebarProps {
  currentPage: string;
  currentStation?: 'Ndalu' | 'Junction' | 'Combined';
  currentStationName?: string | null;
  onNavigate: (page: any, params?: any) => void;
  onClose?: () => void;
  isCollapsed?: boolean;
  onToggleCollapse?: () => void;
}

export default function Sidebar({ 
  currentPage, 
  currentStation = 'Combined',
  currentStationName,
  onNavigate, 
  onClose, 
  isCollapsed, 
  onToggleCollapse 
}: SidebarProps) {
  const { user, logout } = useAuth();
  const { colorMode, toggleColorMode } = useTheme();
  const { stations: allCustomerStations = [] } = useCustomerStations();
  const { customers } = useCustomers();

  // Every customer filling station becomes its own sidebar shortcut to its
  // dashboard. Badged with the customer ID so duplicate names (e.g. two
  // "Off Court" stations) stay distinguishable.
  const customerStationLinks = useMemo<SubPageItem[]>(() => {
    const customerById = new Map(customers.map(c => [c.id, c]));
    return [...allCustomerStations]
      .sort((a, b) => {
        const ca = customerById.get(a.customerId)?.name || '';
        const cb = customerById.get(b.customerId)?.name || '';
        return ca.localeCompare(cb) || (a.name || '').localeCompare(b.name || '');
      })
      .map(s => ({
        id: `cs-${s.id}`,
        label: s.name || 'Station',
        icon: MapPin,
        page: 'stationDashboard',
        params: { stationId: s.id, stationName: s.name },
        badge: customerById.get(s.customerId)?.customerId || undefined
      }));
  }, [allCustomerStations, customers]);

  // Click-only expansion state (no hover expansion)
  const [expandedItemId, setExpandedItemId] = useState<string | null>(null);

  const toggleExpand = (id: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setExpandedItemId(prev => prev === id ? null : id);
  };

  const navItems: NavParentItem[] = [
    { 
      id: 'dashboard', 
      label: 'Dashboard', 
      icon: LayoutDashboard,
      subPages: [
        { id: 'dash-all', label: 'All Stations Overview', icon: Layers, page: 'dashboard', params: { station: 'Combined' } },
        { id: 'dash-ndalu', label: 'Ndalu Station KPI', icon: MapPin, page: 'dashboard', params: { station: 'Ndalu' } },
        { id: 'dash-junction', label: 'Junction Station KPI', icon: MapPin, page: 'dashboard', params: { station: 'Junction' } },
        { id: 'dash-activity', label: 'Recent Activity Feed', icon: History, page: 'dashboard' },
      ]
    },
    {
      id: 'procurement',
      label: 'Procurement',
      icon: ShoppingCart,
      subPages: [
        { id: 'proc-overview', label: 'Procurement Dashboard', icon: LayoutGrid, page: 'procurement' },
        { id: 'proc-orders', label: 'Purchase Orders', icon: ClipboardList, page: 'procurement' },
        { id: 'proc-invoices', label: 'Supplier Invoices', icon: Receipt, page: 'procurement' },
        { id: 'proc-loading', label: 'Loading & Dispatch', icon: Truck, page: 'procurement' },
        { id: 'proc-reports', label: 'Procurement Reports', icon: BarChart3, page: 'procurement' },
      ]
    },
    { 
      id: 'deliveries', 
      label: 'Fuel Deliveries', 
      icon: Truck,
      subPages: [
        { id: 'del-all', label: 'All Fuel Deliveries', icon: Truck, page: 'deliveries' },
        { id: 'del-new', label: 'Record New Delivery', icon: PlusCircle, page: 'deliveries', params: { action: 'add' }, badge: 'ACTION' },
        { id: 'del-notes', label: 'Delivery Notes', icon: FileText, page: 'deliveryNotes' },
        { id: 'del-splits', label: 'PMS & AGO Deliveries', icon: Fuel, page: 'deliveries', params: { filter: 'split' } },
        { id: 'del-audit', label: 'Reconciliation Logs', icon: CheckCircle2, page: 'deliveries' },
      ]
    },
    { 
      id: 'payments', 
      label: 'Payments', 
      icon: DollarSign,
      subPages: [
        { id: 'pay-all', label: 'Customer Payments List', icon: DollarSign, page: 'payments' },
        { id: 'pay-new', label: 'Record New Payment', icon: PlusCircle, page: 'payments', params: { action: 'add' }, badge: 'RECEIPT' },
        { id: 'pay-reconcile', label: 'Payment Reconciliation', icon: CreditCard, page: 'payments' },
        { id: 'pay-history', label: 'Receipts & Audit Trail', icon: History, page: 'payments' },
      ]
    },
    {
      id: 'invoices',
      label: 'Invoices',
      icon: Receipt,
      subPages: [
        { id: 'inv-all', label: 'All Invoices', icon: FileText, page: 'invoices' },
        { id: 'inv-accounts', label: 'Payment Accounts', icon: CreditCard, page: 'invoices', params: { tab: 'accounts' }, badge: 'PAY' },
      ]
    },
    { 
      id: 'customers', 
      label: 'Customers', 
      icon: Users,
      subPages: [
        { id: 'cust-all', label: 'Customer Directory', icon: Users, page: 'customers' },
        { id: 'cust-new', label: 'Add New Customer', icon: PlusCircle, page: 'customers', params: { action: 'add' } },
        { id: 'cust-stations', label: 'Manage Stations', icon: Building2, page: 'stations', badge: 'STATIONS' },
        { id: 'cust-station-new', label: 'Add New Station', icon: PlusCircle, page: 'stations', params: { action: 'add' } },
        { id: 'cust-debtors', label: 'Debtors & Balances', icon: DollarSign, page: 'customers', params: { filter: 'debtors' }, badge: 'DEBTS' },
        { id: 'cust-statements', label: 'Customer Statements', icon: FileText, page: 'customers' },
      ]
    },
    { 
      id: 'ledger', 
      label: 'Ledger', 
      icon: BookOpen,
      subPages: [
        { id: 'led-all', label: 'General Ledger View', icon: BookOpen, page: 'ledger' },
        { id: 'led-fifo', label: 'FIFO Balance Audit', icon: ShieldCheck, page: 'ledger', badge: 'FIFO' },
        { id: 'led-debit', label: 'Debit Entries (Deliveries)', icon: ArrowRight, page: 'ledger' },
        { id: 'led-credit', label: 'Credit Entries (Payments)', icon: CheckCircle2, page: 'ledger' },
      ]
    },
    { 
      id: 'fleet', 
      label: 'Fleet Expenses', 
      icon: Truck,
      subPages: [
        { id: 'fleet-all', label: 'Truck Expense Matrix', icon: Truck, page: 'fleet' },
        { id: 'fleet-direct', label: 'Direct Truck Fuelling', icon: Fuel, page: 'fleet', params: { action: 'dispense' } },
        { id: 'fleet-logs', label: 'Fleet Expense Logs', icon: History, page: 'fleet' },
      ]
    },
    { 
      id: 'trucks', 
      label: 'Trucks', 
      icon: Truck,
      subPages: [
        { id: 'truck-all', label: 'Fleet Truck Directory', icon: Truck, page: 'trucks' },
        { id: 'truck-new', label: 'Add New Fleet Truck', icon: PlusCircle, page: 'trucks', params: { action: 'add' } },
        { id: 'truck-analytics', label: 'Tanker Analytics & Trips', icon: BarChart3, page: 'trucks' },
      ]
    },
    { 
      id: 'reports', 
      label: 'Reports', 
      icon: FileText,
      subPages: [
        { id: 'rep-summary', label: 'Executive Summary', icon: BarChart3, page: 'reports' },
        { id: 'rep-sales', label: 'Sales & Volume Analysis', icon: Layers, page: 'reports' },
        { id: 'rep-aging', label: 'Customer Aging / Debts', icon: DollarSign, page: 'reports' },
        { id: 'rep-products', label: 'Product Stock Performance', icon: Box, page: 'reports' },
      ]
    },
    { 
      id: 'stations', 
      label: 'Stations', 
      icon: MapPin,
      subPages: [
        { id: 'st-all', label: 'All Stations Directory', icon: Building2, page: 'stations' },
        { id: 'st-ndalu', label: 'Ndalu Station Hub', icon: MapPin, page: 'stationDashboard', params: { stationId: 'ndalu', stationName: 'Ndalu' }, badge: 'NDALU' },
        { id: 'st-junction', label: 'Junction Station Hub', icon: MapPin, page: 'stationDashboard', params: { stationId: 'junction', stationName: 'Junction' }, badge: 'JUNCTION' },
      ]
    },
    {
      id: 'customerStations',
      label: 'Station Dashboards',
      icon: Building2,
      badge: customerStationLinks.length > 0 ? String(customerStationLinks.length) : undefined,
      subPages: [
        { id: 'cs-manage', label: 'Manage All Stations', icon: Building2, page: 'stations' },
        ...customerStationLinks
      ]
    },
    {
      id: 'fuelsuite',
      label: 'FuelSuite',
      icon: LayoutGrid,
      subPages: [
        { id: 'fs-home', label: 'FuelSuite Overview', icon: LayoutGrid, page: 'fuelHome' },
        { id: 'fs-daily', label: 'Daily Fuel Records', icon: ClipboardList, page: 'fuelDaily' },
        { id: 'fs-sales', label: 'Product Sales', icon: ShoppingCart, page: 'fuelSales' },
        { id: 'fs-purchases', label: 'Purchases', icon: ShoppingBag, page: 'fuelPurchases' },
        { id: 'fs-expenses', label: 'Expenses', icon: Receipt, page: 'fuelExpenses' },
        { id: 'fs-debts', label: 'Debts', icon: HandCoins, page: 'fuelDebts' },
        { id: 'fs-paid-debts', label: 'Paid Debts', icon: Banknote, page: 'fuelPaidDebts' },
        { id: 'fs-payments', label: 'Payments', icon: Smartphone, page: 'fuelPayments' },
        { id: 'fs-setup', label: 'Stations & Salespeople', icon: MapPinned, page: 'fuelSetup' },
        { id: 'fs-products', label: 'Products & Prices', icon: Package, page: 'fuelProducts' },
        { id: 'fs-profit', label: 'LPG & Accessories Profit', icon: TrendingUp, page: 'fuelProfit' },
      ]
    },
    { 
      id: 'products', 
      label: 'Products', 
      icon: Box,
      subPages: [
        { id: 'prod-all', label: 'Product Catalog', icon: Box, page: 'products' },
        { id: 'prod-diesel', label: 'Diesel (AGO) Inventory', icon: Fuel, page: 'products' },
        { id: 'prod-super', label: 'Super Petrol (PMS) Stock', icon: Flame, page: 'products' },
        { id: 'prod-pricing', label: 'Pricing & Margins', icon: Tag, page: 'products' },
      ]
    },
  ];

  const bottomItems: NavParentItem[] = [
    {
      id: 'assistant',
      label: 'AI Assistant',
      icon: BotMessageSquare,
      subPages: [
        { id: 'ai-chat', label: 'Fuel AI Smart Chat', icon: BotMessageSquare, page: 'assistant' },
        { id: 'ai-ocr', label: 'Invoice & Document OCR', icon: Sparkles, page: 'assistant', badge: 'AI' },
      ]
    },
    {
      id: 'settings',
      label: 'Settings',
      icon: Settings,
      subPages: [
        { id: 'set-system', label: 'System Preferences', icon: Settings, page: 'settings' },
        { id: 'set-users', label: 'User Roles & Access', icon: Users, page: 'settings' },
        { id: 'set-stations', label: 'Station Profiles', icon: MapPin, page: 'settings' },
      ]
    }
  ];

  // Helper to determine active parent
  const isParentActive = (parentId: string) => {
    if (currentPage === parentId) return true;
    if (currentPage === 'deliveryNotes' && parentId === 'deliveries') return true;
    if (currentPage === 'customerDashboard' && parentId === 'customers') return true;
    if (currentPage === 'truckDashboard' && parentId === 'trucks') return true;
    if (currentPage === 'stationDashboard' && (parentId === 'stations' || parentId === 'customerStations')) return true;
    if (currentPage === 'customerStationDashboard' && parentId === 'customerStations') return true;
    if (parentId === 'fuelsuite') return currentPage.startsWith('fuel');
    return false;
  };

  // Check if a parent item is expanded (click-to-toggle only)
  const isExpanded = (parentId: string) => {
    return expandedItemId === parentId;
  };

  // Helper to check active sub-page
  const isSubActive = (sub: SubPageItem, parentId: string) => {
    if (parentId === 'dashboard') {
      if (sub.params?.station) {
        return currentPage === 'dashboard' && currentStation === sub.params.station;
      }
      return currentPage === 'dashboard' && (!currentStation || currentStation === 'Combined');
    }
    if (parentId === 'stations') {
      if (sub.params?.stationName) {
        return currentPage === 'stationDashboard' && currentStationName === sub.params.stationName;
      }
      return currentPage === 'stations';
    }
    if (parentId === 'customerStations') {
      if (sub.params?.stationName) {
        return (currentPage === 'stationDashboard' || currentPage === 'customerStationDashboard') && currentStationName === sub.params.stationName;
      }
      return currentPage === 'customerStations' || currentPage === 'stations';
    }
    if (parentId === 'customers' && sub.id === 'cust-statements') {
      return currentPage === 'customerDashboard';
    }
    if (parentId === 'trucks' && sub.id === 'truck-analytics') {
      return currentPage === 'truckDashboard';
    }
    return currentPage === sub.page && !sub.params;
  };

  const renderNavParent = (item: NavParentItem) => {
    const Icon = item.icon;
    const isActive = isParentActive(item.id);
    const expanded = isExpanded(item.id);
    const isDashboard = item.id === 'dashboard';

    return (
      <div 
        key={item.id} 
        className="relative group/parent transition-all"
      >
        <div className="flex items-center">
          <button
            onClick={() => {
              if (item.subPages && item.subPages.length > 0) {
                toggleExpand(item.id);
              }
              onNavigate(item.id === 'fuelsuite' ? 'fuelHome' : item.id);
              if (onClose) onClose();
            }}
            className={cn(
              "flex-1 flex items-center gap-3 px-3.5 py-2.5 text-sm font-semibold rounded-xl sidebar-item cursor-pointer text-left transition-all duration-200",
              isActive 
                ? "sidebar-item-active text-emerald-400 font-bold"
                : "text-theme-text-muted hover:text-[#34D399] hover:bg-emerald-500/[0.04]"
            )}
            title={`Go to ${item.label}`}
          >
            <Icon className={cn(
              "w-5 h-5 shrink-0 transition-colors duration-200", 
              isActive 
                ? "text-emerald-400" 
                : "group-hover/parent:text-[#34D399]"
            )} />
            <span className="truncate">{item.label}</span>
            {item.badge && (
              <span className="ml-auto bg-[#4338CA]/15 text-[#4338CA] border border-[#4338CA]/30 text-[9px] font-extrabold px-1.5 py-0.5 rounded-full shadow-sm shrink-0">
                {item.badge}
              </span>
            )}
          </button>

          {/* Subpages expansion trigger button */}
          {item.subPages && item.subPages.length > 0 && (
            <button
              type="button"
              onClick={(e) => toggleExpand(item.id, e)}
              className={cn(
                "p-1.5 rounded-lg text-theme-text-muted hover:text-[#34D399] hover:bg-[#34D399]/10 transition-colors cursor-pointer shrink-0 ml-1",
                expanded ? "text-[#34D399] bg-white/[0.04]" : ""
              )}
              title={expanded ? "Collapse sub-pages" : "Expand sub-pages"}
            >
              <ChevronDown className={cn(
                "w-4 h-4 transition-transform duration-250 ease-out",
                expanded ? "transform rotate-180 text-[#34D399]" : "transform rotate-0"
              )} />
            </button>
          )}
        </div>

        {/* Hover-expandable Sub Pages Accordion Container */}
        {item.subPages && item.subPages.length > 0 && (
          <div 
            className="sidebar-subnav-grid"
            data-expanded={expanded ? "true" : "false"}
          >
            <div className="overflow-hidden">
              <div className="ml-3.5 pl-2.5 border-l-2 border-theme-border/40 space-y-1 py-1.5 my-0.5">
                {item.subPages.map((sub) => {
                  const SubIcon = sub.icon;
                  const isSubItemActive = isSubActive(sub, item.id);
                  return (
                    <button
                      key={sub.id}
                      onClick={() => {
                        onNavigate(sub.page, sub.params);
                        if (onClose) onClose();
                      }}
                      className={cn(
                        "w-full flex items-center gap-2.5 px-3 py-1.5 text-xs font-medium rounded-lg transition-all duration-150 cursor-pointer text-left group/sub",
                        isSubItemActive
                          ? "text-emerald-400 font-bold"
                          : "text-theme-text-muted hover:text-slate-200 hover:bg-slate-800/40 hover:translate-x-1"
                      )}
                    >
                      {SubIcon ? (
                        <SubIcon className={cn(
                          "w-3.5 h-3.5 shrink-0 transition-colors",
                          isSubItemActive ? "text-emerald-400" : "text-theme-text-muted group-hover/sub:text-emerald-400"
                        )} />
                      ) : (
                        <span className={cn(
                          "w-1.5 h-1.5 rounded-full shrink-0 transition-all",
                          isSubItemActive ? "bg-emerald-400 shadow-[0_0_8px_#34D399] scale-125" : "bg-theme-text-muted/50 group-hover/sub:bg-emerald-400"
                        )} />
                      )}
                      <span className="truncate">{sub.label}</span>
                      {sub.badge && (
                        <span className="ml-auto text-[8px] font-bold px-1.5 py-0.2 rounded bg-white/10 text-theme-text-muted uppercase tracking-wider shrink-0">
                          {sub.badge}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <aside className="h-full w-64 border-r border-slate-800 flex flex-col bg-[#000000] text-theme-text transition-all duration-300 relative select-none">
      {/* Brand Header */}
      <div className="px-5 py-5 flex items-center justify-between border-b border-slate-800 mb-2 shrink-0 bg-[#000000]">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 bg-gradient-to-br from-[#6366F1] to-[#34D399] rounded-xl flex items-center justify-center shadow-[0_0_15px_rgba(99, 102, 241,0.25)] transition-all duration-300 hover:scale-105 shrink-0">
            <FireLEIcon className="w-7 h-7 text-white" />
          </div>
          <span className="font-bold text-lg tracking-tight text-slate-200 transition-colors truncate">Loruk Energy</span>
        </div>

        <div className="flex items-center gap-1">
          {/* Desktop collapse button */}
          {onToggleCollapse && (
            <button
              onClick={onToggleCollapse}
              className="hidden lg:flex p-1.5 text-theme-text-muted hover:text-slate-200 rounded-lg hover:bg-slate-800/40 transition-colors cursor-pointer"
              title="Hide Sidebar (Ctrl+B)"
            >
              <PanelLeftClose className="w-5 h-5" />
            </button>
          )}

          {/* Mobile close button */}
          {onClose && (
            <button
              onClick={onClose}
              className="lg:hidden p-1.5 text-theme-text-muted hover:text-slate-200 rounded-lg hover:bg-slate-800/40 transition-colors cursor-pointer"
              title="Close Menu"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>
      </div>
      
      {/* Main Nav Items with Hover Expansion */}
      <nav className="flex-1 px-3 py-2 space-y-1.5 overflow-y-auto hide-scrollbar bg-[#000000]">
        {navItems.map(renderNavParent)}
      </nav>

      {/* Footer Nav with Expandable Sub Pages & User Profile */}
      <div className="p-4 border-t border-slate-800 mt-auto shrink-0 bg-[#000000]">
        <div className="mb-3 space-y-1.5">
          {bottomItems.map(renderNavParent)}
        </div>

        <div className="flex items-center gap-3 px-3 py-2.5 mb-3 bg-[#000000] border border-slate-800 rounded-xl shadow-none">
          <div className="w-9 h-9 rounded-full bg-gradient-to-br from-[#6366F1] to-[#34D399] flex items-center justify-center font-bold text-sm text-white shadow-none shrink-0">
            {user?.displayName?.charAt(0)?.toUpperCase() || user?.email?.charAt(0)?.toUpperCase() || 'U'}
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-xs font-bold truncate text-slate-200">{user?.displayName || 'Admin User'}</p>
            <p className="text-[11px] text-theme-text-muted truncate">{user?.email || 'admin@fuelflow.io'}</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={toggleColorMode}
            title={colorMode === 'dark' ? 'Switch to light mode (white background)' : 'Switch to dark mode (black background)'}
            className="flex items-center justify-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold text-theme-text-muted hover:text-amber-400 hover:bg-amber-500/10 transition-all duration-300 border border-slate-800 hover:border-amber-500/30 cursor-pointer"
          >
            {colorMode === 'dark' ? (
              <Sun className="w-3.5 h-3.5" />
            ) : (
              <Moon className="w-3.5 h-3.5" />
            )}
            {colorMode === 'dark' ? 'Light' : 'Dark'}
          </button>
          <button
            onClick={logout}
            className="flex-1 flex items-center justify-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold text-red-400 hover:bg-red-500/10 hover:text-red-300 transition-all duration-300 border border-red-500/20 hover:border-red-500/40 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5 text-red-400" />
            Logout
          </button>
        </div>
      </div>
    </aside>
  );
}
