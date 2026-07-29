'use client';

import { useMemo, useState } from 'react';
import { Copy, Check } from 'lucide-react';
import { toAbsoluteFrontendUrl } from '@/lib/appUrl';

type Accent = 'sky' | 'violet' | 'neutral';

type Props = {
  link: string;
  title?: string;
  accent?: Accent;
};

const shell: Record<Accent, string> = {
  sky: 'border-sky-200 bg-sky-50',
  violet: 'border-violet-200 bg-violet-50',
  neutral: 'border-neutral-200 bg-neutral-50',
};

const titleClass: Record<Accent, string> = {
  sky: 'text-sky-900',
  violet: 'text-violet-900',
  neutral: 'text-neutral-800',
};

const btnClass: Record<Accent, string> = {
  sky: 'bg-sky-600 hover:bg-sky-500',
  violet: 'bg-violet-600 hover:bg-violet-500',
  neutral: 'bg-neutral-800 hover:bg-neutral-700',
};

/**
 * Shows a one-time activation / reset link with the full frontend domain
 * and high-contrast URL text so it is easy to read and copy.
 */
export function OneTimeLinkPanel({
  link,
  title = 'One-time activation link (expires in 1 hour)',
  accent = 'violet',
}: Props) {
  const [copied, setCopied] = useState(false);
  const absoluteUrl = useMemo(() => toAbsoluteFrontendUrl(link), [link]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(absoluteUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      /* ignore — user can select manually */
    }
  }

  return (
    <div className={`mt-4 rounded-lg border p-3 ${shell[accent]}`}>
      <p className={`text-xs font-semibold ${titleClass[accent]}`}>{title}</p>
      <a
        href={absoluteUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="mt-2 block break-all font-mono text-sm font-semibold text-blue-700 underline decoration-blue-400 underline-offset-2 hover:text-blue-800 dark:text-sky-300 dark:decoration-sky-400 dark:hover:text-sky-200"
      >
        {absoluteUrl}
      </a>
      <button
        type="button"
        onClick={() => void copy()}
        className={`mt-3 inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-white ${btnClass[accent]}`}
      >
        {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
        {copied ? 'Copied' : 'Copy link'}
      </button>
    </div>
  );
}
