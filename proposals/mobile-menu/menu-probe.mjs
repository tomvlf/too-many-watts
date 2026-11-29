/**
 * Reproduces the mobile More-menu layout bug against a running dev server and writes
 * evidence screenshots plus measurements to screenshots/ next to this script.
 *
 *   npm start -- --port 4174 &
 *   node proposals/mobile-menu/menu-probe.mjs            # defaults to http://127.0.0.1:4174
 *   TMW_URL=http://localhost:3000 node proposals/mobile-menu/menu-probe.mjs
 */
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const base = process.env.TMW_URL || 'http://127.0.0.1:4174';
const outDir = fileURLToPath(new URL('./screenshots/', import.meta.url));
mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch();
const context = await browser.newContext({
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1',
});
const page = await context.newPage();
const errors = [];
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message));

await page.goto(base + '/', { waitUntil: 'networkidle' });
await page.waitForSelector('#platform nav .tab', { timeout: 20000 });
await page.waitForTimeout(800);

const closed = await page.evaluate(() => {
    const nav = document.querySelector('#platform .sidebar nav');
    return { bodyClass: document.body.className, innerWidth: window.innerWidth, innerHeight: window.innerHeight,
        navRect: nav.getBoundingClientRect().toJSON(),
        tabs: [...document.querySelectorAll('#platform nav .tab')].map(t => ({
            tab: t.dataset.tab, rect: t.getBoundingClientRect().toJSON(), text: t.textContent.trim(),
        })),
        sidebarRect: document.querySelector('#platform .sidebar').getBoundingClientRect().toJSON() };
});
console.log('CLOSED:', JSON.stringify(closed, null, 1));
await page.screenshot({ path: outDir + 'evidence-tabbar.png' });

await page.tap('[data-tab="more"]');
await page.waitForTimeout(400);

const open = await page.evaluate(() => {
    const menu = document.querySelector('#more-menu');
    const panel = menu?.querySelector('.more-menu-panel');
    const cs = menu ? getComputedStyle(menu) : null;
    const rect = el => el ? el.getBoundingClientRect().toJSON() : null;
    const links = [...menu.querySelectorAll('a')].map(a => {
        const r = a.getBoundingClientRect();
        const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return { text: a.textContent.trim(), rect: r.toJSON(),
            visible: !!top && (top === a || a.contains(top) || top.closest('a') === a) };
    });
    // Which ancestor makes .more-menu's position:fixed resolve against the sidebar?
    const containingBlock = [];
    let el = menu;
    while (el && el !== document.documentElement) {
        const s = getComputedStyle(el);
        if (s.backdropFilter !== 'none' || s.transform !== 'none' || s.filter !== 'none' ||
            s.perspective !== 'none' || s.contain !== 'none') {
            containingBlock.push({ el: el.tagName + '.' + el.className,
                backdropFilter: s.backdropFilter, transform: s.transform, contain: s.contain });
        }
        el = el.parentElement;
    }
    const points = [[195, 100], [195, 300], [195, 500], [195, 750]].map(([x, y]) => {
        const t = document.elementFromPoint(x, y);
        return { x, y, top: t ? t.tagName + '.' + String(t.className).slice(0, 40) : 'none' };
    });
    return { hidden: menu.hidden, ariaExpanded: document.querySelector('[data-tab="more"]').getAttribute('aria-expanded'),
        menuRect: rect(menu), panelRect: rect(panel),
        menuStyle: cs ? { position: cs.position, inset: cs.inset, zIndex: cs.zIndex } : null,
        containingBlock, links, points };
});
console.log('OPEN:', JSON.stringify(open, null, 1));
await page.screenshot({ path: outDir + 'evidence-more-open.png' });

await page.evaluate(() => { const p = document.querySelector('.more-menu-panel'); if (p) p.scrollTop = 500; });
await page.waitForTimeout(200);
const scrolled = await page.evaluate(() => {
    const p = document.querySelector('.more-menu-panel');
    return p ? { scrollTop: p.scrollTop, scrollHeight: p.scrollHeight, clientHeight: p.clientHeight } : null;
});
console.log('PANEL SCROLL:', JSON.stringify(scrolled));
await page.screenshot({ path: outDir + 'evidence-more-open-scrolled.png' });

console.log('CONSOLE ERRORS:', JSON.stringify(errors));
await browser.close();
