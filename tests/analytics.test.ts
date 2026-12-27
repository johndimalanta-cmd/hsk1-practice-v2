import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(__dirname, '..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');

describe('GoatCounter analytics', () => {
  it('index.html counts browser tries separately from home-screen opens', () => {
    const html = read('index.html');
    expect(html).toContain('/hsk1-practice-v2/browser');
    expect(html).toContain('/hsk1-practice-v2/home-screen');
    expect(html).toContain('display-mode: standalone');
    expect(html).toMatch(/data-goatcounter="https:\/\/[a-z0-9-]+\.goatcounter\.com\/count"/);
    expect(html).toContain('gc.zgo.at/count.js');
  });
  it('install guide page counts as its own path', () => {
    const html = read('public/install.html');
    expect(html).toContain("path:'/hsk1-practice-v2/install-guide'");
    expect(html).toMatch(/data-goatcounter="https:\/\/[a-z0-9-]+\.goatcounter\.com\/count"/);
  });
  it('home-screen events: first open once per device, Android install separate', () => {
    const ts = read('src/analytics.ts');
    expect(ts).toContain("sendEvent('home-screen-first-open'");
    expect(ts).toContain("sendEvent('home-screen-installed')");
    expect(ts).toContain("'appinstalled'");
    expect(ts).toContain('hsk-home-screen-counted');
    expect(read('src/main.ts')).toContain('initAnalytics();');
  });
});

describe('Android install instructions', () => {
  it('in-app #/install has Android steps and platform jump buttons', () => {
    const main = read('src/main.ts');
    const fn = main.slice(main.indexOf('function renderInstallGuide'), main.indexOf('function youtubeQrCard'));
    expect(fn).toContain('id="install-android"');
    expect(fn).toContain('Install and create shortcut');
    expect(fn).toContain('Create shortcut');
    expect(fn).toContain('data-scroll-to="install-android"');
    expect(fn).toContain('id="android-install-btn"');
  });
  it('standalone install.html has the same Android steps', () => {
    const html = read('public/install.html');
    expect(html).toContain('id="android"');
    expect(html).toContain('Install and create shortcut');
    expect(html).toContain('Samsung Internet');
    expect(html).toContain('href="#android"');
    expect(html).toContain('href="#iphone"');
  });
});
