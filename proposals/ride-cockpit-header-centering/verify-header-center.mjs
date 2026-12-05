import { chromium } from 'playwright';

const browser = await chromium.launch();
for (const [label, viewport] of [['mobile', {width: 390, height: 844}], ['desktop', {width: 1024, height: 768}]]) {
    const page = await browser.newPage({viewport});
    await page.goto('http://127.0.0.1:4174/#/player');
    await page.waitForSelector('.ride-topbar--title');
    const res = await page.evaluate(() => {
        const r = e => e.getBoundingClientRect();
        const bar = r(document.querySelector('.ride-topbar'));
        const title = r(document.querySelector('.ride-topbar--title'));
        const name = r(document.querySelector('.ride-topbar--name'));
        const status = r(document.querySelector('#ride-status'));
        const exit = r(document.querySelector('.ride-exit'));
        const dev = r(document.querySelector('.ride-topbar--devices'));
        const c = b => +(b.left + b.width / 2 - (bar.left + bar.width / 2)).toFixed(1);
        const short = {nameOff: c(name), statusOff: c(status), overlap: title.left < exit.right || title.right > dev.left};
        const nameEl = document.querySelector('.ride-topbar--name');
        nameEl.textContent = 'A Very Long Workout Name That Should Truncate Somewhere In The Middle';
        const longName = {nameOff: c(name), nameClipped: nameEl.scrollWidth > nameEl.clientWidth, overlap: title.left < exit.right || title.right > dev.left};
        nameEl.textContent = 'Dijon';
        const statusEl = document.querySelector('#ride-status');
        statusEl.textContent = 'Workout complete - finish to save';
        const longStatus = {statusOff: c(status), statusClipped: statusEl.scrollWidth > statusEl.clientWidth, overlap: title.left < exit.right || title.right > dev.left};
        return {short, longName, longStatus};
    });
    console.log(label, JSON.stringify(res));
    await page.close();
}
await browser.close();
