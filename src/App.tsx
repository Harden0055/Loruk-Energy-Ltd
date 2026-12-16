import React, { useState, useEffect } from 'react';
import { useAuth, AuthProvider } from './lib/auth';
import { ThemeProvider, useTheme } from './lib/theme';
import { SyncProvider, useSync } from './lib/sync';
import Sidebar from './components/Sidebar';
import { ErrorBoundary } from './components/ErrorBoundary';
import Dashboard from './pages/Dashboard';
import Deliveries from './pages/Deliveries';
import Payments from './pages/Payments';
import Ledger from './pages/Ledger';
import Fleet from './pages/Fleet';
import TruckDashboard from './pages/TruckDashboard';
import Trucks from './pages/Trucks';
import Customers from './pages/Customers';
import Reports from './pages/Reports';
import CustomerDashboard from './pages/CustomerDashboard';
import CustomerStationDashboard from './pages/CustomerStationDashboard';
import StationDashboard from './pages/StationDashboard';
import Settings from './pages/Settings';
import Stations from './pages/Stations';
import Invoices from './pages/Invoices';
import DeliveryNotes from './pages/DeliveryNotes';
import Products from './pages/Products';
import AIAssistant from './pages/AIAssistant';
import ProfileDrawer from './components/ProfileDrawer';
import FireLEIcon from './components/FireLEIcon';
import StationSeeder from './components/StationSeeder';
import DeliveryStationBackfill from './components/DeliveryStationBackfill';
import DeliveryDocumentBackfill from './components/DeliveryDocumentBackfill';
import PaymentAllocationBackfill from './components/PaymentAllocationBackfill';
import { Fuel, LogIn, RefreshCcw, Printer, Menu, AlertTriangle, User, PanelLeft, Moon, Sun } from 'lucide-react';
import { format } from 'date-fns';
import { useProducts, addProduct, deleteProduct } from './lib/operationsDb';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineIndicator } from './components/OfflineIndicator';
import FuelSuiteHome from './pages/fuelsuite/FuelSuiteHome';
import FuelDailyRecords from './pages/fuelsuite/FuelDailyRecords';
import FuelProductSales from './pages/fuelsuite/FuelProductSales';
import FuelPurchases from './pages/fuelsuite/FuelPurchases';
import FuelExpenses from './pages/fuelsuite/FuelExpenses';
import FuelDebts from './pages/fuelsuite/FuelDebts';
import FuelPaidDebts from './pages/fuelsuite/FuelPaidDebts';
import FuelPayments from './pages/fuelsuite/FuelPayments';
import FuelSetup from './pages/fuelsuite/FuelSetup';
import FuelProducts from './pages/fuelsuite/FuelProducts';
import FuelProfit from './pages/fuelsuite/FuelProfit';
import { FuelStationProvider } from './pages/fuelsuite/fuelStationContext';
import ProcurementModule from './components/procurement/ProcurementModule';

type Page = 'dashboard' | 'operations' | 'deliveries' | 'payments' | 'ledger' | 'fleet' | 'trucks' | 'customers' | 'customerStations' | 'reports' | 'customerDashboard' | 'truckDashboard' | 'stationDashboard' | 'customerStationDashboard' | 'settings' | 'stations' | 'products' | 'assistant' | 'invoices' | 'deliveryNotes' | 'procurement'
  | 'fuelHome' | 'fuelDaily' | 'fuelSales' | 'fuelPurchases' | 'fuelExpenses' | 'fuelDebts' | 'fuelPaidDebts' | 'fuelPayments' | 'fuelSetup' | 'fuelProducts' | 'fuelProfit';

function AuthenticatedApp() {
  const [currentPage, setCurrentPage] = useState<Page>('dashboard');
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);
  const [selectedTruckReg, setSelectedTruckReg] = useState<string | null>(null);
  const [selectedStationId, setSelectedStationId] = useState<string | null>(null);
  const [selectedStationName, setSelectedStationName] = useState<string | null>(null);
  const [selectedStation, setSelectedStation] = useState<'Ndalu' | 'Junction' | 'Combined'>('Combined');
  const [pageParams, setPageParams] = useState<any>({});
  const { lastSync } = useSync();
  const [quotaExceeded, setQuotaExceeded] = useState(false); // Changed to avoid quota issues for now

  // Add state for print warning
  const [showPrintWarning, setShowPrintWarning] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isProfileOpen, setIsProfileOpen] = useState(false);

  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('loruk_main_sidebar_hidden') === 'true';
    } catch {
      return false;
    }
  });

  const toggleSidebarCollapsed = () => {
    setIsSidebarCollapsed(prev => {
      const next = !prev;
      try {
        localStorage.setItem('loruk_main_sidebar_hidden', String(next));
      } catch {}
      return next;
    });
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        toggleSidebarCollapsed();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const { data: products, loading: productsLoading } = useProducts();

  useEffect(() => {
    if (!productsLoading && products) {
      // 1. Ensure all 5 standard operational products exist in the main app
      const standardList = [
        { name: 'Diesel', category: 'White Oils', sortOrder: 1, namespace: 'fleet' as const, system: 'main' as const },
        { name: 'Super (Premium)', category: 'White Oils', sortOrder: 2, namespace: 'fleet' as const, system: 'main' as const },
        { name: 'Engine Oil', category: 'Lubricants', sortOrder: 3, namespace: 'fleet' as const, system: 'main' as const },
        { name: 'Brake Fluid', category: 'Lubricants', sortOrder: 4, namespace: 'fleet' as const, system: 'main' as const },
        { name: 'Greasing', category: 'Services', sortOrder: 5, namespace: 'fleet' as const, system: 'main' as const }
      ];

      const existingNames = products.map(p => (p.name || '').toLowerCase().trim());
      standardList.forEach(async (sp) => {
        const found = existingNames.some(en => 
          en === sp.name.toLowerCase() || 
          (sp.name.includes('Premium') && (en.includes('premium') || en.includes('super')))
        );
        if (!found) {
          try {
            await addProduct({ 
              name: sp.name, 
              category: sp.category, 
              sortOrder: sp.sortOrder,
              namespace: sp.namespace,
              system: sp.system 
            } as any);
          } catch (e) {
            console.error('Seed error:', e);
          }
        }
      });
    }
  }, [productsLoading, products?.length]);

  const navigateTo = (
    page: Page, 
    params?: { 
      customerId?: string | null; 
      truckReg?: string | null; 
      stationId?: string | null; 
      stationName?: string | null;
      station?: 'Ndalu' | 'Junction' | 'Combined';
      action?: string;
      filter?: string;
      tab?: string;
    }
  ) => {
    const customerId = params?.customerId !== undefined ? params.customerId : (page === 'customerDashboard' ? selectedCustomerId : null);
    const truckReg = params?.truckReg !== undefined ? params.truckReg : (page === 'truckDashboard' ? selectedTruckReg : null);
    const stationId = params?.stationId !== undefined ? params.stationId : (page === 'stationDashboard' || page === 'customerStationDashboard' ? selectedStationId : null);
    const stationName = params?.stationName !== undefined ? params.stationName : (page === 'stationDashboard' || page === 'customerStationDashboard' ? selectedStationName : null);
    
    if (params?.station) {
      setSelectedStation(params.station);
    }
    setPageParams(params || {});
    
    setCurrentPage(page);
    setSelectedCustomerId(customerId);
    setSelectedTruckReg(truckReg);
    setSelectedStationId(stationId);
    setSelectedStationName(stationName);
    
    window.history.pushState({ page, customerId, truckReg, stationId, stationName }, '');
    setIsMobileMenuOpen(false);
  };

  useEffect(() => {
    window.history.replaceState({ page: 'dashboard', customerId: null, truckReg: null, stationId: null, stationName: null }, '');

    const handlePopState = (event: PopStateEvent) => {
      const state = event.state;
      if (state && state.page) {
        setCurrentPage(state.page);
        setSelectedCustomerId(state.customerId || null);
        setSelectedTruckReg(state.truckReg || null);
        setSelectedStationId(state.stationId || null);
        setSelectedStationName(state.stationName || null);
      } else {
        setCurrentPage('dashboard');
        setSelectedCustomerId(null);
        setSelectedTruckReg(null);
        setSelectedStationId(null);
        setSelectedStationName(null);
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  if (currentPage === 'procurement') {
    return <ProcurementModule onExit={() => navigateTo('dashboard')} />;
  }

  return (
    <div className="flex h-screen bg-[#000000] text-theme-text font-sans overflow-hidden transition-colors relative">
      <OfflineIndicator />
      <StationSeeder />
      <DeliveryStationBackfill />
      <DeliveryDocumentBackfill />
      <PaymentAllocationBackfill />

      {/* Mobile Sidebar Overlay */}
      {isMobileMenuOpen && (
        <div 
          className="fixed inset-0 bg-black/80 z-40 lg:hidden print-hide"
          onClick={() => setIsMobileMenuOpen(false)}
        />
      )}
      
      {/* Print Warning Modal */}
      {showPrintWarning && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 p-4 print-hide">
          <div className="glass-panel p-6 rounded-xl shadow-2xl max-w-md w-full border border-theme-border">
            <h3 className="text-xl font-bold mb-3 flex items-center gap-2 text-blue-900 dark:text-theme-text">
              <Printer className="w-5 h-5" />
              Printing Restricted
            </h3>
            <p className="text-theme-text-muted mb-6">
              Printing is restricted in this preview environment. To print or save as PDF, please open the application in a <strong>new tab</strong> using the arrow icon at the top right of your preview window.
            </p>
            <div className="flex justify-end gap-3">
              <button 
                onClick={() => setShowPrintWarning(false)}
                className="px-4 py-2 bg-gray-100 hover:bg-white/10 dark:bg-white/5 dark:hover:bg-blue-800 text-theme-text font-medium rounded-lg transition-colors"
              >
                Close
              </button>
              <button 
                onClick={() => {
                  window.open(window.location.href, '_blank');
                  setShowPrintWarning(false);
                }}
                className="px-4 py-2 bg-blue-500/10 hover:bg-blue-500/20 text-blue-400 border border-blue-500/30 rounded-lg transition-colors"
              >
                Open in New Tab
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mobile Backdrop */}
      {isMobileMenuOpen && (
        <div 
          className="fixed inset-0 bg-black/80 z-40 lg:hidden"
          onClick={() => setIsMobileMenuOpen(false)}
        />
      )}

      <div className={`fixed inset-y-0 left-0 z-50 transform transition-all duration-300 ease-in-out lg:relative lg:translate-x-0 ${
        isMobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
      } ${
        isSidebarCollapsed ? 'lg:w-0 lg:p-0 lg:border-r-0 lg:opacity-0 lg:pointer-events-none lg:overflow-hidden' : 'lg:w-64'
      }`}>
        <Sidebar 
          currentPage={currentPage} 
          currentStation={selectedStation}
          currentStationName={selectedStationName}
          onNavigate={(p, params) => {
            navigateTo(p as Page, params);
            setIsMobileMenuOpen(false);
          }}
          onClose={() => setIsMobileMenuOpen(false)}
          isCollapsed={isSidebarCollapsed}
          onToggleCollapse={toggleSidebarCollapsed}
        />
      </div>

      <div className="flex-1 flex flex-col overflow-hidden w-full bg-[#000000]">
        <header className="flex flex-col md:flex-row justify-between items-start md:items-center px-4 md:px-8 py-4 md:py-6 bg-[#000000] border-b border-white/[0.06] transition-all gap-4 relative z-10">
          <div className="flex items-center gap-3 w-full md:w-auto justify-between md:justify-start">
            <div className="flex items-center gap-3">
              {/* Mobile Menu Button */}
              <button 
                onClick={() => setIsMobileMenuOpen(true)}
                className="lg:hidden p-2 -ml-2 text-theme-text-muted hover:text-slate-200 hover:bg-slate-800/40 rounded-lg transition-colors cursor-pointer"
                title="Open Menu"
              >
                <Menu className="w-6 h-6" />
              </button>

              {/* Desktop Sidebar Toggle Button */}
              <button
                onClick={toggleSidebarCollapsed}
                className={`hidden lg:flex items-center gap-2 px-2.5 py-1.5 rounded-xl border transition-all cursor-pointer text-xs font-semibold ${
                  isSidebarCollapsed 
                    ? 'bg-white/[0.04] border-slate-700/60 text-slate-200 hover:bg-slate-800/40' 
                    : 'bg-white/[0.04] border-slate-800 text-theme-text-muted hover:text-slate-200 hover:bg-slate-800/40'
                }`}
                title={isSidebarCollapsed ? "Show Sidebar (Ctrl+B)" : "Hide Sidebar (Ctrl+B)"}
              >
                <PanelLeft className="w-4 h-4 text-theme-primary" />
                <span className="hidden xl:inline">{isSidebarCollapsed ? "Show Sidebar" : "Hide Sidebar"}</span>
              </button>

              <h1 className="text-2xl md:text-3xl font-extrabold capitalize tracking-tight text-slate-200">
                {currentPage === 'customerDashboard' ? 'Customer Profile' : currentPage === 'truckDashboard' && selectedTruckReg ? `Dashboard: ${selectedTruckReg}` : currentPage === 'stationDashboard' ? (selectedStationName ? `Station Dashboard: ${selectedStationName}` : 'Station Dashboard') : currentPage === 'customerStationDashboard' ? (selectedStationName ? `Station: ${selectedStationName}` : 'Customer Station') : currentPage.replace(/([A-Z])/g, ' $1').trim()}
              </h1>
            </div>
          </div>
          
          {/* Station Selection Filter */}
          {currentPage === 'operations' && (
            <div className="flex items-center gap-1.5 bg-[#000000] p-1 rounded-xl border border-slate-800">
              <button 
                onClick={() => setSelectedStation('Combined')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer ${selectedStation === 'Combined' ? 'bg-slate-800/60 text-slate-200 border border-slate-700/60 shadow-sm' : 'text-[#A1A1AA] hover:text-slate-200 hover:bg-slate-800/30'}`}
              >
                Combined Total
              </button>
              <button 
                onClick={() => setSelectedStation('Ndalu')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer ${selectedStation === 'Ndalu' ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 shadow-sm' : 'text-[#A1A1AA] hover:text-slate-200 hover:bg-slate-800/30'}`}
              >
                Ndalu Station
              </button>
              <button 
                onClick={() => setSelectedStation('Junction')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer ${selectedStation === 'Junction' ? 'bg-[#4338CA]/15 text-[#4338CA] border border-[#4338CA]/30 shadow-sm' : 'text-[#A1A1AA] hover:text-slate-200 hover:bg-slate-800/30'}`}
              >
                Junction Station
              </button>
            </div>
          )}

          <div className="flex items-center gap-3 shrink-0 print-hide">
            <button 
              onClick={() => setIsProfileOpen(true)}
              className="hidden sm:flex items-center justify-center w-9 h-9 rounded-xl bg-white/[0.04] text-[#4338CA] hover:bg-slate-800/40 transition-all duration-300 border border-[#4338CA]/30 cursor-pointer"
              title="Profile & Summary Dashboard"
            >
              <User className="w-4 h-4 text-[#4338CA]" />
            </button>
            {lastSync && (
              <div className="flex items-center gap-2 text-xs text-[#A1A1AA] bg-[#000000] border border-slate-800 px-3 py-1.5 rounded-full shrink-0">
                <span className="w-2 h-2 rounded-full bg-emerald-500" />
                Last Sync: {format(lastSync, 'HH:mm:ss')}
              </div>
            )}
            <PWAInstallButton />
            <button
              onClick={() => {
                if (window.self !== window.top) {
                  setShowPrintWarning(true);
                } else {
                  window.print();
                }
              }}
              className="flex items-center gap-2 text-sm font-semibold text-slate-200 bg-slate-800/40 hover:bg-slate-800/80 px-4 py-2 rounded-xl border border-slate-700/50 transition-all duration-300 cursor-pointer shadow-sm hover:scale-102"
              title="Print Page"
            >
              <Printer className="w-4 h-4 text-slate-300" />
              <span className="hidden sm:inline">Print</span>
            </button>
          </div>
        </header>
        <main className="flex-1 overflow-y-auto p-4 md:p-8 space-y-4 md:space-y-8 bg-[#000000]">
          <ErrorBoundary>
            {currentPage === 'dashboard' && (
              <Dashboard 
                selectedStation={selectedStation}
                onNavigateToCustomer={(id) => {
                  navigateTo('customerDashboard', { customerId: id });
                }}
                onNavigateToTruck={(reg) => {
                  navigateTo('truckDashboard', { truckReg: reg });
                }}
                onNavigateToStation={(id, name) => {
                  navigateTo('stationDashboard', { stationId: id, stationName: name });
                }}
              />
            )}
            {currentPage === 'deliveries' && (
              <Deliveries 
                onViewCustomer={(id) => {
                  navigateTo('customerDashboard', { customerId: id });
                }}
                onViewStation={(id, name) => {
                  navigateTo('stationDashboard', { stationId: id, stationName: name });
                }}
                initialAction={pageParams?.action}
                initialFilter={pageParams?.filter}
              />
            )}
            {currentPage === 'deliveryNotes' && <DeliveryNotes />}
            {currentPage === 'invoices' && <Invoices initialTab={pageParams?.tab} />}
            {currentPage === 'payments' && (
              <Payments 
                onViewCustomer={(id) => {
                  navigateTo('customerDashboard', { customerId: id });
                }}
                initialAction={pageParams?.action}
              />
            )}
            {currentPage === 'ledger' && (
              <Ledger 
                onViewCustomer={(id) => {
                  navigateTo('customerDashboard', { customerId: id });
                }}
              />
            )}
            {currentPage === 'fleet' && (
              <Fleet 
                onNavigate={(p) => navigateTo(p as Page)} 
                onNavigateToTruck={(reg) => { navigateTo('truckDashboard', { truckReg: reg }); }} 
                onNavigateToStation={(id, name) => {
                  navigateTo('stationDashboard', { stationId: id, stationName: name });
                }}
              />
            )}
            {currentPage === 'trucks' && <Trucks onNavigateToTruck={(reg) => { navigateTo('truckDashboard', { truckReg: reg }); }} />}
            {currentPage === 'truckDashboard' && (
              <TruckDashboard 
                truckReg={selectedTruckReg} 
                onNavigateToTruck={(reg) => { navigateTo('truckDashboard', { truckReg: reg }); }} 
                onNavigateToStation={(id, name) => {
                  navigateTo('stationDashboard', { stationId: id, stationName: name });
                }}
                onBack={() => window.history.back()} 
              />
            )}
            {currentPage === 'stationDashboard' && (
              <StationDashboard 
                stationId={selectedStationId}
                stationName={selectedStationName}
                onNavigateToStation={(id, name) => {
                  navigateTo('stationDashboard', { stationId: id, stationName: name });
                }}
                onBack={() => window.history.back()}
                onNavigateToPage={(p) => navigateTo(p as Page)}
              />
            )}
            {currentPage === 'customers' && (
              <Customers 
                onViewCustomer={(id) => {
                  navigateTo('customerDashboard', { customerId: id });
                }}
                onNavigate={(p) => navigateTo(p as Page)}
                onNavigateToCustomerStation={(id, name) => {
                  navigateTo('stationDashboard', { stationId: id, stationName: name });
                }}
                initialAction={pageParams?.action}
                initialFilter={pageParams?.filter}
              />
            )}
            {currentPage === 'customerStations' && (
              <Stations
                initialAction={pageParams?.action}
                onNavigateToStation={(id, name) => {
                  navigateTo('stationDashboard', { stationId: id, stationName: name });
                }}
                onNavigateToCustomerStation={(id, name) => {
                  navigateTo('stationDashboard', { stationId: id, stationName: name });
                }}
              />
            )}
            {currentPage === 'customerDashboard' && (
              <CustomerDashboard 
                customerId={selectedCustomerId || ''} 
                onBack={() => {
                  window.history.back();
                }} 
                onNavigateToStation={(id, name) => {
                  navigateTo('stationDashboard', { stationId: id, stationName: name });
                }}
              />
            )}
            {currentPage === 'customerStationDashboard' && (
              <CustomerStationDashboard
                stationId={selectedStationId}
                stationName={selectedStationName}
                onBack={() => window.history.back()}
                onNavigateToStation={(id, name) => {
                  navigateTo('stationDashboard', { stationId: id, stationName: name });
                }}
                onNavigateToCustomer={(id) => {
                  navigateTo('customerDashboard', { customerId: id });
                }}
              />
            )}
            {currentPage === 'reports' && <Reports />}
            {currentPage === 'assistant' && <AIAssistant />}
            {currentPage === 'settings' && <Settings />}
            {currentPage === 'stations' && (
              <Stations 
                initialAction={pageParams?.action}
                onNavigateToStation={(id, name) => {
                  navigateTo('stationDashboard', { stationId: id, stationName: name });
                }}
                onNavigateToCustomerStation={(id, name) => {
                  navigateTo('stationDashboard', { stationId: id, stationName: name });
                }}
              />
            )}
            {currentPage === 'products' && <Products />}
            {currentPage.startsWith('fuel') && (
              <FuelStationProvider>
                {currentPage === 'fuelHome' && (
                  <FuelSuiteHome
                    onNavigate={(p, action) => navigateTo(p as Page, action ? { action } : undefined)}
                  />
                )}
                {currentPage === 'fuelDaily' && <FuelDailyRecords />}
                {currentPage === 'fuelSales' && <FuelProductSales initialAction={pageParams?.action} />}
                {currentPage === 'fuelPurchases' && <FuelPurchases initialAction={pageParams?.action} />}
                {currentPage === 'fuelExpenses' && <FuelExpenses initialAction={pageParams?.action} />}
                {currentPage === 'fuelDebts' && <FuelDebts initialAction={pageParams?.action} />}
                {currentPage === 'fuelPaidDebts' && <FuelPaidDebts initialAction={pageParams?.action} />}
                {currentPage === 'fuelPayments' && <FuelPayments initialAction={pageParams?.action} />}
                {currentPage === 'fuelSetup' && <FuelSetup initialAction={pageParams?.action} />}
                {currentPage === 'fuelProducts' && <FuelProducts initialAction={pageParams?.action} />}
                {currentPage === 'fuelProfit' && <FuelProfit />}
              </FuelStationProvider>
            )}
          </ErrorBoundary>
        </main>
      </div>
      {isProfileOpen && (
        <ProfileDrawer 
          onClose={() => setIsProfileOpen(false)} 
        />
      )}
    </div>
  );
}


function DefaultExport() {
  return (
    <SyncProvider>
      <ThemeProvider>
        <AuthProvider>
          <Main />
        </AuthProvider>
      </ThemeProvider>
    </SyncProvider>
  );
}

function Main() {
  const { user, login, loginWithEmail, signupWithEmail, resetPasswordWithEmail } = useAuth();
  const { colorMode, toggleColorMode } = useTheme();
  const [isLogin, setIsLogin] = useState(true);
  const [isForgotPassword, setIsForgotPassword] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(false);

  if (!user) {
    const handleEmailAuth = async (e: React.FormEvent) => {
      e.preventDefault();
      setError('');
      setMessage('');
      setLoading(true);

      try {
        if (isForgotPassword) {
          await resetPasswordWithEmail(email);
          setMessage('Password reset link sent to your email.');
          setIsForgotPassword(false);
        } else if (isLogin) {
          await loginWithEmail(email, password);
        } else {
          if (password !== confirmPassword) {
            throw new Error('Passwords do not match');
          }
          await signupWithEmail(email, password);
        }
      } catch (err: any) {
        let msg = err.message || 'An error occurred during authentication.';
        if (err.code === 'auth/invalid-credential' || msg.includes('auth/invalid-credential')) {
          msg = 'Invalid email or password. Please check your credentials and try again.';
        } else if (err.code === 'auth/email-already-in-use' || msg.includes('auth/email-already-in-use')) {
          msg = 'This email is already registered. Please sign in instead.';
        }
        setError(msg);
      } finally {
        setLoading(false);
      }
    };

    return (
      <div className="h-screen flex flex-col items-center justify-center theme-bg-gradient text-theme-text font-sans font-medium transition-colors">
        <button
          onClick={toggleColorMode}
          title={colorMode === 'dark' ? 'Switch to light mode (white background)' : 'Switch to dark mode (black background)'}
          className="fixed top-4 right-4 z-50 p-2.5 rounded-full border border-theme-border bg-theme-panel text-theme-text-muted hover:text-amber-400 hover:border-amber-500/40 transition-colors cursor-pointer"
        >
          {colorMode === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </button>
        <div className="w-full max-w-sm p-8 glass-panel rounded-xl border border-theme-border flex flex-col items-center transition-colors">
          <div className="w-16 h-16 bg-slate-50 dark:bg-white/5 border border-theme-border rounded-xl flex items-center justify-center mb-6 shadow-sm">
            <FireLEIcon className="w-12 h-12" />
          </div>
          <h2 className="text-4xl font-bold tracking-tight mb-2 text-center text-theme-text">Loruk Energy Ltd Pro</h2>
          <p className="text-gray-400 text-center mb-6 text-lg">
            {isForgotPassword ? 'Reset your password' : 'Sign in to manage fuel distribution'}
          </p>

          {isLogin && !isForgotPassword && (
            <div className="text-xs text-blue-500 dark:text-blue-400 text-center mb-6 bg-blue-500/5 p-3 rounded-lg border border-theme-border leading-relaxed">
              💡 <strong>First Time?</strong> If you have not created an email/password account yet, click <strong>Sign up</strong> at the bottom to register your email <strong>enockloriso@gmail.com</strong>.
            </div>
          )}
          
          {error && (
            <div className="w-full p-4 mb-4 text-sm text-red-800 dark:text-red-200 bg-red-50 dark:bg-red-950/40 rounded-lg border border-red-200 dark:border-red-900/50">
              {error.includes('unauthorized-domain') || error.includes('Authorized domains') ? (
                <div className="space-y-3 text-left">
                  <p className="font-bold flex items-center gap-1.5 text-red-700 dark:text-red-400">
                    <AlertTriangle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0" />
                    Google Domain Unauthorized
                  </p>
                  <p className="text-xs leading-relaxed text-gray-600 dark:text-red-300">
                    This preview is running on a secure domain which is not yet authorized in your Firebase Settings under Authentication.
                  </p>
                  <div className="space-y-1.5 bg-red-100/50 dark:bg-red-950/40 p-2.5 rounded border border-red-200/50 dark:border-red-900/30">
                    <p className="font-semibold text-xs text-gray-700 dark:text-red-300">Authorized Domain to add:</p>
                    <code className="block text-[10px] bg-white dark:theme-bg-gradient p-1.5 rounded border border-red-200/50 dark:border-red-900/40 font-mono select-all text-theme-text break-all font-semibold">
                      {window.location.hostname}
                    </code>
                  </div>
                  <ol className="list-decimal pl-4 text-[11px] space-y-1 text-gray-600 dark:text-red-350">
                    <li>Go to your <a href="https://console.firebase.google.com/" target="_blank" rel="noreferrer" className="underline text-blue-650 dark:text-blue-400 font-bold">Firebase Console</a></li>
                    <li>Click on <b>Authentication &gt; Settings &gt; Authorized domains</b></li>
                    <li>Add the domains listed above!</li>
                  </ol>
                  <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 mt-2 bg-emerald-500/10 p-2.5 rounded-lg border border-emerald-500/20 leading-snug">
                    💡 <strong>Quick Fallback:</strong> Register with Email &amp; Password (click <strong>Sign up</strong> below), which works instantly and has no domain requirements!
                  </div>
                </div>
              ) : error.includes('Invalid email or password') || error.includes('invalid-credential') ? (
                <div className="space-y-2 text-left">
                  <p className="font-bold flex items-center gap-1.5 text-red-700 dark:text-red-400">
                    <AlertTriangle className="w-4.5 h-4.5 text-red-600 dark:text-red-400 shrink-0" />
                    Authentication Failed
                  </p>
                  <p className="text-xs leading-relaxed text-gray-700 dark:text-red-300">
                    Invalid email or password credentials.
                  </p>
                  <div className="bg-blue-50 dark:bg-white/5 border border-theme-border p-2.5 rounded-md mt-2 text-[11px] text-blue-800 dark:text-theme-text-muted leading-normal">
                    💡 <strong>Don't have an email login yet?</strong> If this is your first time using email sign-in, you must register your email address first. 
                    <button 
                      type="button"
                      onClick={() => {
                        setIsLogin(false);
                        setError('');
                        setMessage('');
                      }}
                      className="block mt-1.5 font-bold underline hover:text-blue-900 dark:hover:text-white"
                    >
                      Click here to switch to Sign Up Form &rarr;
                    </button>
                  </div>
                </div>
              ) : error.includes('operation-not-allowed') ? (
                <div className="space-y-2 text-left">
                  <p className="font-bold flex items-center gap-1.5 text-red-700 dark:text-red-400">
                    <AlertTriangle className="w-4.5 h-4.5 text-red-600 dark:text-red-400 shrink-0" />
                    Sign-in Method Disabled
                  </p>
                  <p className="text-xs leading-relaxed text-gray-700 dark:text-red-300">
                    This authentication method is not allowed by your Firebase project's configuration.
                  </p>
                  <div className="bg-blue-50 dark:bg-white/5 border border-theme-border p-2.5 rounded-md mt-2 text-[11px] text-blue-800 dark:text-theme-text-muted leading-normal">
                    💡 <strong>Did you just enable it?</strong> If you are testing this on Netlify, make sure you have deployed the latest version of the app so Netlify uses the correct Firebase Configuration. Currently, Netlify might be using an older configuration where these sign-in methods were not enabled.
                  </div>
                </div>
              ) : (
                error
              )}
            </div>
          )}
          {message && <div className="w-full p-3 mb-4 text-sm text-emerald-600 bg-emerald-50 dark:bg-emerald-900/40 dark:text-emerald-300 rounded-lg border border-emerald-200 dark:border-emerald-800">{message}</div>}
          
          <form onSubmit={handleEmailAuth} className="w-full mb-6">
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-semibold text-theme-text-muted mb-1">Email</label>
                <input 
                  type="email" 
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-4 py-2 glass-input rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none transition-all dark:text-white"
                  placeholder="Enter your email"
                  required
                />
              </div>
              
              {!isForgotPassword && (
                <div>
                  <div className="flex justify-between items-center mb-1">
                    <label className="block text-sm font-semibold text-theme-text-muted">Password</label>
                    {isLogin && (
                      <button 
                        type="button" 
                        onClick={() => { setIsForgotPassword(true); setError(''); setMessage(''); }} 
                        className="text-sm text-blue-500 dark:text-blue-400 font-semibold hover:underline"
                      >
                        Forgot password?
                      </button>
                    )}
                  </div>
                  <input 
                    type="password" 
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full px-4 py-2 glass-input rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none transition-all dark:text-white"
                    placeholder="Enter your password"
                    required
                  />
                </div>
              )}

              {!isLogin && !isForgotPassword && (
                <div>
                  <label className="block text-sm font-semibold text-theme-text-muted mb-1">Confirm Password</label>
                  <input 
                    type="password" 
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="w-full px-4 py-2 glass-input rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none transition-all dark:text-white"
                    placeholder="Confirm your password"
                    required
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 px-4 bg-blue-500/10 hover:bg-blue-500/20 text-blue-400 border border-blue-500/30 rounded-lg font-semibold transition-all"
              >
                {loading ? 'Processing...' : (isForgotPassword ? 'Send Reset Link' : (isLogin ? 'Sign In' : 'Sign Up'))}
              </button>
            </div>
          </form>
          
          <div className="w-full flex items-center justify-between mb-6">
            <hr className="w-full border-theme-border" />
            <span className="p-2 text-sm text-gray-400">OR</span>
            <hr className="w-full border-theme-border" />
          </div>

          <button
            onClick={async () => {
              setError('');
              setMessage('');
              try {
                await login();
              } catch (err: any) {
                let msg = err.message || 'Error signing in with Google';
                if (err.code === 'auth/popup-closed-by-user' || msg.includes('auth/popup-closed-by-user')) {
                  msg = 'Sign in was cancelled.';
                } else if (err.code === 'auth/unauthorized-domain' || msg.includes('auth/unauthorized-domain')) {
                  msg = 'This domain is not authorized for Google Sign-In. Please add it to your Firebase Console under Authentication > Settings > Authorized domains.';
                }
                setError(msg);
              }
            }}
            className="w-full py-2.5 px-4 glass-input hover:bg-white/5 dark:hover:bg-blue-900/30 text-gray-700 dark:text-blue-400 glow-blue-text rounded-lg flex items-center justify-center gap-2 font-semibold transition-all shadow-sm"
          >
            <LogIn className="w-5 h-5" />
            Continue with Google
          </button>
          
          <p className="mt-6 text-sm text-gray-500 dark:text-gray-400 text-center">
            {isForgotPassword ? (
              <button 
                onClick={() => { setIsForgotPassword(false); setError(''); setMessage(''); }} 
                className="text-blue-500 dark:text-blue-400 font-semibold hover:underline"
              >
                Back to Sign In
              </button>
            ) : (
              <>
                {isLogin ? "Don't have an account? " : "Already have an account? "}
                <button 
                  onClick={() => {
                    setIsLogin(!isLogin);
                    setError('');
                    setMessage('');
                  }} 
                  className="text-blue-500 dark:text-blue-400 font-semibold hover:underline"
                >
                  {isLogin ? 'Sign up' : 'Sign in'}
                </button>
              </>
            )}
          </p>
        </div>
      </div>
    );
  }
  return <AuthenticatedApp />;
}

export default DefaultExport;
