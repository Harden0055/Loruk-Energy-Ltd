import React, { useEffect, useMemo, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  FileText,
  Palette,
  RotateCcw,
  Save,
  Settings as SettingsIcon,
  ShieldCheck,
  SlidersHorizontal,
  Wallet,
} from 'lucide-react';
import { ProcSettings } from '../../types';
import { useAuth } from '../../lib/auth';
import { useProcurementData } from '../../components/procurement/ProcurementContext';
import {
  AlertBanner,
  ConfirmModal,
  Field,
  NumberInput,
  PageHeader,
  SectionCard,
  TextArea,
  TextInput,
} from '../../components/procurement/ProcUi';
import {
  DEFAULT_PROC_SETTINGS,
  PROC_COLLECTIONS,
  historyEntry,
  money,
  num,
} from '../../lib/procurementLogic';
import { createProcRecord, updateProcRecord } from '../../lib/procurementDb';

const ACCENT_PRESETS = [
  { label: 'Emerald', value: '#34D399' },
  { label: 'Teal', value: '#2DD4BF' },
  { label: 'Sky', value: '#38BDF8' },
  { label: 'Indigo', value: '#6366F1' },
  { label: 'Amber', value: '#F59E0B' },
  { label: 'Rose', value: '#F43F5E' },
];

const CURRENCY_OPTIONS = ['KES', 'USD', 'EUR', 'GBP', 'TZS', 'UGX', 'ZAR', 'NGN'];

interface SettingsFormState {
  companyName: string;
  currency: string;
  poPrefix: string;
  receiptPrefix: string;
  invoicePrefix: string;
  loadingPrefix: string;
  paymentPrefix: string;
  reconPrefix: string;
  approvalThreshold: number;
  defaultTaxRate: number;
  defaultPaymentTerms: number;
  bankAccounts: string;
  units: string;
  brandAccent: string;
  logoUrl: string;
  footerNote: string;
}

function toForm(settings: ProcSettings): SettingsFormState {
  return {
    companyName: settings.companyName || '',
    currency: settings.currency || 'KES',
    poPrefix: settings.poPrefix || 'PO',
    receiptPrefix: settings.receiptPrefix || 'GRN',
    invoicePrefix: settings.invoicePrefix || 'SINV',
    loadingPrefix: settings.loadingPrefix || 'LD',
    paymentPrefix: settings.paymentPrefix || 'PV',
    reconPrefix: settings.reconPrefix || 'BR',
    approvalThreshold: num(settings.approvalThreshold),
    defaultTaxRate: num(settings.defaultTaxRate),
    defaultPaymentTerms: num(settings.defaultPaymentTerms),
    bankAccounts: (settings.bankAccounts || []).join('\n'),
    units: (settings.units || []).join('\n'),
    brandAccent: settings.brandAccent || DEFAULT_PROC_SETTINGS.brandAccent,
    logoUrl: settings.logoUrl || '',
    footerNote: settings.footerNote || '',
  };
}

function splitList(value: string): string[] {
  return Array.from(
    new Set(
      value
        .split(/[\n,]+/)
        .map(item => item.trim())
        .filter(Boolean)
    )
  );
}

export default function ProcurementSettings() {
  const { settings, refreshAll, vendors, orders, receipts, invoices, payments, loadingRecords, recons } =
    useProcurementData();
  const { user } = useAuth();
  const [form, setForm] = useState<SettingsFormState>(() => toForm(settings));
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'emerald' | 'rose'; text: string } | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [confirmReset, setConfirmReset] = useState(false);

  useEffect(() => {
    if (!dirty) setForm(toForm(settings));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.id, settings.updatedAt]);

  const set = <K extends keyof SettingsFormState>(key: K, value: SettingsFormState[K]) => {
    setForm(prev => ({ ...prev, [key]: value }));
    setDirty(true);
    setNotice(null);
    setErrors(prev => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const bankAccounts = useMemo(() => splitList(form.bankAccounts), [form.bankAccounts]);
  const units = useMemo(() => splitList(form.units), [form.units]);

  const validate = (): Record<string, string> => {
    const next: Record<string, string> = {};
    if (!form.companyName.trim()) next.companyName = 'Company name is required.';
    if (!form.currency.trim()) next.currency = 'Currency is required.';
    if (!form.poPrefix.trim()) next.poPrefix = 'Purchase order prefix is required.';
    if (!form.receiptPrefix.trim()) next.receiptPrefix = 'Receipt prefix is required.';
    if (!form.invoicePrefix.trim()) next.invoicePrefix = 'Invoice prefix is required.';
    if (!form.loadingPrefix.trim()) next.loadingPrefix = 'Loading prefix is required.';
    if (!form.paymentPrefix.trim()) next.paymentPrefix = 'Payment prefix is required.';
    if (!form.reconPrefix.trim()) next.reconPrefix = 'Reconciliation prefix is required.';
    if (num(form.approvalThreshold) < 0) next.approvalThreshold = 'Threshold cannot be negative.';
    if (num(form.defaultTaxRate) < 0 || num(form.defaultTaxRate) > 100)
      next.defaultTaxRate = 'Tax rate must be between 0 and 100.';
    if (num(form.defaultPaymentTerms) < 0)
      next.defaultPaymentTerms = 'Payment terms cannot be negative.';
    if (bankAccounts.length === 0) next.bankAccounts = 'Add at least one bank account.';
    if (units.length === 0) next.units = 'Add at least one unit of measure.';
    if (!/^#[0-9a-fA-F]{6}$/.test(form.brandAccent.trim()))
      next.brandAccent = 'Use a 6-digit hex colour, e.g. #34D399.';
    return next;
  };

  const save = async () => {
    const validation = validate();
    setErrors(validation);
    if (Object.keys(validation).length > 0) {
      setNotice({ tone: 'rose', text: 'Please correct the highlighted fields before saving.' });
      return;
    }

    setSaving(true);
    setNotice(null);
    try {
      const by = user?.email || 'system';
      const payload = {
        companyName: form.companyName.trim(),
        currency: form.currency.trim().toUpperCase(),
        poPrefix: form.poPrefix.trim().toUpperCase(),
        receiptPrefix: form.receiptPrefix.trim().toUpperCase(),
        invoicePrefix: form.invoicePrefix.trim().toUpperCase(),
        loadingPrefix: form.loadingPrefix.trim().toUpperCase(),
        paymentPrefix: form.paymentPrefix.trim().toUpperCase(),
        reconPrefix: form.reconPrefix.trim().toUpperCase(),
        approvalThreshold: num(form.approvalThreshold),
        defaultTaxRate: num(form.defaultTaxRate),
        defaultPaymentTerms: num(form.defaultPaymentTerms),
        bankAccounts,
        units,
        brandAccent: form.brandAccent.trim(),
        logoUrl: form.logoUrl.trim(),
        footerNote: form.footerNote.trim(),
      };

      if (settings.id) {
        await updateProcRecord(PROC_COLLECTIONS.settings, settings.id, payload);
      } else {
        await createProcRecord(PROC_COLLECTIONS.settings, {
          ...payload,
          history: [historyEntry('Created', by, 'Procurement settings created')],
          createdBy: by,
        });
      }
      await refreshAll();
      setDirty(false);
      setNotice({ tone: 'emerald', text: 'Procurement settings saved. Document numbering will use these prefixes.' });
    } catch (err: any) {
      setNotice({ tone: 'rose', text: err?.message || 'Failed to save settings.' });
    } finally {
      setSaving(false);
    }
  };

  const resetDefaults = () => {
    setForm(toForm({ ...DEFAULT_PROC_SETTINGS } as ProcSettings));
    setErrors({});
    setDirty(true);
    setNotice({
      tone: 'emerald',
      text: 'Defaults restored in the form. Click Save Settings to apply them.',
    });
    setConfirmReset(false);
  };

  const discardChanges = () => {
    setForm(toForm(settings));
    setErrors({});
    setDirty(false);
    setNotice(null);
  };

  const recordCounts = {
    vendors: vendors.length,
    orders: orders.length,
    receipts: receipts.length,
    invoices: invoices.length,
    loading: loadingRecords.length,
    payments: payments.length,
    recons: recons.length,
  };

  return (
    <div>
      <PageHeader
        icon={SettingsIcon}
        title="Procurement Settings"
        subtitle="Configure company details, document numbering, approval controls, financial defaults and workspace branding"
        actions={
          <>
            <button
              type="button"
              className="proc-btn proc-btn-ghost"
              onClick={() => setConfirmReset(true)}
              disabled={saving}
            >
              <RotateCcw className="w-4 h-4" />
              Reset Defaults
            </button>
            <button
              type="button"
              className="proc-btn proc-btn-primary"
              onClick={save}
              disabled={saving || !dirty}
            >
              <Save className="w-4 h-4" />
              {saving ? 'Saving…' : 'Save Settings'}
            </button>
          </>
        }
      />

      {notice && (
        <div className="mb-4">
          <AlertBanner tone={notice.tone}>{notice.text}</AlertBanner>
        </div>
      )}

      {dirty && !notice && (
        <div className="mb-4">
          <AlertBanner tone="amber">
            You have unsaved changes. Save Settings to apply them across the procurement workspace.
          </AlertBanner>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <div className="xl:col-span-2 space-y-4">
          <SectionCard
            title="Company & Branding"
            description="Displayed on document headers, statements, reports and the workspace sidebar"
            icon={Building2}
            padded
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="Company Name" required error={errors.companyName} className="sm:col-span-2">
                <TextInput
                  value={form.companyName}
                  onChange={e => set('companyName', e.target.value)}
                  placeholder="Loruk Energy Ltd"
                />
              </Field>
              <Field label="Logo URL" hint="Optional image URL shown in the topbar and printed headers">
                <TextInput
                  value={form.logoUrl}
                  onChange={e => set('logoUrl', e.target.value)}
                  placeholder="https://example.com/logo.png"
                />
              </Field>
              <Field label="Currency" required error={errors.currency}>
                <TextInput
                  value={form.currency}
                  onChange={e => set('currency', e.target.value.toUpperCase())}
                  placeholder="KES"
                  list="proc-currency-options"
                />
                <datalist id="proc-currency-options">
                  {CURRENCY_OPTIONS.map(c => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
              </Field>
              <Field label="Document Footer Note" className="sm:col-span-2">
                <TextInput
                  value={form.footerNote}
                  onChange={e => set('footerNote', e.target.value)}
                  placeholder="Printed document footer"
                />
              </Field>
            </div>
          </SectionCard>

          <SectionCard
            title="Brand Accent"
            description="Controls the accent colour across buttons, active navigation, highlights and charts"
            icon={Palette}
            padded
          >
            <div className="flex flex-col sm:flex-row sm:items-start gap-4">
              <div className="flex-1">
                <Field label="Accent Colour" required error={errors.brandAccent} hint="Hex colour used for --proc-accent.">
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={/^#[0-9a-fA-F]{6}$/.test(form.brandAccent) ? form.brandAccent : '#34D399'}
                      onChange={e => set('brandAccent', e.target.value.toUpperCase())}
                      className="h-9 w-12 rounded-lg border border-[var(--proc-border)] bg-transparent cursor-pointer p-0.5"
                      aria-label="Pick brand accent colour"
                    />
                    <TextInput
                      value={form.brandAccent}
                      onChange={e => set('brandAccent', e.target.value.toUpperCase())}
                      placeholder="#34D399"
                      className="font-mono uppercase"
                    />
                  </div>
                </Field>
              </div>
              <div className="sm:w-64">
                <span className="proc-label">Presets</span>
                <div className="grid grid-cols-3 gap-2">
                  {ACCENT_PRESETS.map(preset => {
                    const active = form.brandAccent.toUpperCase() === preset.value;
                    return (
                      <button
                        key={preset.value}
                        type="button"
                        onClick={() => set('brandAccent', preset.value)}
                        className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold transition-colors ${
                          active
                            ? 'border-[var(--proc-accent)] bg-[var(--proc-hover)] proc-text'
                            : 'border-[var(--proc-border)] proc-muted hover:bg-[var(--proc-hover)]'
                        }`}
                      >
                        <span
                          className="w-3.5 h-3.5 rounded-full shrink-0"
                          style={{ background: preset.value }}
                        />
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
            <div className="proc-panel-soft p-3 mt-4 flex items-center gap-3">
              <span
                className="w-9 h-9 rounded-xl flex items-center justify-center text-slate-950 font-extrabold text-sm shrink-0"
                style={{ background: /^#[0-9a-fA-F]{6}$/.test(form.brandAccent) ? form.brandAccent : '#34D399' }}
              >
                LE
              </span>
              <div>
                <p className="text-xs font-bold proc-text">{form.companyName.trim() || 'Company name'}</p>
                <p className="text-[11px] proc-muted">
                  Sample preview · {form.currency || 'KES'} · accent {form.brandAccent}
                </p>
              </div>
            </div>
          </SectionCard>

          <SectionCard
            title="Document Numbering"
            description="Prefixes used for automatically generated procurement document numbers"
            icon={FileText}
            padded
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <Field label="Purchase Order Prefix" required error={errors.poPrefix}>
                <TextInput value={form.poPrefix} onChange={e => set('poPrefix', e.target.value)} />
              </Field>
              <Field label="Goods Received Note Prefix" required error={errors.receiptPrefix}>
                <TextInput
                  value={form.receiptPrefix}
                  onChange={e => set('receiptPrefix', e.target.value)}
                />
              </Field>
              <Field label="Supplier Invoice Prefix" required error={errors.invoicePrefix}>
                <TextInput
                  value={form.invoicePrefix}
                  onChange={e => set('invoicePrefix', e.target.value)}
                />
              </Field>
              <Field label="Loading Record Prefix" required error={errors.loadingPrefix}>
                <TextInput
                  value={form.loadingPrefix}
                  onChange={e => set('loadingPrefix', e.target.value)}
                />
              </Field>
              <Field label="Vendor Payment Prefix" required error={errors.paymentPrefix}>
                <TextInput
                  value={form.paymentPrefix}
                  onChange={e => set('paymentPrefix', e.target.value)}
                />
              </Field>
              <Field label="Bank Reconciliation Prefix" required error={errors.reconPrefix}>
                <TextInput
                  value={form.reconPrefix}
                  onChange={e => set('reconPrefix', e.target.value)}
                />
              </Field>
            </div>
            <p className="text-[11px] proc-muted mt-3">
              Numbers follow the format PREFIX-YYYY-0001. Changing a prefix only affects new documents; existing
              document numbers remain unchanged.
            </p>
          </SectionCard>

          <SectionCard
            title="Approval & Financial Defaults"
            description="Controls document workflows, tax defaults and supplier payment terms"
            icon={SlidersHorizontal}
            padded
          >
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <Field
                label={`Approval Threshold (${form.currency || 'KES'})`}
                error={errors.approvalThreshold}
                hint="Orders at or above this value require approval before submission."
              >
                <NumberInput
                  value={form.approvalThreshold}
                  onChange={e => set('approvalThreshold', Number(e.target.value))}
                />
              </Field>
              <Field label="Default Tax Rate (%)" error={errors.defaultTaxRate}>
                <NumberInput
                  value={form.defaultTaxRate}
                  onChange={e => set('defaultTaxRate', Number(e.target.value))}
                />
              </Field>
              <Field label="Default Payment Terms (days)" error={errors.defaultPaymentTerms}>
                <NumberInput
                  value={form.defaultPaymentTerms}
                  onChange={e => set('defaultPaymentTerms', Number(e.target.value))}
                />
              </Field>
            </div>
            <div className="proc-panel-soft px-3 py-2.5 mt-4 text-[11px] proc-muted">
              Orders totalling {money(num(form.approvalThreshold))} or more move to Pending Approval; smaller orders
              can proceed directly after approval. New suppliers default to {num(form.defaultPaymentTerms)} day terms
              and {num(form.defaultTaxRate)}% tax.
            </div>
          </SectionCard>

          <SectionCard
            title="Bank Accounts & Units of Measure"
            description="Options available in payment vouchers, bank reconciliations and item line editors"
            icon={Wallet}
            padded
          >
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <Field
                label="Bank Accounts / Cash Accounts"
                required
                error={errors.bankAccounts}
                hint="One account per line (or separated by commas)."
              >
                <TextArea
                  rows={6}
                  value={form.bankAccounts}
                  onChange={e => set('bankAccounts', e.target.value)}
                  placeholder={'KCB Bank\nEquity Bank\nPetty Cash'}
                />
              </Field>
              <Field
                label="Units of Measure"
                required
                error={errors.units}
                hint="One unit per line (or separated by commas)."
              >
                <TextArea
                  rows={6}
                  value={form.units}
                  onChange={e => set('units', e.target.value)}
                  placeholder={'Litres\nPieces\nDrums'}
                />
              </Field>
            </div>
          </SectionCard>
        </div>

        <div className="space-y-4">
          <SectionCard title="Workspace Summary" description="Current procurement records" icon={ShieldCheck} padded>
            <div className="space-y-2 text-xs">
              {[
                ['Vendors', recordCounts.vendors],
                ['Purchase Orders', recordCounts.orders],
                ['Goods Receipts', recordCounts.receipts],
                ['Supplier Invoices', recordCounts.invoices],
                ['Loading Records', recordCounts.loading],
                ['Vendor Payments', recordCounts.payments],
                ['Bank Reconciliations', recordCounts.recons],
              ].map(([label, count]) => (
                <div
                  key={String(label)}
                  className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg proc-panel-soft"
                >
                  <span className="proc-muted">{label}</span>
                  <span className="font-bold proc-text tabular-nums">{count}</span>
                </div>
              ))}
            </div>
          </SectionCard>

          <SectionCard title="Active Configuration" description="Saved values currently applied" icon={CheckCircle2} padded>
            <div className="space-y-2.5 text-xs">
              <div className="flex justify-between gap-3">
                <span className="proc-muted">Company</span>
                <span className="font-semibold proc-text text-right">{settings.companyName}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="proc-muted">Currency</span>
                <span className="font-semibold proc-text">{settings.currency}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="proc-muted">Approval threshold</span>
                <span className="font-semibold proc-text tabular-nums">{money(num(settings.approvalThreshold))}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="proc-muted">Default tax</span>
                <span className="font-semibold proc-text tabular-nums">{num(settings.defaultTaxRate)}%</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="proc-muted">Payment terms</span>
                <span className="font-semibold proc-text tabular-nums">{num(settings.defaultPaymentTerms)} days</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="proc-muted">Bank accounts</span>
                <span className="font-semibold proc-text tabular-nums">{(settings.bankAccounts || []).length}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="proc-muted">Units</span>
                <span className="font-semibold proc-text tabular-nums">{(settings.units || []).length}</span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="proc-muted">Brand accent</span>
                <span className="inline-flex items-center gap-1.5 font-semibold proc-text">
                  <span
                    className="w-3 h-3 rounded-full border border-[var(--proc-border)]"
                    style={{ background: settings.brandAccent || '#34D399' }}
                  />
                  <span className="font-mono">{settings.brandAccent}</span>
                </span>
              </div>
            </div>
          </SectionCard>

          <SectionCard title="Unsaved Changes" description="Save or discard your edits" icon={Save} padded>
            <p className="text-xs proc-muted mb-3">
              {dirty
                ? 'You have modified settings that are not yet stored.'
                : 'All changes are saved and applied.'}
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="proc-btn proc-btn-primary flex-1 justify-center"
                onClick={save}
                disabled={saving || !dirty}
              >
                <Save className="w-4 h-4" />
                {saving ? 'Saving…' : 'Save Settings'}
              </button>
              <button
                type="button"
                className="proc-btn proc-btn-ghost"
                onClick={discardChanges}
                disabled={saving || !dirty}
              >
                Discard
              </button>
            </div>
          </SectionCard>
        </div>
      </div>

      <ConfirmModal
        open={confirmReset}
        title="Reset Settings to Defaults"
        message="Restore company name, prefixes, thresholds, accounts, units and accent colour to their default values? You still need to save for the changes to take effect."
        confirmLabel="Restore Defaults"
        tone="primary"
        onCancel={() => setConfirmReset(false)}
        onConfirm={resetDefaults}
      />
    </div>
  );
}
