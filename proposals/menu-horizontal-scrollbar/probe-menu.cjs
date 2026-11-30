/**
 * Probe: reproduce / check for horizontal scrollbars in the navigation menu.
 *
 * Re-runnable from the repo root after `npm run build`:
 *
 *   node proposals/menu-horizontal-scrollbar/probe-menu.cjs
 *
 * Serves dist/ on 127.0.0.1:4174 (child process, killed on exit), loads the app at
 * several viewport widths, measures scrollWidth vs clientWidth on the menu elements,
 * opens the mobile "More" menu, and writes screenshots next to this script.
 */
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const { chromium } = require(path.join(__dirname, '..', '..', '..', 'node_modules', 'playwright'));

const ROOT = path.join(__dirname, '..', '..', '..');
const DIST = path.join(ROOT, 'dist');
const PORT = 4174;

const serverSource = `
const http = require('http');
const fs = require('fs');
const path = require('path');
const root = ${JSON.stringify(DIST)};
const types = {'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.json':'application/json','.webmanifest':'application/manifest+json','.ico':'image/x-icon','.woff2':'font/woff2','.map':'application/json'};
http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if(p === '/') p = '/index.html';
  let file = path.join(root, p);
  if(!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(root, 'index.html');
  res.writeHead(200, {'Content-Type': types[path.extname(file)] || 'application/octet-stream'});
  fs.createReadStream(file).pipe(res);
}).listen(${PORT}, '127.0.0.1');
`;

(async () => {
  const server = spawn(process.execPath, ['-e', serverSource], { stdio: 'ignore' });
  const out = [];
  const log = line => { out.push(line); console.log(line); };
  try {
    await new Promise(r => setTimeout(r, 1000));
    const browser = await chromium.launch();
    for(const width of [320, 390, 700, 701]) {
      const page = await browser.newPage({ viewport: { width, height: 800 } });
      const errors = [];
      page.on('console', m => { if(m.type() === 'error') errors.push(m.text().slice(0, 120)); });
      await page.goto(`http://127.0.0.1:${PORT}/#/settings`, { waitUntil: 'domcontentloaded' }).catch(e => errors.push('goto: ' + e.message));
      await page.waitForSelector('.sidebar nav', { timeout: 8000 }).catch(() => errors.push('no sidebar nav'));
      await page.waitForTimeout(2500);
      const info = await page.evaluate(() => {
        const res = { innerWidth, bodyClass: document.body.className,
          docScrollW: document.documentElement.scrollWidth, docClientW: document.documentElement.clientWidth };
        res.els = {};
        for(const sel of ['.sidebar', '.sidebar nav', '.sidebar nav .tab', '.more-menu-panel']) {
          const el = document.querySelector(sel);
          if(!el) continue;
          const cs = getComputedStyle(el);
          res.els[sel] = { scrollW: el.scrollWidth, clientW: el.clientWidth,
            overflowX: cs.overflowX, overflowY: cs.overflowY, hOverflow: el.scrollWidth > el.clientWidth + 1 };
        }
        return res;
      });
      let moreInfo = null;
      if(info.bodyClass.includes('mobile-app')) {
        const moreBtn = await page.$('[data-tab="more"]');
        if(moreBtn) {
          await moreBtn.click();
          await page.waitForTimeout(400);
          moreInfo = await page.evaluate(() => {
            const panel = document.querySelector('.more-menu-panel');
            if(!panel) return null;
            return { panelScrollW: panel.scrollWidth, panelClientW: panel.clientWidth,
              hOverflow: panel.scrollWidth > panel.clientWidth + 1,
              docScrollW: document.documentElement.scrollWidth };
          });
          await page.screenshot({ path: path.join(__dirname, `menu-more-${width}.png`) });
        }
        await page.screenshot({ path: path.join(__dirname, `menu-bar-${width}.png`), clip: { x: 0, y: 660, width, height: 140 } });
      } else {
        await page.screenshot({ path: path.join(__dirname, `menu-top-${width}.png`), clip: { x: 0, y: 0, width, height: 220 } });
      }
      log(`WIDTH ${width} ${JSON.stringify({ ...info, moreInfo, errors: errors.slice(0, 2) })}`);
      await page.close();
    }
    await browser.close();
  } finally {
    server.kill();
    fs.writeFileSync(path.join(__dirname, 'probe-output.log'), out.join('\n') + '\n');
  }
})();
