#!/usr/bin/env node

import { runGateCli } from './gate.js';

try {
    runGateCli();
} catch (error) {
    console.error(error.message);
    process.exitCode = 1;
}
