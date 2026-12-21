'use client';

import { Link as LinkIcon } from 'lucide-react';
import { useCopyToClipboard } from '@/hooks/use-copy-to-clipboard';

export function CopyLinkButton() {
  const { copied, copy } = useCopyToClipboard();

  const handleCopyLink = () => copy(window.location.href);

  return (
    <button
      type="button"
      onClick={handleCopyLink}
      className="inline-flex items-center gap-1 rounded border border-line px-2 py-1 text-xs text-ink transition hover:bg-inset"
    >
      <LinkIcon aria-hidden className="size-3.5" />
      {copied ? 'Copied!' : 'Copy link'}
    </button>
  );
}
