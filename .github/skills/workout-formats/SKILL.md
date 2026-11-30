---
name: workout-formats
description: Work on Too Many Watts workouts — the library, ZWO/JSON parsing and serialization, the workout editor, or imported workout files in src/workouts/ and src/views/editor.js. Use when a task mentions workout, ZWO, interval steps, workout import, or the editor.
---

# Workout Formats

Use `doc/intervals-guide.md` for the file formats.

1. Keep `builtin-${index}` workout IDs stable; never reorder built-in recipes.
2. Parse untrusted ZWO/XML only through `parseXML` from `src/html.js` (Trusted Types); DOMParser is lint-banned outside it.
3. Trace editor changes through `src/views/editor.js` to `src/workouts/workouts.js` and `src/workouts/zwo.js`.
4. Add regression tests next to `test/workouts/` and keep `test/views/imported-workout-xss.test.js` green for malicious imports.
5. Run the focused workout tests, then lint and build if the bundle changed.
