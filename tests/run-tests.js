'use strict';
// Offline test runner: node tests/run-tests.js  (no dependencies, no browser)
const path = require('node:path');

console.log('Offline Workspace - automated test suite');
console.log('========================================');
console.log('\nbackground.js - browser notification behavior');
require('./test-background');
console.log('\napp.js scheduling logic + manifest');
require('./test-app');

const { runAll } = require('./tinytest');

runAll().then(({ passed, failures }) => {
  console.log('\n----------------------------------------');
  console.log(`${passed} passed, ${failures.length} failed`);
  if (failures.length) {
    for (const failure of failures) {
      console.error(`\nFAILED: ${failure.name}`);
      console.error(failure.error && failure.error.stack ? failure.error.stack : failure.error);
    }
    process.exit(1);
  }
  console.log('All requirement scenarios verified.');
});
