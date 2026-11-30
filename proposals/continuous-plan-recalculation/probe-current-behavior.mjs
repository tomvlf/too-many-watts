/**
 * Probe: what the Coach does today when something changes.
 *
 * Re-runnable from the repo root:
 *
 *     node proposals/continuous-plan-recalculation/probe-current-behavior.mjs
 *
 * It drives the real planner/adaptation modules with the shared test fixtures and prints:
 *   1. what a missed session changes today (bounded reductions inside the adaptation window
 *      only; everything beyond is untouched), and
 *   2. that an FTP change is not a replan trigger at all (adaptPlan rejects it; the only
 *      FTP-change handling in the app is the start guard that blocks riding the plan).
 */
import { generatePlan } from '../../src/coaching/planner.js';
import { adaptPlan } from '../../src/coaching/adaptation.js';
import { profile, goal, start, timestamp, state, history } from '../../test/coaching/fixtures.js';

const plan = generatePlan({profile, goal, state: state(), startDate: start, generatedAt: timestamp});
console.log(`baseline plan: ${plan.workouts.length} workouts, ${plan.startDate} .. ${plan.endDate}`);

// 1. A missed session today: which scheduled workouts does adaptPlan actually modify?
const missed = plan.workouts.find(w => w.status === 'scheduled' && w.date > start);
const adapted = adaptPlan({plan, profile, state: state(profile, history()), trigger: 'missed',
    date: missed.date, timestamp, workoutId: missed.id});
const before = new Map(plan.workouts.map(w => [w.id, w]));
const changed = adapted.workouts.filter(w => JSON.stringify(w) !== JSON.stringify(before.get(w.id)));
const windowEnd = new Date(Date.parse(missed.date) + 7 * 86400000).toISOString().slice(0, 10);
console.log(`\n[1] missed session on ${missed.date} (adaptation window ends ${windowEnd}):`);
console.log(`    ${changed.length} of ${plan.workouts.length} workouts changed; ` +
    `${changed.filter(w => w.date > windowEnd).length} of those are beyond the 7-day window`);
console.log(`    statuses after: ${JSON.stringify(adapted.workouts.reduce((acc, w) => {
    acc[w.status] = (acc[w.status] || 0) + 1; return acc;
}, {}))}`);

// 2. An FTP change: is there a replan trigger for it today?
try {
    adaptPlan({plan, profile: {...profile, ftp: 265}, state: state(), trigger: 'ftp-change',
        date: missed.date, timestamp});
    console.log('\n[2] trigger "ftp-change": accepted');
} catch(error) {
    console.log(`\n[2] trigger "ftp-change": rejected -> ${error.message}`);
}
console.log('    (the only FTP-change handling in src/ is the start guard comparing profile.ftp to db.ftp,');
console.log('     plus configure() refusing to run while a plan is active: archive + re-setup + regenerate)');
