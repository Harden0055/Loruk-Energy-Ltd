import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  History,
  Package,
  Plus,
  Search,
  Trash2,
  X,
  type LucideIcon,
} from 'lucide-react';
import { ProductDef, ProcHistoryEntry, ProcLineItem } from '../../types';
import {
  computeLineAmount,
  computeTotals,
  formatProcDate,
  formatProcDateTime,
  num,
  safeId,
  statusTone,
} from '../../lib/procurementLogic';

// ---------------- STATUS BADGE ----------------

const TONE_CLASSES: Record<string, string> = {
  neutral: 'bg-slate-500/10 text-slate-600 dark:text-slate-300 border-slate-500/25',
  amber: 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30',
  emerald: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
  indigo: 'bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border-indigo-500/30',
  sky: 'bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/30',
  rose: 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/30',
};

export function StatusBadge({ status, className = '' }: { status: string; className?: string }) {
  const tone = statusTone(status);
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border text-[11px] font-semibold whitespace-nowrap ${TONE_CLASSES[tone]} ${className}`}
    >
      <span className="w-1.5 h-1.5 rounded-full bg-current opacity-80" />
      {status || '—'}
    </span>
  );
}

// ---------------- PAGE HEADER ----------------

export function PageHeader({
  title,
  subtitle,
  actions,
  icon: Icon,
}: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
  icon?: LucideIcon;
}) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between mb-5">
      <div className="flex items-start gap-3 min-w-0">
        {Icon && (
          <div className="proc-accent-soft hidden sm:flex items-center justify-center w-10 h-10 rounded-xl shrink-0">
            <Icon className="w-5 h-5" />
          </div>
        )}
        <div className="min-w-0">
          <h1 className="text-xl md:text-2xl font-extrabold tracking-tight proc-text">{title}</h1>
          {subtitle && <p className="text-sm proc-muted mt-0.5 max-w-3xl">{subtitle}</p>}
        </div>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 shrink-0 proc-no-print">{actions}</div>}
    </div>
  );
}

// ---------------- CARDS ----------------

export function SectionCard({
  title,
  description,
  icon: Icon,
  actions,
  children,
  className = '',
  padded = true,
}: {
  title?: React.ReactNode;
  description?: React.ReactNode;
  icon?: LucideIcon;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  padded?: boolean;
}) {
  return (
    <section className={`proc-panel ${className}`}>
      {(title || actions) && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 md:px-5 py-3.5 border-b proc-divider">
          <div className="flex items-center gap-2.5 min-w-0">
            {Icon && (
              <span className="proc-accent-soft flex items-center justify-center w-8 h-8 rounded-lg shrink-0">
                <Icon className="w-4 h-4" />
              </span>
            )}
            <div className="min-w-0">
              {title && <h2 className="text-sm font-bold proc-text truncate">{title}</h2>}
              {description && <p className="text-xs proc-muted mt-0.5">{description}</p>}
            </div>
          </div>
          {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
        </div>
      )}
      <div className={padded ? 'p-4 md:p-5' : ''}>{children}</div>
    </section>
  );
}

export function StatCard({
  label,
  value,
  sub,
  icon: Icon,
  tone = 'accent',
}: {
  label: string;
  value: React.ReactNode;
  sub?: React.ReactNode;
  icon: LucideIcon;
  tone?: 'accent' | 'indigo' | 'amber' | 'rose' | 'sky';
}) {
  const toneMap: Record<string, string> = {
    accent: 'proc-accent-soft',
    indigo: 'bg-indigo-500/10 text-indigo-600 dark:text-indigo-300 border border-indigo-500/30',
    amber: 'bg-amber-500/10 text-amber-600 dark:text-amber-300 border border-amber-500/30',
    rose: 'bg-rose-500/10 text-rose-600 dark:text-rose-300 border border-rose-500/30',
    sky: 'bg-sky-500/10 text-sky-600 dark:text-sky-300 border border-sky-500/30',
  };
  return (
    <div className="proc-panel p-4 flex items-start gap-3.5">
      <div className={`proc-kpi-icon ${toneMap[tone]}`}>
        <Icon className="w-5 h-5" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-[11px] font-bold uppercase tracking-wider proc-muted">{label}</p>
        <p className="text-lg md:text-xl font-extrabold proc-text mt-1 truncate" title={typeof value === 'string' ? value : undefined}>
          {value}
        </p>
        {sub && <div className="text-xs proc-muted mt-0.5 truncate">{sub}</div>}
      </div>
    </div>
  );
}

// ---------------- FORM CONTROLS ----------------

export function Field({
  label,
  required,
  hint,
  error,
  children,
  className = '',
}: {
  label: string;
  required?: boolean;
  hint?: string;
  error?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={className}>
      <label className="proc-label">
        {label}
        {required && <span className="text-rose-500 ml-1">*</span>}
      </label>
      {children}
      {hint && !error && <p className="text-[11px] proc-muted mt-1">{hint}</p>}
      {error && <p className="text-[11px] text-rose-500 mt-1 font-semibold">{error}</p>}
    </div>
  );
}

export function TextInput(props: React.InputHTMLAttributes<HTMLInputElement>) {
  const { className = '', ...rest } = props;
  return <input {...rest} className={`proc-input ${className}`} />;
}

export function NumberInput(props: React.InputHTMLAttributes<HTMLInputElement>) {
  const { className = '', ...rest } = props;
  return <input type="number" step="0.01" min="0" {...rest} className={`proc-input ${className}`} />;
}

export function SelectInput(props: React.SelectHTMLAttributes<HTMLSelectElement>) {
  const { className = '', children, ...rest } = props;
  return (
    <select {...rest} className={`proc-input ${className}`}>
      {children}
    </select>
  );
}

export function TextArea(props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const { className = '', rows = 3, ...rest } = props;
  return <textarea rows={rows} {...rest} className={`proc-input ${className}`} />;
}

// ---------------- MODAL ----------------

const MODAL_SIZES: Record<string, string> = {
  sm: 'max-w-md',
  md: 'max-w-2xl',
  lg: 'max-w-4xl',
  xl: 'max-w-6xl',
};

export function Modal({
  open,
  title,
  subtitle,
  onClose,
  children,
  footer,
  size = 'md',
}: {
  open: boolean;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl';
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return createPortal(
    <div className="fixed inset-0 z-[120] flex items-start md:items-center justify-center bg-black/65 backdrop-blur-sm p-3 md:p-6 overflow-y-auto">
      <div
        className={`proc-shell proc-panel w-full ${MODAL_SIZES[size]} my-auto !rounded-2xl overflow-hidden`}
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 px-5 py-4 border-b proc-divider">
          <div className="min-w-0">
            <h2 className="text-base md:text-lg font-extrabold proc-text">{title}</h2>
            {subtitle && <p className="text-xs proc-muted mt-0.5">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="proc-btn proc-btn-ghost !p-1.5 shrink-0"
            aria-label="Close dialog"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="px-5 py-4 max-h-[70vh] overflow-y-auto proc-scroll">{children}</div>
        {footer && (
          <div className="flex flex-wrap items-center justify-end gap-2 px-5 py-3.5 border-t proc-divider bg-[var(--proc-panel-2)]">
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}

export function ConfirmModal({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  tone = 'primary',
  busy = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  message: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'primary' | 'danger';
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Modal
      open={open}
      title={title}
      onClose={onCancel}
      size="sm"
      footer={
        <>
          <button type="button" className="proc-btn proc-btn-ghost" onClick={onCancel} disabled={busy}>
            {cancelLabel}
          </button>
          <button
            type="button"
            className={`proc-btn ${tone === 'danger' ? 'proc-btn-danger' : 'proc-btn-primary'}`}
            onClick={onConfirm}
            disabled={busy}
          >
            {busy ? 'Working…' : confirmLabel}
          </button>
        </>
      }
    >
      <div className="flex items-start gap-3">
        <div
          className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
            tone === 'danger'
              ? 'bg-rose-500/10 text-rose-500 border border-rose-500/30'
              : 'proc-accent-soft'
          }`}
        >
          <AlertTriangle className="w-5 h-5" />
        </div>
        <div className="text-sm proc-text leading-relaxed">{message}</div>
      </div>
    </Modal>
  );
}

// ---------------- DATA TABLE ----------------

export interface DataTableColumn<T> {
  key: string;
  header: string;
  render?: (row: T) => React.ReactNode;
  sortValue?: (row: T) => string | number;
  align?: 'left' | 'right' | 'center';
  className?: string;
  sortable?: boolean;
}

export function DataTable<T>({
  columns,
  rows,
  rowKey,
  searchPlaceholder = 'Search…',
  searchText,
  filters,
  toolbar,
  pageSize = 8,
  onRowClick,
  emptyTitle = 'No records found',
  emptyMessage = 'Try adjusting your search or create a new record.',
  emptyAction,
  initialSortKey,
  initialSortDir = 'asc',
}: {
  columns: DataTableColumn<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  searchPlaceholder?: string;
  searchText?: (row: T) => string;
  filters?: React.ReactNode;
  toolbar?: React.ReactNode;
  pageSize?: number;
  onRowClick?: (row: T) => void;
  emptyTitle?: string;
  emptyMessage?: string;
  emptyAction?: React.ReactNode;
  initialSortKey?: string;
  initialSortDir?: 'asc' | 'desc';
}) {
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(pageSize);
  const [sortKey, setSortKey] = useState<string | null>(initialSortKey || null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>(initialSortDir);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(row => {
      const text = searchText ? searchText(row) : JSON.stringify(row);
      return text.toLowerCase().includes(q);
    });
  }, [rows, query, searchText]);

  const sorted = useMemo(() => {
    if (!sortKey) return filtered;
    const col = columns.find(c => c.key === sortKey);
    if (!col) return filtered;
    const getVal = (row: T): string | number => {
      if (col.sortValue) return col.sortValue(row);
      const raw = (row as any)[col.key];
      return typeof raw === 'number' ? raw : String(raw ?? '');
    };
    return [...filtered].sort((a, b) => {
      const va = getVal(a);
      const vb = getVal(b);
      let cmp = 0;
      if (typeof va === 'number' && typeof vb === 'number') cmp = va - vb;
      else cmp = String(va).localeCompare(String(vb), undefined, { numeric: true, sensitivity: 'base' });
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [filtered, sortKey, sortDir, columns]);

  useEffect(() => {
    setPage(1);
  }, [query, rows.length, perPage]);

  const totalPages = Math.max(1, Math.ceil(sorted.length / perPage));
  const currentPage = Math.min(page, totalPages);
  const start = (currentPage - 1) * perPage;
  const pageRows = sorted.slice(start, start + perPage);

  const toggleSort = (col: DataTableColumn<T>) => {
    if (col.sortable === false) return;
    if (!col.sortValue && col.key === 'actions') return;
    if (sortKey === col.key) {
      setSortDir(prev => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(col.key);
      setSortDir('asc');
    }
  };

  return (
    <div>
      <div className="flex flex-col gap-2.5 mb-3.5 print:hidden">
        <div className="flex flex-col md:flex-row md:items-center gap-2.5">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 proc-muted pointer-events-none" />
            <input
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder={searchPlaceholder}
              className="proc-input !pl-9"
            />
          </div>
          {filters && <div className="flex flex-wrap items-center gap-2">{filters}</div>}
          {toolbar && <div className="flex flex-wrap items-center gap-2 md:ml-auto">{toolbar}</div>}
        </div>
      </div>

      <div className="proc-table-wrap">
        <table className="proc-table">
          <thead>
            <tr>
              {columns.map(col => {
                const active = sortKey === col.key;
                const sortable = col.sortable !== false && (!!col.sortValue || col.key !== 'actions');
                return (
                  <th
                    key={col.key}
                    className={`proc-th ${sortable ? 'proc-th-sortable' : ''} ${
                      col.align === 'right' ? 'text-right' : col.align === 'center' ? 'text-center' : ''
                    }`}
                    onClick={() => toggleSort(col)}
                    aria-sort={active ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'}
                  >
                    <span className="inline-flex items-center gap-1">
                      {col.header}
                      {sortable &&
                        (active ? (
                          sortDir === 'asc' ? (
                            <ChevronUp className="w-3.5 h-3.5 opacity-80" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5 opacity-80" />
                          )
                        ) : (
                          <ChevronDown className="w-3 h-3 opacity-25" />
                        ))}
                    </span>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {pageRows.map(row => (
              <tr
                key={rowKey(row)}
                className={`proc-tr ${onRowClick ? 'proc-tr-clickable' : ''}`}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
              >
                {columns.map(col => (
                  <td
                    key={col.key}
                    className={`proc-td ${col.align === 'right' ? 'text-right' : col.align === 'center' ? 'text-center' : ''} ${
                      col.className || ''
                    }`}
                  >
                    {col.render ? col.render(row) : String((row as any)[col.key] ?? '—')}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {pageRows.length === 0 && (
          <div className="flex flex-col items-center justify-center py-12 px-4 text-center">
            <div className="proc-accent-soft w-12 h-12 rounded-2xl flex items-center justify-center mb-3">
              <Package className="w-6 h-6" />
            </div>
            <h3 className="text-sm font-bold proc-text">{emptyTitle}</h3>
            <p className="text-xs proc-muted mt-1 max-w-sm">{emptyMessage}</p>
            {emptyAction && <div className="mt-4">{emptyAction}</div>}
          </div>
        )}
      </div>

      {sorted.length > 0 && (
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 mt-3.5 text-xs proc-muted print:hidden">
          <div className="flex items-center gap-2">
            <span>
              Showing {start + 1}–{Math.min(start + perPage, sorted.length)} of {sorted.length}
            </span>
            <select
              value={perPage}
              onChange={e => setPerPage(Number(e.target.value))}
              className="proc-input !w-auto !py-1 !px-2 !text-xs"
              aria-label="Rows per page"
            >
              {[5, 8, 10, 25, 50].map(n => (
                <option key={n} value={n}>
                  {n} / page
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              className="proc-btn proc-btn-ghost !px-2 !py-1"
              onClick={() => setPage(p => Math.max(1, p - 1))}
              disabled={currentPage <= 1}
              aria-label="Previous page"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="px-2 font-semibold text-[11px]">
              Page {currentPage} of {totalPages}
            </span>
            <button
              type="button"
              className="proc-btn proc-btn-ghost !px-2 !py-1"
              onClick={() => setPage(p => Math.min(totalPages, p + 1))}
              disabled={currentPage >= totalPages}
              aria-label="Next page"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------------- LINE ITEMS EDITOR ----------------

export function ItemsEditor({
  items,
  onChange,
  products,
  units,
  priceLabel = 'Unit Price',
  qtyLabel = 'Qty',
  showPrice = true,
  readOnly = false,
  orderedLabel = 'Ordered',
}: {
  items: ProcLineItem[];
  onChange: (items: ProcLineItem[]) => void;
  products: ProductDef[];
  units: string[];
  priceLabel?: string;
  qtyLabel?: string;
  showPrice?: boolean;
  readOnly?: boolean;
  orderedLabel?: string;
}) {
  const listId = useMemo(() => `proc-products-${safeId('dl')}`, []);

  const update = (id: string, patch: Partial<ProcLineItem>) => {
    onChange(items.map(item => (item.id === id ? { ...item, ...patch } : item)));
  };

  const addRow = () => {
    const defaultUnit = units[0] || 'Units';
    onChange([
      ...items,
      {
        id: safeId('item'),
        productId: '',
        productName: '',
        description: '',
        quantity: 1,
        unit: defaultUnit,
        unitPrice: 0,
        ...(showPrice ? {} : {}),
      },
    ]);
  };

  const removeRow = (id: string) => {
    onChange(items.filter(item => item.id !== id));
  };

  const applyProduct = (id: string, name: string) => {
    const match = products.find(p => p.name === name);
    update(id, {
      productName: name,
      ...(match ? { productId: match.id } : { productId: '' }),
    });
  };

  return (
    <div>
      <datalist id={listId}>
        {products.map(p => (
          <option key={p.id} value={p.name} />
        ))}
      </datalist>
      <div className="proc-table-wrap">
        <table className="proc-table min-w-[720px]">
          <thead>
            <tr>
              <th className="proc-th" style={{ minWidth: 200 }}>Product / Item</th>
              <th className="proc-th" style={{ minWidth: 160 }}>Description</th>
              <th className="proc-th" style={{ width: 100 }}>{qtyLabel}</th>
              <th className="proc-th" style={{ width: 120 }}>Unit</th>
              {showPrice && <th className="proc-th" style={{ width: 140 }}>{priceLabel}</th>}
              {showPrice && <th className="proc-th text-right" style={{ width: 130 }}>Amount</th>}
              {!readOnly && <th className="proc-th" style={{ width: 48 }} />}
            </tr>
          </thead>
          <tbody>
            {items.map((item, idx) => (
              <tr key={item.id} className="proc-tr">
                <td className="proc-td">
                  {readOnly ? (
                    <span className="font-semibold">{item.productName || '—'}</span>
                  ) : (
                    <input
                      list={listId}
                      value={item.productName}
                      onChange={e => applyProduct(item.id, e.target.value)}
                      placeholder="Type or pick product…"
                      className="proc-input"
                      aria-label={`Item ${idx + 1} product`}
                    />
                  )}
                </td>
                <td className="proc-td">
                  {readOnly ? (
                    <span>{item.description || '—'}</span>
                  ) : (
                    <input
                      value={item.description || ''}
                      onChange={e => update(item.id, { description: e.target.value })}
                      placeholder="Optional details"
                      className="proc-input"
                      aria-label={`Item ${idx + 1} description`}
                    />
                  )}
                </td>
                <td className="proc-td">
                  {readOnly ? (
                    <span>
                      {num(item.quantity)} {item.unit}
                    </span>
                  ) : (
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={item.quantity}
                      onChange={e => update(item.id, { quantity: e.target.value === '' ? 0 : Number(e.target.value) })}
                      className="proc-input"
                      aria-label={`Item ${idx + 1} quantity`}
                    />
                  )}
                </td>
                <td className="proc-td">
                  {readOnly ? (
                    <span>{item.unit || '—'}</span>
                  ) : (
                    <input
                      list={`${listId}-units`}
                      value={item.unit}
                      onChange={e => update(item.id, { unit: e.target.value })}
                      className="proc-input"
                      aria-label={`Item ${idx + 1} unit`}
                    />
                  )}
                </td>
                {showPrice && (
                  <td className="proc-td">
                    {readOnly ? (
                      <span>{num(item.unitPrice).toLocaleString()}</span>
                    ) : (
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={item.unitPrice}
                        onChange={e =>
                          update(item.id, { unitPrice: e.target.value === '' ? 0 : Number(e.target.value) })
                        }
                        className="proc-input"
                        aria-label={`Item ${idx + 1} unit price`}
                      />
                    )}
                  </td>
                )}
                {showPrice && (
                  <td className="proc-td text-right font-semibold tabular-nums">
                    {computeLineAmount(item).toLocaleString('en-KE', { maximumFractionDigits: 2 })}
                  </td>
                )}
                {!readOnly && (
                  <td className="proc-td text-right">
                    <button
                      type="button"
                      onClick={() => removeRow(item.id)}
                      className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-500/10 transition-colors"
                      aria-label={`Remove item ${idx + 1}`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </td>
                )}
              </tr>
            ))}
            {items.length === 0 && (
              <tr>
                <td colSpan={showPrice ? 7 : 5} className="proc-td text-center py-8 proc-muted">
                  No items yet{readOnly ? '.' : ' — click “Add Item” to begin.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {!readOnly && (
        <div className="flex items-center justify-between gap-3 mt-3">
          <datalist id={`${listId}-units`}>
            {units.map(u => (
              <option key={u} value={u} />
            ))}
          </datalist>
          <button type="button" onClick={addRow} className="proc-btn proc-btn-soft">
            <Plus className="w-4 h-4" />
            Add Item
          </button>
          <div className="text-xs proc-muted">
            {orderedLabel} items: <span className="font-bold proc-text">{items.length}</span>
          </div>
        </div>
      )}
    </div>
  );
}

export function TotalsSummary({
  items,
  taxRate,
  totalLabel = 'Grand Total',
}: {
  items: ProcLineItem[];
  taxRate: number;
  totalLabel?: string;
}) {
  const totals = computeTotals(items, taxRate);
  return (
    <div className="proc-panel-soft p-4 w-full sm:w-72 ml-auto space-y-1.5 text-sm">
      <div className="flex justify-between proc-muted">
        <span>Subtotal</span>
        <span className="tabular-nums">{totals.subtotal.toLocaleString('en-KE', { maximumFractionDigits: 2 })}</span>
      </div>
      <div className="flex justify-between proc-muted">
        <span>Tax ({num(taxRate)}%)</span>
        <span className="tabular-nums">{totals.taxAmount.toLocaleString('en-KE', { maximumFractionDigits: 2 })}</span>
      </div>
      <div className="flex justify-between border-t proc-divider pt-2 font-extrabold proc-text">
        <span>{totalLabel}</span>
        <span className="tabular-nums">{totals.total.toLocaleString('en-KE', { maximumFractionDigits: 2 })}</span>
      </div>
    </div>
  );
}

// ---------------- HISTORY TIMELINE ----------------

export function HistoryTimeline({ entries }: { entries: ProcHistoryEntry[] }) {
  const sorted = [...(entries || [])].sort((a, b) => (b.at || 0) - (a.at || 0));
  if (!sorted.length) {
    return <p className="text-xs proc-muted">No activity recorded yet.</p>;
  }
  return (
    <ol className="relative border-l proc-divider ml-2 space-y-4">
      {sorted.map((entry, idx) => (
        <li key={`${entry.at}-${idx}`} className="ml-4">
          <span className="absolute -left-[5px] mt-1.5 w-2.5 h-2.5 rounded-full proc-accent-bg border-2 border-[var(--proc-panel)]" />
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-bold proc-text">{entry.action}</p>
            <span className="text-[11px] proc-muted">{formatProcDateTime(entry.at)}</span>
          </div>
          <p className="text-xs proc-muted mt-0.5">
            by <span className="font-semibold proc-text">{entry.by || 'system'}</span>
          </p>
          {entry.note && <p className="text-xs proc-muted mt-1">{entry.note}</p>}
        </li>
      ))}
    </ol>
  );
}

// ---------------- MISC ----------------

export function InfoRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5 py-1">
      <span className="text-[10px] uppercase tracking-wider font-bold proc-muted">{label}</span>
      <span className="text-sm proc-text break-words">{children ?? '—'}</span>
    </div>
  );
}

export function LoadingState({ label = 'Loading procurement records…' }: { label?: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-16 gap-3">
      <div className="w-8 h-8 rounded-full border-2 border-[var(--proc-border)] border-t-[var(--proc-accent)] animate-spin" />
      <p className="text-sm proc-muted">{label}</p>
    </div>
  );
}

export function AlertBanner({
  tone = 'amber',
  children,
  action,
}: {
  tone?: 'amber' | 'rose' | 'sky' | 'emerald';
  children: React.ReactNode;
  action?: React.ReactNode;
}) {
  const tones: Record<string, string> = {
    amber: 'bg-amber-500/10 border-amber-500/30 text-amber-700 dark:text-amber-300',
    rose: 'bg-rose-500/10 border-rose-500/30 text-rose-700 dark:text-rose-300',
    sky: 'bg-sky-500/10 border-sky-500/30 text-sky-700 dark:text-sky-300',
    emerald: 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300',
  };
  return (
    <div className={`flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs ${tones[tone]}`}>
      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
      <div className="flex-1 min-w-0">{children}</div>
      {action}
    </div>
  );
}

export function BackButton({ onClick, label = 'Back' }: { onClick: () => void; label?: string }) {
  return (
    <button type="button" onClick={onClick} className="proc-btn proc-btn-ghost">
      <ChevronLeft className="w-4 h-4" />
      {label}
    </button>
  );
}
