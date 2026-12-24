// One-tap "Share App": native share sheet on phones, clipboard copy elsewhere.
// The full message (with both links) goes in `text` and no separate `url` is passed,
// so iOS Messages doesn't repeat the link at the bottom.

export const SHARE_APP_TITLE = 'Let’s Learn Chinese — Free HSK 1–6 Practice App';

export const SHARE_APP_MESSAGE = [
  "Hi! I put together a free Mandarin practice web app with HSK 1 to 6 flashcards, audio, quizzes, and character writing practice. You can try it right in your phone's browser here: https://johndimalanta-cmd.github.io/hsk1-practice-v2/",
  '',
  "If you'd like to save it to your Home Screen like a regular app, here is a quick step-by-step guide: https://johndimalanta-cmd.github.io/hsk1-practice-v2/install.html",
  '',
  "Hope it's helpful!",
  'John',
].join('\n');

export type ShareResult = 'shared' | 'copied' | 'cancelled' | 'failed';

interface ShareNav {
  share?: (data: { title?: string; text?: string; url?: string }) => Promise<void>;
  clipboard?: { writeText?: (text: string) => Promise<void> };
}

function isAbort(err: unknown): boolean {
  return !!err && typeof err === 'object' && (err as { name?: string }).name === 'AbortError';
}

function legacyCopy(text: string): boolean {
  try {
    if (typeof document === 'undefined') return false;
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '0';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

export async function copyShareMessage(text: string = SHARE_APP_MESSAGE, nav: ShareNav | undefined = typeof navigator !== 'undefined' ? (navigator as ShareNav) : undefined): Promise<boolean> {
  try {
    if (nav?.clipboard && typeof nav.clipboard.writeText === 'function') {
      await nav.clipboard.writeText(text);
      return true;
    }
  } catch { /* fall back to the textarea method */ }
  return legacyCopy(text);
}

/** Opens the native share sheet when available; otherwise copies the message. */
export async function shareApp(nav: ShareNav | undefined = typeof navigator !== 'undefined' ? (navigator as ShareNav) : undefined): Promise<ShareResult> {
  if (nav && typeof nav.share === 'function') {
    try {
      await nav.share({ title: SHARE_APP_TITLE, text: SHARE_APP_MESSAGE });
      return 'shared';
    } catch (err) {
      if (isAbort(err)) return 'cancelled';
      // Anything else (e.g. NotAllowedError): fall through to copying.
    }
  }
  return (await copyShareMessage(SHARE_APP_MESSAGE, nav)) ? 'copied' : 'failed';
}

export function shareFeedback(result: ShareResult): string | null {
  if (result === 'shared') return 'Shared ✓';
  if (result === 'copied') return 'Share message copied ✓';
  if (result === 'failed') return 'Sharing didn’t work — please try again';
  return null; // cancelled: stay quiet
}
