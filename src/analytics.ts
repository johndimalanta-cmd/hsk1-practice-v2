// GoatCounter analytics: how many people try the app in a browser, and how
// many add it to their home screen.
//
// The pageview itself is sent by the count.js script tag in index.html, with
// its path set there to /hsk1-practice-v2/browser or
// /hsk1-practice-v2/home-screen depending on display mode. This module adds
// the two home-screen events:
//
// - home-screen-first-open: first launch from the home-screen icon on this
//   device. This is the only signal iPhone Safari gives: it never tells a
//   web app when someone taps "Add to Home Screen", so an add that is never
//   opened cannot be counted by any tool.
// - home-screen-installed: Android/Chrome fires `appinstalled` when the app
//   is installed. Reported separately, never added to first-open, because
//   the same person would otherwise count twice.
//
// GoatCounter is cookieless and stores no personal data; the only thing kept
// on the device is the first-open flag below, so each device counts once.

type GoatCounter = {
  count?: (vars: { path: string; event?: boolean; no_session?: boolean }) => void;
};

declare global {
  interface Window {
    goatcounter?: GoatCounter;
  }
}

const FIRST_OPEN_KEY = 'hsk-home-screen-counted';

export function isStandalone(): boolean {
  try {
    return (
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as Navigator & { standalone?: boolean }).standalone === true
    );
  } catch {
    return false;
  }
}

function sendEvent(path: string, after?: () => void): void {
  let tries = 0;
  const timer = window.setInterval(() => {
    tries += 1;
    if (window.goatcounter?.count) {
      window.clearInterval(timer);
      window.goatcounter.count({ path, event: true, no_session: true });
      after?.();
    } else if (tries >= 50) {
      // count.js blocked or offline: give up quietly, flag stays unset so a
      // later open can still count.
      window.clearInterval(timer);
    }
  }, 100);
}

// Chrome/Android install prompt, captured so the guide can offer one-tap
// Install when the browser allows it.
type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
};

let deferredInstall: BeforeInstallPromptEvent | null = null;

export function canPromptInstall(): boolean {
  return deferredInstall !== null;
}

export async function promptInstall(): Promise<boolean> {
  if (!deferredInstall) return false;
  const evt = deferredInstall;
  deferredInstall = null;
  try {
    await evt.prompt();
    const choice = await evt.userChoice;
    return choice.outcome === 'accepted';
  } catch {
    return false;
  }
}

export function initAnalytics(): void {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstall = e as BeforeInstallPromptEvent;
    document.getElementById('android-install-btn')?.removeAttribute('hidden');
  });

  window.addEventListener('appinstalled', () => {
    deferredInstall = null;
    sendEvent('home-screen-installed');
  });

  if (isStandalone()) {
    let counted = false;
    try {
      counted = window.localStorage.getItem(FIRST_OPEN_KEY) === '1';
    } catch {
      counted = false;
    }
    if (!counted) {
      sendEvent('home-screen-first-open', () => {
        try {
          window.localStorage.setItem(FIRST_OPEN_KEY, '1');
        } catch {
          /* storage unavailable: may count again next open */
        }
      });
    }
  }
}
