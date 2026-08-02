'use client';

import { useState } from 'react';
import { Download, FileSpreadsheet, FileText, Loader2 } from 'lucide-react';
import {
  downloadMembersExcel,
  downloadMembersPdf,
  type MemberExportOptions,
  type MemberExportRow,
} from '@/lib/memberExport';

type Props = {
  accent?: 'sky' | 'violet';
  title: string;
  subtitle?: string;
  filenameBase?: string;
  includeChurch?: boolean;
  includeInactiveReason?: boolean;
  disabled?: boolean;
  /** Rows already in memory (e.g. client-filtered council lists). */
  rows?: MemberExportRow[];
  /** Load all filtered rows (paginated member lists). */
  getRows?: () => Promise<MemberExportRow[]>;
};

export function MemberExportButtons({
  accent = 'sky',
  title,
  subtitle,
  filenameBase,
  includeChurch = false,
  includeInactiveReason = false,
  disabled = false,
  rows,
  getRows,
}: Props) {
  const [busy, setBusy] = useState<'pdf' | 'excel' | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const btnBase =
    accent === 'violet'
      ? 'border-violet-200 text-violet-800 hover:bg-violet-50'
      : 'border-sky-200 text-sky-800 hover:bg-sky-50';

  async function resolveRows(): Promise<MemberExportRow[]> {
    if (getRows) return getRows();
    return rows || [];
  }

  async function run(kind: 'pdf' | 'excel') {
    setErr(null);
    setBusy(kind);
    try {
      const data = await resolveRows();
      if (!data.length) {
        setErr('No members to export for the current filters.');
        return;
      }
      const opts: MemberExportOptions = {
        title,
        subtitle: subtitle || `Exported ${data.length} member${data.length === 1 ? '' : 's'}`,
        filenameBase,
        includeChurch,
        includeInactiveReason,
      };
      if (kind === 'pdf') downloadMembersPdf(data, opts);
      else downloadMembersExcel(data, opts);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Export failed');
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="flex flex-col items-stretch gap-1 sm:items-end">
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1 text-xs font-medium text-neutral-500">
          <Download className="size-3.5" aria-hidden />
          Download
        </span>
        <button
          type="button"
          disabled={disabled || busy !== null}
          onClick={() => void run('pdf')}
          className={`inline-flex items-center gap-1.5 rounded-lg border bg-white px-3 py-1.5 text-xs font-medium disabled:opacity-50 ${btnBase}`}
        >
          {busy === 'pdf' ? <Loader2 className="size-3.5 animate-spin" /> : <FileText className="size-3.5" />}
          PDF
        </button>
        <button
          type="button"
          disabled={disabled || busy !== null}
          onClick={() => void run('excel')}
          className={`inline-flex items-center gap-1.5 rounded-lg border bg-white px-3 py-1.5 text-xs font-medium disabled:opacity-50 ${btnBase}`}
        >
          {busy === 'excel' ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : (
            <FileSpreadsheet className="size-3.5" />
          )}
          Excel
        </button>
      </div>
      {err ? <p className="text-xs text-red-700">{err}</p> : null}
    </div>
  );
}
