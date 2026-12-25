'use strict';
// Unit tests for app.js scheduling helpers (loaded in Node via the export hook)
// plus structural checks on the manifest. app.js is browser code, so a minimal
// chrome stub must exist before require(); none of the UI loops start in Node.
const fs = require('node:fs');
const path = require('node:path');
const { scenario, assert } = require('./tinytest');

global.chrome = {
  storage: {
    local: { async set() {}, async get() { return {}; } },
    onChanged: { addListener() {} }
  }
};
if (!global.crypto) global.crypto = require('node:crypto').webcrypto;

const app = require('../app.js');

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const iso = ms => new Date(ms).toISOString();
const startOfToday = () => { const day = new Date(); day.setHours(0, 0, 0, 0); return day.getTime(); };
const closeTo = (actual, expected, tolerance = 3000, message) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${message || 'value'}: ${actual} not within ${tolerance}ms of ${expected}`);

scenario('delayedAnchors: delayed tasks slide down the timeline and stack behind "now" until started', () => {
  const nowMs = Date.now();
  assert.equal(app.delayedAnchors([]).size, 0);

  const started = { id: 'a', status: 'scheduled', delayed: true, start: iso(nowMs - 30 * MIN), end: iso(nowMs - 10 * MIN), breaks: [] };
  const active = { id: 'b', status: 'active', delayed: false, start: iso(nowMs - 30 * MIN), end: iso(nowMs - 10 * MIN), breaks: [] };
  const anchors = app.delayedAnchors([started, active]);
  assert.equal(anchors.size, 1, 'only delayed tasks get a sliding slot');
  const slot = anchors.get('a');
  closeTo(slot.start, nowMs, 3000, 'delayed task pinned to current time');
  assert.equal(slot.end - slot.start, 20 * MIN, 'original duration preserved');

  const d1 = { id: 'd1', status: 'scheduled', delayed: true, start: iso(nowMs - 60 * MIN), end: iso(nowMs - 40 * MIN), breaks: [] };
  const d2 = { id: 'd2', status: 'scheduled', delayed: true, start: iso(nowMs - 50 * MIN), end: iso(nowMs - 20 * MIN), breaks: [] };
  const stacked = app.delayedAnchors([d2, d1]);
  assert.ok(stacked.get('d1').start <= stacked.get('d2').start, 'ordered by original start');
  assert.equal(stacked.get('d2').start, stacked.get('d1').end, 'second delayed task stacks right behind the first');
  assert.equal(stacked.get('d2').end - stacked.get('d2').start, 30 * MIN);

  const future = { id: 'f', status: 'scheduled', delayed: true, start: iso(nowMs + 5 * MIN), end: iso(nowMs + 25 * MIN), breaks: [] };
  assert.equal(app.delayedAnchors([future]).get('f').start, nowMs + 5 * MIN, 'a still-future slot is respected');
});

scenario('taskElapsedWindow and taskBreaks: delayed tasks track no time; breaks are subtracted', () => {
  const nowMs = Date.now();
  const delayed = { id: 'd', status: 'scheduled', delayed: true, start: iso(nowMs - 60 * MIN), end: iso(nowMs - 10 * MIN) };
  assert.equal(app.taskElapsedWindow(delayed), null, 'a delayed (never started) task contributes no elapsed time');
  const futureTask = { id: 'f', status: 'scheduled', start: iso(nowMs + 30 * MIN), end: iso(nowMs + 60 * MIN) };
  assert.equal(app.taskElapsedWindow(futureTask), null);
  const done = { id: 'c', status: 'completed', start: iso(nowMs - 60 * MIN), end: iso(nowMs - 30 * MIN), actualEnd: iso(nowMs - 35 * MIN) };
  const window = app.taskElapsedWindow(done);
  assert.equal(window.start, nowMs - 60 * MIN);
  assert.equal(window.end, nowMs - 35 * MIN, 'completed tasks count up to the actual end');

  const paused = {
    id: 'p',
    status: 'paused',
    pausedAt: iso(nowMs - 5 * MIN),
    breaks: [{ start: iso(nowMs - 60 * MIN), end: iso(nowMs - 45 * MIN) }]
  };
  const breaks = app.taskBreaks(paused, nowMs);
  assert.equal(breaks.length, 2, 'scheduled break plus the ongoing pause');
  assert.equal(breaks[1].start, nowMs - 5 * MIN);
  assert.equal(breaks[1].end, nowMs);
});

scenario('syncExtendedTasks: extended task pushes later tasks, leaves delayed ones alone, caps at day end', () => {
  const nowMs = Date.now();
  const extended = { id: 'e', status: 'extended', start: iso(startOfToday() + HOUR), end: iso(nowMs - 10 * MIN), breaks: [] };
  const later = { id: 'l', status: 'scheduled', start: iso(nowMs + 30 * MIN), end: iso(nowMs + 40 * MIN), breaks: [] };
  const backlog = { id: 'b', status: 'scheduled', delayed: true, start: iso(nowMs + 30 * MIN), end: iso(nowMs + 35 * MIN), breaks: [] };
  const stale = { id: 's', status: 'extended', start: iso(startOfToday() - 12 * HOUR), end: iso(startOfToday() - HOUR), breaks: [] };
  const laterStart = later.start;
  const backlogStart = backlog.start;
  const state = { tasks: [extended, later, backlog, stale] };

  const changed = app.syncExtendedTasks(state);
  assert.equal(changed, true);
  closeTo(new Date(later.start).getTime(), nowMs + 40 * MIN, 3000, 'later task pushed by the extension');
  assert.equal(later.originalStart, laterStart, 'original schedule preserved');
  assert.equal(state.tasks.find(t => t.id === 'b').start, backlogStart, 'delayed backlog keeps its own sliding slot, untouched by push-back');
  const staleTask = state.tasks.find(t => t.id === 's');
  assert.equal(staleTask.status, 'completed', 'an extension cannot grow past the end of its day');
  assert.ok(staleTask.completedAt);
});

scenario('taskDisplayEnd: active shows scheduled end, paused shows now, extended capped at its day end', () => {
  const nowMs = Date.now();
  const active = { status: 'active', start: iso(nowMs - HOUR), end: iso(nowMs + HOUR) };
  assert.equal(app.taskDisplayEnd(active), nowMs + HOUR);
  const paused = { status: 'paused', start: iso(nowMs - HOUR), end: iso(nowMs + HOUR) };
  closeTo(app.taskDisplayEnd(paused), nowMs, 3000, 'paused display end is current time');
  const extended = { status: 'extended', start: iso(nowMs - HOUR), end: iso(nowMs - 10 * MIN) };
  const dayEnd = new Date(nowMs - HOUR); dayEnd.setHours(23, 59, 59, 999);
  closeTo(app.taskDisplayEnd(extended), Math.min(nowMs, dayEnd.getTime()), 3000, 'extended capped at day end');
});

scenario('parseTimeOnDate and formatters behave as the task editor expects', () => {
  const day = new Date(); day.setHours(0, 0, 0, 0);
  const pm = app.parseTimeOnDate(day, '1:30', 'PM');
  assert.equal(pm.getHours(), 13);
  assert.equal(pm.getMinutes(), 30);
  assert.equal(app.parseTimeOnDate(day, '12:00', 'AM').getHours(), 0);
  assert.equal(app.parseTimeOnDate(day, '13:00', 'PM'), null, 'out-of-range hour rejected');
  assert.equal(app.parseTimeOnDate(day, '1:5', 'PM'), null, 'minutes must be two digits');
  assert.equal(app.formatDuration(3723000), '01:02:03');
  assert.equal(app.formatDuration(0), '00:00:00');
  assert.equal(app.formatElapsedDuration(90 * MIN), '1h 30m');
  assert.equal(app.formatElapsedDuration(45 * MIN), '45m');
  assert.equal(app.formatElapsedDuration(2 * HOUR), '2h');
});

scenario('manifest: MV3, notification-capable, and touches no websites', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'manifest.json'), 'utf8'));
  assert.equal(manifest.manifest_version, 3);
  for (const permission of ['storage', 'alarms', 'notifications']) {
    assert.ok(manifest.permissions.includes(permission), `permission ${permission} required`);
  }
  assert.equal(manifest.host_permissions, undefined, 'no website access');
  assert.equal(manifest.content_scripts, undefined, 'no injection into pages');
  assert.equal(manifest.background.service_worker, 'background.js');
  assert.equal(manifest.action.default_popup, 'popup.html', 'popup is the manually opened surface');
});
