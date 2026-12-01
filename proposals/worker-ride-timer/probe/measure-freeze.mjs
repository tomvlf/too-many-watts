// Re-runnable probe: worst-case measurement. Freezes the probe tab via CDP
// (Page.setWebLifecycleState 'frozen' — the same mechanism browsers use when a
// background tab is discarded/frozen) and measures how far tick-counted elapsed
// falls behind wall-clock time.
//
// Run from the repo root:
//   node proposals/worker-ride-timer/probe/measure-freeze.mjs
//
// Writes results to proposals/worker-ride-timer/probe/results-freeze.json.
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const VISIBLE_S = Number(process.env.VISIBLE_S ?? 10);
const FROZEN_S = Number(process.env.FROZEN_S ?? 60);
const VISIBLE2_S = Number(process.env.VISIBLE2_S ?? 10);

const server = createServer(async (req, res) => {
    const body = await readFile(join(here, 'timer-probe.html'));
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(body);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const port = server.address().port;

const browser = await chromium.launch();
const ctx = await browser.newContext();
const probe = await ctx.newPage();
const cdp = await ctx.newCDPSession(probe);
await probe.goto(`http://127.0.0.1:${port}/timer-probe.html`);

async function phase(label, seconds) {
    await probe.waitForTimeout(seconds * 1000);
    const s = await probe.evaluate(() => window.__probe.snapshot());
    return { phase: label, wallSeconds: +s.wallSeconds.toFixed(1), strategies: s.strategies };
}

const results = [];
results.push(await phase(`visible-${VISIBLE_S}s`, VISIBLE_S));

await cdp.send('Page.enable');
await cdp.send('Page.setWebLifecycleState', { state: 'frozen' });
results.push(await phase(`frozen-${FROZEN_S}s`, FROZEN_S));
await cdp.send('Page.setWebLifecycleState', { state: 'active' });

results.push(await phase(`visible-${VISIBLE2_S}s`, VISIBLE2_S));

await writeFile(join(here, 'results-freeze.json'), JSON.stringify({ measuredAt: new Date().toISOString(), phases: results }, null, 2));

console.log('phase              wall(s)  strategy         ticks  countedElapsed  drift(s)');
for (const p of results) {
    for (const [name, v] of Object.entries(p.strategies)) {
        console.log(
            p.phase.padEnd(18),
            String(p.wallSeconds).padStart(6),
            name.padEnd(16),
            String(v.ticks).padStart(5),
            String(v.elapsedByCount).padStart(14),
            v.driftSeconds.toFixed(1).padStart(9),
        );
    }
}

await browser.close();
server.close();
