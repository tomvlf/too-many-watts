#!/usr/bin/env node

import { runAffectedChecksCli } from './affected-checks.js';

try {
    runAffectedChecksCli();
} catch (error) {
    console.error(error.message);
    process.exitCode = 1;
}
