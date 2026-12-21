'use client';

import { Check, Copy } from 'lucide-react';
import { useCopyToClipboard } from '@/hooks/use-copy-to-clipboard';

export function CopySourceButton({ source }: { source: string }) {
  const { copied, copy } = useCopyToClipboard();

  const handleCopySource = () => copy(source);

  return (
    <button
      type="button"
      onClick={handleCopySource}
      aria-label={copied ? 'Source copied' : 'Copy source code'}
      className="inline-flex shrink-0 items-center gap-1 rounded border border-line px-2 py-1 text-xs text-ink transition hover:bg-inset"
    >
      {copied ? (
        <Check aria-hidden className="size-3.5" />
      ) : (
        <Copy aria-hidden className="size-3.5" />
      )}
      {copied ? 'Copied!' : 'Copy'}
    </button>
  );
}
