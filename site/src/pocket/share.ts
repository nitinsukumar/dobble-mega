/** Copies text; resolves false when the browser refuses, so the caller can show a selectable fallback. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** navigator.share, then the clipboard. 'fallback' means neither worked: show the text in a textarea. */
export async function shareOrCopy(text: string): Promise<'shared' | 'copied' | 'cancelled' | 'fallback'> {
  if (typeof navigator.share === 'function') {
    try {
      await navigator.share({ text });
      return 'shared';
    } catch (e) {
      if ((e as Error).name === 'AbortError') return 'cancelled';
    }
  }
  return (await copyText(text)) ? 'copied' : 'fallback';
}
