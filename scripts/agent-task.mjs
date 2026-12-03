#!/usr/bin/env node

import { runAgentTaskCli } from './agent-task.js';

try {
    runAgentTaskCli();
} catch (error) {
    console.error(error.message);
    process.exitCode = 1;
}
