'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Loader2, Search, X } from 'lucide-react';

export type SelectOptionItem = {
  value: string;
  label: string;
  description?: string;
};

type Props = {
  value: string;
  onChange: (value: string) => void;
  options: SelectOptionItem[];
  /** Shown when nothing is selected */
  placeholder?: string;
  searchPlaceholder?: string;
  disabled?: boolean;
  allowClear?: boolean;
  noneLabel?: string;
  emptyMessage?: string;
  /** Title for the filter dialog */
  dialogTitle?: string;
  dialogDescription?: string;
  loading?: boolean;
  className?: string;
};

/**
 * Searchable member/option picker for large lists (leadership, pastors, etc.).
 * Replaces plain &lt;select&gt; when there are many options.
 */
export function SelectOption({
  value,
  onChange,
  options,
  placeholder = '— None —',
  searchPlaceholder = 'Search by name, email, or ID…',
  disabled = false,
  allowClear = true,
  noneLabel = '— None —',
  emptyMessage = 'No matching options.',
  dialogTitle = 'Select member',
  dialogDescription,
  loading = false,
  className = '',
}: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  const titleId = useId();

  const selected = useMemo(
    () => options.find((o) => o.value === value) || null,
    [options, value]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((o) => {
      const hay = [o.label, o.description, o.value].filter(Boolean).join(' ').toLowerCase();
      return hay.includes(q);
    });
  }, [options, query]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }
    const t = window.setTimeout(() => searchRef.current?.focus(), 40);
    return () => window.clearTimeout(t);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  function pick(next: string) {
    onChange(next);
    setOpen(false);
  }

  return (
    <div className={className}>
      <div className="flex gap-2">
        <div
          className="min-w-0 flex-1 truncate rounded-lg border border-neutral-300 bg-neutral-50 px-3 py-2 text-sm text-neutral-900 dark:border-neutral-600 dark:bg-neutral-800 dark:text-neutral-100"
          title={selected?.label}
        >
          {loading ? (
            <span className="inline-flex items-center gap-2 text-neutral-500">
              <Loader2 className="size-3.5 animate-spin" />
              Loading…
            </span>
          ) : selected ? (
            selected.label
          ) : (
            <span className="text-neutral-500 dark:text-neutral-400">{placeholder}</span>
          )}
        </div>
        <button
          type="button"
          disabled={disabled || loading}
          onClick={() => setOpen(true)}
          className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm font-medium text-neutral-700 hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-60 dark:border-neutral-600 dark:bg-neutral-800 dark:text-neutral-200 dark:hover:bg-neutral-700"
        >
          <Search className="size-3.5" />
          Select
        </button>
        {allowClear && value ? (
          <button
            type="button"
            disabled={disabled || loading}
            onClick={() => onChange('')}
            className="shrink-0 cursor-pointer rounded-lg border border-neutral-300 bg-white px-2 py-2 text-neutral-600 hover:bg-neutral-50 disabled:opacity-60 dark:border-neutral-600 dark:bg-neutral-800 dark:text-neutral-300 dark:hover:bg-neutral-700"
            aria-label="Clear selection"
          >
            <X className="size-4" />
          </button>
        ) : null}
      </div>

      {open ? (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-neutral-900/50 p-4 backdrop-blur-[1px]">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            className="flex max-h-[85vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-xl dark:border-neutral-700 dark:bg-neutral-900"
          >
            <div className="flex items-start justify-between gap-3 border-b border-neutral-200 px-4 py-3 dark:border-neutral-700">
              <div>
                <h3 id={titleId} className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
                  {dialogTitle}
                </h3>
                {dialogDescription ? (
                  <p className="mt-0.5 text-xs text-neutral-600 dark:text-neutral-400">{dialogDescription}</p>
                ) : null}
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="cursor-pointer rounded-lg p-2 text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                aria-label="Close"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="border-b border-neutral-200 px-4 py-3 dark:border-neutral-700">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-neutral-400" />
                <input
                  ref={searchRef}
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={searchPlaceholder}
                  className="w-full rounded-lg border border-neutral-300 bg-white py-2 pl-9 pr-3 text-sm text-neutral-900 outline-none focus:border-violet-500 focus:ring-1 focus:ring-violet-500/20 dark:border-neutral-600 dark:bg-neutral-800 dark:text-neutral-100"
                />
              </div>
              <p className="mt-1.5 text-xs text-neutral-500 dark:text-neutral-400">
                Showing {filtered.length} of {options.length}
                {query.trim() ? ' match' : ' option'}
                {filtered.length === 1 ? '' : 's'}
              </p>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto">
              {allowClear ? (
                <button
                  type="button"
                  onClick={() => pick('')}
                  className={`flex w-full cursor-pointer items-center border-b border-neutral-100 px-4 py-2.5 text-left text-sm dark:border-neutral-800 ${
                    !value
                      ? 'bg-violet-50 font-medium text-violet-900 dark:bg-violet-950/40 dark:text-violet-200'
                      : 'text-neutral-600 hover:bg-neutral-50 dark:text-neutral-300 dark:hover:bg-neutral-800'
                  }`}
                >
                  {noneLabel}
                </button>
              ) : null}

              {filtered.length === 0 ? (
                <p className="px-4 py-8 text-center text-sm text-neutral-500">{emptyMessage}</p>
              ) : (
                filtered.map((o) => {
                  const active = o.value === value;
                  return (
                    <button
                      key={o.value}
                      type="button"
                      onClick={() => pick(o.value)}
                      className={`flex w-full cursor-pointer flex-col items-start border-b border-neutral-100 px-4 py-2.5 text-left last:border-0 dark:border-neutral-800 ${
                        active
                          ? 'bg-violet-50 dark:bg-violet-950/40'
                          : 'hover:bg-neutral-50 dark:hover:bg-neutral-800'
                      }`}
                    >
                      <span
                        className={`text-sm ${
                          active
                            ? 'font-medium text-violet-900 dark:text-violet-200'
                            : 'text-neutral-900 dark:text-neutral-100'
                        }`}
                      >
                        {o.label}
                      </span>
                      {o.description ? (
                        <span className="text-xs text-neutral-500 dark:text-neutral-400">{o.description}</span>
                      ) : null}
                    </button>
                  );
                })
              )}
            </div>

            <div className="border-t border-neutral-200 px-4 py-3 dark:border-neutral-700">
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="w-full cursor-pointer rounded-lg border border-neutral-300 bg-white py-2 text-sm font-medium text-neutral-700 hover:bg-neutral-50 dark:border-neutral-600 dark:bg-neutral-800 dark:text-neutral-200 dark:hover:bg-neutral-700"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
