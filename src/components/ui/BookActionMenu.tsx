import { useState } from 'react';
import { Upload, Download, ListChecks, Trash2, X, ChevronLeft, FileJson, FileSpreadsheet, Star } from 'lucide-react';
import { ModalDialog } from './ModalDialog';

interface Props {
  name: string;
  count: number;
  onClose: () => void;
  onImport: () => void;
  onExportJSON: () => void;
  onExportCSV: () => void;
  onTest: () => void;
  onDelete?: () => void;
  isDefault?: boolean;
  onSetDefault?: () => void;
}
export function BookActionMenu({ name, count, onClose, onImport, onExportJSON, onExportCSV, onTest, onDelete, isDefault, onSetDefault }: Props) {
  const [exporting, setExporting] = useState(false);
  const run = (action: () => void) => { onClose(); action(); };
  // Tall rows with gaps between them keep neighbouring actions from being tapped by mistake.
  const item = 'flex items-center gap-3 w-full min-h-14 px-3 py-3 text-sm text-left rounded-xl hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer disabled:opacity-40';
  return <ModalDialog label={`${name}管理`} onDismiss={() => exporting ? setExporting(false) : onClose()} dismissOnBackdrop
      className="book-action-dialog surface-card rounded-3xl p-2 w-[calc(100%-1.5rem)] max-w-sm shadow-elevated max-h-[90dvh] overflow-y-auto">
      <div className="flex items-center gap-2 px-3 py-2 border-b border-slate-100 dark:border-slate-700 mb-1">
        {exporting && <button type="button" aria-label="返回管理菜单" onClick={() => setExporting(false)} className="w-10 h-10 flex items-center justify-center"><ChevronLeft className="w-5 h-5" /></button>}
        <div className="min-w-0 flex-1"><h3 className="text-primary font-bold truncate" title={name}>{name}</h3><p className="text-muted text-xs">{count} 词</p></div>
        <button type="button" aria-label="关闭词本菜单" onClick={onClose} className="w-10 h-10 flex items-center justify-center text-secondary"><X className="w-5 h-5" /></button>
      </div>
      {exporting ? <div className="flex flex-col gap-2 py-1">
        <button className={item} onClick={() => run(onExportJSON)}><FileJson className="w-5 h-5 text-brand-500" />导出 JSON 文件</button>
        <button className={item} onClick={() => run(onExportCSV)}><FileSpreadsheet className="w-5 h-5 text-emerald-500" />导出 CSV 表格</button>
      </div> : <div className="flex flex-col gap-2 py-1">
        {onSetDefault && <button className={`${item} text-primary`} disabled={isDefault} onClick={() => run(onSetDefault)}><Star className="w-5 h-5 text-brand-500" />{isDefault ? '已是默认词本' : '设为默认词本'}</button>}
        <button className={`${item} text-primary`} onClick={() => run(onImport)}><Upload className="w-5 h-5 text-brand-500" />导入词汇</button>
        <button className={`${item} text-primary`} disabled={!count} onClick={() => setExporting(true)}><Download className="w-5 h-5 text-brand-500" />导出词汇</button>
        <button className={`${item} text-primary`} disabled={!count} onClick={() => run(onTest)}><ListChecks className="w-5 h-5 text-brand-500" />测试词本</button>
        {onDelete && <div className="border-t border-slate-100 dark:border-slate-700 pt-2"><button className={`${item} text-red-600 dark:text-red-400`} onClick={() => run(onDelete)}><Trash2 className="w-5 h-5" />删除词本</button></div>}
      </div>}
  </ModalDialog>;
}
