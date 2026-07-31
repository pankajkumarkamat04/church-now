'use client';

import { useCallback, useEffect, useState } from 'react';
import { Download, HardDriveDownload, Loader2, Trash2, Upload } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { apiFetch, getApiBase } from '@/lib/api';
import { useAuth } from '@/contexts/AuthContext';
import { isSystemSuperadmin } from '@/lib/superadminPanel';

type BackupRow = {
  id: string;
  filename: string;
  label: string | null;
  createdAt: string;
  sizeBytes: number;
};

function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n < 0) return '—';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

export default function SuperadminBackupPage() {
  const { user, token, loading } = useAuth();
  const router = useRouter();
  const [rows, setRows] = useState<BackupRow[]>([]);
  const [busy, setBusy] = useState(true);
  const [actionBusy, setActionBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [label, setLabel] = useState('');
  const [confirmText, setConfirmText] = useState('');
  const [restoreId, setRestoreId] = useState<string | null>(null);
  const [uploadFile, setUploadFile] = useState<File | null>(null);

  const load = useCallback(async () => {
    if (!token) return;
    setErr(null);
    setBusy(true);
    try {
      const res = await apiFetch<{ backups: BackupRow[] }>('/api/superadmin/backups', { token });
      setRows(Array.isArray(res.backups) ? res.backups : []);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to load backups');
    } finally {
      setBusy(false);
    }
  }, [token]);

  useEffect(() => {
    if (loading) return;
    if (!user) {
      router.replace('/login');
      return;
    }
    if (!isSystemSuperadmin(user.role)) {
      router.replace('/dashboard/superadmin');
    }
  }, [loading, user, router]);

  useEffect(() => {
    if (user && isSystemSuperadmin(user.role) && token) {
      void load();
    }
  }, [user, token, load]);

  async function onCreate() {
    if (!token) return;
    setActionBusy(true);
    setErr(null);
    setOk(null);
    try {
      const created = await apiFetch<BackupRow & { totalDocuments?: number }>('/api/superadmin/backups', {
        method: 'POST',
        token,
        body: JSON.stringify({ label: label.trim() || undefined }),
      });
      setLabel('');
      setOk(
        `Backup created: ${created.filename}${
          created.totalDocuments != null ? ` (${created.totalDocuments} documents)` : ''
        }`
      );
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Backup failed');
    } finally {
      setActionBusy(false);
    }
  }

  async function onDownload(id: string, filename: string) {
    if (!token) return;
    setErr(null);
    try {
      const res = await fetch(`${getApiBase()}/api/superadmin/backups/${encodeURIComponent(id)}/download`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        let msg = 'Download failed';
        try {
          const j = (await res.json()) as { message?: string };
          if (j?.message) msg = j.message;
        } catch {
          /* ignore */
        }
        throw new Error(msg);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename || `${id}.ucczbak`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Download failed');
    }
  }

  async function onDelete(id: string) {
    if (!token) return;
    if (!window.confirm('Delete this backup file from the server?')) return;
    setActionBusy(true);
    setErr(null);
    setOk(null);
    try {
      await apiFetch(`/api/superadmin/backups/${encodeURIComponent(id)}`, { method: 'DELETE', token });
      setOk('Backup deleted.');
      if (restoreId === id) setRestoreId(null);
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Delete failed');
    } finally {
      setActionBusy(false);
    }
  }

  async function onRestore() {
    if (!token || !restoreId) return;
    if (confirmText.trim() !== 'RESTORE') {
      setErr('Type RESTORE exactly to confirm.');
      return;
    }
    setActionBusy(true);
    setErr(null);
    setOk(null);
    try {
      const result = await apiFetch<{
        totalDocuments: number;
        safetyBackup?: { filename?: string };
      }>(`/api/superadmin/backups/${encodeURIComponent(restoreId)}/restore`, {
        method: 'POST',
        token,
        body: JSON.stringify({ confirm: 'RESTORE', safetyBackup: true }),
      });
      setConfirmText('');
      setRestoreId(null);
      setOk(
        `Restore complete (${result.totalDocuments} documents).` +
          (result.safetyBackup?.filename
            ? ` Safety copy saved as ${result.safetyBackup.filename}.`
            : '')
      );
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Restore failed');
    } finally {
      setActionBusy(false);
    }
  }

  async function onUpload() {
    if (!token || !uploadFile) return;
    setActionBusy(true);
    setErr(null);
    setOk(null);
    try {
      const body = new FormData();
      body.append('file', uploadFile);
      const saved = await apiFetch<BackupRow>('/api/superadmin/backups/upload', {
        method: 'POST',
        token,
        body,
      });
      setUploadFile(null);
      setOk(`Uploaded ${saved.filename}. You can restore it from the list.`);
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Upload failed');
    } finally {
      setActionBusy(false);
    }
  }

  if (!user || !isSystemSuperadmin(user.role)) return null;

  return (
    <div className="dashboard-page w-full min-w-0">
      <h1 className="text-2xl font-semibold text-neutral-900">Backup &amp; Restore</h1>
      <p className="mt-1 max-w-2xl text-sm text-neutral-600">
        Full system database backup using our own NDJSON format (<code className="text-xs">.ucczbak</code>).
        No mongodump or extra Mongo tools — data is read and written through the app. Restore replaces
        collection data and automatically creates a safety backup first. After a restore, sign out and
        sign back in if you see an auth error (your session may belong to a user id from before the restore).
      </p>

      {err ? (
        <p className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{err}</p>
      ) : null}
      {ok ? (
        <p className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
          {ok}
        </p>
      ) : null}

      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        <section className="rounded-xl border border-neutral-200 bg-white p-5 shadow-sm">
          <h2 className="flex items-center gap-2 text-base font-semibold text-neutral-900">
            <HardDriveDownload className="size-4 text-violet-600" aria-hidden />
            Create backup
          </h2>
          <p className="mt-1 text-xs text-neutral-500">Exports all registered collections to the server backups folder.</p>
          <label className="mt-4 mb-1 block text-xs font-medium text-neutral-600">Label (optional)</label>
          <input
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="e.g. Before migration"
            className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm"
            disabled={actionBusy}
          />
          <button
            type="button"
            onClick={() => void onCreate()}
            disabled={actionBusy}
            className="mt-3 inline-flex items-center gap-2 rounded-lg bg-violet-600 px-4 py-2 text-sm font-medium text-white hover:bg-violet-500 disabled:opacity-60"
          >
            {actionBusy ? <Loader2 className="size-4 animate-spin" /> : null}
            Create backup now
          </button>
        </section>

        <section className="rounded-xl border border-neutral-200 bg-white p-5 shadow-sm">
          <h2 className="flex items-center gap-2 text-base font-semibold text-neutral-900">
            <Upload className="size-4 text-violet-600" aria-hidden />
            Upload backup file
          </h2>
          <p className="mt-1 text-xs text-neutral-500">Import a previously downloaded <code>.ucczbak</code> file.</p>
          <input
            type="file"
            accept=".ucczbak,.json,.ndjson"
            className="mt-4 block w-full text-sm text-neutral-700"
            disabled={actionBusy}
            onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
          />
          <button
            type="button"
            onClick={() => void onUpload()}
            disabled={actionBusy || !uploadFile}
            className="mt-3 inline-flex items-center gap-2 rounded-lg border border-violet-200 bg-white px-4 py-2 text-sm font-medium text-violet-900 hover:bg-violet-50 disabled:opacity-60"
          >
            Upload to server
          </button>
        </section>
      </div>

      <section className="mt-6 rounded-xl border border-amber-200 bg-amber-50/60 p-5">
        <h2 className="text-base font-semibold text-amber-950">Restore from backup</h2>
        <p className="mt-1 text-xs text-amber-900/90">
          This replaces data in every collection included in the backup. Type <strong>RESTORE</strong> to
          confirm. A safety backup is created automatically before restore.
        </p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-amber-900">Backup to restore</label>
            <select
              value={restoreId || ''}
              onChange={(e) => setRestoreId(e.target.value || null)}
              disabled={actionBusy}
              className="w-full rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm"
            >
              <option value="">Select a backup…</option>
              {rows.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.filename}
                  {r.label ? ` — ${r.label}` : ''}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-amber-900">Confirm</label>
            <input
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              placeholder="Type RESTORE"
              disabled={actionBusy}
              className="w-full rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm"
            />
          </div>
        </div>
        <button
          type="button"
          onClick={() => void onRestore()}
          disabled={actionBusy || !restoreId || confirmText.trim() !== 'RESTORE'}
          className="mt-3 inline-flex items-center gap-2 rounded-lg bg-amber-700 px-4 py-2 text-sm font-medium text-white hover:bg-amber-600 disabled:opacity-60"
        >
          {actionBusy ? <Loader2 className="size-4 animate-spin" /> : null}
          Restore database
        </button>
      </section>

      <section className="mt-6">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-neutral-900">Stored backups</h2>
          <button
            type="button"
            onClick={() => void load()}
            disabled={busy || actionBusy}
            className="text-xs font-medium text-violet-700 hover:underline disabled:opacity-50"
          >
            Refresh
          </button>
        </div>
        {busy ? (
          <div className="mt-6 flex items-center justify-center gap-2 text-sm text-neutral-500">
            <Loader2 className="size-5 animate-spin" />
            Loading…
          </div>
        ) : (
          <div className="mt-3 table-scroll overflow-x-auto rounded-xl border border-neutral-200 bg-white shadow-sm">
            <table className="w-full text-left text-sm">
              <thead className="bg-neutral-50 text-neutral-600">
                <tr>
                  <th className="px-4 py-2 font-medium">File</th>
                  <th className="px-4 py-2 font-medium">Label</th>
                  <th className="px-4 py-2 font-medium">Created</th>
                  <th className="px-4 py-2 font-medium">Size</th>
                  <th className="px-4 py-2 font-medium">Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="border-t border-neutral-100">
                    <td className="px-4 py-2 font-mono text-xs text-neutral-800">{r.filename}</td>
                    <td className="px-4 py-2 text-neutral-600">{r.label || '—'}</td>
                    <td className="px-4 py-2 text-neutral-600">
                      {r.createdAt ? new Date(r.createdAt).toLocaleString() : '—'}
                    </td>
                    <td className="px-4 py-2 tabular-nums text-neutral-700">{formatBytes(r.sizeBytes)}</td>
                    <td className="px-4 py-2">
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => void onDownload(r.id, r.filename)}
                          className="inline-flex items-center gap-1 rounded-md border border-neutral-200 px-2 py-1 text-xs font-medium text-neutral-700 hover:bg-neutral-50"
                        >
                          <Download className="size-3.5" />
                          Download
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setRestoreId(r.id);
                            setConfirmText('');
                          }}
                          className="inline-flex items-center gap-1 rounded-md border border-amber-200 px-2 py-1 text-xs font-medium text-amber-900 hover:bg-amber-50"
                        >
                          Restore
                        </button>
                        <button
                          type="button"
                          onClick={() => void onDelete(r.id)}
                          disabled={actionBusy}
                          className="inline-flex items-center gap-1 rounded-md border border-red-200 px-2 py-1 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
                        >
                          <Trash2 className="size-3.5" />
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {rows.length === 0 ? (
              <p className="px-4 py-8 text-center text-sm text-neutral-500">No backups yet. Create one above.</p>
            ) : null}
          </div>
        )}
      </section>
    </div>
  );
}
