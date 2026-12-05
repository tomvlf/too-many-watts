#!/usr/bin/env bash
# Re-runs the reference check for the cleanup candidates in this proposal.
# A candidate is "referenced" if its basename appears anywhere in the tracked
# tree outside the proposals/ folder and the candidate file itself.
set -u
cd "$(git rev-parse --show-toplevel)"

candidates=(
  src/favicon-16.png
  src/favicon-32.png
  src/favicon-64.png
  src/favicon-180.png
  src/images/logo/too-many-watts-sidebar.png
  src/images/connections/powered-by-strava-logo.svg
  doc/images/home-page.jpg
  doc/images/settings-page.jpg
  doc/images/workouts-page.jpg
  doc/images/screenshots/plan.webp
  doc/images/github-project-header.png
  app-architectuur.html
  .readme-preview.html
  src/images/backgrounds/bg-profile.svg
  src/images/backgrounds/bg-ridge.svg
  src/images/backgrounds/bg-streaks.svg
  src/images/backgrounds/bg-topo.svg
)

for f in "${candidates[@]}"; do
  [ -f "$f" ] || { printf 'MISSING   %s\n' "$f"; continue; }
  name=$(basename "$f")
  # Word-ish boundary: reject matches that are a longer hyphenated name
  # (e.g. "too-many-watts-favicon-16.png" contains "favicon-16.png").
  esc=$(printf '%s' "$name" | sed 's/[.[\*^$]/\\&/g')
  pattern="(^|[^-])${esc}"
  hits=$(git grep -l -E "$pattern" -- ':!proposals' ":!$f" 2>/dev/null)
  if [ -n "$hits" ]; then
    printf 'REFERENCED %s -> %s\n' "$f" "$(echo "$hits" | tr '\n' ' ')"
  else
    printf 'CLEAN      %s\n' "$f"
  fi
done
