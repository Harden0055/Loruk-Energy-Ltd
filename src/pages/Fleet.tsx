import React, { useState, useMemo, useEffect } from 'react';
import { useAuth } from '../lib/auth';
import { useFleetExpenses, useCustomers, useTrucks, useCustomerStations } from '../lib/db';
import { formatCurrency, getStationColor, formatReportDate } from '../lib/utils';
import { formatProductLabel } from '../lib/productCatalog';
import { format } from 'date-fns';
import { Plus, Trash2, Download, Bot, Pencil, Truck, Paperclip, Copy, Check } from 'lucide-react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import AIInputModal from '../components/AIInputModal';
import { FleetExpense, FleetExpenseCategory } from '../types';
import {
  FLEET_EXPENSE_CATEGORIES,
  backfillFleetCreditMemos,
  customerFleetMode,
  fleetExpenseCreditsCustomer,
  isNewFleetEntry,
  deleteFleetExpenseWithLedger,
  fleetCategory,
  fleetCategoryLabel,
  createFleetExpenseWithLedger,
  updateFleetExpenseWithLedger,
  postFleetExpenseToLedger,
  resolveFleetLedgerTarget
} from '../lib/fleetLedger';
import type { FleetBackfillResult } from '../lib/fleetLedger';
import { ResponsiveContainer, BarChart, Bar, LineChart, Line, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts';
import { setupPdfHeader, addPdfFooter } from '../lib/pdfTemplate';
import { ExportFormatDialog } from '../components/ExportFormatDialog';
import { QuickAddTruckModal, QuickAddStationModal } from '../components/QuickAddModal';
import ReceiptProofUploader from '../components/ReceiptProofUploader';
import ReceiptProofModal, { ReceiptProofData } from '../components/ReceiptProofModal';

import { useStations } from '../lib/operationsDb';
import { stationKey } from '../lib/stationSeed';

const FALLBACK_REGISTRATIONS = ['KDE 179Y', 'KDL 019S', 'KCY 842Y', 'KCF 119R', 'KDW 028Y'];
const FALLBACK_STATIONS = ['Loruk - Ndalu', 'Loruk - Junction', 'Gel - Bungoma', 'Bendera', 'Gel - Kapenguria', 'Kengas', 'Luqman'];
export const FLEET_PRODUCTS = ['Diesel', 'Premium', 'Engine Oil', 'Brake Fluid', 'Greasing'] as const;
export type FleetProduct = typeof FLEET_PRODUCTS[number];
type Station = string;

export default function Fleet({ 
  onNavigateToTruck, 
  onNavigate,
  onNavigateToStation 
}: { 
  onNavigateToTruck?: (reg: string) => void;
  onNavigate?: (page: string) => void;
  onNavigateToStation?: (id: string, name: string) => void;
}) {
  const { user } = useAuth();
  const { expenses, loading } = useFleetExpenses();
  const { trucks } = useTrucks();
  const { customers } = useCustomers();

  const CAR_REGISTRATIONS = useMemo(() => {
    const regs = trucks.length > 0 ? trucks.map(t => t.registration.trim()) : FALLBACK_REGISTRATIONS;
    return Array.from(new Set(regs.filter(Boolean)));
  }, [trucks]);

  const [isAdding, setIsAdding] = useState(false);
  const [editingExpenseId, setEditingExpenseId] = useState<string | null>(null);
  const [showAddTruckModal, setShowAddTruckModal] = useState(false);
  const [showAddStationModal, setShowAddStationModal] = useState(false);
  
  const [carReg, setCarReg] = useState('');
  const [product, setProduct] = useState<string>('Diesel');
  const [receiptImage, setReceiptImage] = useState<string | null>(null);
  const [receiptText, setReceiptText] = useState('');
  const [viewingReceipt, setViewingReceipt] = useState<ReceiptProofData | null>(null);
  const [copiedExpenseId, setCopiedExpenseId] = useState<string | null>(null);
  
  useEffect(() => {
    if (CAR_REGISTRATIONS.length > 0 && (!carReg || !CAR_REGISTRATIONS.includes(carReg))) {
      setCarReg(CAR_REGISTRATIONS[0]);
    }
  }, [CAR_REGISTRATIONS, carReg]);

  const { stations } = useStations();
  const { stations: customerStations } = useCustomerStations();
  const STATION_OPTIONS = useMemo(() => {
    const activeStations = stations.filter(s => s.status === 'active');

    const formatLabel = (label: string) => {
      const cleaned = (label || '').replace(/^T\/A\s+/i, '').trim();
      const normalised = cleaned
        .toLowerCase()
        .replace(/\s*-\s*/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (normalised === 'gel kapenguria') return 'Gel - Kapenguria';
      if (normalised === 'gel bungoma') return 'Gel - Bungoma';
      if (normalised === 'loruk ndalu' || normalised === 'ndalu' || normalised === 'ndalu station') {
        return 'Loruk - Ndalu';
      }
      if (normalised === 'loruk junction' || normalised === 'junction' || normalised === 'junction station') {
        return 'Loruk - Junction';
      }
      return cleaned;
    };

    // De-duplicate aliases as well as exact labels so a station is never
    // offered twice (BSS/Bendera, Tartar/Tartar Global, etc.).
    const seen = new Set<string>();
    const options: { value: string; label: string }[] = [];

    const addOption = (rawName: string) => {
      if (!rawName) return;
      const formatted = formatLabel(rawName);
      const key = stationKey(formatted);
      if (formatted && key && !seen.has(key)) {
        seen.add(key);
        options.push({ value: formatted, label: formatted });
      }
    };

    // Use the station's own name — tradingAs can be the generic company name
    // for several stations, which used to collapse them into one option.
    activeStations.forEach(s => addOption(s.name || s.tradingAs || ''));

    // Trucks also fuel at customer stations, so those are valid choices too.
    customerStations.forEach(s => addOption(s.name));

    if (options.length === 0) {
      FALLBACK_STATIONS.forEach(s => addOption(s));
    }

    expenses.forEach(e => {
      if (e.station) addOption(e.station);
    });

    return options;
  }, [stations, customerStations, expenses]);

  const STATIONS = useMemo(() => STATION_OPTIONS.map(o => o.value), [STATION_OPTIONS]);

  const [station, setStation] = useState<string>('');

  useEffect(() => {
    if (STATIONS.length > 0 && (!station || !STATIONS.includes(station))) {
      setStation(STATIONS[0]);
    }
  }, [STATIONS, station]);

  // Which customer (if any) owns the selected station, and how fleet spending
  // at that station must be handled: posted to their ledger or reported only.
  const ledgerContext = useMemo(
    () => ({ customers, customerStations, stations }),
    [customers, customerStations, stations]
  );
  const ledgerTarget = useMemo(
    () => resolveFleetLedgerTarget(station, ledgerContext),
    [station, ledgerContext]
  );
  const ledgerMode = ledgerTarget ? customerFleetMode(ledgerTarget.customer) : undefined;

  // Historical expenses saved before automatic posting (or whose memo failed)
  // still need a customer credit memo. Count them for the bulk-conversion banner.
  const unlinkedLedgerExpenses = useMemo(
    () =>
      expenses.filter(expense => {
        if (expense.adjustmentId) return false;
        const target = resolveFleetLedgerTarget(expense.station, ledgerContext);
        if (!target) return false;
        if (customerFleetMode(target.customer) !== 'ledger') return false;
        return fleetExpenseCreditsCustomer(expense, target.customer);
      }),
    [expenses, ledgerContext]
  );

  const [amount, setAmount] = useState('');
  const [litres, setLitres] = useState('');
  const [rate, setRate] = useState('');
  const [date, setDate] = useState(() => {
    return localStorage.getItem('fleet_last_entered_date') || format(new Date(), 'yyyy-MM-dd');
  });
  const [category, setCategory] = useState<FleetExpenseCategory>('fuel');
  const [notes, setNotes] = useState('');

  useEffect(() => {
    if (isAdding && carReg && station) {
      const savedRateWithProd = localStorage.getItem(`fleet_rate_${carReg}_${station}_${product}`);
      const savedRate = savedRateWithProd || (product === 'Diesel' ? localStorage.getItem(`fleet_rate_${carReg}_${station}`) : null);
      if (savedRate) {
        setRate(savedRate);
      } else if (product === 'Greasing') {
        setRate('');
      }
    }
  }, [carReg, station, product, isAdding]);

  useEffect(() => {
    if (carReg && station && rate && isAdding) {
      localStorage.setItem(`fleet_rate_${carReg}_${station}_${product}`, rate);
      if (product === 'Diesel') {
        localStorage.setItem(`fleet_rate_${carReg}_${station}`, rate);
      }
    }
  }, [carReg, station, product, rate, isAdding]);

  const roundVal = (num: number) => {
    if (isNaN(num) || !isFinite(num)) return '';
    return (Math.round(num * 100) / 100).toString();
  };

  const handleLitresChange = (val: string) => {
    setLitres(val);
    const l = parseFloat(val);
    const r = parseFloat(rate);
    const a = parseFloat(amount);

    if (!isNaN(l) && l > 0) {
      if (!isNaN(r) && r > 0) {
        setAmount(roundVal(l * r));
      } else if (!isNaN(a) && a > 0) {
        setRate(roundVal(a / l));
      }
    }
  };

  const handleRateChange = (val: string) => {
    setRate(val);
    const r = parseFloat(val);
    const l = parseFloat(litres);
    const a = parseFloat(amount);

    if (!isNaN(r) && r > 0) {
      if (!isNaN(l) && l > 0) {
        setAmount(roundVal(l * r));
      } else if (!isNaN(a) && a > 0) {
        setLitres(roundVal(a / r));
      }
    }
  };

  const handleAmountChange = (val: string) => {
    setAmount(val);
    const a = parseFloat(val);
    const l = parseFloat(litres);
    const r = parseFloat(rate);

    if (!isNaN(a) && a > 0) {
      if (!isNaN(l) && l > 0) {
        setRate(roundVal(a / l));
      } else if (!isNaN(r) && r > 0) {
        setLitres(roundVal(a / r));
      }
    }
  };
  
  const [deleteDialog, setDeleteDialog] = useState<{isOpen: boolean, id: string | null}>({ isOpen: false, id: null });

  const [isDeleting, setIsDeleting] = useState(false);
  const [showBackfillConfirm, setShowBackfillConfirm] = useState(false);
  const [isBackfilling, setIsBackfilling] = useState(false);
  const [backfillResult, setBackfillResult] = useState<FleetBackfillResult | null>(null);
  const [selectedCar, setSelectedCar] = useState<string>('all');
  const [selectedStation, setSelectedStation] = useState<string>('all');
  const [selectedProduct, setSelectedProduct] = useState<string>('all');
  const [exportDialogOpen, setExportDialogOpen] = useState(false);
  const [exportData, setExportData] = useState<{ headers: string[]; rows: string[][]; filename: string } | null>(null);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  // const [showAIModal, setShowAIModal] = useState(false); // Commented out to reduce complexity if unused

  // Calculate truck fueling counts per station for dynamic green intensity
  const stationTruckCounts = useMemo(() => {
    const counts: Record<string, Set<string>> = {
      'ndalu': new Set(),
      'junction': new Set()
    };
    expenses.forEach(e => {
      const s = (e.station || '').toLowerCase();
      if (s.includes('ndalu') && e.carRegistration) {
        counts.ndalu.add(e.carRegistration);
      } else if (s.includes('junction') && e.carRegistration) {
        counts.junction.add(e.carRegistration);
      }
    });
    return {
      ndaluCount: counts.ndalu.size,
      junctionCount: counts.junction.size,
    };
  }, [expenses]);

  // Station badge colors — borderless tinted pills, one hue per station:
  // Bungoma = indigo, Ndalu = violet, Junction = purple, Kapenguria = green,
  // everyone else gets a slightly different shade of green (deterministic).
  const getStationBadgeStyle = (stationName: string) => {
    const s = (stationName || '').toLowerCase();
    if (s.includes('bungoma')) return 'bg-indigo-500/15 text-indigo-400 border border-transparent hover:border-indigo-400/40';
    if (s.includes('ndalu')) return 'bg-violet-500/15 text-violet-400 border border-transparent hover:border-violet-400/40';
    if (s.includes('junction')) return 'bg-purple-500/15 text-purple-400 border border-transparent hover:border-purple-400/40';
    if (s.includes('kapenguria')) return 'bg-emerald-500/15 text-emerald-400 border border-transparent hover:border-emerald-400/40';
    // Rest of the stations: slight variations within the green family
    const greens = [
      'bg-emerald-500/15 text-emerald-400 border border-transparent hover:border-emerald-400/40',
      'bg-emerald-600/15 text-emerald-500 border border-transparent hover:border-emerald-500/40',
      'bg-green-500/15 text-green-400 border border-transparent hover:border-green-400/40',
      'bg-emerald-400/15 text-emerald-300 border border-transparent hover:border-emerald-300/40',
      'bg-green-600/15 text-green-500 border border-transparent hover:border-green-500/40',
    ];
    let hash = 0;
    for (let i = 0; i < s.length; i++) hash = (hash * 31 + s.charCodeAt(i)) >>> 0;
    return greens[hash % greens.length];
  };

  const getProductBadgeStyle = (productName?: string) => {
    const p = (productName || 'Diesel').toLowerCase();
    if (p.includes('engine oil')) {
      return 'bg-[#6366F1]/15 text-[#818CF8] border border-transparent hover:border-[#818CF8]/40';
    }
    if (p.includes('brake fluid')) {
      return 'bg-amber-500/15 text-amber-300 border border-transparent hover:border-amber-400/40';
    }
    if (p.includes('greasing')) {
      return 'bg-cyan-500/15 text-cyan-300 border border-transparent hover:border-cyan-400/40';
    }
    if (p.includes('premium') || p.includes('super')) {
      return 'bg-teal-500/15 text-teal-300 border border-transparent hover:border-teal-400/40';
    }
    return 'bg-emerald-500/15 text-emerald-400 border border-transparent hover:border-emerald-400/40';
  };

  const filteredExpenses = useMemo(() => {
    let result = expenses;
    if (selectedCar !== 'all') result = result.filter(e => e.carRegistration === selectedCar);
    if (selectedStation !== 'all') result = result.filter(e => stationKey(e.station) === stationKey(selectedStation));
    if (selectedProduct !== 'all') {
      const target = selectedProduct.toLowerCase().trim();
      result = result.filter(e => {
        const prod = (e.product || 'Diesel').toLowerCase().trim();
        return prod === target;
      });
    }
    if (dateFrom) result = result.filter(e => e.date >= new Date(dateFrom).getTime());
    if (dateTo) result = result.filter(e => e.date <= new Date(dateTo).getTime() + 86399999);
    return result.sort((a, b) => b.date - a.date);
  }, [expenses, selectedCar, selectedStation, selectedProduct, dateFrom, dateTo]);

  const fleetExpensesSummary = useMemo(() => {
    return filteredExpenses.reduce((acc, curr) => {
      let car = acc.find(c => c.carRegistration === curr.carRegistration);
      if (!car) {
        car = { carRegistration: curr.carRegistration, Amount: 0 };
        acc.push(car);
      }
      car.Amount += curr.amount;
      return acc;
    }, [] as { carRegistration: string; Amount: number }[])
    .sort((a, b) => b.Amount - a.Amount);
  }, [filteredExpenses]);

  const truckConsumptionSummary = useMemo(() => {
    const productTarget = selectedProduct === 'all' ? null : selectedProduct.toLowerCase().trim();
    const regs = selectedCar === 'all'
      ? Array.from(new Set([
          ...CAR_REGISTRATIONS,
          ...expenses.map(e => e.carRegistration).filter(Boolean) as string[]
        ]))
      : [selectedCar];
    const rows = regs.map(reg => {
      const relevant = expenses.filter(e => {
        if (e.carRegistration !== reg) return false;
        if (productTarget && (e.product || 'Diesel').toLowerCase().trim() !== productTarget) return false;
        if (selectedStation !== 'all' && stationKey(e.station) !== stationKey(selectedStation)) return false;
        return true;
      });
      const amount = relevant.reduce((a, e) => a + e.amount, 0);
      const litres = relevant.reduce((a, e) => a + (e.litres || 0), 0);
      const lastDate = relevant.reduce((latest, e) => Math.max(latest, e.date || 0), 0);
      return {
        reg,
        fills: relevant.length,
        amount,
        litres,
        avg: litres > 0 ? amount / litres : 0,
        lastDate
      };
    }).filter(r => r.fills > 0).sort((a, b) => b.amount - a.amount);

    const totals = rows.reduce(
      (acc, r) => ({ fills: acc.fills + r.fills, amount: acc.amount + r.amount, litres: acc.litres + r.litres }),
      { fills: 0, amount: 0, litres: 0 }
    );
    return { rows, totals };
  }, [expenses, CAR_REGISTRATIONS, selectedProduct, selectedStation, selectedCar]);

  const TruckTick = (props: any) => {
    const { x, y, payload } = props;
    return (
      <text x={x} y={y} dy={4} textAnchor="end" fill="#9ca3af" fontSize={10} onClick={() => onNavigateToTruck?.(payload.value)} className="cursor-pointer hover:fill-indigo-400">
        {payload.value}
      </text>
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!amount || isNaN(Number(amount))) return;
    const userEmail = user?.email || 'Unknown';
    try {
      const data: Partial<FleetExpense> & { carRegistration: string; station: string; amount: number; date: number; createdBy: string } = {
        carRegistration: carReg,
        station,
        product: product || 'Diesel',
        amount: Number(amount),
        date: new Date(date).getTime(),
        createdBy: userEmail,
        category,
        notes: notes.trim()
      };
      if (receiptImage) data.receiptImage = receiptImage;
      if (receiptText.trim()) data.receiptText = receiptText.trim();
      if (litres && !isNaN(Number(litres))) data.litres = Number(litres);
      if (rate && !isNaN(Number(rate))) {
        data.rate = Number(rate);
      } else if (litres && Number(litres) > 0 && amount && Number(amount) > 0) {
        data.rate = Number((Number(amount) / Number(litres)).toFixed(2));
      }

      if (editingExpenseId) {
        const existing = expenses.find(exp => exp.id === editingExpenseId);
        if (existing) {
          await updateFleetExpenseWithLedger(editingExpenseId, data, existing, userEmail, ledgerContext);
        }
      } else {
        await createFleetExpenseWithLedger(data as Omit<FleetExpense, 'id'>, userEmail, ledgerContext);
      }
      setIsAdding(false);
      setEditingExpenseId(null);
      setAmount('');
      setLitres('');
      setRate('');
      setProduct('Diesel');
      setCategory('fuel');
      setNotes('');
      setReceiptImage(null);
      setReceiptText('');
      // Keep static date so user can record multiple expenses on the same date without it resetting!
    } catch (e) {
      console.error(e);
      alert('Failed to save expense: ' + (e instanceof Error ? e.message : String(e)));
    }
  };

  const handlePostToLedger = async (expense: FleetExpense) => {
    try {
      await postFleetExpenseToLedger(expense, user?.email || 'Unknown', ledgerContext);
    } catch (err) {
      console.error(err);
      alert('Could not post the credit memo: ' + (err instanceof Error ? err.message : String(err)));
    }
  };

  const handleBackfillCreditMemos = async () => {
    setIsBackfilling(true);
    try {
      const result = await backfillFleetCreditMemos(
        user?.email || 'Unknown',
        ledgerContext,
        expenses
      );
      setBackfillResult(result);
    } catch (err) {
      console.error(err);
      alert('Could not convert fleet expenses: ' + (err instanceof Error ? err.message : String(err)));
    } finally {
      setIsBackfilling(false);
      setShowBackfillConfirm(false);
    }
  };

  const generatePDF = async () => {
    const doc = new jsPDF();

    let currentY = await setupPdfHeader({
      doc,
      title: 'FLEET EXPENSES REPORT',
      leftBoxLines: [
        'Loruk Energy Limited',
        selectedStation === 'all' ? 'T/A Fleet Operations' : `T/A ${selectedStation}`,
        'P.O BOX 342',
        `Truck Reg: ${selectedCar === 'all' ? 'All Trucks' : selectedCar}`
      ],
      rightBoxLines: [
        { label: 'From Date    :', value: dateFrom ? format(new Date(dateFrom), 'PPP') : 'All Dates' },
        { label: 'To Date        :', value: dateTo ? format(new Date(dateTo), 'PPP') : 'All Dates' }
      ]
    });

    const totalAmount = filteredExpenses.reduce((acc, e) => acc + e.amount, 0);
    const totalLitres = filteredExpenses.reduce((acc, e) => acc + (e.litres || 0), 0);

    const carTotals: Record<string, number> = {};
    const carLitres: Record<string, number> = {};
    const stationTotals: Record<string, number> = {};
    const productTotals: Record<string, number> = {};
    const categoryTotals: Record<string, number> = {};
    filteredExpenses.forEach(e => {
      carTotals[e.carRegistration] = (carTotals[e.carRegistration] || 0) + e.amount;
      carLitres[e.carRegistration] = (carLitres[e.carRegistration] || 0) + (e.litres || 0);
      if (e.station) {
        stationTotals[e.station] = (stationTotals[e.station] || 0) + e.amount;
      }
      const prod = e.product || 'Diesel';
      productTotals[prod] = (productTotals[prod] || 0) + e.amount;
      const cat = fleetCategoryLabel(e.category);
      categoryTotals[cat] = (categoryTotals[cat] || 0) + e.amount;
    });

    // Small elegant box for total
    doc.setFillColor(245, 247, 250);
    doc.setDrawColor(218, 223, 230);
    doc.setLineWidth(0.3);
    doc.roundedRect(14, currentY, 130, 14, 2, 2, 'FD');

    // Text inside box
    doc.setFontSize(9.5);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(60, 60, 60);
    doc.text('Total Amount:', 18, currentY + 9);
    
    // Value
    doc.setFont("helvetica", "bold");
    doc.setTextColor(0, 0, 0);
    doc.text(formatCurrency(totalAmount), 58, currentY + 9);

    doc.setFont("helvetica", "bold");
    doc.setTextColor(60, 60, 60);
    doc.text('Total Litres:', 96, currentY + 9);
    
    doc.setTextColor(0, 0, 0);
    doc.text(`${totalLitres.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} L`, 118, currentY + 9);
    
    // Reset colors & font for layout
    doc.setFont("helvetica", "normal");
    doc.setTextColor(0, 0, 0);
    currentY += 21;

    // Summary block by Product
    doc.setFontSize(10);
    doc.setFont("helvetica", "bold");
    doc.text('Summary by Product:', 14, currentY);
    doc.setFont("helvetica", "normal");
    currentY += 6;
    
    Object.entries(productTotals)
      .sort(([, a], [, b]) => b - a)
      .forEach(([prod, amt]) => {
        doc.text(`${prod}: ${formatCurrency(amt)}`, 14, currentY);
        currentY += 6;
      });

    currentY += 2;

    // Summary block by Expense Type
    doc.setFontSize(10);
    doc.setFont("helvetica", "bold");
    doc.text('Summary by Expense Type:', 14, currentY);
    doc.setFont("helvetica", "normal");
    currentY += 6;

    Object.entries(categoryTotals)
      .sort(([, a], [, b]) => b - a)
      .forEach(([cat, amt]) => {
        doc.text(`${cat}: ${formatCurrency(amt)}`, 14, currentY);
        currentY += 6;
      });

    currentY += 2;

    // Summary block by Car
    doc.setFontSize(10);
    doc.setFont("helvetica", "bold");
    doc.text('Summary by Truck:', 14, currentY);
    doc.setFont("helvetica", "normal");
    currentY += 6;
    
    Object.entries(carTotals)
      .sort(([, a], [, b]) => b - a)
      .forEach(([car, amount]) => {
      const litresForCar = carLitres[car] || 0;
      doc.text(`${car}: ${formatCurrency(amount)} (${litresForCar.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} L)`, 14, currentY);
      currentY += 6;
    });

    if (selectedStation === 'all') {
      currentY += 2;
      doc.setFont("helvetica", "bold");
      doc.text('Summary by Station:', 14, currentY);
      doc.setFont("helvetica", "normal");
      currentY += 6;
      
      Object.entries(stationTotals)
        .sort(([, a], [, b]) => b - a)
        .forEach(([station, amount]) => {
        const stationLabel = STATION_OPTIONS.find(opt => opt.value === station)?.label || station;
        doc.text(`${stationLabel}: ${formatCurrency(amount)}`, 14, currentY);
        currentY += 6;
      });
    }

    currentY += 2;

    // Table
    autoTable(doc, {
      startY: currentY,
      theme: 'grid',
      headStyles: { fillColor: [245, 245, 245], textColor: [0, 0, 0], fontStyle: 'normal', lineWidth: 0.1, lineColor: [200, 200, 200] },
      bodyStyles: { textColor: [0, 0, 0], lineWidth: 0.1, lineColor: [200, 200, 200] },
      footStyles: { fillColor: [245, 245, 245], textColor: [0, 0, 0], fontStyle: 'normal', lineWidth: 0.1, lineColor: [200, 200, 200] },
      head: [['Date', 'Truck Reg', 'Station', 'Product', 'Type', 'Litres / Qty', 'Amount']],
      body: [...filteredExpenses].sort((a,b) => a.date - b.date).map(e => [
        format(e.date, 'MMM d, yyyy'), 
        e.carRegistration, 
        e.station ? (STATION_OPTIONS.find(opt => opt.value === e.station)?.label || e.station) : '-', 
        formatProductLabel(e.product || 'Diesel'),
        fleetCategoryLabel(e.category),
        e.litres ? `${e.litres} L` : '-',
        `${e.amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} KES`
      ]),
      foot: [['', '', '', '', 'Total', `${totalLitres.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} L`, `${totalAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} KES`]],
    });

    // Footer section
    // @ts-ignore
    addPdfFooter(
      doc, 
      (doc as any).lastAutoTable.finalY + 10, 
      selectedStation === 'all' ? 'All Stations' : `${STATION_OPTIONS.find(opt => opt.value === selectedStation)?.label || selectedStation} Station`,
      'P.O BOX 342'
    );

    doc.save(`fleet-expenses-${format(new Date(), 'yyyyMMdd')}.pdf`);
  };

  const openExportDialog = () => {
    const headers = ['Date', 'Truck Reg', 'Station', 'Product', 'Expense Type', 'Notes', 'Litres', 'Amount (KES)'];
    const rows = [...filteredExpenses]
      .sort((a, b) => a.date - b.date)
      .map(e => [
        formatReportDate(e.date),
        e.carRegistration,
        e.station ? (STATION_OPTIONS.find(opt => opt.value === e.station)?.label || e.station) : '-',
        formatProductLabel(e.product || 'Diesel'),
        fleetCategoryLabel(e.category),
        e.notes || '-',
        e.litres ? e.litres.toFixed(2) : '-',
        e.amount.toFixed(2)
      ]);
    setExportData({ headers, rows, filename: `fleet-expenses-${format(new Date(), 'yyyy-MM-dd')}` });
    setExportDialogOpen(true);
  };

  const handleExport = async (fmt: 'pdf' | 'xls' | 'csv') => {
    if (fmt === 'pdf') {
      await generatePDF();
      return;
    }
    if (!exportData) return;
    const { headers, rows, filename } = exportData;

    if (fmt === 'csv') {
      const csv = [headers, ...rows]
        .map(cols => cols.map(c => `"${String(c).replace(/"/g, '""')}"`).join(','))
        .join('\n');
      const blob = new Blob([csv], { type: 'text/csv' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${filename}.csv`;
      link.click();
      URL.revokeObjectURL(url);
      return;
    }

    const tableHtml = `
      <html>
        <head><meta charset="utf-8"></head>
        <body>
          <table border="1">
            <thead><tr>${headers.map(h => `<th>${h}</th>`).join('')}</tr></thead>
            <tbody>
              ${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}
            </tbody>
          </table>
        </body>
      </html>
    `;
    const blob = new Blob([tableHtml], { type: 'application/vnd.ms-excel' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${filename}.xls`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-3 font-sans">
      <div className="flex flex-wrap justify-between items-center gap-2">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-theme-text">Fleet Fuelling &amp; Expenses</h2>
          <p className="text-xs text-gray-500">Truck fuelling, repairs, insurance and logistics costs</p>
        </div>
        <div className="flex items-center gap-2">
          {onNavigate && (
            <button 
              onClick={() => onNavigate('truckDashboard')}
              className="px-3 py-1.5 bg-[#4338CA]/15 hover:bg-[#4338CA]/25 text-[#4338CA] border border-[#4338CA]/30 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
               <Truck className="w-4 h-4 text-[#4338CA]" />
               Truck Dashboard
            </button>
          )}
          <button onClick={openExportDialog} className="bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer">
            <Download className="w-4 h-4" /> Export
          </button>
          <button 
            onClick={() => {
              if (editingExpenseId) {
                setEditingExpenseId(null);
                setAmount(''); 
                setLitres(''); 
                setRate('');
                setProduct('Diesel');
                setCategory('fuel');
                setNotes('');
                // Keep static date intact
                setCarReg(CAR_REGISTRATIONS[0] || '');
                setStation(STATIONS[0] || '');
                setIsAdding(true);
              } else {
                setIsAdding(!isAdding);
                if (!isAdding) {
                  setProduct('Diesel');
                  setCategory('fuel');
                  setNotes('');
                }
              }
            }} 
            className="px-3 py-1.5 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-400 border border-emerald-500/30 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" /> Add Expense
          </button>
        </div>
      </div>

      {backfillResult && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-200">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="font-bold">Credit memo sync complete</span>
            <span>{backfillResult.posted} posted</span>
            {backfillResult.removed > 0 && (
              <span>{backfillResult.removed} old/internal memos removed</span>
            )}
            {backfillResult.adopted > 0 && <span>{backfillResult.adopted} existing memo linked</span>}
            <span>{backfillResult.alreadyPosted} already linked</span>
            <span>{backfillResult.skippedDeliveries} report-only</span>
            {backfillResult.skippedLegacy > 0 && (
              <span>{backfillResult.skippedLegacy} historic (not credited)</span>
            )}
            {backfillResult.skippedInternal > 0 && (
              <span>{backfillResult.skippedInternal} not credited</span>
            )}
            {backfillResult.unresolved > 0 && <span>{backfillResult.unresolved} station unresolved</span>}
            {backfillResult.failed > 0 && <span className="text-amber-300">{backfillResult.failed} failed</span>}
            <span className="text-emerald-300/80">({backfillResult.scanned} scanned)</span>
          </div>
          <button
            type="button"
            onClick={() => setBackfillResult(null)}
            className="text-[11px] font-semibold underline cursor-pointer text-emerald-300 hover:text-emerald-200"
          >
            Dismiss
          </button>
        </div>
      )}

      {unlinkedLedgerExpenses.length > 0 && !backfillResult && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#4338CA]/30 bg-[#4338CA]/[0.08] px-3.5 py-2.5 text-xs">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-[#4338CA]/20 text-[#818CF8] font-bold">
              {unlinkedLedgerExpenses.length}
            </span>
            <div>
              <p className="font-bold text-slate-200">Fleet expenses not yet in a customer ledger</p>
              <p className="text-[11px] text-slate-400">
                {unlinkedLedgerExpenses.length} ledger-mode {unlinkedLedgerExpenses.length === 1 ? 'expense has' : 'expenses have'} no credit memo yet.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowBackfillConfirm(true)}
            className="px-3 py-1.5 bg-[#4338CA]/20 hover:bg-[#4338CA]/30 text-[#818CF8] border border-[#4338CA]/40 rounded-lg text-xs font-semibold transition-colors cursor-pointer"
          >
            Sync from Fleet Fuelling
          </button>
        </div>
      )}

      {isAdding && (
        <div id="add-expense-form-container" className="glass-panel p-3.5 border border-theme-border rounded-xl shadow-sm">
          <div className="flex items-center justify-between mb-2">
            <h3 className="text-sm font-bold text-slate-200">{editingExpenseId ? 'Edit' : 'Add'} Expense</h3>
            <span className="text-[10px] text-slate-100 font-medium bg-[#4338CA]/15 border border-[#4338CA]/30 px-2 py-0.5 rounded">
              ⚡ Rate × Litres = Amount auto-calculation
            </span>
          </div>
          <form onSubmit={handleSubmit} className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2 items-end">
            <div>
              <label className="block text-[10px] font-semibold text-slate-400 mb-0.5">Date</label>
              <input 
                type="date" 
                required 
                value={date} 
                onChange={(e) => {
                  setDate(e.target.value);
                  localStorage.setItem('last_static_date', e.target.value);
                  localStorage.setItem('fleet_last_entered_date', e.target.value);
                }} 
                className="w-full px-2.5 py-1.5 glass-panel border border-theme-border rounded-md text-slate-200 font-semibold focus:outline-none focus:ring-1 focus:ring-[#4338CA] text-xs" 
              />
            </div>
            <div>
              <label className="block text-[10px] font-semibold text-slate-400 mb-0.5">Truck</label>
              <div className="flex items-center gap-1">
                <select 
                  value={carReg} 
                  onChange={(e) => {
                    if (e.target.value === '__ADD_NEW_TRUCK__') {
                      setShowAddTruckModal(true);
                    } else {
                      setCarReg(e.target.value);
                    }
                  }} 
                  className="flex-1 min-w-0 px-2 py-1.5 glass-panel border border-theme-border rounded-md text-slate-200 font-semibold focus:outline-none focus:ring-1 focus:ring-[#4338CA] text-xs"
                >
                  <option value="__ADD_NEW_TRUCK__" className="bg-[#1e1b4b] text-slate-100 font-bold">
                    + Add New Truck...
                  </option>
                  {CAR_REGISTRATIONS.map((r, idx) => (
                    <option key={`opt-truck-${r}-${idx}`} value={r} className="bg-black text-slate-200">
                      {r}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => setShowAddTruckModal(true)}
                  className="p-1.5 bg-[#4338CA]/15 hover:bg-[#4338CA]/25 text-[#4338CA] border border-[#4338CA]/30 rounded-md shrink-0 cursor-pointer flex items-center justify-center transition-colors shadow-sm"
                  title="Add new truck shortcut"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
            <div>
              <label className="block text-[10px] font-semibold text-slate-400 mb-0.5">Station</label>
              <div className="flex items-center gap-1">
                <select 
                  value={station} 
                  onChange={(e) => {
                    if (e.target.value === '__ADD_NEW_STATION__') {
                      setShowAddStationModal(true);
                    } else {
                      setStation(e.target.value as Station);
                    }
                  }} 
                  className="flex-1 min-w-0 px-2 py-1.5 glass-panel border border-theme-border rounded-md text-slate-200 font-semibold focus:outline-none focus:ring-1 focus:ring-indigo-500 text-xs"
                >
                  <option value="__ADD_NEW_STATION__" className="bg-[#062c1b] text-emerald-300 font-bold">
                    + Add New Station...
                  </option>
                  {STATION_OPTIONS.map((s, idx) => (
                    <option key={`opt-station-${s.value}-${idx}`} value={s.value} className="bg-black text-slate-200">
                      {s.label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => setShowAddStationModal(true)}
                  className="p-1.5 bg-emerald-500/15 hover:bg-emerald-500/25 text-[#059669] border border-emerald-500/30 rounded-md shrink-0 cursor-pointer flex items-center justify-center transition-colors shadow-sm"
                  title="Add new station shortcut"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
            <div>
              <label className="block text-[10px] font-semibold text-[#4338CA] mb-0.5">Product</label>
              <select 
                value={product} 
                onChange={(e) => setProduct(e.target.value)} 
                className="w-full px-2.5 py-1.5 glass-panel border border-[#4338CA]/40 rounded-md text-slate-200 font-semibold focus:outline-none focus:ring-1 focus:ring-[#4338CA] text-xs"
              >
                {FLEET_PRODUCTS.map((p) => (
                  <option key={`opt-prod-${p}`} value={p} className="bg-black text-slate-200">
                    {formatProductLabel(p)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[10px] font-semibold text-slate-400 mb-0.5">
                {product === 'Greasing' ? 'Qty / Serv' : 'Litres (L)'}
              </label>
              <input 
                type="number" 
                min="0" 
                step="0.01" 
                value={litres} 
                onChange={(e) => handleLitresChange(e.target.value)} 
                className="w-full px-2.5 py-1.5 glass-panel border border-theme-border rounded-md text-slate-200 font-semibold focus:outline-none focus:ring-1 focus:ring-[#4338CA] text-xs font-mono" 
                placeholder={product === 'Greasing' ? 'Qty (opt)' : 'Litres'} 
              />
            </div>
            <div>
              <label className="block text-[10px] font-semibold text-[#4338CA] mb-0.5 flex items-center justify-between">
                <span>{product === 'Greasing' ? 'Rate/Unit' : 'Rate (KES/L)'}</span>
                <span className="text-[9px] text-slate-400 font-normal">Auto</span>
              </label>
              <input 
                type="number" 
                min="0" 
                step="0.01" 
                value={rate} 
                onChange={(e) => handleRateChange(e.target.value)} 
                className="w-full px-2.5 py-1.5 glass-panel border border-[#4338CA]/40 rounded-md text-slate-200 font-semibold focus:outline-none focus:ring-1 focus:ring-[#4338CA] text-xs font-mono placeholder:text-gray-500" 
                placeholder={product === 'Greasing' ? 'Rate (opt)' : 'Rate'} 
              />
            </div>
            <div>
              <label className="block text-[10px] font-semibold text-slate-400 mb-0.5">Amount (KES)</label>
              <input type="number" required min="0" step="0.01" value={amount} onChange={(e) => handleAmountChange(e.target.value)} className="w-full px-2.5 py-1.5 glass-panel border border-theme-border rounded-md text-slate-200 font-semibold focus:outline-none focus:ring-1 focus:ring-indigo-500 text-xs font-mono" placeholder="Amount" />
            </div>
            <div>
              <label className="block text-[10px] font-semibold text-slate-400 mb-0.5">Expense Type</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as FleetExpenseCategory)}
                className="w-full px-2.5 py-1.5 glass-panel border border-theme-border rounded-md text-slate-200 font-semibold focus:outline-none focus:ring-1 focus:ring-[#4338CA] text-xs"
              >
                {FLEET_EXPENSE_CATEGORIES.map(c => (
                  <option key={`opt-cat-${c.value}`} value={c.value} className="bg-black text-slate-200">
                    {c.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="col-span-2 sm:col-span-4 lg:col-span-8">
              <label className="block text-[10px] font-semibold text-slate-400 mb-0.5">Description (optional)</label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full px-2.5 py-1.5 glass-panel border border-theme-border rounded-md text-slate-200 focus:outline-none focus:ring-1 focus:ring-[#4338CA] text-xs"
                placeholder="e.g. full service, tyre replacement, premium insurance"
              />
            </div>

            {ledgerTarget && (
              <div className="col-span-2 sm:col-span-4 lg:col-span-8 flex items-center gap-2 text-[11px] rounded-md border border-theme-border bg-white/[0.02] px-2.5 py-1.5">
                <span className="font-semibold text-slate-300">Customer:</span>
                <span className="font-bold text-[#4338CA]">{ledgerTarget.customer.name}</span>
                <span className={`ml-auto px-2 py-0.5 rounded-full font-bold ${ledgerMode === 'ledger' ? 'bg-emerald-500/15 text-emerald-400' : 'bg-amber-500/15 text-amber-300'}`}>
                  {ledgerMode === 'ledger' ? 'Credited to customer ledger' : 'Combined with deliveries only'}
                </span>
              </div>
            )}

            <div className="col-span-2 sm:col-span-4 lg:col-span-8 pt-1">
              <ReceiptProofUploader 
                receiptImage={receiptImage}
                onImageChange={setReceiptImage}
                receiptText={receiptText}
                onTextChange={setReceiptText}
                compact
              />
            </div>

            <div className="flex gap-1.5 w-full col-span-2 sm:col-span-2 lg:col-span-3">
              <button 
                type="submit" 
                className="flex-1 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-400 border border-emerald-500/30 px-3 py-1.5 rounded-md font-semibold transition-colors cursor-pointer text-xs"
              >
                {editingExpenseId ? 'Update Expense' : 'Save Expense'}
              </button>
              <button 
                type="button" 
                onClick={() => {
                  setIsAdding(false);
                  setEditingExpenseId(null);
                  setAmount(''); 
                  setLitres(''); 
                  setRate('');
                  setProduct('Diesel');
                  setCategory('fuel');
                  setNotes('');
                  setReceiptImage(null);
                  setReceiptText('');
                  // Keep static date intact
                }}
                className="px-2.5 py-1.5 bg-white/5 hover:bg-white/10 text-slate-300 border border-theme-border rounded-md font-semibold transition-colors cursor-pointer text-xs"
              >
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Individual Trucks Summary */}
      <div className="glass-panel border border-theme-border rounded-xl overflow-hidden">
        <div className="flex items-center justify-between px-3 py-2 border-b border-theme-border">
          <h3 className="text-xs font-bold text-theme-text">Truck Consumption Totals</h3>
          <span className="text-[10px] text-theme-text-muted">
            {selectedStation === 'all' ? 'All stations' : selectedStation} • {truckConsumptionSummary.totals.fills} fills
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-theme-border text-theme-text-muted uppercase tracking-wider text-[10px]">
                <th className="px-3 py-2 font-bold">Truck</th>
                <th className="px-3 py-2 font-bold text-right">Fills</th>
                <th className="px-3 py-2 font-bold text-right">Litres</th>
                <th className="px-3 py-2 font-bold text-right">Total (KES)</th>
                <th className="px-3 py-2 font-bold text-right">Avg KES/L</th>
                <th className="px-3 py-2 font-bold text-right">Last Fill</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.04]">
              {truckConsumptionSummary.rows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-3 py-6 text-center text-theme-text-muted">
                    No truck fuel logs for this selection.
                  </td>
                </tr>
              ) : truckConsumptionSummary.rows.map(r => (
                <tr
                  key={r.reg}
                  className="hover:bg-white/[0.03] cursor-pointer transition-colors"
                  onClick={() => onNavigateToTruck?.(r.reg)}
                  title={`Open ${r.reg} dashboard`}
                >
                  <td className="px-3 py-2 font-bold text-[#4338CA]">{r.reg}</td>
                  <td className="px-3 py-2 text-right font-mono text-theme-text-muted">{r.fills}</td>
                  <td className="px-3 py-2 text-right font-mono text-theme-text">
                    {r.litres.toLocaleString('en-US', { maximumFractionDigits: 2 })}
                  </td>
                  <td className="px-3 py-2 text-right font-mono font-bold text-emerald-400">
                    {formatCurrency(r.amount)}
                  </td>
                  <td className="px-3 py-2 text-right font-mono text-theme-text-muted">
                    {r.avg > 0 ? r.avg.toFixed(2) : '—'}
                  </td>
                  <td className="px-3 py-2 text-right font-mono text-theme-text-muted">
                    {r.lastDate ? format(r.lastDate, 'dd MMM yyyy') : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
            {truckConsumptionSummary.rows.length > 0 && (
              <tfoot>
                <tr className="border-t border-theme-border bg-white/[0.02] font-bold">
                  <td className="px-3 py-2">Total</td>
                  <td className="px-3 py-2 text-right font-mono">{truckConsumptionSummary.totals.fills}</td>
                  <td className="px-3 py-2 text-right font-mono">
                    {truckConsumptionSummary.totals.litres.toLocaleString('en-US', { maximumFractionDigits: 2 })}
                  </td>
                  <td className="px-3 py-2 text-right font-mono text-emerald-400">
                    {formatCurrency(truckConsumptionSummary.totals.amount)}
                  </td>
                  <td className="px-3 py-2 text-right font-mono">
                    {truckConsumptionSummary.totals.litres > 0
                      ? (truckConsumptionSummary.totals.amount / truckConsumptionSummary.totals.litres).toFixed(2)
                      : '—'}
                  </td>
                  <td className="px-3 py-2" />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>

      {/* Mini Dashboard & KPI Graph - Compact */}
      <div className="glass-panel p-3 sm:p-3.5 border border-theme-border rounded-xl shadow-sm mb-3 flex flex-col lg:flex-row gap-3">
        {/* Left Column: Filters & Summary */}
        <div className="flex-1 flex flex-col justify-between gap-2.5">
          {/* Filters */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              <div>
                <label className="block text-[10px] font-medium text-slate-400 mb-0.5">Truck</label>
                <select value={selectedCar} onChange={e => setSelectedCar(e.target.value)} className="w-full px-2 py-1 glass-panel border border-theme-border rounded text-xs text-slate-200 focus:outline-none focus:ring-1 focus:ring-indigo-500 shadow-sm">
                  <option value="all" className="bg-black text-slate-200">All Trucks</option>
                  {CAR_REGISTRATIONS.map((r, idx) => <option key={`car-filter-${r}-${idx}`} value={r} className="bg-black text-slate-200">{r}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-medium text-slate-400 mb-0.5">Station</label>
                <select value={selectedStation} onChange={e => setSelectedStation(e.target.value)} className="w-full px-2 py-1 glass-panel border border-theme-border rounded text-xs text-slate-200 focus:outline-none focus:ring-1 focus:ring-indigo-500 shadow-sm">
                  <option value="all" className="bg-black text-slate-200">All Stations</option>
                  {STATION_OPTIONS.map((s, idx) => <option key={`st-filter-${s.value}-${idx}`} value={s.value} className="bg-black text-slate-200">{s.label}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-medium text-[#4338CA] mb-0.5">Product</label>
                <select value={selectedProduct} onChange={e => setSelectedProduct(e.target.value)} className="w-full px-2 py-1 glass-panel border border-[#4338CA]/40 rounded text-xs text-slate-200 focus:outline-none focus:ring-1 focus:ring-[#4338CA] shadow-sm">
                  <option value="all" className="bg-black text-slate-200">All Products</option>
                  {FLEET_PRODUCTS.map(p => <option key={`prod-filter-${p}`} value={p} className="bg-black text-slate-200">{formatProductLabel(p)}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-medium text-gray-400 mb-0.5">From Date</label>
                <input type="date" value={dateFrom} onChange={e => setDateFrom(e.target.value)} className="w-full px-2 py-1 glass-panel border border-theme-border rounded text-xs text-slate-200 focus:outline-none focus:ring-1 focus:ring-indigo-500 shadow-sm" />
              </div>
              <div>
                <label className="block text-[10px] font-medium text-gray-400 mb-0.5">To Date</label>
                <input type="date" value={dateTo} onChange={e => setDateTo(e.target.value)} className="w-full px-2 py-1 glass-panel border border-theme-border rounded text-xs text-slate-200 focus:outline-none focus:ring-1 focus:ring-indigo-500 shadow-sm" />
              </div>
          </div>
          {/* Consumption Summary */}
          <div className="w-full bg-[#4338CA]/[0.04] px-3 py-2 rounded-lg flex items-center justify-between border border-[#4338CA]/30">
             <div>
               <p className="text-xs font-semibold text-slate-300">Filtered Total</p>
               <p className="text-[10px] text-emerald-400 font-semibold">{filteredExpenses.length} logs</p>
             </div>
             <h3 className="text-base sm:text-lg font-black font-mono text-[#4338CA]">
               {formatCurrency(filteredExpenses.reduce((acc, e) => acc + e.amount, 0))}
             </h3>
          </div>
        </div>
        
        {/* Right Column: KPI Comparison Graph (Retained & Compact) */}
        <div className="lg:w-[380px] xl:w-[420px] glass-panel p-2.5 rounded-lg border border-theme-border flex flex-col justify-between">
          <h3 className="text-xs font-semibold text-gray-400 mb-1 flex items-center gap-1.5">
             <Truck className="w-3.5 h-3.5 text-indigo-400" /> Fleet Expense Comparison
          </h3>
          <div className="h-32 sm:h-36 w-full text-xs relative overflow-hidden">
             {fleetExpensesSummary.length === 0 ? (
               <div className="text-center text-xs text-gray-400 py-6">No fleet expense logs yet.</div>
             ) : (
               <ResponsiveContainer width="100%" height="100%" minWidth={1} minHeight={1}>
                 <BarChart data={fleetExpensesSummary} layout="vertical" margin={{ left: 5, right: 10, top: 0, bottom: 0 }}>
                   <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" opacity={0.15} horizontal={false} />
                   <XAxis type="number" stroke="#9ca3af" tickLine={false} axisLine={false} hide />
                   <YAxis dataKey="carRegistration" type="category" tick={<TruckTick />} stroke="#9ca3af" tickLine={false} axisLine={false} width={75} />
                   <Tooltip 
                     contentStyle={{ backgroundColor: '#09090b', color: '#f3f4f6', border: '1px solid rgba(67, 56, 202,0.4)', borderRadius: '8px', fontSize: '11px', padding: '4px 8px' }} 
                     cursor={{fill: 'rgba(67, 56, 202,0.15)'}} 
                     formatter={(value: number) => [formatCurrency(value), 'Total Amount']}
                   />
                   <Bar dataKey="Amount" fill="#4338CA" radius={[0, 4, 4, 0]} barSize={10} />
                 </BarChart>
               </ResponsiveContainer>
             )}
          </div>
        </div>
      </div>

      <div className="table-colored glass-panel rounded-xl border border-theme-border overflow-hidden">
        {/* Table Header with Product Filter Dropdown & Quick Badges */}
        <div className="px-3.5 py-2.5 border-b border-theme-border flex flex-wrap items-center justify-between gap-2.5 bg-white/[0.02]">
          <div className="flex items-center gap-2">
            <h3 className="text-xs font-bold text-slate-200">Expense Transactions</h3>
            <span className="text-[11px] font-mono text-slate-400">
              ({filteredExpenses.length} {filteredExpenses.length === 1 ? 'log' : 'logs'})
            </span>
            {selectedProduct !== 'all' && (
              <span className="text-[10px] font-semibold text-slate-100 bg-[#4338CA]/15 border border-[#4338CA]/30 px-2 py-0.5 rounded">
                Viewing {selectedProduct} Only
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <div className="flex items-center gap-1.5">
              <label className="text-[11px] font-semibold text-slate-400">Filter by Product:</label>
              <select
                value={selectedProduct}
                onChange={(e) => setSelectedProduct(e.target.value)}
                className="px-2.5 py-1 bg-black border border-[#4338CA]/40 rounded-lg text-xs font-bold text-[#4338CA] focus:outline-none focus:ring-1 focus:ring-[#4338CA] shadow-sm cursor-pointer"
              >
                <option value="all" className="bg-black text-slate-200">All Products ({expenses.length})</option>
                {FLEET_PRODUCTS.map((p) => {
                  const count = expenses.filter(e => (e.product || 'Diesel').toLowerCase().trim() === p.toLowerCase().trim()).length;
                  return (
                    <option key={`table-prod-filter-${p}`} value={p} className="bg-black text-slate-200">
                      {p} ({count})
                    </option>
                  );
                })}
              </select>
            </div>

            {/* Quick Filter Buttons */}
            <div className="hidden sm:flex items-center gap-1 p-0.5 bg-black/60 border border-white/10 rounded-lg">
              <button
                type="button"
                onClick={() => setSelectedProduct('all')}
                className={`px-2 py-0.5 text-[10px] font-bold rounded transition-colors cursor-pointer ${
                  selectedProduct === 'all'
                    ? 'bg-[#4338CA]/20 text-slate-100 border border-[#4338CA]/40 shadow-sm'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                All
              </button>
              {FLEET_PRODUCTS.map((p) => (
                <button
                  key={`pill-btn-${p}`}
                  type="button"
                  onClick={() => setSelectedProduct(p)}
                  className={`px-2 py-0.5 text-[10px] font-bold rounded transition-colors cursor-pointer ${
                    selectedProduct === p
                      ? 'bg-[#4338CA]/20 text-slate-100 border border-[#4338CA]/40 shadow-sm'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {p}
                </button>
              ))}
            </div>

            {selectedProduct !== 'all' && (
              <button
                type="button"
                onClick={() => setSelectedProduct('all')}
                className="text-[11px] text-[#6366F1] hover:text-indigo-300 font-semibold underline cursor-pointer ml-1"
              >
                Clear
              </button>
            )}
          </div>
        </div>

        <div className="overflow-x-auto overflow-y-hidden">
          <table className="modern-table">
          <thead>
            <tr className="modern-tr">
              <th className="modern-th">Date</th>
              <th className="modern-th">Truck</th>
              <th className="modern-th">Station</th>
              <th className="modern-th">Product</th>
              <th className="modern-th">Type</th>
              <th className="modern-th">Litres / Qty</th>
              <th className="modern-th">Amount</th>
              <th className="modern-th">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {filteredExpenses.map(e => {
              // Fuelling is always credited; KDY 340A's loan/insurance is paid
              // by Bendera and credited back; everything else is internal.
              const rowTarget = resolveFleetLedgerTarget(e.station, ledgerContext);
              const rowCustomer = rowTarget?.customer || customers.find(c => c.id === e.customerId);
              const shouldCredit =
                !!rowCustomer &&
                customerFleetMode(rowCustomer) === 'ledger' &&
                fleetExpenseCreditsCustomer(e, rowCustomer);
              return (
              <tr key={e.id} className="hover:bg-white/5 transition-colors duration-300">
                <td className="modern-td">{format(e.date, 'MMM d, yyyy')}</td>
                <td className="px-4 py-3 font-semibold text-[#4338CA] hover:text-indigo-300 cursor-pointer hover:underline font-bold transition-colors" onClick={() => onNavigateToTruck?.(e.carRegistration)}>{e.carRegistration}</td>
                <td className="modern-td">
                  {e.station && (
                    <button
                      type="button"
                      onClick={() => onNavigateToStation?.(e.station, e.station)}
                      className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold transition-all cursor-pointer ${getStationBadgeStyle(e.station)}`}
                      title={`Open ${e.station} Dashboard`}
                    >
                      <span>{STATION_OPTIONS.find(opt => opt.value === e.station)?.label || e.station}</span>
                    </button>
                  )}
                </td>
                <td className="modern-td">
                  <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold ${getProductBadgeStyle(e.product)}`}>
                    {formatProductLabel(e.product || 'Diesel')}
                  </span>
                </td>
                <td className="modern-td">
                  <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-white/5 text-slate-300 border border-white/10">
                    {fleetCategoryLabel(e.category)}
                  </span>
                </td>
                <td className="modern-td">{e.litres ? `${e.litres.toLocaleString()} L` : '-'}</td>
                <td className="modern-td !text-[#4338CA] font-mono font-bold text-base">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span>{formatCurrency(e.amount)}</span>
                    {e.customerId && (
                      <span
                        className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold border ${
                          e.ledgerMode === 'deliveries' || !shouldCredit
                            ? 'bg-amber-500/10 text-amber-300 border-amber-500/30'
                            : 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                        }`}
                        title={
                          e.ledgerMode === 'deliveries'
                            ? 'Combined with deliveries in reports only (no ledger memo)'
                            : !shouldCredit
                              ? 'Not credited to the customer (internal cost)'
                              : isNewFleetEntry(e)
                                ? 'Auto-credited to the customer ledger with truck, litres and rate'
                                : 'Historic credit memo (frozen; not rebuilt from fleet fuelling)'
                        }
                      >
                        {e.ledgerMode === 'deliveries'
                          ? 'Report only'
                          : !shouldCredit
                            ? 'No credit'
                            : `CM → ${customers.find(c => c.id === e.customerId)?.name || 'Customer'}`}
                      </span>
                    )}
                    {!e.adjustmentId && shouldCredit && (
                      <button
                        type="button"
                        onClick={(ev) => {
                          ev.stopPropagation();
                          handlePostToLedger(e);
                        }}
                        className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-white/5 hover:bg-white/10 text-slate-300 border border-white/10 transition-colors cursor-pointer"
                        title="Post this expense to the customer ledger as a credit memo"
                      >
                        Post CM
                      </button>
                    )}
                    {(e.receiptImage || e.receiptText) && (
                      <button
                        type="button"
                        onClick={(ev) => {
                          ev.stopPropagation();
                          setViewingReceipt({
                            title: `${e.carRegistration} - ${e.product || 'Fuel'} Expense Proof`,
                            amount: e.amount,
                            date: e.date,
                            receiptImage: e.receiptImage,
                            receiptText: e.receiptText,
                            entityName: `${e.carRegistration} (${e.station || 'Fleet Station'})`,
                            category: 'Fleet Expense'
                          });
                        }}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-[#4338CA]/20 text-[#818CF8] hover:bg-[#4338CA]/35 border border-[#4338CA]/40 transition-colors cursor-pointer shrink-0"
                        title="View receipt proof (image or text memo)"
                      >
                        <Paperclip className="w-3 h-3 text-[#818CF8]" />
                        <span>Receipt</span>
                      </button>
                    )}
                    {e.receiptText && (
                      <button
                        type="button"
                        onClick={async (ev) => {
                          ev.stopPropagation();
                          try {
                            await navigator.clipboard.writeText(e.receiptText!);
                            setCopiedExpenseId(e.id);
                            setTimeout(() => setCopiedExpenseId(null), 2000);
                          } catch (err) {
                            console.error('Failed to copy', err);
                          }
                        }}
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-white/5 hover:bg-white/10 text-slate-300 border border-white/10 transition-colors cursor-pointer shrink-0"
                        title={`Copy reference: ${e.receiptText}`}
                      >
                        {copiedExpenseId === e.id ? <Check className="w-2.5 h-2.5 text-emerald-400" /> : <Copy className="w-2.5 h-2.5 text-slate-400" />}
                        <span>{copiedExpenseId === e.id ? 'Copied' : 'Copy Ref'}</span>
                      </button>
                    )}
                  </div>
                </td>
                <td className="modern-td">
                  <div className="flex items-center justify-end gap-1.5">
                    <button 
                      onClick={() => { 
                        setEditingExpenseId(e.id); 
                        setCarReg(e.carRegistration); 
                        setProduct(e.product || 'Diesel');
                        setCategory(fleetCategory(e));
                        setNotes(e.notes || '');
                        setAmount(e.amount.toString()); 
                        if (e.station) {
                          setStation(e.station);
                        } else {
                          setStation(STATIONS[0]);
                        }
                        setLitres(e.litres != null ? e.litres.toString() : '');
                        setRate(e.rate != null ? e.rate.toString() : (e.litres && e.amount && e.litres > 0 ? (e.amount / e.litres).toFixed(2) : ''));
                        setReceiptImage(e.receiptImage || null);
                        setReceiptText(e.receiptText || '');
                        
                        let dateObj = new Date();
                        if (e.date) {
                          const d = new Date(e.date);
                          if (!isNaN(d.getTime())) {
                            dateObj = d;
                          }
                        }
                        setDate(format(dateObj, 'yyyy-MM-dd'));
                        
                        setIsAdding(true); 
                        // Smoothly scroll the page to the form
                        setTimeout(() => {
                          document.getElementById('add-expense-form-container')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                        }, 50);
                      }} 
                      className="p-1 text-emerald-400 hover:text-emerald-300 transition-colors cursor-pointer" 
                      title="Edit Expense"
                    >
                      <Pencil className="w-4 h-4 text-emerald-400" />
                    </button>
                    <button 
                      onClick={() => setDeleteDialog({ isOpen: true, id: e.id! })} 
                      className="p-1 text-gray-400 hover:text-red-400 transition-colors cursor-pointer" 
                      title="Delete Expense"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </td>
              </tr>
              );
            })}
          </tbody>
        </table>
        </div>
      </div>

      {showBackfillConfirm && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center p-4 z-[100] transition-opacity">
          <div className="glass-panel w-full max-w-md rounded-xl shadow-2xl p-6 border border-theme-border transform transition-all">
            <h3 className="text-lg font-bold text-theme-text mb-2">Sync Credit Memos from Fleet Fuelling</h3>
            <p className="text-sm text-slate-300 mb-3 leading-relaxed">
              This only fills in credit memos that are missing. Existing memos are never edited or deleted, so historic fuelling and the closing balances built from it stay exactly as they are. Fuelling logged from now on is credited automatically with the truck, product, litres, rate and amount, provided the customer's fleet box is ticked. KDY 340A’s loan and insurance are credited to Bendera because Bendera pays them on Loruk’s behalf; other repairs, salaries and non-fuel costs stay internal.
            </p>
            <div className="mb-5 space-y-1.5 rounded-lg border border-theme-border bg-white/[0.02] p-3 text-xs text-slate-300">
              <div className="flex items-center justify-between">
                <span>Expenses to convert</span>
                <span className="font-bold text-[#818CF8]">{unlinkedLedgerExpenses.length}</span>
              </div>
              <div className="flex items-center justify-between">
                <span>Total value</span>
                <span className="font-mono font-bold text-emerald-400">
                  {formatCurrency(unlinkedLedgerExpenses.reduce((sum, e) => sum + e.amount, 0))}
                </span>
              </div>
              <p className="pt-1 text-[11px] text-slate-400">
                Gel-Bungoma and Gel-Kapenguria expenses stay combined with deliveries and are not posted to a ledger.
              </p>
            </div>
            <div className="flex justify-end gap-3">
              <button
                disabled={isBackfilling}
                onClick={() => setShowBackfillConfirm(false)}
                className="px-4 py-2 text-sm font-semibold text-slate-300 bg-white/5 hover:bg-white/10 border border-theme-border rounded-lg transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                disabled={isBackfilling}
                onClick={handleBackfillCreditMemos}
                className="flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-[#4338CA] hover:bg-[#3730a3] rounded-lg transition-colors cursor-pointer disabled:opacity-60"
              >
                {isBackfilling ? 'Syncing...' : 'Sync Now'}
              </button>
            </div>
          </div>
        </div>
      )}

      {deleteDialog.isOpen && (
        <div className="fixed inset-0 bg-black/60  flex items-center justify-center p-4 z-[100] transition-opacity">
          <div className="glass-panel w-full max-w-sm rounded-xl shadow-2xl p-6 border border-gray-150 border-theme-border transform transition-all">
            <h3 className="text-lg font-bold text-gray-900 dark:text-blue-50 mb-2">Confirm Action</h3>
            <p className="text-sm text-gray-600 dark:text-gray-300 mb-6 leading-relaxed">
              Are you sure you want to permanently delete this fleet expense log?
            </p>
            <div className="flex justify-end gap-3">
              <button 
                disabled={isDeleting}
                onClick={() => setDeleteDialog({ isOpen: false, id: null })}
                className="px-4 py-2 text-sm font-semibold text-gray-700 dark:text-gray-300 bg-gray-100 hover:bg-white/10 dark:bg-white/5 dark:hover:bg-blue-900/50 rounded-lg transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button 
                disabled={isDeleting}
                onClick={async () => {
                  if(!deleteDialog.id) return;
                  setIsDeleting(true);
                  try {
                    const expense = expenses.find(exp => exp.id === deleteDialog.id);
                    if (expense) {
                      await deleteFleetExpenseWithLedger(expense);
                    }
                  } catch (e) {
                    console.error(e);
                  } finally {
                    setIsDeleting(false);
                    setDeleteDialog({ isOpen: false, id: null });
                  }
                }}
                className="flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg transition-colors cursor-pointer"
              >
                {isDeleting ? 'Deleting...' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Quick Add Modals */}
      <QuickAddTruckModal
        isOpen={showAddTruckModal}
        onClose={() => setShowAddTruckModal(false)}
        onSuccess={(newReg) => {
          setCarReg(newReg);
        }}
      />

      <QuickAddStationModal
        isOpen={showAddStationModal}
        onClose={() => setShowAddStationModal(false)}
        onSuccess={(newStation) => {
          setStation(newStation);
        }}
      />

      <ReceiptProofModal 
        isOpen={Boolean(viewingReceipt)}
        onClose={() => setViewingReceipt(null)}
        proof={viewingReceipt}
      />

      {exportDialogOpen && (
        <ExportFormatDialog
          isOpen={exportDialogOpen}
          onClose={() => setExportDialogOpen(false)}
          title="Export Fleet Expenses Report"
          filename={exportData?.filename || 'fleet-expenses'}
          onExport={handleExport}
        />
      )}
    </div>
  );
}