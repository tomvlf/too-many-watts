// Probe: dump the visible text of each captured page to verify screenshot content.
import {chromium} from 'playwright';
const browser = await chromium.launch();
const context = await browser.newContext({viewport: {width: 1440, height: 900}, locale: 'en-GB', timezoneId: 'Europe/Brussels'});
await context.addInitScript(() => {
    localStorage.setItem('ftp', '250'); localStorage.setItem('weight', '75');
    localStorage.setItem('colorScheme', 'sage'); localStorage.setItem('measurement', 'metric');
});
const page = await context.newPage();
await page.goto('http://localhost:1234/#/dashboard', {waitUntil: 'load'});
await page.locator('[data-coach-form=setup]').waitFor({state: 'visible', timeout: 30000});
await page.evaluate(() => {
    const form = document.querySelector('[data-coach-form=setup]');
    const set = (n, v) => { const el = form.querySelector(`[name="${n}"]`); if(!el) return; el.value = v; el.dispatchEvent(new Event('change', {bubbles: true})); };
    set('type', 'gran_fondo'); set('name', 'Ride the Ardenne Rouge'); set('horizon', '91');
    set('date', ''); set('priority', 'B'); set('terrain', 'hills'); set('experience', 'intermediate');
    set('start', new Date().toISOString().slice(0, 10)); set('timeZone', 'Europe/Brussels');
    set('hours', '7'); set('maxHours', '10'); set('longDay', '6'); set('maxHeartRate', '186'); set('restingHeartRate', '54'); set('ftpTestDate', '');
    for(const d of [0,1,2,3,4,5,6]) set(`day${d}`, [0,60,0,75,0,90,150][d]);
    const c = form.querySelector('[name="adultAthleteConfirmed"]'); if(c) { c.checked = true; c.dispatchEvent(new Event('change', {bubbles: true})); }
});
for(let i = 0; i < 10; i++) {
    const next = page.locator('[data-coach-form=setup] button[data-coach="wizard-next"]');
    if(!(await next.count()) || !(await next.isVisible())) break;
    await next.click(); await page.waitForTimeout(200);
}
await page.evaluate(() => { const g = document.querySelector('[data-coach-form=setup] button[value="generate"]'); if(g) g.disabled = false; });
await page.locator('[data-coach-form=setup] button[value="generate"]').click();
await page.waitForFunction(() => !document.querySelector('[data-coach-form=setup]'), null, {timeout: 30000});
// inline history generation (same as capture script)
function rng(seed){let s=seed;return()=>{s=(s*48271)%2147483647;return s/2147483647;};}
const rand = rng(20261206);
const templates = [
    {name:'Threshold intervals',duration:4200,avg:205,np:232,hr:146,max:780,distance:44000,elevation:240,rpe:7},
    {name:'Sweet spot repeats',duration:3600,avg:192,np:214,hr:139,max:640,distance:37500,elevation:180,rpe:6},
    {name:'Endurance ride',duration:9000,avg:168,np:178,hr:128,max:520,distance:96000,elevation:620,rpe:5},
    {name:'Recovery spin',duration:2700,avg:128,np:134,hr:112,max:310,distance:26000,elevation:90,rpe:3},
    {name:'VO2 max surges',duration:3300,avg:198,np:226,hr:149,max:890,distance:33000,elevation:210,rpe:8},
    {name:'Hill repeats',duration:4800,avg:187,np:214,hr:143,max:720,distance:47000,elevation:540,rpe:7},
];
const rides2 = [];
for(let week = 8; week >= 0; week--) {
    const picks = week % 3 === 0 ? [templates[0],templates[3],templates[4],templates[2]]
        : week % 3 === 1 ? [templates[1],templates[3],templates[5],templates[2]]
        : [templates[4],templates[3],templates[0],templates[2]];
    picks.forEach((t, i) => {
        const daysAgo = week*7 + [1,3,5,6][i];
        if(daysAgo < 1) return;
        const date = new Date(); date.setHours(i===3?9:18,10,0,0); date.setDate(date.getDate()-daysAgo);
        const drift = Math.round((rand()-0.4)*8);
        rides2.push({id:`history-${week}-${i}`,name:t.name,start:date.toISOString(),timeZone:'Europe/Brussels',
            sport:'cycling',indoor:daysAgo<14,duration:t.duration,averagePower:t.avg+drift,normalizedPower:t.np+drift,
            maximumPower:t.max,averageHeartRate:t.hr,distance:t.distance,elevation:t.elevation,rpe:t.rpe,
            feedback:{legFreshness:3+Math.round(rand()),sleepQuality:3+Math.round(rand()),muscleSoreness:2+Math.round(rand()),stress:2+Math.round(rand())},
            bestEfforts:[{seconds:5,watts:t.max+Math.round(rand()*60)},{seconds:60,watts:Math.round(t.max*0.72)},
                {seconds:300,watts:Math.round(t.np*1.35)},{seconds:1800,watts:Math.round(t.np*1.05)},{seconds:3600,watts:Math.round(t.np*0.95)}]});
    });
}
await page.evaluate(() => { for(const d of document.querySelectorAll('details')) d.open = true; });
await page.locator('[data-coach-form=import] textarea[name="rides"]').fill(JSON.stringify(rides2));
await page.locator('[data-coach-form=import] button[type="submit"]').click();
await page.waitForFunction(() => document.body.innerText.includes('Endurance ride'), null, {timeout: 30000});

for(const [route, label] of [['dashboard','DASHBOARD'],['calendar','CALENDAR'],['library','LIBRARY'],['progress','PROGRESS'],['segments','SEGMENTS'],['heatmap','HEATMAP'],['settings','SETTINGS']]) {
    await page.goto(`http://localhost:1234/#/${route}`, {waitUntil: 'load'});
    await page.waitForTimeout(1200);
    await page.evaluate(() => window.scrollTo(0, 0));
    const txt = await page.evaluate(() => {
        const clip = {x:0, y:0, width: innerWidth, height: innerHeight};
        let out = '';
        for(const el of document.querySelectorAll('h1,h2,h3,p,td,th,button,summary,strong,span')) {
            const r = el.getBoundingClientRect();
            if(r.top >= 0 && r.top < clip.height && el.offsetParent !== null) out += el.textContent.trim() + ' | ';
        }
        return out;
    });
    console.log(`\n===== ${label} (visible viewport text) =====`);
    console.log(txt.slice(0, 700));
}
await browser.close();
