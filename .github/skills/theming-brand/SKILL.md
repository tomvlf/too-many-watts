---
name: theming-brand
description: Work on Too Many Watts styles, themes, brand colors, or mobile layout — CSS in src/css/ and the color-scheme handling in src/platform/ui.js. Use when a task mentions CSS, theme, color, cyberpunk, brand, mobile, breakpoint, or responsive layout. brand-guidelines.md overrides generic color guidance (the cyberpunk magenta/cyan/yellow is intentional).
---

# Theming and Brand

`brand-guidelines.md` is the source of truth for visual identity and wins over generic HTML/CSS color rules.

1. Edit the smallest stylesheet in `src/css/` (base, platform, cyberpunk) and keep the menu chrome following the chosen color scheme.
2. Respect the 700px mobile breakpoint and `body.mobile-app` conventions.
3. Keep contrast/accessibility rules from the standards and product instructions.
4. Add or update `test/platform/branding.test.js` or `test/platform/mobile.test.js`.
5. Run the focused platform tests; verify visually with the browser when layout changes.
