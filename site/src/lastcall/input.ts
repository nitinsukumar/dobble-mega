/** Enter submits, except the Enter that commits an IME composition (isComposing, or keyCode 229 on older WebKit). */
export function shouldSubmitKey(e: { key: string; isComposing: boolean; keyCode?: number }): boolean {
  return e.key === 'Enter' && !e.isComposing && e.keyCode !== 229;
}

let n = 0;
/** Attempt ids. crypto.randomUUID is missing on plain-HTTP LAN pages, so no crypto here. */
export const attemptId = () => `${Date.now().toString(36)}-${(n++).toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

/** Copy text without the Clipboard API, which plain-HTTP LAN pages don't get. */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through */
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  ta.remove();
  return ok;
}
