import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { JOHN_CLIPS, GREETING_CLIP } from '../src/speech';
import { WORDS } from '../src/logic';

const root = resolve(__dirname, '..');

describe('Home greeting in John\'s voice', () => {
  const main = readFileSync(resolve(root, 'src/main.ts'), 'utf8');

  it('shows the full greeting "你好，我是約翰。跟我一起學中文吧。" without ", John!"', () => {
    expect(main).not.toContain('你好, John!');
    expect(main).toContain('<span class="greet-line">你好，我是約翰。</span><span class="greet-line">跟我一起學中文吧。</span>');
  });

  it('wires the Home greeting and speaker button to the welcome clip as a play/stop toggle', () => {
    expect(GREETING_CLIP).toBe('./audio/greeting-john.mp3');
    expect(main).toContain('toggleGreetingClip(() => setPlaying(true)');
    expect(main).toContain("if (res === 'stopped') setPlaying(false);");
  });

  it('ships public/audio/greeting-john.mp3 as a valid MP3', () => {
    const f = resolve(root, 'public/audio/greeting-john.mp3');
    expect(existsSync(f)).toBe(true);
    const size = statSync(f).size;
    expect(size).toBeGreaterThan(700000);
    expect(size).toBeLessThan(900000);
    const buf = readFileSync(f);
    const id3 = buf.subarray(0, 3).toString('latin1') === 'ID3';
    const frameSync = buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0;
    expect(id3 || frameSync).toBe(true);
  });

  it('has a speaker button next to the greeting, and both play the clip', () => {
    expect(main).toContain('id="greet-audio"');
    expect(main).toContain("getElementById('greet-word')?.addEventListener('click', playGreeting)");
    expect(main).toContain("getElementById('greet-audio')?.addEventListener('click', playGreeting)");
  });

  it('keeps the single-word 你好 clip for vocabulary practice, with a relative path', () => {
    expect(JOHN_CLIPS['你好']).toBe('./audio/nihao-john.mp3');
  });

  it('ships public/audio/nihao-john.mp3 as a small, valid MP3', () => {
    const f = resolve(root, 'public/audio/nihao-john.mp3');
    expect(existsSync(f)).toBe(true);
    const size = statSync(f).size;
    expect(size).toBeGreaterThan(3000);
    expect(size).toBeLessThan(60000);
    const buf = readFileSync(f);
    const id3 = buf.subarray(0, 3).toString('latin1') === 'ID3';
    const frameSync = buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0;
    expect(id3 || frameSync).toBe(true);
  });

  it('你好 is an HSK 1 word, so practice audio can use the same clip', () => {
    expect(WORDS.some((w) => w.hanzi === '你好')).toBe(true);
    expect(main).toContain('playJohnClip(w.hanzi, speed)');
  });

  it('stops all audio, including the greeting, whenever the route changes', () => {
    const router = main.slice(main.indexOf('function router()'), main.indexOf('function router()') + 200);
    expect(router).toContain('stopSpeaking();');
    const speech = readFileSync(resolve(root, 'src/speech.ts'), 'utf8');
    const stop = speech.slice(speech.indexOf('export function stopSpeaking'), speech.indexOf('export function stopSpeaking') + 200);
    expect(stop).toContain('stopClip();');
  });
});
