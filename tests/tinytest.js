'use strict';
// Zero-dependency test registry used by the offline test runner.
const assert = require('node:assert').strict;
const scenarios = [];

function scenario(name, run) {
  scenarios.push({ name, run });
}

async function runAll() {
  let passed = 0;
  const failures = [];
  for (const { name, run } of scenarios) {
    try {
      await run();
      passed += 1;
      console.log(`  PASS  ${name}`);
    } catch (error) {
      failures.push({ name, error });
      console.log(`  FAIL  ${name}`);
      console.log(`        ${(error && error.message) || error}`);
    }
  }
  return { passed, failures };
}

module.exports = { scenario, runAll, assert };
