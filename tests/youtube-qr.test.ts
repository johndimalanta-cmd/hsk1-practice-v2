import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(__dirname, '..');
const main = readFileSync(resolve(root, 'src/main.ts'), 'utf8');
const YT = 'https://youtube.com/@kuai4zi';

function section(name: string, next: string): string {
  const a = main.indexOf(name);
  const b = main.indexOf(next, a + 1);
  return main.slice(a, b === -1 ? undefined : b);
}

describe('YouTube channel QR card', () => {
  const card = main.slice(main.indexOf('function youtubeQrCard'), main.indexOf('function practiceCard'));

  it('ships the QR asset public/youtube-qr.png', () => {
    const f = resolve(root, 'public/youtube-qr.png');
    expect(existsSync(f)).toBe(true);
    const buf = readFileSync(f);
    expect(buf.subarray(1, 4).toString('latin1')).toBe('PNG');
    expect(statSync(f).size).toBeGreaterThan(1000);
    expect(buf.readUInt32BE(16)).toBeGreaterThanOrEqual(512); // crisp, high resolution
  });

  it('uses a relative QR path that works under /hsk1-practice/', () => {
    expect(card).toContain('src="./youtube-qr.png"');
  });

  it('shows the requested title, subtitle and tappable channel link', () => {
    expect(card).toContain("Let's Learn Chinese on YouTube");
    expect(card).toContain('Scan or tap for HSK 3.0 lessons &amp; Playlists 101–106');
    expect(card).toContain("${icon('yt')} youtube.com/@kuai4zi</a>");
    expect(card).toContain(`const YT = "${YT}"`);
    const links = card.match(/<a [^>]*>/g) ?? [];
    expect(links.length).toBe(2);
    for (const a of links) {
      expect(a).toContain('href="${YT}"');
      expect(a).toContain('target="_blank"');
      expect(a).toContain('rel="noopener noreferrer"');
    }
  });

  it('renders the QR card on Home below the "What is HSK 3.0?" card', () => {
    const home = section('function renderHome', 'function practiceCard');
    const info = home.indexOf('id="hsk-info"');
    const qr = home.indexOf('${youtubeQrCard()}');
    expect(info).toBeGreaterThan(-1);
    expect(qr).toBeGreaterThan(info);
    // greeting, daily goal and practice grid stay above the QR card
    expect(home.indexOf('class="greet"')).toBeLessThan(qr);
    expect(home.indexOf('goal-card')).toBeLessThan(qr);
  });

  it('renders the QR card on the Videos tab below the video list', () => {
    const videos = section('function renderVideos', '// ---------- Progress');
    const note = videos.indexOf('Videos open on YouTube.');
    const qr = videos.indexOf('${youtubeQrCard()}');
    expect(note).toBeGreaterThan(-1);
    expect(qr).toBeGreaterThan(note);
  });
});
