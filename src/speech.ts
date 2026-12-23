// Mandarin pronunciation via the Web Speech API, with a graceful fallback.

export type Speed = 'normal' | 'slow';
export const RATES: Record<Speed, number> = { normal: 1.0, slow: 0.8 };

let cachedVoice: SpeechSynthesisVoice | null | undefined;
let cachedVoiceLang = 'zh-CN';
let preferredLang = 'zh-CN';

/** Sets the pronunciation language: 'zh-CN' for Simplified, 'zh-TW' for Traditional. */
export function setSpeechLang(lang: 'zh-CN' | 'zh-TW'): void {
  preferredLang = lang;
}

export function getSpeechLang(): string {
  return preferredLang;
}

export function speechSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
}

function pickVoice(): SpeechSynthesisVoice | null {
  if (cachedVoice !== undefined && cachedVoiceLang === preferredLang) return cachedVoice;
  try {
    const voices = window.speechSynthesis.getVoices();
    if (!voices.length) return null; // voices may load later
    const zh = voices.filter((v) => /^zh([-_]|$)/i.test(v.lang));
    cachedVoiceLang = preferredLang;
    const want = preferredLang === 'zh-TW' ? /zh[-_]TW/i : /zh[-_]CN/i;
    cachedVoice =
      zh.find((v) => want.test(v.lang)) ??
      zh.find((v) => /zh[-_]CN/i.test(v.lang)) ??
      zh.find((v) => /cmn/i.test(v.lang)) ??
      zh[0] ?? null;
    return cachedVoice;
  } catch {
    return null;
  }
}

if (speechSupported()) {
  try { window.speechSynthesis.addEventListener?.('voiceschanged', () => { cachedVoice = undefined; }); } catch { /* ignore */ }
}

/** Speaks text in zh-CN (or zh-TW when Traditional is selected). Returns false if speech isn't available. */
export function speak(text: string, speed: Speed = 'normal', onEnd?: () => void): boolean {
  if (!speechSupported()) { onEnd?.(); return false; }
  try {
    const synth = window.speechSynthesis;
    synth.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = preferredLang;
    u.rate = RATES[speed];
    u.pitch = 1;
    const v = pickVoice();
    if (v) u.voice = v;
    if (onEnd) { u.onend = () => onEnd(); u.onerror = () => onEnd(); }
    synth.speak(u);
    return true;
  } catch {
    onEnd?.();
    return false;
  }
}

export function stopSpeaking(): void {
  stopClip();
  if (!speechSupported()) return;
  try { window.speechSynthesis.cancel(); } catch { /* ignore */ }
}

// John's real-voice recordings for specific words (relative path works under /hsk1-practice/).
export const JOHN_CLIPS: Record<string, string> = { '你好': './audio/nihao-john.mp3' };
// John's 1:10 welcome recording, played by the Home greeting button.
export const GREETING_CLIP = './audio/greeting-john.mp3';

let clipAudio: HTMLAudioElement | null = null;
let clipGen = 0;
let greetingActive = false;

export function stopClip(): void {
  clipGen++;
  greetingActive = false;
  if (clipAudio) {
    try { clipAudio.pause(); clipAudio.currentTime = 0; } catch { /* ignore */ }
    clipAudio = null;
  }
}

/** True while John's Home greeting recording is playing. */
export function isGreetingPlaying(): boolean {
  return greetingActive && !!clipAudio && !clipAudio.paused && !clipAudio.ended;
}

/**
 * Plays John's recorded clip for text if there is one. Calls onStart when playback begins and
 * onEnd when it finishes or fails. Returns false if there is no clip for this text.
 */
export function playJohnClip(text: string, speed: Speed = 'normal', onStart?: () => void, onEnd?: () => void): boolean {
  return playClipSrc(JOHN_CLIPS[text.trim()], speed, onStart, onEnd);
}

/** Plays John's Home welcome recording. */
export function playGreetingClip(onStart?: () => void, onEnd?: () => void): boolean {
  return playClipSrc(GREETING_CLIP, 'normal', onStart, onEnd);
}

/**
 * Home greeting tap: starts the welcome recording if it is stopped, or stops it if it is playing.
 * onEnd is called when it finishes, fails, or is stopped. Returns 'playing', 'stopped', or
 * 'unavailable' if recorded audio can't be used here.
 */
export function toggleGreetingClip(onStart?: () => void, onEnd?: () => void): 'playing' | 'stopped' | 'unavailable' {
  if (isGreetingPlaying()) { stopClip(); onEnd?.(); return 'stopped'; }
  return playClipSrc(GREETING_CLIP, 'normal', onStart, onEnd) ? 'playing' : 'unavailable';
}

function playClipSrc(src: string | undefined, speed: Speed, onStart?: () => void, onEnd?: () => void): boolean {
  if (!src || typeof Audio === 'undefined') return false;
  try {
    stopSpeaking();
    const a = new Audio(src);
    a.preload = 'auto';
    a.playbackRate = RATES[speed];
    clipAudio = a;
    greetingActive = src === GREETING_CLIP;
    const gen = clipGen;
    let finished = false;
    const done = () => {
      if (finished || gen !== clipGen) return; // a stop() or a newer clip already handled this
      finished = true;
      if (clipAudio === a) { clipAudio = null; greetingActive = false; }
      onEnd?.();
    };
    a.onended = done;
    a.onerror = done;
    const pr = a.play();
    if (pr && typeof pr.then === 'function') pr.then(() => { if (gen === clipGen && !finished) onStart?.(); }).catch(() => done());
    else onStart?.();
    return true;
  } catch {
    onEnd?.();
    return false;
  }
}
