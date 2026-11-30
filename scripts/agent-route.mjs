/**
 * Task router for agentic work — implements automatic agent and skill picking.
 *
 * Reads `.github/agents/routing.json` and scores every route against the task text:
 * keyword signals score +1 each (word-boundary match on normalized text) and mentioned
 * paths score +3 each, so "fix src/ble/... not connecting" lands on the BLE route.
 * The output is a handoff recommendation: role agent, skills to load, instruction files,
 * docs, nearest tests, and a suggested task branch. The contract test
 * `test/agentic/routing.test.js` keeps the manifest and this script in sync.
 *
 * Usage from the repository root (only node:fs and node:path are used):
 *
 *   node scripts/agent-route.mjs "<task description>"          human-readable output
 *   node scripts/agent-route.mjs --json "<task description>"   machine-readable JSON
 *   npm run route -- "<task description>"
 */
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const args = process.argv.slice(2);
const jsonMode = args.includes('--json');
const task = args.filter(arg => arg !== '--json').join(' ').trim();

if (!task) {
    console.error('Usage: node scripts/agent-route.mjs [--json] "<task description>"');
    process.exit(1);
}

const manifestPath = path.join(root, '.github', 'agents', 'routing.json');
if (!fs.existsSync(manifestPath)) {
    console.error(`Routing manifest not found: ${manifestPath}`);
    process.exit(1);
}
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

/**
 * Lowercase and collapse whitespace, keeping the characters that matter for paths and
 * product names (`src/ble/`, `intervals.icu`, `ant+`, `#/calendar`). The result is padded
 * with spaces so `includes(' signal ')` is a word-boundary match.
 */
function normalize(text) {
    return ` ${text.toLowerCase().replace(/[^a-z0-9+#./-]+/g, ' ').replace(/\s+/g, ' ').trim()} `;
}

const paddedTask = normalize(task);
const lowerTask = task.toLowerCase();

/** Score one route against the task: +1 per signal hit, +3 per mentioned path hint. */
function scoreRoute(route) {
    let score = 0;
    const hits = [];
    for (const signal of route.signals || []) {
        if (paddedTask.includes(` ${signal} `)) {
            score += 1;
            hits.push(signal);
        }
    }
    const pathHits = [];
    for (const hint of route.paths || []) {
        if (lowerTask.includes(hint.toLowerCase())) {
            score += 3;
            pathHits.push(hint);
        }
    }
    return { score, hits, pathHits };
}

const ranked = manifest.routes
    .map(route => ({ route, ...scoreRoute(route) }))
    .sort((a, b) => b.score - a.score || a.route.id.localeCompare(b.route.id));

// The first route with a positive score wins; on a total tie the zero-signal `general`
// fallback is the recommendation, not the alphabetically first route.
const top = ranked.find(entry => entry.score > 0) || ranked.find(entry => entry.route.id === 'general') || ranked[0];
const recommended = {
    route: top.route.id,
    area: top.route.area,
    agent: top.route.agent,
    supportingAgents: top.route.supportingAgents || [],
    skills: top.route.skills || [],
    instructions: top.route.instructions || [],
    docs: top.route.docs || [],
    tests: top.route.tests || [],
    branch: `${top.route.branchPrefix || 'feat'}/${top.route.id}`,
    agentFile: `.github/agents/${top.route.agent}.agent.md`,
    signalHits: top.hits,
    pathHits: top.pathHits,
};

if (jsonMode) {
    console.log(JSON.stringify({
        task,
        ranked: ranked.map(({ route, score, hits, pathHits }) => ({
            id: route.id,
            agent: route.agent,
            score,
            hits,
            pathHits,
        })),
        recommended,
    }, null, 2));
} else {
    console.log(`Task: ${task}\n`);
    console.log('Ranked routes:');
    for (const entry of ranked.slice(0, 5)) {
        const evidence = [
            entry.hits.length ? `signals: ${entry.hits.join(', ')}` : '',
            entry.pathHits.length ? `paths: ${entry.pathHits.join(', ')}` : '',
        ].filter(Boolean).join('; ');
        console.log(`  ${String(entry.score).padStart(3)}  ${entry.route.id} -> ${entry.route.agent}${evidence ? `  (${evidence})` : ''}`);
    }
    console.log('\nRecommended handoff:');
    console.log(`  agent:        ${recommended.agent} (${recommended.agentFile})`);
    if (recommended.supportingAgents.length) console.log(`  supporting:   ${recommended.supportingAgents.join(', ')}`);
    console.log(`  skills:       ${recommended.skills.map(skill => `.github/skills/${skill}/SKILL.md`).join(', ')}`);
    console.log(`  instructions: ${recommended.instructions.map(id => `.github/instructions/${id}.instructions.md`).join(', ')}`);
    console.log(`  docs:         ${recommended.docs.join(', ')}`);
    if (recommended.tests.length) console.log(`  tests:        ${recommended.tests.join(', ')}`);
    console.log(`  branch:       ${recommended.branch}`);
}
