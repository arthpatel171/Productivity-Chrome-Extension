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

const scheduling = require('../scheduling.js');
Object.assign(global, scheduling); // app.html loads scheduling.js first
const app = require('../app.js');

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const iso = ms => new Date(ms).toISOString();
const startOfToday = () => { const day = new Date(); day.setHours(0, 0, 0, 0); return day.getTime(); };
const closeTo = (actual, expected, tolerance = 3000, message) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${message || 'value'}: ${actual} not within ${tolerance}ms of ${expected}`);

scenario('delayedAnchors: delayed tasks slide down the timeline and stack behind "now" until started', () => {
  const nowMs = Math.floor(Date.now() / MIN) * MIN;
  assert.equal(app.delayedAnchors([]).size, 0);

  const started = { id: 'a', status: 'scheduled', delayed: true, start: iso(nowMs - 30 * MIN), end: iso(nowMs - 10 * MIN), breaks: [] };
  const active = { id: 'b', status: 'active', delayed: false, start: iso(nowMs - 30 * MIN), end: iso(nowMs - 10 * MIN), breaks: [] };
  const anchors = app.delayedAnchors([started, active]);
  assert.equal(anchors.size, 1, 'only delayed tasks get a sliding slot');
  const slot = anchors.get('a');
  closeTo(slot.start, nowMs, MIN, 'delayed task pinned to current time');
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
  const unstartedPastTask = { id: 'u', status: 'scheduled', start: iso(nowMs - 60 * MIN), end: iso(nowMs - 10 * MIN) };
  assert.equal(app.taskElapsedWindow(unstartedPastTask), null, 'a scheduled task that was never started adds no tracked time');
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

scenario('Task creation status: tasks entirely in the past are completed', () => {
  const current = new Date(2026, 11, 26, 22, 30);
  const pastStart = new Date(2026, 11, 26, 9);
  const pastEnd = new Date(2026, 11, 26, 10);
  const inProgressEnd = new Date(2026, 11, 26, 23);
  const futureStart = new Date(2026, 11, 26, 22, 45);
  const futureEnd = new Date(2026, 11, 26, 23);

  assert.equal(app.taskCreationStatus(pastStart, pastEnd, current, false), 'completed');
  assert.equal(app.taskCreationStatus(pastStart, inProgressEnd, current, false), 'active', 'a task already started but not yet ended becomes active');
  assert.equal(app.taskCreationStatus(futureStart, futureEnd, current, false), 'scheduled', 'a task starting in the future remains scheduled');
  assert.equal(app.taskCreationStatus(current, futureEnd, current, true), 'active', 'a task starting now remains active');
});

scenario('New task colors: choose from presets and reuse colors for matching titles', () => {
  const expectedColors = ['#B71C1C', '#E53935', '#FF9800', '#FDD835', '#A7F3D0', '#4CAF50', '#00BCD4', '#2196F3', '#1565C0', '#A855F7'];
  const selectedColors = expectedColors.map((_, index) => app.randomUnusedColor([], () => (index + 0.1) / expectedColors.length));
  assert.deepEqual(selectedColors, expectedColors, 'each preset can be chosen by the random selector');

  const usedTasks = expectedColors.slice(1).map(color => ({ color: color.toLowerCase() }));
  for (const value of [0, 0.5, 0.999]) assert.equal(app.randomUnusedColor(usedTasks, () => value), '#B71C1C', 'only the unused preset is offered');
  const allUsed = expectedColors.map(color => ({ color }));
  for (let count = 0; count < 50; count += 1) {
    const custom = app.randomUnusedColor(allUsed, () => 0.4);
    assert.match(custom, /^#[0-9A-F]{6}$/);
    assert.ok(!allUsed.some(task => task.color === custom), 'custom colors are not repeated');
    allUsed.push({ color: custom });
  }

  const previousTasks = [
    { title: 'Homework', color: '#2196F3' },
    { title: 'Other task', color: '#E53935' }
  ];
  assert.equal(app.newTaskColorForTitle(previousTasks, 'homework', '#A855F7'), '#2196F3');
  assert.equal(app.newTaskColorForTitle(previousTasks, '  homework  ', '#A855F7'), '#2196F3', 'title matching ignores surrounding whitespace and case');
  assert.equal(app.newTaskColorForTitle(previousTasks, 'New task', '#A855F7'), '#A855F7');
  assert.equal(app.newTaskColorForTitle(previousTasks, 'homework', '#A855F7', true), null, 'manual selection takes precedence over title matching');
  assert.equal(app.newTaskColorForTitle([
    { id: 'previous', title: 'Homework', color: '#2196F3' },
    { id: 'editing', title: 'Homework', color: '#E53935' }
  ], 'Homework', null, false, 'editing'), '#2196F3', 'editing ignores its own current task and uses another matching task');
});

scenario('Task editor end time: AM/PM selects the shortest valid same-day duration', () => {
  const date = new Date(2026, 11, 28);

  assert.equal(app.shortestEndPeriod(date, '11:38', 'AM', '12:00'), 'PM');
  assert.equal(app.shortestEndPeriod(date, '9:00', 'AM', '10:00'), 'AM');
  assert.equal(app.shortestEndPeriod(date, '9:00', 'PM', '10:00'), 'PM');
  assert.equal(app.shortestEndPeriod(date, '', 'AM', '10:00'), null, 'incomplete start times do not change the period');
});

scenario('Task time entry: format compact digit input when the field loses focus', () => {
  assert.equal(app.normalizeClockInput('546'), '5:46');
  assert.equal(app.normalizeClockInput('1207'), '12:07');
  assert.equal(app.normalizeClockInput('135'), '1:35');
  assert.equal(app.normalizeClockInput('3'), '3:00');
  assert.equal(app.normalizeClockInput('5:46'), '5:46');
  assert.equal(app.normalizeClockInput('1360'), null, 'invalid minutes are rejected');
  assert.equal(app.normalizeClockInput('13'), null, 'hours must stay within the 12-hour clock');
});

scenario('Task editor end time: extended tasks display current time', () => {
  const scheduledEnd = new Date(2026, 11, 26, 10).getTime();
  const current = new Date(2026, 11, 26, 11, 15).getTime();

  assert.equal(app.taskEditorEnd({ status: 'extended', end: iso(scheduledEnd) }, current), current);
  assert.equal(app.taskEditorEnd({ status: 'active', end: iso(scheduledEnd) }, current), scheduledEnd);
});

scenario('Extended task end edits: earlier finishes, current minute changes nothing, later makes it active', () => {
  const current = new Date(2026, 11, 26, 11, 15, 40).getTime();
  const at = (hour, minute) => iso(new Date(2026, 11, 26, hour, minute).getTime());
  const save = (end, edited = true) => {
    const task = { status: 'extended', start: at(9, 0), end: at(10, 0), breaks: [], actualBreaks: [{ start: at(10, 30), end: at(11, 10) }] };
    app.applyStartedTaskEnd(task, end, edited, current);
    return task;
  };
  const finished = save(at(11, 0));
  assert.equal(finished.status, 'completed');
  assert.deepEqual([finished.end, finished.actualEnd, finished.completedAt], [at(11, 0), at(11, 0), at(11, 0)]);
  assert.equal(finished.actualBreaks[0].end, at(11, 0), 'breaks stop at the entered end');
  for (const same of [save(at(11, 15)), save(at(11, 0), false)]) assert.deepEqual([same.status, same.end], ['extended', at(10, 0)]);
  const later = save(at(11, 45));
  assert.deepEqual([later.status, later.end], ['active', at(11, 45)]);
});

scenario('Task edits: elapsed break intervals are recorded as actual breaks', () => {
  const current = new Date(2026, 11, 26, 22, 30).getTime();
  const pastBreak = { start: iso(new Date(2026, 11, 26, 9).getTime()), end: iso(new Date(2026, 11, 26, 9, 30).getTime()) };
  const newlyLoggedBreak = { start: iso(new Date(2026, 11, 26, 10).getTime()), end: iso(new Date(2026, 11, 26, 10, 15).getTime()) };
  const ongoingBreak = { start: iso(new Date(2026, 11, 26, 22, 15).getTime()), end: iso(new Date(2026, 11, 26, 22, 45).getTime()) };
  const futureBreak = { start: iso(new Date(2026, 11, 26, 22, 45).getTime()), end: iso(new Date(2026, 11, 26, 23).getTime()) };

  const result = app.splitElapsedBreaks(
    [pastBreak, newlyLoggedBreak, ongoingBreak, futureBreak],
    [pastBreak],
    current
  );

  assert.deepEqual(result.scheduledBreaks, [ongoingBreak, futureBreak], 'ongoing and future intervals remain scheduled');
  assert.deepEqual(result.actualBreaks, [pastBreak, newlyLoggedBreak], 'past intervals become actual and duplicate history is not repeated');
});

scenario('Task break list: displays logged, ongoing, and scheduled intervals once in time order', () => {
  const date = new Date(2026, 11, 26);
  const interval = (startHour, startMinute, endHour, endMinute) => ({
    start: iso(new Date(date.getFullYear(), date.getMonth(), date.getDate(), startHour, startMinute).getTime()),
    end: iso(new Date(date.getFullYear(), date.getMonth(), date.getDate(), endHour, endMinute).getTime())
  });
  const logged = interval(9, 0, 9, 30);
  const scheduledDuplicate = { ...logged };
  const ongoingStart = iso(new Date(2026, 11, 26, 12, 0).getTime());
  const current = new Date(2026, 11, 26, 12, 5).getTime();
  const scheduledFuture = interval(14, 0, 14, 15);
  const entries = app.taskBreakEntries({
    status: 'paused',
    pausedAt: ongoingStart,
    breaks: [scheduledDuplicate, scheduledFuture],
    actualBreaks: [logged]
  }, current);

  assert.deepEqual(entries.map(entry => entry.kind), ['logged', 'ongoing', 'scheduled']);
  assert.equal(entries.length, 3, 'a planned interval duplicated in actual history appears once');
});

scenario('Task break list: deleting logged breaks preserves the remaining break history', () => {
  const date = new Date(2026, 11, 26);
  const time = (hour, minute) => iso(new Date(date.getFullYear(), date.getMonth(), date.getDate(), hour, minute).getTime());
  const first = { start: time(9, 0), end: time(9, 30) };
  const second = { start: time(10, 0), end: time(10, 15) };
  const removed = new Set([`${new Date(first.start).getTime()}:${new Date(first.end).getTime()}`]);

  assert.deepEqual(app.removeLoggedBreaks([first, second], removed), [second]);
});

scenario('Task break defaults: AM/PM follows the task schedule', () => {
  const date = new Date(2026, 11, 26);
  const time = (hour, minute = 0) => new Date(date.getFullYear(), date.getMonth(), date.getDate(), hour, minute);

  assert.deepEqual(app.breakAmPmDefaults(time(9), time(10)), { start: 'AM', end: 'AM' });
  assert.deepEqual(app.breakAmPmDefaults(time(11), time(13)), { start: 'AM', end: 'PM' });
  assert.deepEqual(app.breakAmPmDefaults(time(17), time(18)), { start: 'PM', end: 'PM' });
});

scenario('Time override: selected clock time replaces local time while enabled', () => {
  const actual = new Date(2026, 11, 27, 13, 11, 42, 500).getTime();
  const expected = new Date(actual);
  expected.setHours(8, 30, 0, 0);
  const settings = { timeOverride: { enabled: true, startMinutes: 8 * 60, endMinutes: 22 * 60, selectedMinutes: 8 * 60 + 30 } };

  assert.equal(scheduling.effectiveNow(settings, actual), expected.getTime());
  assert.equal(scheduling.effectiveNow({ timeOverride: { ...settings.timeOverride, enabled: false } }, actual), actual);
  assert.equal(scheduling.effectiveNow({ timeOverride: { ...settings.timeOverride, selectedMinutes: 1440 } }, actual), actual, 'invalid slider values fall back to local time');
});

scenario('taskActivityForDay: counts only elapsed work and breaks inside today', () => {
  const nowMs = Date.now();
  const dayStart = startOfToday();
  const dayEnd = dayStart + 24 * HOUR;
  const paused = {
    status: 'paused',
    start: iso(dayStart - 30 * MIN),
    end: iso(nowMs + HOUR),
    pausedAt: iso(nowMs - 5 * MIN),
    breaks: [{ start: iso(dayStart - 10 * MIN), end: iso(dayStart + 10 * MIN) }]
  };
  const activity = app.taskActivityForDay(paused, dayStart, dayEnd);
  closeTo(activity.breakDuration, 15 * MIN, 3000, 'clips the prior-day break to today and includes the ongoing pause');
  closeTo(activity.workedDuration, nowMs - dayStart - 15 * MIN, 3000, 'work time is elapsed time less actual breaks');

  const yesterdayOnly = { status: 'completed', start: iso(dayStart - 2 * HOUR), end: iso(dayStart - HOUR), actualEnd: iso(dayStart - HOUR) };
  assert.equal(app.taskActivityForDay(yesterdayOnly, dayStart, dayEnd), null, 'yesterday-only activity is excluded from today');
});

scenario('Activity Breakdown: task work and break percentages match the specified example', () => {
  const today = new Date();
  const at = (hour, minute = 0) => new Date(today.getFullYear(), today.getMonth(), today.getDate(), hour, minute).getTime();
  const isoAtTime = (hour, minute = 0) => iso(at(hour, minute));
  const dayStart = at(8);
  const dayEnd = at(8) + 24 * HOUR;
  const currentAt3PM = at(15);
  const currentAt630PM = at(18, 30);
  const currentAt9PM = at(21);
  const homeworkBreaks = [
    { start: isoAtTime(9, 30), end: isoAtTime(10) },
    { start: isoAtTime(10, 30), end: isoAtTime(11) }
  ];
  const homework = {
    status: 'completed',
    start: isoAtTime(9),
    end: isoAtTime(12),
    actualEnd: isoAtTime(12),
    breaks: homeworkBreaks,
    actualBreaks: homeworkBreaks
  };
  const paintingBreak = { start: isoAtTime(19), end: isoAtTime(19, 15) };
  const painting = {
    status: 'completed',
    start: isoAtTime(18),
    end: isoAtTime(19, 15),
    actualEnd: isoAtTime(19, 15),
    breaks: [paintingBreak],
    actualBreaks: [paintingBreak]
  };
  const homeworkActivity = app.taskActivityForDay(homework, dayStart, dayEnd, currentAt9PM);
  const paintingActivity = app.taskActivityForDay(painting, dayStart, dayEnd, currentAt9PM);
  const total = homeworkActivity.workedDuration + paintingActivity.workedDuration +
    homeworkActivity.breakDuration + paintingActivity.breakDuration;

  assert.equal(homeworkActivity.workedDuration, 2 * HOUR);
  assert.equal(paintingActivity.workedDuration, HOUR);
  assert.equal(homeworkActivity.breakDuration + paintingActivity.breakDuration, 75 * MIN);
  assert.equal(total, 255 * MIN, 'total tracked time is 4 hours 15 minutes');
  assert.equal((homeworkActivity.workedDuration / total * 100).toFixed(1), '47.1');
  assert.equal((paintingActivity.workedDuration / total * 100).toFixed(1), '23.5');
  assert.equal(((homeworkActivity.breakDuration + paintingActivity.breakDuration) / total * 100).toFixed(1), '29.4');

  const inProgressPainting = { ...painting, status: 'active', actualEnd: null, actualBreaks: [] };
  const paintingAt630PM = app.taskActivityForDay(inProgressPainting, dayStart, dayEnd, currentAt630PM);
  assert.equal(paintingAt630PM.workedDuration, 30 * MIN, 'an unfinished active task counts from its start through now');
  assert.equal(paintingAt630PM.breakDuration, 0, 'a future scheduled break is not counted before it begins');
  const totalAt630PM = homeworkActivity.workedDuration + homeworkActivity.breakDuration + paintingAt630PM.workedDuration;
  assert.equal(totalAt630PM, 210 * MIN, 'active task time is included in total tracked time');
  assert.equal((homeworkActivity.workedDuration / totalAt630PM * 100).toFixed(1), '57.1');
  assert.equal((homeworkActivity.breakDuration / totalAt630PM * 100).toFixed(1), '28.6');
  assert.equal((paintingAt630PM.workedDuration / totalAt630PM * 100).toFixed(1), '14.3');

  const afternoonHomework = app.taskActivityForDay(homework, dayStart, dayEnd, currentAt3PM);
  const afternoonPainting = app.taskActivityForDay({ ...painting, status: 'scheduled' }, dayStart, dayEnd, currentAt3PM);
  assert.equal(afternoonPainting, null, 'a task scheduled for 6 PM contributes nothing at 3 PM');
  const afternoonTotal = afternoonHomework.workedDuration + afternoonHomework.breakDuration;
  assert.equal(afternoonHomework.workedDuration, 2 * HOUR);
  assert.equal(afternoonHomework.breakDuration, HOUR);
  assert.equal(afternoonTotal, 3 * HOUR, 'whitespace and future tasks are excluded from total tracked time');
  assert.equal((afternoonHomework.workedDuration / afternoonTotal * 100).toFixed(1), '66.7');
  assert.equal((afternoonHomework.breakDuration / afternoonTotal * 100).toFixed(1), '33.3');

  const scheduledOnly = { ...homework, actualBreaks: [] };
  const scheduledOnlyActivity = app.taskActivityForDay(scheduledOnly, dayStart, dayEnd, currentAt9PM);
  assert.equal(scheduledOnlyActivity.workedDuration, 3 * HOUR, 'an unstarted scheduled break remains work time');
  assert.equal(scheduledOnlyActivity.breakDuration, 0, 'an unstarted scheduled break is not counted');

  const legacyTask = { ...homework, actualBreaks: undefined, breaks: [...homeworkBreaks, ...homeworkBreaks] };
  const legacyActivity = app.taskActivityForDay(legacyTask, dayStart, dayEnd, currentAt9PM);
  assert.equal(legacyActivity.workedDuration, 2 * HOUR, 'overlapping legacy schedule and actual break records count once');
  assert.equal(legacyActivity.breakDuration, HOUR);
});

scenario('Activity Breakdown: legend combines durations for matching task titles', () => {
  const entries = app.mergeTaskDurations([
    { title: 'Fix extension', color: '#facc15', duration: 9 * MIN },
    { title: 'Read Intro', color: '#a855f7', duration: 16 * MIN },
    { title: 'Read 5.1', color: '#a855f7', duration: 61 * MIN },
    { title: 'Fix extension', color: '#facc15', duration: 46 * MIN }
  ]);
  const fixExtension = entries.find(entry => entry.title === 'Fix extension');

  assert.equal(entries.length, 3, 'same-title tasks are shown as one legend item');
  assert.deepEqual(entries.map(entry => entry.title), ['Read 5.1', 'Fix extension', 'Read Intro'], 'legend orders tasks by duration, longest first');
  assert.equal(fixExtension.duration, 55 * MIN);
  assert.equal(app.formatElapsedDuration(fixExtension.duration), '55m');
});

scenario('Completing a task trims breaks at its end and treats later time as whitespace', () => {
  const date = new Date(2026, 11, 28);
  const at = (hour, minute = 0) => new Date(date.getFullYear(), date.getMonth(), date.getDate(), hour, minute).getTime();
  const breakInterval = (startHour, startMinute, endHour, endMinute) => ({
    start: iso(at(startHour, startMinute)),
    end: iso(at(endHour, endMinute))
  });
  const task = {
    status: 'completed',
    start: iso(at(9)),
    end: iso(at(10, 50)),
    actualEnd: iso(at(10, 50)),
    breaks: [breakInterval(10, 45, 10, 50)],
    actualBreaks: [
      breakInterval(9, 30, 9, 40),
      breakInterval(10, 25, 10, 35),
      breakInterval(10, 45, 10, 50)
    ]
  };
  const completedEnd = at(10, 30);

  scheduling.setCompletedTaskEnd(task, completedEnd);

  assert.equal(task.end, iso(completedEnd));
  assert.equal(task.actualEnd, iso(completedEnd), 'editing a completed task updates the chart end');
  assert.deepEqual(task.breaks, [], 'scheduled breaks at or after completion are removed');
  assert.deepEqual(task.actualBreaks, [
    breakInterval(9, 30, 9, 40),
    breakInterval(10, 25, 10, 30)
  ], 'post-end breaks are removed and an overlapping break is clipped');
  assert.deepEqual(app.taskActivityForDay(task, at(8), at(24), at(11)), {
    workedDuration: 75 * MIN,
    breakDuration: 15 * MIN
  });
});

scenario('resolveOverlaps: extended task pushes later tasks including a delayed one it reaches', () => {
  const nowMs = new Date().setHours(13, 0, 0, 0);
  const extended = { id: 'e', status: 'extended', start: iso(startOfToday() + HOUR), end: iso(nowMs - 10 * MIN), breaks: [] };
  const later = { id: 'l', status: 'scheduled', start: iso(nowMs - 5 * MIN), end: iso(nowMs + 5 * MIN), breaks: [{ start: iso(nowMs), end: iso(nowMs + 2 * MIN) }] };
  const next = { id: 'n', status: 'scheduled', start: iso(nowMs + 6 * MIN), end: iso(nowMs + 16 * MIN), breaks: [] };
  const distant = { id: 'd', status: 'scheduled', start: iso(nowMs + 60 * MIN), end: iso(nowMs + 70 * MIN), breaks: [] };
  const distantStart = distant.start;
  const backlog = { id: 'b', status: 'scheduled', delayed: true, start: iso(nowMs + 30 * MIN), end: iso(nowMs + 35 * MIN), breaks: [] };
  const backlogStart = backlog.start;
  const state = { tasks: [extended, later, next, distant, backlog] };

  const changed = scheduling.resolveOverlaps(state.tasks, nowMs);
  assert.equal(changed, true);
  closeTo(new Date(later.start).getTime(), nowMs, 3000, 'later task pushed to the end of the extension');
  assert.equal(new Date(later.breaks[0].start) - new Date(later.start), 5 * MIN, 'break keeps its offset from the task start');
  assert.equal(new Date(later.breaks[0].end) - new Date(later.breaks[0].start), 2 * MIN, 'break keeps its duration');
  assert.equal(next.start, later.end, 'the following task is pushed only enough to avoid an overlap');
  assert.equal(new Date(next.end) - new Date(next.start), 10 * MIN, 'duration preserved');
  assert.equal(distant.start, distantStart, 'free time absorbs the rest of the extension');
  assert.equal(scheduling.resolveOverlaps(state.tasks, nowMs + 20 * 1000), false, 'repeating within the same minute moves nothing');
  assert.equal(state.tasks.find(t => t.id === 'b').start, backlogStart, 'a delayed task that is still ahead stays put');
});

scenario('Tasks never overlap, whatever is delayed, running, or waiting', () => {
  let seed = 7;
  const random = max => { seed = (seed * 16807) % 2147483647; return seed % max; };
  const base = new Date().setHours(9, 0, 0, 0);
  for (let round = 0; round < 500; round += 1) {
    const tasks = [];
    let cursor = -60;
    for (let index = 0; index < 5; index += 1) {
      const start = cursor + random(20);
      const end = start + 5 + random(40);
      cursor = end;
      tasks.push({ id: String(index), status: 'scheduled', delayed: random(3) === 0, start: iso(base + start * MIN), end: iso(base + end * MIN), breaks: [] });
    }
    if (random(2)) Object.assign(tasks[0], { status: 'extended', delayed: false });
    for (let minute = 0; minute < 90; minute += 7) {
      const current = base + minute * MIN + random(60) * 1000;
      if (minute === 42) scheduling.startTask(tasks, tasks[random(5)], current);
      scheduling.resolveOverlaps(tasks, current);
      assert.equal(scheduling.resolveOverlaps(tasks, current), false, 'settles in one pass');
      const slots = tasks.filter(task => task.status !== 'completed').map(task => {
        const running = scheduling.isRunningOver(task, current);
        return [new Date(task.start).getTime(), running ? Math.max(new Date(task.end).getTime(), Math.floor(current / MIN) * MIN) : new Date(task.end).getTime()];
      }).sort((first, second) => first[0] - second[0]);
      slots.forEach((slot, index) => assert.ok(!index || slot[0] >= slots[index - 1][1], `round ${round}, minute ${minute}`));
    }
  }
});

scenario('Task editor: overlaps compare the minutes shown and include finished tasks', () => {
  const at = (hour, minute, second = 0) => iso(new Date(2026, 11, 26, hour, minute, second).getTime());
  const current = new Date(2026, 11, 26, 14).getTime();
  const task = (id, status, start, end, extra = {}) => ({ id, status, start, end, ...extra });
  const conflict = (other, start, end, edited = null) => app.overlaps([other], start, end, edited, current);
  assert.equal(conflict(task('a', 'completed', at(13, 0), at(13, 30)), at(13, 15), at(13, 45)), true, 'finished tasks count');
  assert.equal(conflict(task('a', 'active', at(13, 52, 40), at(14, 22, 40)), at(14, 22), at(15, 0)), false, 'touching minutes are allowed');
  assert.equal(conflict(task('a', 'scheduled', at(14, 0), at(14, 30), { delayed: true }), at(14, 10), at(14, 40)), false, 'a delayed task moves away');
  const extended = task('a', 'extended', at(12, 0), at(13, 0));
  assert.equal(conflict(extended, at(13, 15), at(13, 45)), true, 'a finished task cannot go inside one running over');
  assert.equal(conflict(extended, at(14, 0), at(14, 30)), false, 'a task starting now ends it instead');
});

scenario('Started task end edits: an earlier end finishes an active or paused task', () => {
  const current = new Date(2026, 11, 26, 14, 0, 20).getTime();
  const at = (hour, minute) => iso(new Date(2026, 11, 26, hour, minute).getTime());
  const save = (props, end) => {
    const task = { start: at(13, 0), end: at(14, 30), breaks: [], actualBreaks: [], ...props };
    app.applyStartedTaskEnd(task, end, true, current);
    return task;
  };
  assert.deepEqual([save({ status: 'active' }, at(13, 30))].map(task => [task.status, task.completedAt])[0], ['completed', at(13, 30)]);
  const paused = save({ status: 'paused', pausedAt: at(13, 20) }, at(13, 30));
  assert.deepEqual([paused.status, paused.actualBreaks], ['completed', [{ start: at(13, 20), end: at(13, 30) }]]);
  assert.deepEqual(save({ status: 'paused', pausedAt: at(13, 40) }, at(13, 30)).actualBreaks, [], 'a break after the entered end is dropped');
  assert.equal(save({ status: 'active' }, at(14, 0)).status, 'extended');
  assert.equal(save({ status: 'paused', pausedAt: at(13, 40) }, at(15, 0)).status, 'paused');
});

scenario('Notes: Markdown shortcuts match only complete markers at the caret', () => {
  const inline = text => { const match = app.matchTypingShortcut(text); return match && [match.command, match.start]; };
  assert.deepEqual(inline('a **bold**'), ['bold', 2]);
  assert.deepEqual(inline('*it*'), ['italic', 0]);
  assert.deepEqual(inline('_it_'), ['italic', 0]);
  assert.deepEqual(inline('~~old~~'), ['strikeThrough', 0]);
  ['**bold*', '2 * 3 *', '****', 'snake_case_', '__init__', 'a # ', 'x - ', '#### '].forEach(text => assert.equal(inline(text), null, text));
  assert.deepEqual(app.matchTypingShortcut('##\u00a0').block, ['formatBlock', 'h2']);
  assert.deepEqual(app.matchTypingShortcut('> ').block, ['formatBlock', 'blockquote']);
  assert.deepEqual(app.matchTypingShortcut('1) ').block, ['insertOrderedList']);
});
scenario('Saved notes: key order is ignored and open editors keep their note objects', () => {
  assert.equal(app.stableJson({ b: 1, a: [{ d: 1, c: 2 }] }), app.stableJson({ a: [{ c: 2, d: 1 }], b: 1 }));
  assert.notEqual(app.stableJson({ a: [1, 2] }), app.stableJson({ a: [2, 1] }));
  const block = { id: 'b', html: 'old' };
  const note = { id: 'n', title: 'Old', blocks: [block] };
  const merged = app.mergeById([note], [{ id: 'n', title: 'New', blocks: [{ id: 'x', html: '' }, { id: 'b', html: 'new' }] }]);
  assert.equal(merged[0], note);
  assert.equal(note.title, 'New');
  assert.equal(note.blocks[1], block);
  assert.equal(block.html, 'new');
  assert.equal(note.blocks.length, 2);
});

scenario('Import: accepts valid exports and rejects data that would break the workspace', () => {
  const note = { id: 'n', title: 'Note', blocks: [{ id: 'b', html: '' }] };
  const task = { id: 't', start: iso(startOfToday() + HOUR), end: iso(startOfToday() + 2 * HOUR) };
  const stopwatch = { startedAt: null, elapsed: 0, laps: [] };
  assert.equal(app.importError({ notes: [note], tasks: [task], stopwatch, countdown: { endsAt: null, remaining: 0 }, settings: {}, calendar: {} }), null);
  for (const bad of [
    { notes: [] }, { notes: [{ id: 'n' }] }, { notes: [null] }, { notes: 'x' }, { notes: [{ ...note, blocks: [{}] }] },
    { tasks: {} }, { tasks: [{ ...task, id: undefined }] }, { tasks: [{ ...task, end: iso(startOfToday() + 30 * HOUR) }] },
    { stopwatch: {} }, { stopwatch: { ...stopwatch, laps: [null] } }, { countdown: { endsAt: 'soon' } }, { settings: [] }
  ]) assert.match(app.importError(bad) || '', /./, JSON.stringify(bad));
});

scenario('taskDisplayEnd: paused task keeps its scheduled end and break overlay stops at now', () => {
  const nowMs = Date.now();
  const active = { status: 'active', start: iso(nowMs - HOUR), end: iso(nowMs + HOUR) };
  assert.equal(app.taskDisplayEnd(active), nowMs + HOUR);
  const paused = { status: 'paused', start: iso(nowMs - HOUR), end: iso(nowMs + HOUR), pausedAt: iso(nowMs - MIN), breaks: [] };
  assert.equal(app.taskDisplayEnd(paused), nowMs + HOUR, 'paused task retains its scheduled box height');
  const ongoingBreak = app.taskBreaks(paused, app.taskDisplayEnd(paused))[0];
  assert.equal(ongoingBreak.start, nowMs - MIN);
  closeTo(ongoingBreak.end, nowMs, 3000, 'dashed break overlay ends at the current time');
  assert.ok(ongoingBreak.end < app.taskDisplayEnd(paused), 'future scheduled time is not shown as break time');
  const pausedExtended = { status: 'paused', start: iso(nowMs - HOUR), end: iso(nowMs - 10 * MIN), pausedAt: iso(nowMs - MIN), breaks: [] };
  closeTo(app.taskDisplayEnd(pausedExtended), nowMs, 3000, 'paused extended task stays visible through the current time');
  const extended = { status: 'extended', start: iso(nowMs - HOUR), end: iso(nowMs - 10 * MIN) };
  closeTo(app.taskDisplayEnd(extended), nowMs, 3000, 'extended display end is current time');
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

scenario('calendar tasks must have valid ordered endpoints on one local day', () => {
  const day = new Date(2026, 11, 28, 0, 0, 0, 0);
  const start = new Date(day); start.setHours(23, 55);
  const sameDayEnd = new Date(day); sameDayEnd.setHours(23, 59);
  const nextDayEnd = new Date(day); nextDayEnd.setDate(nextDayEnd.getDate() + 1); nextDayEnd.setHours(0, 5);
  assert.equal(scheduling.isSingleDayTask({ start: start.toISOString(), end: sameDayEnd.toISOString() }), true);
  assert.equal(scheduling.isSingleDayTask({ start: start.toISOString(), end: nextDayEnd.toISOString() }), false);
  assert.equal(scheduling.isSingleDayTask({ start: sameDayEnd.toISOString(), end: start.toISOString() }), false);
});

scenario('calendarAxisLabel: calendar ends at the final minute of the local day', () => {
  assert.equal(app.calendarAxisLabel(1440, 1440), '11:59 PM');
});

scenario('manifest: MV3, notification-capable, and touches no websites', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'manifest.json'), 'utf8'));
  assert.equal(manifest.manifest_version, 3);
  for (const permission of ['storage', 'unlimitedStorage', 'alarms', 'notifications']) {
    assert.ok(manifest.permissions.includes(permission), `permission ${permission} required`);
  }
  assert.equal(manifest.host_permissions, undefined, 'no website access');
  assert.equal(manifest.content_scripts, undefined, 'no injection into pages');
  const policy = manifest.content_security_policy.extension_pages;
  assert.match(policy, /default-src 'none'/);
  assert.doesNotMatch(policy, /https?:|\*/, 'no internet access');
  for (const file of ['app.html', 'popup.html', 'styles.css']) {
    assert.doesNotMatch(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), /(?:src|href)="https?:|url\(['"]?https?:/, `${file} loads nothing remote`);
  }
  assert.equal(manifest.version, require('../package.json').version, 'versions match');
  assert.equal(manifest.background.service_worker, 'background.js');
  assert.equal(manifest.action.default_popup, 'popup.html', 'popup is the manually opened surface');
});

scenario('taskBreaks: scheduled breaks that passed without being taken are not drawn', () => {
  const at = minute => new Date(2026, 11, 26, 14, minute).getTime();
  const task = { status: 'active', start: iso(at(0)), end: iso(at(59)), breaks: [{ start: iso(at(10)), end: iso(at(20)) }], actualBreaks: [] };
  const drawn = (props, minute) => app.taskBreaks({ ...task, ...props }, at(59), at(minute)).length;
  assert.equal(drawn({}, 15), 1, 'still shown while it can be taken');
  assert.equal(drawn({}, 20), 0, 'gone once it passes');
  assert.equal(drawn({ status: 'completed' }, 30), 0);
  assert.equal(drawn({ status: 'scheduled' }, 30), 1, 'an unstarted task keeps its plan');
  assert.equal(drawn({ actualBreaks: undefined }, 30), 1, 'older tasks count these as breaks');
});

scenario('Start AM/PM: the closest time from now on, or the latest passed one', () => {
  const day = new Date(2026, 11, 26);
  const pick = (hour, text, begun) => app.nearestStartPeriod(day, text, new Date(2026, 11, 26, hour, 0, 30).getTime(), begun);
  assert.equal(pick(15, '4:00'), 'PM');
  assert.equal(pick(9, '10:00'), 'AM');
  assert.equal(pick(9, '8:00'), 'PM');
  assert.equal(pick(9, '9:00'), 'AM', 'the current minute counts');
  assert.equal(pick(11, '12:15'), 'PM');
  assert.equal(pick(15, '2:00'), 'PM', 'both passed');
  assert.equal(pick(9, '8:00', true), 'AM', 'a begun task cannot start later');
  assert.equal(pick(9, '8:'), null);
});

scenario('New task start: the next free time longer than 10 minutes', () => {
  const at = (hour, minute = 0) => new Date(2026, 11, 26, hour, minute).getTime();
  const task = (status, start, end, extra) => ({ id: `${start}`, status, start: iso(start), end: iso(end), ...extra });
  const free = (...tasks) => app.nextFreeStart(tasks, at(15));
  assert.equal(free(), at(15));
  assert.equal(free(task('completed', at(14), at(15))), at(15));
  assert.equal(free(task('active', at(14), at(16))), at(16));
  assert.equal(free(task('scheduled', at(16, 10), at(17)), task('active', at(14), at(16))), at(17), 'exactly 10 minutes is too short');
  assert.equal(free(task('active', at(14), at(16)), task('scheduled', at(16, 11), at(17))), at(16));
  assert.equal(free(task('active', at(14), at(23, 55))), at(15), 'nothing left today');
});

scenario('No end time: status and the space drawn before the task starts', () => {
  const at = (hour, minute = 0) => new Date(2026, 11, 26, hour, minute).getTime();
  assert.equal(app.taskCreationStatus(new Date(at(14)), null, new Date(at(15)), false), 'extended');
  assert.equal(app.taskCreationStatus(new Date(at(16)), null, new Date(at(15)), false), 'scheduled');
  assert.equal(app.openTaskEnd([], at(16)), at(16, 30));
  assert.equal(app.openTaskEnd([{ id: 'a', status: 'scheduled', start: iso(at(16, 20)) }], at(16)), at(16, 20));
  assert.ok(app.openTaskEnd([], at(23, 50)) < at(24), 'ends before midnight');
});

scenario('Countdown dial: the ticks show the share of time left', () => {
  assert.equal(app.countdownShare(10 * MIN, 10 * MIN), 1, 'full at the start');
  assert.equal(app.countdownShare(10 * MIN - 1000, 10 * MIN), 1, 'one second does not turn off a tick of a long countdown');
  assert.equal(app.countdownShare(5 * MIN, 10 * MIN), 0.5);
  assert.equal(app.countdownShare(1000, 10 * MIN), 1 / 60, 'the last tick stays on until the end');
  assert.equal(app.countdownShare(0, 10 * MIN), 0);
  assert.equal(app.countdownShare(0, undefined), 0, 'no countdown set');
});
