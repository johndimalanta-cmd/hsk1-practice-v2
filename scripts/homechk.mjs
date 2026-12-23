import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
const p = await b.newPage();
for (const [w,h] of [[390,844],[375,667],[430,932]]) {
  await p.setViewport({ width: w, height: h, deviceScaleFactor: 2, isMobile: true });
  await p.goto('http://localhost:8765/hsk1-practice/#/home', { waitUntil: 'networkidle0' });
  await p.reload({waitUntil:'networkidle0'});
  const info = await p.evaluate(() => { const cards=[...document.querySelectorAll('.pcard')].map(c=>c.getBoundingClientRect().bottom); const nav=document.querySelector('.tabbar').getBoundingClientRect().top; return {cards: cards.map(Math.round), navTop: Math.round(nav), scrollH: document.documentElement.scrollHeight, inner: innerHeight}; });
  console.log(w+'x'+h, JSON.stringify(info));
  await p.screenshot({path: `/workspace/hsk1-practice/screens/home-${w}x${h}.png`});
}
await b.close();
