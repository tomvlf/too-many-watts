# Coach goal setup: design exploration

Status: concept 3 (one question at a time) implemented in the app's Coach setup
(`src/views/coaching-panel.js`); the other concepts remain proposed

## Context and problem

The Coach starts with a goal, then asks about athlete profile and availability before
reviewing a plan. The current goal step has many valid choices, and different athletes
may know their sport, event, time frame or motivation first. These alternatives explore
ways to guide that decision without changing the Coach's training rules.

Open the [visual gallery](index.html). The three original concepts are re-created in the
shared interactive comparison; their original standalone files remain as historical
artifacts. Ten additional concepts explore different starting points and decision aids.
Every example is synthetic, runs entirely in the page, and does not create, save, or
modify a Coach plan.

Explore the [detailed one-question-at-a-time prototype](one-question.html) for a fuller
journey from the goal through profile, availability and an editable review.

## Options and trade-offs

| Concept | Guidance | Trade-off |
| --- | --- | --- |
| 1. Goal gallery | Browse goal choices by sport. | Easy comparison; many choices at once. |
| 2. Timeline first | Select the time frame before the goal. | Good for a deadline; less natural for an open-ended goal. |
| 3. One question at a time | Step through sport, goal, time and priority. | Low cognitive load; more navigation. |
| 4. Journey stops | A route of editable decisions. | Progress and revisiting are visible; takes more space. |
| 5. Find your starting point | Narrow goals by motivation. | Helps an unsure athlete; categories may not fit everyone. |
| 6. Goal compass | Orient by intention around the selected goal. | Memorable spatial structure; slower than a direct list. |
| 7. Time lens | Keep the horizon prominent while choosing a goal. | Good for planning ahead; horizon can overshadow the goal. |
| 8. The goal brief | Edit all decisions beside a concise brief. | Efficient and reviewable; more fields visible. |
| 9. Work backwards | Select the destination, then the horizon. | Event-oriented; less distinctive for general fitness. |
| 10. Side-by-side | Compare two goal descriptions. | Useful for uncertainty; comparing many goals takes time. |
| 11. Finish the sentence | Build a natural-language intention. | Approachable; sentence structure can limit expression. |
| 12. Priority spectrum | Start with the importance of the goal. | Exposes priority early; it may be premature for new athletes. |
| 13. Goal shortlist | Filter to a small set while retaining the full library. | Reduces choice overload; requires category selection. |

## Recommendation

Test goal gallery and one-question-at-a-time first: both offer a clear route to the
existing goal model. Test the shortlist with athletes who are unsure what to choose.
None is accepted for production until user testing and product review.

## Shared comparison contract

- The existing TMW light workspace, navy structure and electric-blue selection are
  retained. The gallery presents the artifact first; the concepts are usable task UI.
- Every concept exposes the same cycling and running goal registry, four existing
  time-frame presets, optional exact event date, priority and optional goal name.
  These concepts propose falling back to the selected type for a blank name; the
  current Coach instead presents a required, prefilled name.
- The fixed example start is 1 December 2026. A date 1–366 days later overrides the
  preset; invalid dates show an error. The example is not a physiological forecast.
- Priority descriptions explain relative taper lengths only. The visual timelines
  show choices, not generated phases or promises about future training.
- The 13 comparison previews stop at the goal. The detailed prototype also models
  adult confirmation, metric body weight, optional FTP or running threshold pace,
  weekly availability and review. All starting values are illustrative; it does not
  read Settings, retain answers after leaving, save data or generate a plan. The
  prototype does not cover every Coach field, including race-based pace estimation,
  heart-rate zones, equipment, imperial units or sport-specific goal targets.

## Verification

From the repository root, run `node proposals/coach-goal-setup/check-browser.mjs`.
The script uses Chromium and checks all 13 concepts at 320, 390, 700, 701 and 1440 px,
tests sport/goal/time/date/priority interactions, checks the wizard path, and writes
desktop and mobile screenshot previews. It also exercises both sports, validation,
review editing, keyboard use and responsive layout in the detailed prototype. This is
a static proposal; it does not test real Coach persistence, providers, devices or
generated plans.
