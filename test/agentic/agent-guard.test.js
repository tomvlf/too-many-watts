/** @jest-environment node */

import {
    pathCoveredByClaim,
    validateCommitScope,
    validateVisualSnapshots,
} from '../../scripts/agent-guard.js';

const claim = {
    taskId: 'calendar-copy',
    branch: 'fix/calendar-copy',
    status: 'claimed',
    ownedPaths: ['src/views/training-calendar.js', 'test/views/training-calendar.test.js'],
};

test('claim paths cover exact files and task completion metadata', () => {
    expect(pathCoveredByClaim('src/views/training-calendar.js', claim)).toBe(true);
    expect(pathCoveredByClaim('.github/agent-work/claims/calendar-copy.json', claim)).toBe(true);
    expect(pathCoveredByClaim('src/platform/ui.js', claim)).toBe(false);
});

test('direct commits to protected branches are rejected', () => {
    expect(() => validateCommitScope({
        branch: 'master',
        files: ['src/views/training-calendar.js'],
        claims: [claim],
    })).toThrow('Direct commits to master are blocked');
});

test('commit scope rejects files outside the active claim', () => {
    expect(() => validateCommitScope({
        branch: claim.branch,
        files: ['src/views/training-calendar.js', 'src/platform/ui.js'],
        claims: [claim],
    })).toThrow('does not own staged paths');
});

test('completed claims can only commit their own metadata', () => {
    const completed = {...claim, status: 'completed'};
    expect(() => validateCommitScope({
        branch: claim.branch,
        files: ['src/views/training-calendar.js'],
        claims: [completed],
    })).toThrow('may only commit its completion claim');
    expect(() => validateCommitScope({
        branch: claim.branch,
        files: ['src/views/training-calendar.js'],
        claims: [completed],
        allowCompletedSource: true,
    })).not.toThrow();
});

test('visual baselines require a staged UI source change', () => {
    expect(() => validateVisualSnapshots([
        'test/e2e/visual-matrix.spec.js-snapshots/calendar-mobile-chromium-win32.png',
    ])).toThrow('require a staged src/ UI change');
    expect(() => validateVisualSnapshots([
        'src/css/base.css',
        'test/e2e/visual-matrix.spec.js-snapshots/calendar-mobile-chromium-win32.png',
    ])).not.toThrow();
});
