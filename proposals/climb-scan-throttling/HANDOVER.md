# Handover: climb-scan-throttling (feat/climb-scan-throttling)

Status: implementation in progress, not compiling-verified yet. This document hands the
task to the next agent. Read it together with the final section of `AGENTS.md`
("Proposals and Investigations") and `proposals/README.md`.

## User request

From the user, verbatim intent:

1. Throttle the climb detection: "every 10 routes analysed, do what is needed write down
   the info, start on the next 10, don't use full power and slow down the machine."
2. Confirmed scope in a follow-up: implement all four improvements discussed:
   - (1) chunk size 10 (was 20),
   - (2) real idle-time yields (not `setTimeout(0)`),
   - (3) per-chunk checkpointed persistence with resumable progress,
   - (4) climb analysis in a Web Worker.
3. No commit/push was requested. Do not commit unless the user asks (repo rule), and if
   asked, run `npm run check:affected` first and use `<type>: <summary>` with no
   co-author trailers (repo rule overrides the Vibe default commit format).

## Claim and worktree

- Claim: `climb-scan-throttling`, created via `npm run agent:task -- create ...`
- Worktree: `../too-many-watts-worktrees/climb-scan-throttling`
  (absolute: `/var/home/tom/Visual Studio/too-many-watts/too-many-watts-worktrees/climb-scan-throttling`)
- Branch: `feat/climb-scan-throttling`, based on `origin/master`.
- Claim file: `.github/agent-work/claims/climb-scan-throttling.json` in the worktree.
- `npm ci --ignore-scripts --no-audit --no-fund` already ran in the worktree
  (502 packages, done — see /tmp/npm-ci-climb.log, no action needed).
- Owned paths (claim): `src/analysis/climb-scan.js`, `src/analysis/climb-worker.js`,
  `src/storage/segment-discovery.js`, `src/storage/segments.js`,
  `src/storage/climb-scan-worker.js`, `src/scheduler.js`,
  `test/storage/segment-discovery.test.js`, `test/analysis/climb-scan.test.js`,
  `proposals/climb-scan-throttling/`.

### Files you must NOT touch (owned by other active claims)

- `src/analysis/segment-discovery.js` + `test/analysis/segment-discovery.test.js` —
  active claim `segment-discovery-pair-budget`. That is why the segment engine's own
  `yieldControl` (still `setTimeout(0)`) was intentionally NOT switched to
  `yieldToBrowser`. Leave it for that claim's owner or after it completes.
- `doc/module-map.md` — active claim `strava-archive-locale`. The four new src modules
  are therefore NOT yet in the module map. Run
  `node scripts/module-map.mjs --update-doc` after that claim completes.
- `doc/repository-ai-audit.md` — active claims `heatmap-route-lines`,
  `readme-competitor-positioning`. The In-Flight Work Registry row for this task could
  not be added. Add it when the file is free (branch, routing-table area
  "Analysis of recorded rides", summary of this work).

## How the scan works (context for review)

- `runDiscovery` in `src/storage/segment-discovery.js` loads all activity-data records,
  existing segments and saved activities, filters to eligible outdoor cycling/running
  GPS routes, then runs `Promise.all([discoverSegmentsAsync(...), directClimbCandidates(...)])`.
- `directClimbCandidates` is the climb scan. It previously sampled + `detectClimbs`
  inline per activity, yielded every 20 activities with `setTimeout(0)`, and persisted
  nothing until the whole run finished.
- Persistence: every candidate is written via `putSegment` idempotently
  (`id: auto-${fingerprint}` or the reconciled previous segment's id).
- Triggers (in `src/platform/ui.js`): manual discover button (AbortController), after an
  Intervals.icu sync, after each ride save, at startup when the stored discovery version
  is stale. Single-flight guard `discoveryInFlight` + Web Locks `withSegmentLock`.

## What is already written (all in the worktree)

1. `src/scheduler.js` (new) — `yieldToBrowser()`: `scheduler.yield()` →
   `requestIdleCallback` with 50 ms timeout → `setTimeout(0)` fallback. jsdom tests take
   the fallback path, so existing tests are unaffected.
2. `src/analysis/climb-scan.js` (new) — pure `scanClimbsBatch(activities)`.
   Wraps `sampleRouteForDiscovery` + `detectClimbs`, returns plain structured-cloneable
   candidates each carrying `activityId`, `day`, `altitudeSource` (no Map — workers
   cannot clone Maps; the storage layer builds the evidence Map).
3. `src/analysis/climb-worker.js` (new) — worker entry. Exports
   `handleScanRequest(request)` for Jest (jsdom has `window`, so the `self.onmessage`
   registration is guarded off); registers only in a real worker context.
4. `src/storage/climb-scan-worker.js` (new) — worker client `scanClimbs(activities,
   {signal})`. Singleton module worker, request/response by id. On abort: terminates the
   worker and rejects AbortError. On any other worker failure: falls back to the inline
   `scanClimbsBatch`. IMPORTANT: this module cannot be loaded under Jest (Babel CJS +
   `import.meta`), same reason as `src/timer-worker.js`. It is only loaded through a
   dynamic `import()` in `resolveClimbScanner()` guarded by `typeof Worker === 'function'`.
   In jsdom there is no Worker, so all Jest coverage exercises the inline path — same
   pure functions the worker runs. Do NOT statically import this module anywhere.
5. `src/storage/segments.js` — `encodeSegment`/`decodeSegment` gained additive
   `activityIds`/`activityDays` (validated, deduped, capped at new
   `MAX_SEGMENT_ACTIVITIES = 500`). `decodeSegment` returns `null` for absent fields so
   legacy records are distinguishable. Backup copies raw segment records, so this flows
   through backup/restore without further changes (verified by reading
   `src/storage/backup.js`; `validBackupSegment` checks ids/latlngs only).
6. `src/storage/segment-discovery.js` — main rewrite:
   - `directClimbCandidates` now chunks `pending` in `CLIMB_SCAN_CHUNK = 10` slices:
     check abort → scan batch (worker or inline) → extend checkpoint in localStorage →
     `onChunk(chunk-merged candidates)` persistence → `onProgress({phase: 'climb-scan',
     ...})` → `await yieldToBrowser()`.
   - Checkpoint: `state.climbScan = {version: SEGMENT_DISCOVERY_VERSION, activityIds: []}`
     in the existing `DISCOVERY_STATE_KEY` localStorage blob.
     `climbScanCheckpoint(state)` ignores it unless the version matches.
     `saveClimbScanCheckpoint` re-reads state (fresh) and writes after every chunk.
     A completed run does `delete state.climbScan` in the final state write.
   - `persistCandidate(candidate, shared, counts, options)` extracted from the old final
     loop; used by BOTH the per-chunk path (throwaway counts, fresh `readState()`) and
     the final pass (the run's reported counts). Shared context:
     `{existing, previousByFingerprint, persisted, superseded}` — `persisted` is a
     Map id → decoded segment of everything written this run, used for id reuse and
     sameClimb reconciliation so chunk writes never leave orphan duplicates.
   - `previousFor(candidate, shared, {includePersisted})` — fingerprint first; climbs
     additionally by `sameClimb` over `persisted` then `existing`. The final pass counts
     `created`/`updated` using `includePersisted: false` (run-start view), so
     chunk-persisted segments still count as created.
   - `reconciledClimbEvidence(candidate, previous, resumed)` — the tricky part:
     - previous carries `activityIds` → union ids/days (correct in every case);
       returns null when the union adds nothing (candidate already covers previous
       evidence) so ordinary runs keep exactly their merged numbers.
     - previous is legacy (no ids) and the scan RESUMED a checkpoint → sum counts
       (best honest estimate for a partial candidate).
     - previous is legacy and this is a full scan → null (candidate already covers
       every previous ride; today's behavior preserved — this is what keeps
       'v3 discovery reconciles a v2 climb by geometry' passing with honest counts).
   - `climbConfidenceFor(count, days)` mirrors `mergeSimilarClimbs`'s formula and is
     only applied when reconciliation actually changed the evidence.
   - `runDiscovery` now builds `previousByFingerprint` and `shared` BEFORE the scans,
     computes `resumed` from the checkpoint, passes `onChunk: chunkPersist` to
     `directClimbCandidates`, and the final loop calls `persistCandidate` per candidate.
   - `resumed` = checkpoint had entries at run start. It gates the legacy-sum branch
     of `reconciledClimbEvidence` only.
   - `candidateActivityIds`/`candidateActivityDays` union `candidate.activityIds`
     with `candidate.evidence` keys/values (terrain candidates already carry
     activityIds; direct candidates get them from `toDirectCandidate`).
   - Intentional behavior change (user-requested): an ABORTED run now leaves
     already-persisted chunks in the segments store, with the checkpoint allowing the
     next run to skip those activities. Previously abort discarded everything. The
     pre-cancelled test (abort before the scan starts) still writes nothing.

## KNOWN BUG — must fix before anything else

In the final loop of `runDiscovery` (src/storage/segment-discovery.js, around line 470):

    await persistCandidate(candidate, shared,
        {supersededLegacy: 0, climbConfidenceCounts}, {state, resumed, suggestions,
            suggestionsByClassification});

This creates a THROWAWAY counts object per candidate, so `supersededLegacy`
accumulated by `persistCandidate` is discarded every iteration (the sprint-supersede
counter would report 0). There is also a leftover `supersededLegacy += 0;` line from
the same edit. Fix:

- Before the loop: `const finalCounts = {supersededLegacy: 0, climbConfidenceCounts};`
- In the loop: `await persistCandidate(candidate, shared, finalCounts, {state, resumed, suggestions, suggestionsByClassification});`
- Delete the `supersededLegacy += 0;` line.
- In the result object: use `supersededLegacy: finalCounts.supersededLegacy` (remove the
  now-unused `let supersededLegacy = 0;`).

## Remaining work (in order)

1. Fix the counts bug above, then re-read the whole
   `src/storage/segment-discovery.js` diff (`git diff master -- src/storage/segment-discovery.js`)
   and sanity-check the rewrite end to end. Nothing has been executed yet — no syntax
   check, no test run.
2. `node scripts/module-map.mjs` output check: new modules exist in src/ but doc update
   is blocked (see claim conflicts). Verify the routing-table test still passes (it
   only enforces top-level src DIRECTORIES, so adding files is safe).
3. Write `test/analysis/climb-scan.test.js` (jsdom is fine):
   - `scanClimbsBatch` detects a climb from an 80-point fixture
     (altitude `100 + i*1.5`, latlngs `[52, 4 + i*0.0004]`, as in the existing
     segment-discovery tests) and returns `activityId`/`day`/`altitudeSource`.
   - No altitude stream → no candidates (climbs require real altitude).
   - `handleScanRequest({id, activities})` echoes the id and returns the candidates.
   - Determinism: same input twice → same output.
4. Extend `test/storage/segment-discovery.test.js`:
   - Resume test (the acceptance centerpiece): store 11 activities over the same climb
     route. Run with a controller aborted from inside `onProgress` when
     `phase === 'climb-scan' && processed >= 10` (persist happens BEFORE onProgress, so
     chunk 1 is durable). Expect AbortError; expect one stored climb with
     evidenceCount 10, climbConfidence 'automatic', and
     `segmentDiscoveryState().climbScan.activityIds` length 10. Then run again without
     a signal: the 10 checkpointed activities are skipped, only the 11th is scanned, and
     the union reconciliation must yield ONE climb with evidenceCount 11, 'automatic',
     climbScan cleared (absent from state), and result counts `updated: 1, created: 0`
     for the climb.
   - Checkpoint with mismatched version is ignored (full rescan).
   - All 15 existing tests in that file must still pass; they constrain created/updated
     counts and confidence transitions (e.g. 'similar climb evidence upgrades provisional
     to suggested then automatic' — with chunk writes the single chunk merge must
     reconcile idempotently with the final pass).
5. Validation loop in the worktree:
   - `npm run check:affected -- --dry-run` (inspect), then `npm run check:affected`.
   - Nearest first: `npm test -- --runInBand test/analysis/climb-scan.test.js` and
     `npm test -- --runInBand test/storage/segment-discovery.test.js`.
   - `npm run build` — REQUIRED: Parcel must bundle the worker entry
     (`new Worker(new URL('../analysis/climb-worker.js', import.meta.url), {type: 'module'})`)
     and the dynamic import of the client without touching CSP
     (`worker-src 'self'` already allows it; see test/platform/security-headers.test.js).
     There is no existing worker-through-Parcel precedent other than `src/timer-worker.js`
     (which works), so a build smoke check is the minimum; ideally also load the app in
     a real browser (Playwright E2E or `npm start`) and run a manual discovery to confirm
     the worker path, since Jest only exercises the inline path.
6. `proposals/climb-scan-throttling/README.md` — write the proper proposal record per
   `proposals/README.md` (context, problem, options with trade-offs, recommendation,
   status). This HANDOVER.md can stay alongside it or be folded in.
7. Registry row in `doc/repository-ai-audit.md` once the file is free (see conflicts).
8. Do NOT run `npm run agent:task -- complete` unless the user asks to finalize; the
   user has not requested commits, pushes, or claim completion.

## Design decisions and why (review checklist)

- Chunk persistence goes through the SAME `persistCandidate` as the final pass, so
  dismissal tombstones, id reuse, names, enabled state and legacy supersede logic can
  never diverge between the two paths.
- Chunk-local `mergeSimilarClimbs` before persisting bounds writes; the final pass still
  merges the complete set and rewrites the definitive state, idempotently.
- `persisted` (this run's writes) is checked BEFORE `existing` in `previousFor` so the
  freshest evidence wins, and the final pass reuses chunk-written ids (no orphans).
- Evidence union, not overwrite: without it, a resumed run's partial candidates would
  clobber the evidence counts of chunk-persisted climbs (e.g. keep a climb 'provisional'
  that should be 'automatic'). Without the "null when union adds nothing" rule, a normal
  same-run final pass would double-count.
- `activitiesScanned` in the result stays `eligible.length` even when the scan resumed:
  the discovery pass as a whole accounts for every eligible route (scanned here or
  persisted by the interrupted run). Consider whether you want a separate
  `skippedResumed` count; I chose not to add one.
- `scanClimbsBatch` runs the batch in one worker message (10 activities) to amortize
  postMessage cost; abort terminates the worker so a cancelled scan stops burning CPU.
- The worker client keeps one module-level worker alive across runs (idle workers cost
  nothing) and recreates it after abort/failure.
- `climb-scan.js` must stay free of DOM/storage imports: it is bundled into the worker.
  It imports only `analysis/climbs.js` and `analysis/segment-discovery.js` (pure).

## Open questions / risks to verify

- The claim's `developmentChecks` jest command includes
  `test/server/backup.test.js` and `test/storage/segments.test.js` — the additive
  segment fields could affect `test/storage/segments.test.js` expectations (round-trip
  assertions on decode). Check and update if strict-equality assertions break.
- `updateSegment` merges decoded fields with changes — `activityIds` now round-trips
  through it; no behavior change expected, but the segments tests will tell.
- E2E (`test/e2e`) was not run; the worker path is only proven by build + manual
  browser check (jsdom has no Worker). Say so explicitly in the handoff to the user.
- `routesWithoutAltitude` and friends in the result are computed from `eligible` and are
  unaffected by the resume skip (they describe the store, not the scan).
