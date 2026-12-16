import React, { createContext, useContext, useEffect, useMemo, useRef } from 'react';
import {
  ProductDef,
  ProcBankReconciliation,
  ProcDriver,
  ProcLoadingRecord,
  ProcPurchaseInvoice,
  ProcPurchaseOrder,
  ProcPurchaseReceipt,
  ProcSettings,
  ProcTransporter,
  ProcTruck,
  ProcVendor,
  ProcVendorPayment,
} from '../../types';
import {
  ensureDefaultProcSettings,
  useProcBankRecons,
  useProcDrivers,
  useProcInvoices,
  useProcLoadingRecords,
  useProcOrders,
  useProcPayments,
  useProcReceipts,
  useProcSettings,
  useProcTransporters,
  useProcTrucks,
  useProcVendors,
} from '../../lib/procurementDb';
import { useProducts } from '../../lib/operationsDb';
import { useAuth } from '../../lib/auth';
import { DEFAULT_PROC_SETTINGS } from '../../lib/procurementLogic';

export interface ProcurementContextValue {
  vendors: ProcVendor[];
  transporters: ProcTransporter[];
  trucks: ProcTruck[];
  drivers: ProcDriver[];
  orders: ProcPurchaseOrder[];
  receipts: ProcPurchaseReceipt[];
  invoices: ProcPurchaseInvoice[];
  loadingRecords: ProcLoadingRecord[];
  payments: ProcVendorPayment[];
  recons: ProcBankReconciliation[];
  products: ProductDef[];
  settings: ProcSettings;
  loading: boolean;
  refreshAll: () => void;
}

const ProcurementContext = createContext<ProcurementContextValue | undefined>(undefined);

let settingsSeedStarted = false;

export function ProcurementProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const { vendors, loading: lVendors, refresh: rVendors } = useProcVendors();
  const { transporters, loading: lTransporters, refresh: rTransporters } = useProcTransporters();
  const { trucks, loading: lTrucks, refresh: rTrucks } = useProcTrucks();
  const { drivers, loading: lDrivers, refresh: rDrivers } = useProcDrivers();
  const { orders, loading: lOrders, refresh: rOrders } = useProcOrders();
  const { receipts, loading: lReceipts, refresh: rReceipts } = useProcReceipts();
  const { invoices, loading: lInvoices, refresh: rInvoices } = useProcInvoices();
  const { loadingRecords, loading: lLoading, refresh: rLoading } = useProcLoadingRecords();
  const { payments, loading: lPayments, refresh: rPayments } = useProcPayments();
  const { recons, loading: lRecons, refresh: rRecons } = useProcBankRecons();
  const { settings: settingsList, loading: lSettings, refresh: rSettings } = useProcSettings();
  const { data: products } = useProducts();

  const seedAttempted = useRef(false);
  useEffect(() => {
    if (lSettings || settingsList.length > 0) return;
    if (seedAttempted.current || settingsSeedStarted) return;
    seedAttempted.current = true;
    settingsSeedStarted = true;
    ensureDefaultProcSettings(settingsList, user?.email || 'system')
      .then(() => rSettings())
      .catch(err => {
        settingsSeedStarted = false;
        console.error('Failed to seed procurement settings:', err);
      });
  }, [lSettings, settingsList.length, user?.email]);

  const settings = useMemo<ProcSettings>(() => {
    const stored = settingsList[0];
    return stored ? { ...DEFAULT_PROC_SETTINGS, ...stored } : { ...DEFAULT_PROC_SETTINGS };
  }, [settingsList]);

  const loading =
    lVendors || lTransporters || lTrucks || lDrivers || lOrders || lReceipts || lInvoices || lLoading || lPayments || lRecons;

  const refreshAll = () => {
    rVendors();
    rTransporters();
    rTrucks();
    rDrivers();
    rOrders();
    rReceipts();
    rInvoices();
    rLoading();
    rPayments();
    rRecons();
    rSettings();
  };

  const value: ProcurementContextValue = {
    vendors,
    transporters,
    trucks,
    drivers,
    orders,
    receipts,
    invoices,
    loadingRecords,
    payments,
    recons,
    products,
    settings,
    loading,
    refreshAll,
  };

  return <ProcurementContext.Provider value={value}>{children}</ProcurementContext.Provider>;
}

export function useProcurementData(): ProcurementContextValue {
  const ctx = useContext(ProcurementContext);
  if (!ctx) throw new Error('useProcurementData must be used within ProcurementProvider');
  return ctx;
}
