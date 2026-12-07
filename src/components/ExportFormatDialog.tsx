import React, { useState } from 'react';
import { X, Download, FileText, FileSpreadsheet } from 'lucide-react';

export interface ExportFormatDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onExport: (format: 'pdf' | 'xls' | 'csv') => void;
  title?: string;
  filename?: string;
}

export function ExportFormatDialog({ isOpen, onClose, onExport, title = 'Export Report', filename }: ExportFormatDialogProps) {
  const [selectedFormat, setSelectedFormat] = useState<'pdf' | 'xls' | 'csv'>('pdf');

  if (!isOpen) return null;

  const formatConfig: Record<'pdf' | 'xls' | 'csv', { label: string; icon: React.ReactNode; color: string; solid: string; desc: string }> = {
    pdf: {
      label: 'PDF Document',
      icon: <FileText className="w-5 h-5 text-red-500" />,
      color: 'bg-red-500/10 border-red-500/30 text-red-400 hover:border-red-500/50',
      solid: 'bg-red-500 hover:bg-red-600 text-white',
      desc: 'Printable document with header and tables'
    },
    xls: {
      label: 'Excel Spreadsheet',
      icon: <FileSpreadsheet className="w-5 h-5 text-green-500" />,
      color: 'bg-green-500/10 border-green-500/30 text-green-400 hover:border-green-500/50',
      solid: 'bg-green-600 hover:bg-green-700 text-white',
      desc: 'Editable spreadsheet with rows'
    },
    csv: {
      label: 'CSV File',
      icon: <FileText className="w-5 h-5 text-blue-500" />,
      color: 'bg-blue-500/10 border-blue-500/30 text-blue-400 hover:border-blue-500/50',
      solid: 'bg-blue-500 hover:bg-blue-600 text-white',
      desc: 'Plain comma-separated values'
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm" onClick={onClose}>
      <div className="glass-panel rounded-2xl overflow-hidden border border-theme-border shadow-2xl w-full max-w-md animate-in fade-in zoom-in duration-200" onClick={(e) => e.stopPropagation()}>
        <div className="flex justify-between items-center px-6 py-4 border-b border-gray-150 dark:border-blue-950 bg-gray-50/50 dark:bg-white/5">
          <h3 className="font-bold text-lg text-gray-900 dark:text-white">{title}</h3>
          <button onClick={onClose} className="p-1 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 hover:bg-white/10 rounded-lg transition-colors cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          <div className="space-y-2">
            <label className="block text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400">Select Format</label>
            <div className="grid grid-cols-3 gap-3">
              {Object.entries(formatConfig).map(([key, config]) => {
                const fmt = key as 'pdf' | 'xls' | 'csv';
                const isSelected = selectedFormat === fmt;
                return (
                  <button
                    key={fmt}
                    onClick={() => setSelectedFormat(fmt)}
                    className={`flex flex-col items-center justify-center gap-2 p-3 rounded-xl border-2 transition-all cursor-pointer ${
                      isSelected
                        ? config.color
                        : 'border-gray-200 dark:border-blue-900/30 hover:border-blue-500/50 bg-white/5 dark:bg-blue-900/5'
                    }`}
                  >
                    <div className={`w-8 h-8 rounded-lg flex items-center justify-center ${
                      isSelected ? 'bg-white/10' : 'bg-white/10 dark:bg-blue-900/10'
                    }`}>
                      {config.icon}
                    </div>
                    <span className={`text-xs font-bold ${isSelected ? 'text-gray-900 dark:text-white' : 'text-gray-500 dark:text-gray-400'}`}>
                      {config.label}
                    </span>
                    <span className={`text-[10px] ${isSelected ? 'text-gray-500 dark:text-gray-400' : 'text-gray-400 dark:text-gray-500'}`}>
                      {config.desc}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex justify-end gap-3 pt-4 border-t border-theme-border">
            <button
              onClick={onClose}
              className="px-4 py-2 border border-theme-border text-gray-700 dark:text-gray-300 text-sm font-semibold rounded-lg hover:bg-white/5 dark:hover:bg-blue-900/50 transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              onClick={() => { onExport(selectedFormat); onClose(); }}
              className={`px-4 py-2 font-semibold rounded-lg transition-colors shadow-lg flex items-center justify-center gap-2 min-w-[100px] ${formatConfig[selectedFormat].solid}`}>
              <Download className="w-4 h-4" />
              Export as {selectedFormat.toUpperCase()}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default ExportFormatDialog;
