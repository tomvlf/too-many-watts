/** @jest-environment node */
/**
 * Contract test for automatic agent and skill picking. The routing manifest
 * `.github/agents/routing.json` drives `scripts/agent-route.mjs` (`npm run route`) and the
 * dispatcher agent, so it must stay valid: every referenced agent must exist as
 * `.github/agents/<agent>.agent.md`, every skill as `.github/skills/<skill>/SKILL.md` whose
 * frontmatter `name:` equals the skill id, every instruction as
 * `.github/instructions/<id>.instructions.md`, and every docs/tests/paths entry must exist on
 * disk. The dispatcher must mention every role agent, and AGENTS.md must document the route
 * command. Scoring behavior is verified by running the script on representative tasks.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const root = process.cwd();
const agentsDir = join(root, '.github', 'agents');
const skillsDir = join(root, '.github', 'skills');
const instructionsDir = join(root, '.github', 'instructions');

const manifest = JSON.parse(readFileSync(join(agentsDir, 'routing.json'), 'utf8'));
const routes = manifest.routes;

const agentIds = readdirSync(agentsDir)
    .filter(name => name.endsWith('.agent.md'))
    .map(name => name.replace(/\.agent\.md$/, ''));

function skillName(skill) {
    const file = join(skillsDir, skill, 'SKILL.md');
    const match = readFileSync(file, 'utf8').match(/^name:\s*(.+)$/m);
    return match ? match[1].trim() : null;
}

function runRoute(task) {
    const output = execFileSync(
        process.execPath,
        [join(root, 'scripts', 'agent-route.mjs'), '--json', task],
        { cwd: root, encoding: 'utf8' },
    );
    return JSON.parse(output);
}

describe('routing manifest structure', () => {
    test('has a version, a dispatcher, and routes', () => {
        expect(manifest.version).toBe(1);
        expect(manifest.dispatcher).toBe('dispatcher');
        expect(Array.isArray(routes)).toBe(true);
        expect(routes.length).toBeGreaterThanOrEqual(20);
    });

    test('route ids are unique and every route names an agent and a branch prefix', () => {
        const ids = routes.map(route => route.id);
        expect(new Set(ids).size).toBe(ids.length);
        for (const route of routes) {
            expect(route.agent).toBeTruthy();
            expect(route.branchPrefix).toBeTruthy();
        }
    });

    test('every referenced agent file exists', () => {
        for (const route of routes) {
            expect(existsSync(join(agentsDir, `${route.agent}.agent.md`))).toBe(true);
            for (const supporting of route.supportingAgents || []) {
                expect(existsSync(join(agentsDir, `${supporting}.agent.md`))).toBe(true);
            }
        }
        expect(agentIds).toContain(manifest.dispatcher);
    });

    test('every referenced skill exists with a matching frontmatter name', () => {
        for (const route of routes) {
            for (const skill of route.skills || []) {
                expect(existsSync(join(skillsDir, skill, 'SKILL.md'))).toBe(true);
                expect(skillName(skill)).toBe(skill);
            }
        }
    });

    test('every referenced instruction file exists', () => {
        for (const route of routes) {
            for (const id of route.instructions || []) {
                expect(existsSync(join(instructionsDir, `${id}.instructions.md`))).toBe(true);
            }
        }
    });

    test('every docs, tests, and paths entry exists on disk', () => {
        for (const route of routes) {
            for (const entry of [
                ...(route.docs || []),
                ...(route.tests || []),
                ...(route.e2eTests || []),
                ...(route.paths || []),
            ]) {
                expect(existsSync(join(root, entry))).toBe(true);
            }
        }
    });

    test('there is exactly one zero-signal fallback route', () => {
        const fallbacks = routes.filter(route => (route.signals || []).length === 0);
        expect(fallbacks.map(route => route.id)).toEqual(['general']);
    });

    test('affected-check metadata references existing shared, risk, and contract paths', () => {
        const planning = manifest.affectedPlanning;
        expect(planning).toBeTruthy();
        const standalonePaths = [
            ...(planning.sharedPaths || []),
            ...(planning.buildPaths || []),
            ...(planning.e2ePaths || []),
        ];
        for (const entry of standalonePaths) expect(existsSync(join(root, entry))).toBe(true);
        for (const rule of planning.contracts || []) {
            expect(rule.id).toBeTruthy();
            expect(rule.paths.length).toBeGreaterThan(0);
            expect(rule.tests.length).toBeGreaterThan(0);
            for (const entry of [...rule.paths, ...rule.tests]) {
                expect(existsSync(join(root, entry))).toBe(true);
            }
        }
    });

    test('all task claims reference known routing routes', () => {
        const routeIds = new Set(routes.map(route => route.id));
        const claimsDir = join(root, '.github', 'agent-work', 'claims');
        for (const name of readdirSync(claimsDir).filter(file => file.endsWith('.json'))) {
            const claim = JSON.parse(readFileSync(join(claimsDir, name), 'utf8'));
            for (const routeId of claim.routeIds || []) {
                expect(routeIds.has(routeId)).toBe(true);
            }
        }
    });
});

describe('dispatcher and entry-point docs', () => {
    test('the dispatcher mentions every role agent', () => {
        const dispatcher = readFileSync(join(agentsDir, 'dispatcher.agent.md'), 'utf8');
        for (const id of agentIds) {
            expect(dispatcher).toContain(id);
        }
    });

    test('AGENTS.md documents the route command and the manifest', () => {
        const agents = readFileSync(join(root, 'AGENTS.md'), 'utf8');
        expect(agents).toContain('npm run route');
        expect(agents).toContain('.github/agents/routing.json');
        expect(agents).toContain('dispatcher');
    });

    test('llms.txt points at the routing manifest and dispatcher', () => {
        const llms = readFileSync(join(root, 'llms.txt'), 'utf8');
        expect(llms).toContain('.github/agents/routing.json');
        expect(llms).toContain('dispatcher.agent.md');
    });
});

describe('agent-route scoring', () => {
    test('an agent workflow task routes to app-engineer', () => {
        const result = runRoute('fix post merge git hook and task claim worktree cleanup');
        expect(result.recommended.route).toBe('agent-workflow');
        expect(result.recommended.agent).toBe('app-engineer');
    });

    test('a BLE trainer task routes to app-engineer with device-connectivity', () => {
        const result = runRoute('fix bluetooth FTMS trainer not connecting over BLE');
        expect(result.recommended.route).toBe('ble-devices');
        expect(result.recommended.agent).toBe('app-engineer');
        expect(result.recommended.skills).toContain('device-connectivity');
    });

    test('a mentioned path boosts the matching route', () => {
        const result = runRoute('something broke in src/ant/message.js parsing');
        expect(result.recommended.route).toBe('ant-devices');
        expect(result.recommended.pathHits).toContain('src/ant/');
    });

    test('a security task routes to the security agent', () => {
        const result = runRoute('review the backup import for XSS and CSP issues');
        expect(result.recommended.agent).toBe('security');
        expect(result.recommended.skills).toContain('security-review');
    });

    test('a release workflow task routes to devops', () => {
        const result = runRoute('update the docker image release workflow and Trivy scan');
        expect(result.recommended.agent).toBe('devops');
        expect(result.recommended.skills).toContain('docker-release');
    });

    test('a proposal task routes to architect with proposal-record', () => {
        const result = runRoute('compare map tile options in a proposal with probe measurements');
        expect(result.recommended.agent).toBe('architect');
        expect(result.recommended.skills).toContain('proposal-record');
    });

    test('a coach plan task routes to app-engineer with coach-plans', () => {
        const result = runRoute('adjust the weekly training plan microcycle adaptation');
        expect(result.recommended.skills).toContain('coach-plans');
    });

    test('a review task routes to the reviewer', () => {
        const result = runRoute('review this pull request diff and give a merge verdict');
        expect(result.recommended.agent).toBe('reviewer');
        expect(result.recommended.skills).toContain('code-review');
    });

    test('an unmatched task falls back to the general route', () => {
        const result = runRoute('asdf qwer zxcv');
        expect(result.recommended.route).toBe('general');
        expect(result.recommended.agent).toBe('app-engineer');
    });

    test('the recommendation carries a suggested branch and existing files', () => {
        const result = runRoute('fix the service worker offline cache');
        expect(result.recommended.branch).toMatch(/^[a-z]+\/[a-z0-9-]+$/);
        expect(existsSync(join(root, result.recommended.agentFile))).toBe(true);
    });
});
