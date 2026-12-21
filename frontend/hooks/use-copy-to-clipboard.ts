'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';

const RESET_MS = 2000;

/**
 * Copies text to the clipboard and reports the result.
 *
 * `copied` is true for a moment after a successful write so a button can show
 * its confirmation state. A failed write is not swallowed: the browser can
 * block the clipboard on insecure origins or through permission policy, and
 * the person who clicked needs to know the text is not on the clipboard.
 */
export function useCopyToClipboard(resetMs = RESET_MS) {
  const [copied, setCopied] = useState(false);
  const resetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (resetTimer.current !== null) clearTimeout(resetTimer.current);
    },
    [],
  );

  const copy = useCallback(
    async (text: string) => {
      try {
        await navigator.clipboard.writeText(text);
      } catch {
        toast.error('Could not copy to the clipboard', {
          description:
            'Your browser blocked clipboard access. Select the text and copy it by hand instead.',
        });
        return false;
      }

      setCopied(true);
      if (resetTimer.current !== null) clearTimeout(resetTimer.current);
      resetTimer.current = setTimeout(() => {
        resetTimer.current = null;
        setCopied(false);
      }, resetMs);
      return true;
    },
    [resetMs],
  );

  return { copied, copy };
}
