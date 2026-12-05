#!/bin/sh
# Times the integration gate stage by stage. Re-runnable from the repository root:
#     sh proposals/agent-gate-overhead/measure.sh
# Runs the fresh (uncached) gate once and prints the total wall time plus the
# per-stage durations recorded in .cache/gate.json.

set -eu
cd "$(dirname "$0")/../.."

start=$(date +%s)
npm run check:prepush:fresh
end=$(date +%s)

echo
echo "Total fresh gate: $((end - start))s"
node -e "
const cache = require('./.cache/gate.json');
for (const [id, stage] of Object.entries(cache.stages)) {
    console.log(id + ': ' + (stage.durationMs / 1000).toFixed(1) + 's');
}
"
