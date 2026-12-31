'use strict';
// Scenarios that map 1:1 to browsernotificationrequirements.md. Each one loads
// background.js against the fake-Chrome harness, drives the virtual clock,
// fires alarms and clicks notification buttons.
const crypto = require('node:crypto');
const { scenario, assert } = require('./tinytest');
const { createEnv, isoAt } = require('./harness');
const { finishStartedTask } = require('../scheduling.js');
// Loaded when used, because test-app.js first sets up what app.js needs.
const applyReopen = (task, now) => require('../app.js').reopenCompletedTask(task, now);

const MIN = 60 * 1000;
const HOUR = 60 * MIN;

// A fake "today" at 13:00 local so midnight/morning edge cases do not move under the tests.
function baseTime() {
  const day = new Date();
  day.setHours(13, 0, 0, 0);
  return day.getTime();
}

function makeTask(props) {
  return {
    id: crypto.randomUUID(),
    title: 'Test task',
    color: '#A855F7',
    breaks: [],
    pausedAt: null,
    reminded: {},
    ...props
  };
}

const COUNTDOWN_NOTIF = 'offline-workspace-countdown';
const taskNotifId = (id, kind) => `offline-workspace-task-${kind}-${id}`;
const breakNotifId = (id, kind, time) => `offline-workspace-task-break-${kind}-${id}-${time}`;
const noRepeatingAlarms = env => assert.deepEqual(
  env.alarmsAll().filter(alarm => alarm.period !== undefined).map(alarm => alarm.name),
  [],
  'Chrome clamps repeating alarms below 30 minutes, so the extension must only use one-shot alarms'
);

scenario('Start: a due task with no alert can be started, and a repeated start changes nothing', async () => {
  const t0 = baseTime();
  const env = createEnv(t0);
  const running = makeTask({ status: 'active', start: isoAt(t0 - HOUR), end: isoAt(t0 + 30 * MIN) });
  const due = makeTask({ status: 'scheduled', start: isoAt(t0 - 10 * MIN), end: isoAt(t0 + 20 * MIN) });
  env.seed({ tasks: [running, due], settings: { silentNotifications: true } });
  await env.send({ type: 'TASK_ACTION', taskId: due.id, action: 'start' });
  assert.equal(env.task(due.id).status, 'active');
  assert.equal(env.task(due.id).start, isoAt(t0));
  assert.equal(env.task(due.id).end, isoAt(t0 + 30 * MIN));
  assert.equal(env.task(running.id).status, 'completed');

  env.advance(5 * MIN);
  await env.send({ type: 'TASK_ACTION', taskId: due.id, action: 'pause' });
  const paused = env.tasks();
  env.advance(5 * MIN);
  await env.send({ type: 'TASK_ACTION', taskId: due.id, action: 'start' });
  assert.deepEqual(env.tasks(), paused, 'a stale start keeps the break in progress');
});

scenario('Events that arrive together are handled in order without losing changes', async () => {
  const t0 = baseTime();
  const env = createEnv(t0);
  const first = makeTask({ status: 'active', start: isoAt(t0 - HOUR), end: isoAt(t0 + HOUR) });
  const second = makeTask({ status: 'scheduled', start: isoAt(t0 + 2 * HOUR), end: isoAt(t0 + 3 * HOUR) });
  env.seed({ tasks: [first, second], settings: {} });
  await Promise.all([
    env.send({ type: 'TASK_ACTION', taskId: first.id, action: 'finish' }),
    env.send({ type: 'TASK_ACTION', taskId: second.id, action: 'delay' })
  ]);
  assert.equal(env.task(first.id).status, 'completed');
  assert.equal(env.task(second.id).delayed, true);
});

// ---------------------------------------------------------------------------
// Due tasks ask before they start
// ---------------------------------------------------------------------------

for (const from of ['popup', 'editor']) {
  scenario(`Due tasks: finishing a task from the ${from} asks to start the task it pushed back at once`, async () => {
    const t0 = baseTime();
    const env = createEnv(t0);
    const late = makeTask({ status: 'scheduled', delayed: true, start: isoAt(t0 - 30 * MIN), end: isoAt(t0 - 10 * MIN) });
    const next = makeTask({ status: 'scheduled', start: isoAt(t0 + 15 * MIN), end: isoAt(t0 + 45 * MIN) });
    env.seed({ tasks: [late, next], settings: {}, countdown: { endsAt: null } });
    await env.onInstalled();
    await env.send({ type: 'TASK_ACTION', taskId: late.id, action: 'start' });
    for (let minute = 0; minute < 25; minute += 1) {
      env.advance(MIN);
      await env.fireAllDue();
    }
    assert.equal(env.task(next.id).status, 'scheduled', 'waits while the first task runs over');
    await env.dismiss(taskNotifId(next.id, 'start'));

    env.advance(20 * 1000);
    if (from === 'popup') await env.send({ type: 'TASK_ACTION', taskId: late.id, action: 'finish' });
    else {
      const tasks = env.tasks();
      finishStartedTask(tasks.find(task => task.id === late.id), env.clock.now);
      await env.save({ tasks });
    }
    assert.equal(env.task(late.id).status, 'completed');
    assert.ok(env.notification(taskNotifId(next.id, 'start')), 'alerts immediately');
    assert.equal(env.task(next.id).status, 'scheduled', 'does not start by itself');
    await env.dismiss(taskNotifId(next.id, 'start'));
    env.advance(MIN);
    await env.save({ settings: { theme: 'light' } });
    assert.equal(env.notification(taskNotifId(next.id, 'start')), undefined, 'a closed question is not repeated');
    await env.send({ type: 'TASK_ACTION', taskId: next.id, action: 'start' });
    assert.equal(env.task(next.id).status, 'active');
    assert.equal(env.task(next.id).start, isoAt(env.clock.now), 'counts from the moment it is started');
  });
}

scenario('Due tasks: finishing before the next task asks only when the next task is due', async () => {
  const t0 = baseTime();
  const env = createEnv(t0);
  const first = makeTask({ status: 'active', start: isoAt(t0 - HOUR), end: isoAt(t0 + 10 * MIN) });
  const next = makeTask({ status: 'scheduled', start: isoAt(t0 + 20 * MIN), end: isoAt(t0 + 50 * MIN) });
  env.seed({ tasks: [first, next], settings: {}, countdown: { endsAt: null } });
  await env.onInstalled();
  await env.send({ type: 'TASK_ACTION', taskId: first.id, action: 'finish' });
  assert.equal(env.notification(taskNotifId(next.id, 'start')), undefined, 'free time is not interrupted');
  env.advance(20 * MIN + 25 * 1000); // Chrome can deliver an alarm late
  await env.fireAllDue();
  assert.ok(env.notification(taskNotifId(next.id, 'start')));
  assert.equal(env.task(next.id).status, 'scheduled');
});

scenario('Due tasks: a task pushed back by a delayed one asks when that one is finished', async () => {
  const t0 = baseTime();
  for (const finish of ['popup', 'notification', 'editor']) {
    const env = createEnv(t0);
    const late = makeTask({ status: 'scheduled', start: isoAt(t0 + MIN), end: isoAt(t0 + 11 * MIN) });
    const next = makeTask({ status: 'scheduled', start: isoAt(t0 + 15 * MIN), end: isoAt(t0 + 45 * MIN) });
    env.seed({ tasks: [late, next], settings: {}, countdown: { endsAt: null } });
    await env.onInstalled();
    env.advance(MIN);
    await env.fireAllDue();
    await env.clickButton(taskNotifId(late.id, 'start'), 1); // Delay
    env.advance(14 * MIN);
    await env.fireAllDue();
    assert.equal(env.notification(taskNotifId(next.id, 'start')), undefined, 'the delayed task pushes it back');
    assert.equal(env.task(late.id).start, isoAt(env.clock.now), 'and stays at the current time');
    assert.equal(env.task(next.id).start, env.task(late.id).end);

    await env.send({ type: 'TASK_ACTION', taskId: late.id, action: 'start' });
    assert.equal(env.task(next.id).start, env.task(late.id).end, 'the tasks touch');
    for (let minute = 0; minute < 13; minute += 1) {
      env.advance(MIN);
      await env.fireAllDue();
    }
    assert.equal(env.task(next.id).start, isoAt(env.clock.now), 'still touching while the first task runs over');
    await env.dismiss(taskNotifId(next.id, 'start'));

    env.advance(20 * 1000);
    if (finish === 'popup') await env.send({ type: 'TASK_ACTION', taskId: late.id, action: 'finish' });
    if (finish === 'notification') await env.clickButton(taskNotifId(late.id, 'end'), 1);
    if (finish === 'editor') {
      const tasks = env.tasks();
      finishStartedTask(tasks.find(task => task.id === late.id), env.clock.now);
      await env.save({ tasks });
    }
    assert.equal(env.task(late.id).status, 'completed');
    assert.ok(env.notification(taskNotifId(next.id, 'start')), `asks again after finishing from the ${finish}`);
  }
});

scenario('Due tasks: asks again visibly while the earlier notification is still in the notification center', async () => {
  const t0 = baseTime();
  const env = createEnv(t0);
  const first = makeTask({ title: 'd', status: 'active', start: isoAt(t0 - HOUR), end: isoAt(t0 + 5 * MIN) });
  const next = makeTask({ title: 'asdf', status: 'scheduled', start: isoAt(t0 + 10 * MIN), end: isoAt(t0 + 40 * MIN) });
  env.seed({ tasks: [first, next], settings: {}, countdown: { endsAt: null } });
  await env.onInstalled();
  const asked = () => env.popups().filter(popup => popup.title === 'asdf').length;
  for (let minute = 0; minute < 32; minute += 1) {
    env.advance(MIN);
    await env.fireAllDue();
  }
  assert.equal(asked(), 1, 'asked once at its original time, while the first task runs over');
  await env.send({ type: 'TASK_ACTION', taskId: first.id, action: 'finish' });
  assert.equal(asked(), 2, 'a new notification pops up when the first task is finished');
  const shown = [...env.notificationsAll().entries()].filter(([, options]) => options.title === 'asdf');
  assert.equal(shown.length, 1, 'and replaces the earlier one');
  await env.clickButton(shown[0][0], 0);
  assert.equal(env.task(next.id).status, 'active');
});

scenario('Due tasks: finishing within the minute the next task starts asks at once', async () => {
  const t0 = baseTime();
  const env = createEnv(t0);
  const meet = isoAt(t0 + 10 * MIN + 40 * 1000);
  const first = makeTask({ status: 'active', start: isoAt(t0 - HOUR), end: meet });
  const next = makeTask({ status: 'scheduled', start: meet, end: isoAt(t0 + 40 * MIN) });
  env.seed({ tasks: [first, next], settings: {}, countdown: { endsAt: null } });
  await env.onInstalled();
  env.advance(10 * MIN + 5 * 1000);
  await env.send({ type: 'TASK_ACTION', taskId: first.id, action: 'finish' });
  assert.ok(env.notification(taskNotifId(next.id, 'start')), 'both show the same time, so it does not wait for the seconds');
  await env.dismiss(taskNotifId(next.id, 'start'));
  env.advance(MIN);
  await env.fireAllDue();
  assert.equal(env.notification(taskNotifId(next.id, 'start')), undefined, 'asks only once');
});

scenario('Due tasks: a due task counts nothing until Start now, and Delay keeps it unstarted', async () => {
  const t0 = baseTime();
  for (const button of [0, 1]) {
    const env = createEnv(t0);
    const task = makeTask({ status: 'scheduled', start: isoAt(t0 + 5 * MIN), end: isoAt(t0 + HOUR) });
    env.seed({ tasks: [task], settings: {}, countdown: { endsAt: null } });
    await env.onInstalled();
    env.advance(5 * MIN);
    await env.fireAllDue();
    assert.deepEqual(env.notification(taskNotifId(task.id, 'start')).buttons.map(item => item.title), ['Start now', 'Delay']);
    env.advance(3 * MIN);
    await env.fireAllDue();
    assert.equal(env.task(task.id).status, 'scheduled', 'waits for an answer');
    await env.clickButton(taskNotifId(task.id, 'start'), button);
    const updated = env.task(task.id);
    assert.equal(updated.status, button ? 'scheduled' : 'active');
    assert.equal(updated.start, isoAt(t0 + 8 * MIN), 'waiting is not counted');
    assert.equal(Boolean(updated.delayed), button === 1);
    env.advance(5 * MIN);
    await env.fireAllDue();
    await env.save({ settings: {} });
    assert.equal(env.notification(taskNotifId(task.id, 'start')), undefined, 'does not ask again');
  }
});

// ---------------------------------------------------------------------------
// Time tools
// ---------------------------------------------------------------------------

scenario('Time tools: timer alerts only at zero, shows "Timer complete" + Dismiss, dismiss ends the occurrence', async () => {
  const t0 = baseTime();
  const env = createEnv(t0);
  env.seed({
    tasks: [],
    settings: {},
    stopwatch: { startedAt: t0, elapsed: 0, laps: [] },
    countdown: { endsAt: null, remaining: 0, alarmActive: false, dismissed: false }
  });
  await env.onInstalled();
  await env.save({ countdown: { endsAt: t0 + 10 * MIN, remaining: 0 } });

  const alarm = env.alarmByName('countdown');
  assert.ok(alarm, 'countdown alarm scheduled for the zero point');
  assert.equal(alarm.when, t0 + 10 * MIN);
  assert.equal(alarm.period, undefined);
  assert.equal(env.notification(COUNTDOWN_NOTIF), undefined, 'no alert before zero');

  env.advance(9 * MIN);
  await env.fireAllDue();
  assert.equal(env.notification(COUNTDOWN_NOTIF), undefined, 'still silent one minute before zero');

  env.advance(MIN);
  const fired = await env.fireAllDue();
  assert.ok(fired.includes('countdown'));
  const notif = env.notification(COUNTDOWN_NOTIF);
  assert.ok(notif, 'alert shown at zero');
  assert.equal(notif.title, 'Timer complete');
  assert.deepEqual(notif.buttons, [{ title: 'Dismiss' }]);
  assert.equal(notif.requireInteraction, true);
  assert.equal(env.countdown().endsAt, null);
  assert.equal(env.countdown().remaining, 0);
  noRepeatingAlarms(env);

  await env.clickButton(COUNTDOWN_NOTIF, 0);
  assert.equal(env.notification(COUNTDOWN_NOTIF), undefined, 'Dismiss removes the alert');
  assert.equal(env.countdown().dismissed, true, 'Dismiss ends that timer occurrence');

  env.advance(HOUR);
  await env.fireAllDue();
  await env.onStartup();
  assert.equal(env.notification(COUNTDOWN_NOTIF), undefined, 'a dismissed occurrence never comes back');
});

scenario('Time tools: stopwatch state and a reset countdown never create alerts', async () => {
  const t0 = baseTime();
  const env = createEnv(t0);
  env.seed({ tasks: [], settings: {}, countdown: { endsAt: null }, stopwatch: { startedAt: null, elapsed: 0, laps: [] } });
  await env.onInstalled();
  await env.save({ countdown: { endsAt: t0 + 5 * MIN, remaining: 0 } });
  assert.ok(env.alarmByName('countdown'));
  await env.save({ countdown: { endsAt: null, remaining: 0 } });
  assert.equal(env.alarmByName('countdown'), undefined, 'reset cancels the countdown alarm');
  env.advance(2 * HOUR);
  await env.fireAllDue();
  assert.equal(env.notificationsAll().size, 0, 'stopwatch/reset state produced no system notification');
});

scenario('Time override: background task timing follows the selected clock and suspends real-time alarms', async () => {
  const t0 = baseTime();
  const simulatedNow = t0 + 2 * HOUR;
  const task = makeTask({
    status: 'active',
    start: isoAt(t0 - HOUR),
    end: isoAt(t0 + HOUR)
  });
  const env = createEnv(t0);
  env.seed({
    tasks: [task],
    settings: { timeOverride: { enabled: true, startMinutes: 8 * 60, endMinutes: 22 * 60, selectedMinutes: new Date(simulatedNow).getHours() * 60 } },
    countdown: { endsAt: null, dismissed: false }
  });

  await env.onStartup();

  assert.equal(env.task(task.id).status, 'extended', 'the simulated time has passed the task end');
  assert.ok(env.notification(taskNotifId(task.id, 'end')), 'the finish notification follows the overridden clock');
  assert.equal(env.alarmByName(`task-end-${task.id}`), undefined, 'real-time alarms are not scheduled in fixed-clock mode');
  assert.ok(env.alarmByName('midnight-task-cleanup'), 'calendar data still clears at real local midnight in fixed-clock mode');

  const pausedAt = new Date(simulatedNow).toISOString();
  await env.send({ type: 'TASK_ACTION', taskId: task.id, action: 'pause' });
  assert.equal(env.task(task.id).pausedAt, pausedAt, 'task actions record the selected simulated timestamp');

  await env.save({ settings: { timeOverride: { enabled: false, startMinutes: 8 * 60, endMinutes: 22 * 60, selectedMinutes: 15 * 60 } } });
  assert.ok(env.alarmByName(`task-end-${task.id}`), 'disabling override restores real-time alarm scheduling');
});

scenario('Time override: moving past task and active break end sends both notifications', async () => {
  const t0 = baseTime();
  const breakStart = t0 + 5 * HOUR;
  const breakEnd = breakStart + 15 * MIN;
  const taskEnd = t0 + 7 * HOUR;
  const task = makeTask({
    status: 'paused',
    start: isoAt(t0 + 2 * HOUR),
    end: isoAt(taskEnd),
    pausedAt: isoAt(breakStart),
    breaks: [{ start: isoAt(breakStart), end: isoAt(breakEnd) }]
  });
  const timeOverride = selectedMinutes => ({
    enabled: true,
    startMinutes: 8 * 60,
    endMinutes: 22 * 60,
    selectedMinutes
  });
  const env = createEnv(t0);
  env.seed({
    tasks: [task],
    settings: { timeOverride: timeOverride(new Date(breakStart).getHours() * 60) },
    countdown: { endsAt: null, dismissed: false }
  });

  await env.onStartup();
  assert.equal(env.notification(breakNotifId(task.id, 'end', breakEnd)), undefined);
  await env.save({ settings: { timeOverride: timeOverride(new Date(breakEnd).getHours() * 60 + new Date(breakEnd).getMinutes()) } });
  assert.ok(env.notification(breakNotifId(task.id, 'end', breakEnd)), 'moving to break end shows the resume notification');

  await env.save({ settings: { timeOverride: timeOverride(new Date(taskEnd).getHours() * 60) } });
  assert.ok(env.notification(taskNotifId(task.id, 'end')), 'moving to task end shows the task notification');
});

scenario('Time tools: countdown that hit zero while the browser was closed is delivered once on startup', async () => {
  const t0 = baseTime();
  const env = createEnv(t0);
  env.seed({ tasks: [], settings: {}, countdown: { endsAt: t0 - MIN, remaining: 0, alarmActive: false, dismissed: false } });
  await env.onStartup();
  const notif = env.notification(COUNTDOWN_NOTIF);
  assert.ok(notif, 'missed completion alert is shown after restart');
  assert.equal(notif.title, 'Timer complete');
  assert.equal(env.countdown().endsAt, null, 'timer no longer stuck at 00:00:00');
  await env.onStartup();
  env.advance(MIN);
  await env.fireAllDue();
  assert.equal(env.notificationsAll().size, 1, 'the missed alert is delivered exactly once');
});

// ---------------------------------------------------------------------------
// Calendar task start
// ---------------------------------------------------------------------------

scenario('Task start: scheduled task alerts at start time; Start now activates it', async () => {
  const t0 = baseTime();
  const env = createEnv(t0);
  const task = makeTask({ status: 'scheduled', start: isoAt(t0 + 30 * MIN), end: isoAt(t0 + 90 * MIN) });
  env.seed({ tasks: [task], settings: {}, countdown: { endsAt: null } });
  await env.onInstalled();

  assert.ok(env.alarmByName(`task-start-${task.id}`), 'start alarm scheduled for the future start time');
  assert.equal(env.alarmByName(`task-end-${task.id}`), undefined, 'a never-started task gets no finish alert');

  env.advance(30 * MIN);
  await env.fireAllDue();
  const id = taskNotifId(task.id, 'start');
  const notif = env.notification(id);
  assert.ok(notif, 'start alert appears at the scheduled start time');
  assert.equal(notif.title, task.title, 'alert displays the task title');
  assert.deepEqual(notif.buttons, [{ title: 'Start now' }, { title: 'Delay' }]);

  await env.clickButton(id, 0);
  assert.equal(env.task(task.id).status, 'active', 'Start now makes the task active');
  assert.equal(env.notification(id), undefined, 'alert removed after acting on it');
  assert.ok(env.alarmByName(`task-end-${task.id}`), 'finish alarm now armed for the started task');
});

scenario('Task start: Delay keeps the task scheduled, silent, non-recurring, and startable manually', async () => {
  const t0 = baseTime();
  const env = createEnv(t0);
  const task = makeTask({ status: 'scheduled', start: isoAt(t0 + 30 * MIN), end: isoAt(t0 + 90 * MIN) });
  env.seed({ tasks: [task], settings: {}, countdown: { endsAt: null } });
  await env.onInstalled();
  env.advance(30 * MIN);
  await env.fireAllDue();

  await env.clickButton(taskNotifId(task.id, 'start'), 1); // Delay
  const delayed = env.task(task.id);
  assert.equal(delayed.delayed, true, 'Delay marks the task delayed');
  assert.equal(delayed.status, 'scheduled', 'the task remains scheduled');
  assert.equal(env.notificationsAll().size, 0, 'the alert is removed after Delay');
  assert.deepEqual(env.alarmsAll().filter(a => a.name.includes(task.id)), [], 'no alarms keep popping for a delayed task');
  noRepeatingAlarms(env);

  env.advance(2 * HOUR); // far past the original finish time
  await env.fireAllDue();
  assert.equal(env.notificationsAll().size, 0, 'Delaying creates no recurring popups (and no finish alert for a task that never ran)');

  await env.send({ type: 'TASK_ACTION', taskId: task.id, action: 'start' }); // manual start from the popup
  const started = env.task(task.id);
  assert.equal(started.status, 'active');
  assert.equal(started.delayed, false);
  const duration = new Date(started.end).getTime() - new Date(started.start).getTime();
  assert.equal(duration, 60 * MIN, 'manual start keeps the original duration');
  assert.ok(env.alarmByName(`task-end-${task.id}`), 'finish alert armed again after manual start');
});

// ---------------------------------------------------------------------------
// Calendar task finish
// ---------------------------------------------------------------------------

scenario('Task finish: Extend keeps the task growing, pushes later tasks back, and never re-alerts', async () => {
  const t0 = baseTime();
  const env = createEnv(t0);
  const early = makeTask({ title: 'Early task', status: 'active', start: isoAt(t0 - HOUR), end: isoAt(t0 + 10 * MIN) });
  const later = makeTask({ title: 'Later task', status: 'scheduled', start: isoAt(t0 + 30 * MIN), end: isoAt(t0 + 40 * MIN) });
  env.seed({ tasks: [early, later], settings: {}, countdown: { endsAt: null } });
  await env.onInstalled();
  assert.ok(env.alarmByName(`task-end-${early.id}`));
  assert.equal(env.alarmByName('task-extension-tick'), undefined, 'no extension tick until something is extended');

  env.advance(10 * MIN);
  await env.fireAllDue();
  assert.equal(env.task(early.id).status, 'extended', 'finish time reached marks the task extended');
  const notif = env.notification(taskNotifId(early.id, 'end'));
  assert.ok(notif, 'finish alert appears when the finish time passes');
  assert.equal(notif.title, early.title, 'finish alert displays the task title');
  assert.deepEqual(notif.buttons, [{ title: 'Extend' }, { title: 'Finish' }]);
  const tick = env.alarmByName('task-extension-tick');
  assert.ok(tick, 'extension tick armed while a task is extended');
  assert.equal(tick.period, undefined, 'tick is a one-shot (Chrome would clamp a 1-minute period)');

  await env.clickButton(taskNotifId(early.id, 'end'), 0); // Extend
  assert.equal(env.task(early.id).status, 'extended');
  assert.equal(env.notificationsAll().size, 0, 'Extend clears the alert');
  assert.equal(env.alarmByName(`task-end-${early.id}`), undefined, 'Extend never re-alerts at a fixed interval');

  env.advance(10 * MIN);
  await env.fireAllDue(); // tick fires
  assert.equal(env.task(later.id).start, later.start, 'free time is used up before later tasks move');
  assert.equal(env.notificationsAll().size, 0, 'extension growth creates no popups');

  env.advance(15 * MIN);
  await env.fireAllDue();
  const shifted = env.task(later.id);
  assert.equal(new Date(shifted.start).getTime(), t0 + 35 * MIN, 'later task pushed back by the extension');
  assert.equal(new Date(shifted.end).getTime(), t0 + 45 * MIN);
  assert.ok(env.alarmByName('task-extension-tick'), 'tick re-arms for the next minute');
  assert.deepEqual([...env.notificationsAll().keys()], [taskNotifId(later.id, 'waiting')], 'the reached task alerts once');
  noRepeatingAlarms(env);
});

scenario('Task finish: a finished task given a later end is active again and asks at that end', async () => {
  const t0 = baseTime();
  for (const button of [0, 1]) {
    const env = createEnv(t0);
    const task = makeTask({ status: 'active', start: isoAt(t0 - HOUR), end: isoAt(t0) });
    env.seed({ tasks: [task], settings: {}, countdown: { endsAt: null } });
    await env.onInstalled();
    await env.send({ type: 'TASK_ACTION', taskId: task.id, action: 'finish' });
    env.advance(5 * MIN);
    // The same change the task editor saves.
    const edited = { ...env.task(task.id), end: isoAt(t0 + 20 * MIN) };
    applyReopen(edited, env.clock.now);
    edited.reminded = { ...edited.reminded, end: false };
    await env.save({ tasks: [edited] });
    assert.equal(env.task(task.id).status, 'active');
    assert.equal(env.task(task.id).actualEnd, undefined);
    env.advance(15 * MIN);
    await env.fireAllDue();
    const id = taskNotifId(task.id, 'end');
    assert.deepEqual(env.notification(id)?.buttons.map(item => item.title), ['Extend', 'Finish']);
    await env.clickButton(id, button);
    assert.equal(env.task(task.id).status, button ? 'completed' : 'extended');
  }
});

scenario('Task finish: Finish completes the task and clears all alerts and alarms', async () => {
  const t0 = baseTime();
  const env = createEnv(t0);
  const task = makeTask({ status: 'active', start: isoAt(t0 - HOUR), end: isoAt(t0 + 10 * MIN) });
  env.seed({ tasks: [task], settings: {}, countdown: { endsAt: null } });
  await env.onInstalled();
  env.advance(10 * MIN);
  await env.fireAllDue();
  await env.clickButton(taskNotifId(task.id, 'end'), 1); // Finish
  const done = env.task(task.id);
  assert.equal(done.status, 'completed');
  assert.ok(done.actualEnd, 'actual end recorded');
  assert.equal(env.notificationsAll().size, 0);
  assert.deepEqual(env.alarmsAll().filter(a => a.name.includes(task.id)), []);
});

scenario('Task finish: future breaks are removed and overlapping breaks stop at completion', async () => {
  const t0 = baseTime();
  const env = createEnv(t0);
  const task = makeTask({
    status: 'active',
    start: isoAt(t0 - HOUR),
    end: isoAt(t0 + HOUR),
    breaks: [
      { start: isoAt(t0 - 5 * MIN), end: isoAt(t0 + 5 * MIN) },
      { start: isoAt(t0 + 10 * MIN), end: isoAt(t0 + 15 * MIN) }
    ],
    actualBreaks: [
      { start: isoAt(t0 - 5 * MIN), end: isoAt(t0 + 5 * MIN) },
      { start: isoAt(t0 + 10 * MIN), end: isoAt(t0 + 15 * MIN) }
    ]
  });
  env.seed({ tasks: [task], settings: {}, countdown: { endsAt: null } });

  await env.send({ type: 'TASK_ACTION', taskId: task.id, action: 'finish' });

  const done = env.task(task.id);
  assert.deepEqual(done.breaks, [{ start: isoAt(t0 - 5 * MIN), end: isoAt(t0) }]);
  assert.deepEqual(done.actualBreaks, [{ start: isoAt(t0 - 5 * MIN), end: isoAt(t0) }]);
});

scenario('Popup task action waits for background completion before acknowledging', async () => {
  const t0 = baseTime();
  const env = createEnv(t0);
  const task = makeTask({ status: 'active', start: isoAt(t0 - HOUR), end: isoAt(t0 + HOUR) });
  env.seed({ tasks: [task], settings: {}, countdown: { endsAt: null } });

  const response = await env.send({ type: 'TASK_ACTION', taskId: task.id, action: 'finish' });

  assert.deepEqual(response, { ok: true });
  assert.equal(env.task(task.id).status, 'completed', 'the completion is stored before the popup receives success');
});

scenario('Task finish: a task paused mid-break still gets the finish alert and stays paused', async () => {
  const t0 = baseTime();
  const env = createEnv(t0);
  const breakStart = t0 + 10 * MIN;
  const breakEnd = t0 + 40 * MIN;
  const task = makeTask({
    status: 'active',
    start: isoAt(t0 - HOUR),
    end: isoAt(t0 + 30 * MIN),
    breaks: [{ start: isoAt(breakStart), end: isoAt(breakEnd) }]
  });
  env.seed({ tasks: [task], settings: {}, countdown: { endsAt: null } });
  await env.onInstalled();

  env.advance(10 * MIN);
  await env.fireAllDue();
  await env.clickButton(breakNotifId(task.id, 'start', breakStart), 0); // Begin
  assert.equal(env.task(task.id).status, 'paused');
  assert.ok(env.alarmByName(`task-end-${task.id}`), 'finish alarm survives the pause so the finish time still alerts');

  env.advance(20 * MIN); // finish time reached while on break
  await env.fireAllDue();
  const notif = env.notification(taskNotifId(task.id, 'end'));
  assert.ok(notif, 'finish alert shown while paused (a paused task is unfinished)');
  assert.equal(env.task(task.id).status, 'paused', 'the alert does not kick the task out of its break');
  assert.equal(env.task(task.id).endReached, true);

  env.advance(10 * MIN); // scheduled break end reached
  await env.fireAllDue();
  const resume = env.notification(breakNotifId(task.id, 'end', breakEnd));
  assert.ok(resume, 'break-end alert appears while paused');
  await env.clickButton(breakNotifId(task.id, 'end', breakEnd), 0); // Resume
  assert.equal(env.task(task.id).status, 'extended', 'resuming after the finish time makes the task extended');
  assert.ok(env.notification(taskNotifId(task.id, 'end')), 'the Extend/Finish alert stays available after resuming');

  await env.clickButton(taskNotifId(task.id, 'end'), 1); // Finish
  assert.equal(env.task(task.id).status, 'completed');
  assert.equal(env.notificationsAll().size, 0);
  assert.deepEqual(env.alarmsAll().filter(a => a.name.includes(task.id)), []);
});

// ---------------------------------------------------------------------------
// Scheduled task breaks
// ---------------------------------------------------------------------------

scenario('Breaks: start alert (Begin/Cancel) pauses the task; end alert (Resume/Snooze) is keyed by the break end', async () => {
  const t0 = baseTime();
  const env = createEnv(t0);
  const breakStart = t0 + 20 * MIN;
  const breakEnd = t0 + 30 * MIN;
  const task = makeTask({
    status: 'active',
    start: isoAt(t0 - HOUR),
    end: isoAt(t0 + 2 * HOUR),
    breaks: [{ start: isoAt(breakStart), end: isoAt(breakEnd) }]
  });
  env.seed({ tasks: [task], settings: {}, countdown: { endsAt: null } });
  await env.onInstalled();

  assert.ok(env.alarmByName(`task-break-start-${task.id}-${breakStart}`), 'break-start alarm');
  assert.ok(env.alarmByName(`task-break-end-${task.id}-${breakEnd}`), 'break-end alarm keyed by the break end time');
  assert.equal(env.alarmByName(`task-break-end-${task.id}-${breakStart}`), undefined, 'break-end alarm must not be keyed by the start time');

  env.advance(20 * MIN);
  await env.fireAllDue();
  const startNotif = env.notification(breakNotifId(task.id, 'start', breakStart));
  assert.ok(startNotif, 'break-start alert at the scheduled break time');
  assert.equal(startNotif.message, "It's time to take a break");
  assert.deepEqual(startNotif.buttons, [{ title: 'Begin' }, { title: 'Cancel' }]);

  await env.clickButton(breakNotifId(task.id, 'start', breakStart), 0); // Begin
  const paused = env.task(task.id);
  assert.equal(paused.status, 'paused', 'Begin starts the break (pauses the task)');
  assert.ok(paused.pausedAt, 'pause timestamp recorded');
  assert.equal(env.notification(breakNotifId(task.id, 'start', breakStart)), undefined);

  env.advance(10 * MIN);
  await env.fireAllDue();
  const endNotif = env.notification(breakNotifId(task.id, 'end', breakEnd));
  assert.ok(endNotif, 'break-end alert at the scheduled end');
  assert.equal(endNotif.title, `Time to resume ${task.title}`);
  assert.deepEqual(endNotif.buttons, [{ title: 'Resume' }, { title: 'Snooze' }]);
});

scenario('Breaks: Cancel removes that break from the schedule', async () => {
  const t0 = baseTime();
  const env = createEnv(t0);
  const breakStart = t0 + 10 * MIN;
  const breakEnd = t0 + 20 * MIN;
  const task = makeTask({
    status: 'active',
    start: isoAt(t0 - HOUR),
    end: isoAt(t0 + 2 * HOUR),
    breaks: [
      { start: isoAt(breakStart), end: isoAt(breakEnd) },
      { start: isoAt(t0 + 90 * MIN), end: isoAt(t0 + 100 * MIN) }
    ]
  });
  env.seed({ tasks: [task], settings: {}, countdown: { endsAt: null } });
  await env.onInstalled();
  env.advance(10 * MIN);
  await env.fireAllDue();

  await env.clickButton(breakNotifId(task.id, 'start', breakStart), 1); // Cancel
  const updated = env.task(task.id);
  assert.equal(updated.status, 'active', 'Cancel does not start the break');
  assert.equal(updated.breaks.length, 1, 'that break removed from the task schedule');
  assert.equal(new Date(updated.breaks[0].start).getTime(), t0 + 90 * MIN, 'the other break survives');
  assert.equal(env.notification(breakNotifId(task.id, 'start', breakStart)), undefined);
  assert.equal(env.alarmByName(`task-break-start-${task.id}-${breakStart}`), undefined);
  assert.equal(env.alarmByName(`task-break-end-${task.id}-${breakEnd}`), undefined);
  assert.ok(env.alarmByName(`task-break-start-${task.id}-${t0 + 90 * MIN}`), 'remaining break alarms stay scheduled');
});

scenario('Breaks: Snooze repeats the same alert every 5 minutes via self-re-arming one-shots until Resume', async () => {
  const t0 = baseTime();
  const env = createEnv(t0);
  const breakStart = t0 + 10 * MIN;
  const breakEnd = t0 + 20 * MIN;
  const task = makeTask({
    status: 'active',
    start: isoAt(t0 - HOUR),
    end: isoAt(t0 + 2 * HOUR),
    breaks: [{ start: isoAt(breakStart), end: isoAt(breakEnd) }]
  });
  env.seed({ tasks: [task], settings: {}, countdown: { endsAt: null } });
  await env.onInstalled();
  env.advance(10 * MIN);
  await env.fireAllDue();
  await env.clickButton(breakNotifId(task.id, 'start', breakStart), 0); // Begin
  env.advance(10 * MIN);
  await env.fireAllDue(); // break end alert

  await env.clickButton(breakNotifId(task.id, 'end', breakEnd), 1); // Snooze
  assert.equal(env.task(task.id).status, 'paused', 'Snooze continues the break');
  assert.equal(env.notification(breakNotifId(task.id, 'end', breakEnd)), undefined, 'current alert cleared until the next snooze');
  const snooze = env.alarmByName(`task-break-snooze-${task.id}-${breakEnd}`);
  assert.ok(snooze, 'snooze alarm armed');
  assert.equal(snooze.when, t0 + 25 * MIN, 'next alert in 5 minutes');
  assert.equal(snooze.period, undefined, 'one-shot: Chrome would clamp a 5-minute repeating alarm to 30 minutes');

  for (const rounds of [1, 2]) {
    env.advance(5 * MIN);
    await env.fireAllDue();
    assert.ok(env.notification(breakNotifId(task.id, 'end', breakEnd)), `snooze alert fires again after 5 minutes (round ${rounds})`);
    assert.equal(env.alarmByName(`task-break-snooze-${task.id}-${breakEnd}`).when, t0 + (25 + 5 * rounds) * MIN, 'next snooze re-armed');
  }

  await env.clickButton(breakNotifId(task.id, 'end', breakEnd), 0); // Resume
  assert.equal(env.task(task.id).status, 'active', 'Resume returns the task to active work');
  assert.equal(env.notification(breakNotifId(task.id, 'end', breakEnd)), undefined, 'alert cleared on Resume');
  assert.equal(env.alarmByName(`task-break-snooze-${task.id}-${breakEnd}`), undefined, 'snoozing stops on Resume');
  assert.equal(env.task(task.id).breaks.length, 0, 'the taken break replaces the scheduled one');
  assert.equal(env.task(task.id).actualBreaks.length, 1, 'the taken break is recorded separately');
  noRepeatingAlarms(env);
});

scenario('Breaks: end/snooze alerts respect status (never for completed or delayed tasks)', async () => {
  const t0 = baseTime();
  const env = createEnv(t0);
  const breakStart = t0 + 10 * MIN;
  const breakEnd = t0 + 20 * MIN;
  const delayedTask = makeTask({
    status: 'active',
    delayed: true,
    start: isoAt(t0 - HOUR),
    end: isoAt(t0 + 2 * HOUR),
    breaks: [{ start: isoAt(breakStart), end: isoAt(breakEnd) }]
  });
  const scheduledTask = makeTask({
    status: 'scheduled',
    start: isoAt(t0 + 5 * MIN),
    end: isoAt(t0 + 2 * HOUR),
    breaks: [{ start: isoAt(breakStart), end: isoAt(breakEnd) }]
  });
  env.seed({ tasks: [delayedTask, scheduledTask], settings: {}, countdown: { endsAt: null } });
  await env.onInstalled();

  await env.send({ type: 'TASK_ACTION', taskId: delayedTask.id, action: 'delay' });
  env.advance(20 * MIN);
  await env.fireAllDue();
  const breakNotifs = [...env.notificationsAll().keys()].filter(id => id.includes('-break-'));
  assert.deepEqual(breakNotifs, [], 'no break alerts for delayed or not-yet-active tasks');
  assert.equal(env.task(scheduledTask.id).start, env.task(delayedTask.id).end, 'the scheduled task waits behind the delayed one');
});

// ---------------------------------------------------------------------------
// Catch-up after restart and stale-alert hygiene
// ---------------------------------------------------------------------------

scenario('Startup catch-up: missed start, finish (active and paused), and break-start alerts are delivered', async () => {
  const t0 = baseTime();
  const env = createEnv(t0);
  const missedStart = makeTask({ status: 'scheduled', start: isoAt(t0 - 10 * MIN), end: isoAt(t0 + 50 * MIN) });
  const missedFinish = makeTask({ status: 'active', start: isoAt(t0 - HOUR), end: isoAt(t0 - 5 * MIN) });
  const pausedOverFinish = makeTask({ status: 'paused', start: isoAt(t0 - HOUR), end: isoAt(t0 - 2 * MIN), pausedAt: isoAt(t0 - 8 * MIN) });
  const missedBreak = makeTask({
    status: 'active',
    start: isoAt(t0 - HOUR),
    end: isoAt(t0 + 2 * HOUR),
    breaks: [{ start: isoAt(t0 - 5 * MIN), end: isoAt(t0 + 5 * MIN) }]
  });
  env.seed({ tasks: [missedFinish], settings: {}, countdown: { endsAt: null } });
  await env.onStartup();
  const pausedEnv = createEnv(t0); // separate, because only one task can be in progress
  pausedEnv.seed({ tasks: [pausedOverFinish], settings: {}, countdown: { endsAt: null } });
  await pausedEnv.onStartup();
  const breakEnv = createEnv(t0);
  breakEnv.seed({ tasks: [missedBreak], settings: {}, countdown: { endsAt: null } });
  await breakEnv.onStartup();
  const idle = createEnv(t0); // nothing in progress, so the missed task keeps its time
  idle.seed({ tasks: [missedStart], settings: {}, countdown: { endsAt: null } });
  await idle.onStartup();

  assert.ok(idle.notification(taskNotifId(missedStart.id, 'start')), 'missed start alert');
  assert.equal(idle.task(missedStart.id).status, 'scheduled', 'a never-started task stays scheduled');
  assert.ok(env.notification(taskNotifId(missedFinish.id, 'end')), 'missed finish alert');
  assert.equal(env.task(missedFinish.id).status, 'extended');
  assert.ok(pausedEnv.notification(taskNotifId(pausedOverFinish.id, 'end')), 'missed finish alert reaches a paused task too');
  assert.equal(pausedEnv.task(pausedOverFinish.id).status, 'paused', 'paused task stays paused');
  assert.equal(pausedEnv.task(pausedOverFinish.id).endReached, true);
  assert.ok(breakEnv.notification(breakNotifId(missedBreak.id, 'start', t0 - 5 * MIN)), 'missed break-start alert inside the break window');
  noRepeatingAlarms(env);
});

scenario('Hygiene: alerts for tasks finished, started, resumed, or deleted from the app UI are cleared', async () => {
  const t0 = baseTime();

  { // start alert cleared when the task is started from the popup (storage-only path)
    const env = createEnv(t0);
    const task = makeTask({ status: 'scheduled', start: isoAt(t0 + 5 * MIN), end: isoAt(t0 + 60 * MIN) });
    env.seed({ tasks: [task], settings: {}, countdown: { endsAt: null } });
    await env.onInstalled();
    env.advance(5 * MIN);
    await env.fireAllDue();
    assert.ok(env.notification(taskNotifId(task.id, 'start')));
    await env.save({ tasks: [{ ...task, status: 'active' }] });
    assert.equal(env.notification(taskNotifId(task.id, 'start')), undefined, 'stale start alert pruned after manual start');
  }

  { // finish alert cleared when the task is finished from the app editor
    const env = createEnv(t0);
    const task = makeTask({ status: 'active', start: isoAt(t0 - HOUR), end: isoAt(t0 + 5 * MIN) });
    env.seed({ tasks: [task], settings: {}, countdown: { endsAt: null } });
    await env.onInstalled();
    env.advance(5 * MIN);
    await env.fireAllDue();
    assert.ok(env.notification(taskNotifId(task.id, 'end')));
    await env.save({ tasks: [{ ...task, status: 'completed', actualEnd: isoAt(t0 + 6 * MIN) }] });
    assert.equal(env.notification(taskNotifId(task.id, 'end')), undefined, 'stale finish alert pruned after manual finish');
  }

  { // alerts cleared when the task is deleted
    const env = createEnv(t0);
    const task = makeTask({ status: 'scheduled', start: isoAt(t0 + 5 * MIN), end: isoAt(t0 + 60 * MIN) });
    env.seed({ tasks: [task], settings: {}, countdown: { endsAt: null } });
    await env.onInstalled();
    env.advance(5 * MIN);
    await env.fireAllDue();
    assert.ok(env.notification(taskNotifId(task.id, 'start')));
    await env.save({ tasks: [] });
    assert.equal(env.notificationsAll().size, 0, 'alerts for deleted tasks are pruned');
  }

  { // break-end alert cleared when the task is resumed from the app editor
    const env = createEnv(t0);
    const breakStart = t0 + 5 * MIN;
    const breakEnd = t0 + 15 * MIN;
    const task = makeTask({
      status: 'active',
      start: isoAt(t0 - HOUR),
      end: isoAt(t0 + 2 * HOUR),
      breaks: [{ start: isoAt(breakStart), end: isoAt(breakEnd) }]
    });
    env.seed({ tasks: [task], settings: {}, countdown: { endsAt: null } });
    await env.onInstalled();
    env.advance(5 * MIN);
    await env.fireAllDue();
    await env.clickButton(breakNotifId(task.id, 'start', breakStart), 0); // Begin
    env.advance(10 * MIN);
    await env.fireAllDue();
    assert.ok(env.notification(breakNotifId(task.id, 'end', breakEnd)));
    await env.save({ tasks: [{ ...task, status: 'active', pausedAt: null, breaks: [...task.breaks, { start: isoAt(t0 + 5 * MIN), end: isoAt(t0 + 15 * MIN) }] }] });
    assert.equal(env.notification(breakNotifId(task.id, 'end', breakEnd)), undefined, 'stale break-end alert pruned after manual resume');
  }
});

scenario('Silent mode suppresses alerts, clears ones already shown, and rebuilding restores them', async () => {
  const t0 = baseTime();
  const env = createEnv(t0);
  const task = makeTask({ status: 'scheduled', start: isoAt(t0 + 15 * MIN), end: isoAt(t0 + 60 * MIN) });
  env.seed({ tasks: [task], settings: {}, countdown: { endsAt: t0 + 10 * MIN } });
  await env.onInstalled();
  env.advance(10 * MIN);
  await env.fireAllDue();
  assert.ok(env.notification(COUNTDOWN_NOTIF), 'alert shown while sound mode is on');

  await env.save({ settings: { silentNotifications: true } });
  assert.equal(env.notificationsAll().size, 0, 'enabling silent mode clears visible alerts');
  env.advance(2 * MIN); // still before the task's start time
  await env.fireAllDue();
  assert.equal(env.notificationsAll().size, 0, 'silent mode suppresses new alerts');

  await env.save({ settings: { silentNotifications: false } });
  assert.ok(env.alarmByName(`task-start-${task.id}`), 'alarms rebuilt when silent mode is turned off');
  env.advance(3 * MIN);
  await env.fireAllDue();
  assert.ok(env.notification(taskNotifId(task.id, 'start')), 'alerts resume after silent mode is turned off');
});

scenario('Night rollover: calendar tasks and their alerts are cleared', async () => {
  const t0 = baseTime();
  const env = createEnv(t0);
  const task = makeTask({ status: 'active', start: isoAt(t0 - HOUR), end: isoAt(t0 + 30 * MIN) });
  const staleTask = makeTask({ status: 'scheduled', start: isoAt(t0 - HOUR), end: isoAt(t0 - 30 * MIN) });
  env.seed({ tasks: [task, staleTask], settings: {}, countdown: { endsAt: null } });
  await env.onInstalled();
  env.advance(30 * MIN);
  await env.fireAllDue();
  assert.equal(env.task(task.id).status, 'extended');
  assert.ok(env.alarmByName('midnight-task-cleanup'));

  env.advance(11 * HOUR); // to local midnight
  await env.fireAllDue();
  assert.deepEqual(env.tasks(), [], 'all calendar tasks are removed at midnight');
  assert.equal(env.notification(taskNotifId(task.id, 'end')), undefined, 'active task alert is cleared');
  assert.equal(env.notification(taskNotifId(staleTask.id, 'start')), undefined, 'scheduled task alert is cleared');
  const midnight = env.alarmByName('midnight-task-cleanup');
  assert.ok(midnight && midnight.when > env.clock.now, 'next midnight re-armed');
  noRepeatingAlarms(env);
});

scenario('Missed midnight: tasks from an earlier day are removed at startup without alerts', async () => {
  const t0 = baseTime();
  const env = createEnv(t0);
  const old = makeTask({ status: 'scheduled', start: isoAt(t0), end: isoAt(t0 + HOUR) });
  env.seed({ tasks: [old], settings: {}, countdown: { endsAt: null }, notes: ['kept'] });
  env.advance(20 * HOUR);
  const today = makeTask({ status: 'scheduled', start: isoAt(env.clock.now + HOUR), end: isoAt(env.clock.now + 2 * HOUR) });
  env.seed({ tasks: [old, today] });
  await env.onStartup();
  assert.deepEqual(env.tasks().map(task => task.id), [today.id], 'only the earlier day is removed');
  assert.equal(env.notificationsAll().size, 0, 'no alerts for removed tasks');
  assert.ok(env.alarmByName(`task-start-${today.id}`), 'today is still scheduled');
});

scenario('Breaks: no resume alert when the scheduled break was never begun', async () => {
  const t0 = baseTime();
  const env = createEnv(t0);
  const end = t0 + 20 * MIN;
  const task = makeTask({ status: 'active', start: isoAt(t0 - HOUR), end: isoAt(t0 + HOUR), breaks: [{ start: isoAt(t0 + 10 * MIN), end: isoAt(end) }] });
  env.seed({ tasks: [task], settings: {}, countdown: { endsAt: null } });
  await env.onInstalled();
  env.advance(20 * MIN);
  await env.fireAllDue();
  assert.equal(env.notification(breakNotifId(task.id, 'end', end)), undefined);
});

scenario('Overdue task: moves after the task being worked on and alerts again there', async () => {
  const t0 = baseTime();
  const env = createEnv(t0);
  const overdue = makeTask({ status: 'scheduled', reminded: { start: true }, start: isoAt(t0 - 15 * MIN), end: isoAt(t0 + 30 * MIN) });
  const working = makeTask({ status: 'scheduled', delayed: true, start: isoAt(t0 - HOUR), end: isoAt(t0) });
  env.seed({ tasks: [overdue, working], settings: {}, countdown: { endsAt: null } });
  await env.onInstalled();
  assert.equal(env.task(overdue.id).start, overdue.start, 'stays put while nothing is in progress');
  await env.send({ type: 'TASK_ACTION', taskId: working.id, action: 'start' });
  assert.equal(env.task(overdue.id).start, isoAt(t0 + HOUR));
  assert.equal(env.task(overdue.id).end, isoAt(t0 + HOUR + 45 * MIN));
  env.advance(HOUR);
  await env.fireAllDue();
  assert.ok(env.notification(taskNotifId(overdue.id, 'waiting')), 'alerts at its new start');
  await env.dismiss(taskNotifId(overdue.id, 'waiting'));
  env.advance(5 * MIN);
  await env.fireAllDue();
  assert.equal(env.task(overdue.id).start, isoAt(t0 + HOUR + 5 * MIN), 'keeps moving while the current task runs over');
  assert.equal(env.notification(taskNotifId(overdue.id, 'waiting')), undefined, 'without repeating the alert every minute');
});

scenario('Silent mode keeps scheduling without alerts', async () => {
  const t0 = baseTime();
  const env = createEnv(t0);
  const task = makeTask({ status: 'active', start: isoAt(t0 - HOUR), end: isoAt(t0 + 10 * MIN) });
  const later = makeTask({ status: 'scheduled', start: isoAt(t0 + 15 * MIN), end: isoAt(t0 + 45 * MIN) });
  env.seed({ tasks: [task, later], settings: { silentNotifications: true }, countdown: { endsAt: t0 + 5 * MIN } });
  await env.onInstalled();
  env.advance(10 * MIN);
  await env.fireAllDue();
  assert.equal(env.task(task.id).status, 'extended');
  assert.equal(env.countdown().endsAt, null, 'the timer still completes');
  env.advance(10 * MIN);
  await env.fireAllDue();
  assert.equal(env.task(later.id).start, isoAt(t0 + 20 * MIN), 'later tasks are still pushed');
  assert.equal(env.notificationsAll().size, 0);
});

scenario('Task finish: Extend during a break keeps the break running and pushes later tasks', async () => {
  const t0 = baseTime();
  const env = createEnv(t0);
  const task = makeTask({ status: 'paused', pausedAt: isoAt(t0), start: isoAt(t0 - HOUR), end: isoAt(t0 + 10 * MIN) });
  const later = makeTask({ status: 'scheduled', start: isoAt(t0 + 15 * MIN), end: isoAt(t0 + 45 * MIN) });
  env.seed({ tasks: [task, later], settings: {}, countdown: { endsAt: null } });
  await env.onInstalled();
  env.advance(10 * MIN);
  await env.fireAllDue();
  await env.clickButton(taskNotifId(task.id, 'end'), 0); // Extend
  assert.equal(env.task(task.id).status, 'paused', 'still on the break');
  assert.equal(env.task(task.id).pausedAt, isoAt(t0));
  assert.equal(env.notification(taskNotifId(task.id, 'end')), undefined);

  env.advance(10 * MIN);
  await env.fireAllDue();
  assert.equal(env.task(later.id).start, isoAt(t0 + 20 * MIN), 'the extended break pushes the later task');
  await env.send({ type: 'TASK_ACTION', taskId: task.id, action: 'resume' });
  assert.equal(env.task(task.id).status, 'extended');
  assert.deepEqual(env.task(task.id).actualBreaks, [{ start: isoAt(t0), end: isoAt(t0 + 20 * MIN) }], 'the whole break is recorded');
});

scenario('Task start: starting late moves the task and its breaks to the actual start', async () => {
  const t0 = baseTime();
  const env = createEnv(t0);
  const task = makeTask({ status: 'scheduled', delayed: true, start: isoAt(t0 - 20 * MIN), end: isoAt(t0 + 40 * MIN), breaks: [{ start: isoAt(t0 + 10 * MIN), end: isoAt(t0 + 20 * MIN) }] });
  const later = makeTask({ status: 'scheduled', start: isoAt(t0 + 45 * MIN), end: isoAt(t0 + 75 * MIN) });
  env.seed({ tasks: [task, later], settings: {}, countdown: { endsAt: null } });
  await env.onInstalled();
  await env.send({ type: 'TASK_ACTION', taskId: task.id, action: 'start' });
  const started = env.task(task.id);
  assert.equal(started.start, isoAt(t0), 'waiting time is not counted as work');
  assert.equal(started.end, isoAt(t0 + 60 * MIN));
  assert.deepEqual(started.breaks, [{ start: isoAt(t0 + 30 * MIN), end: isoAt(t0 + 40 * MIN) }]);
  assert.equal(env.task(later.id).start, isoAt(t0 + 60 * MIN), 'the next task no longer overlaps');
});

scenario('Task start: a late start near midnight is cut at the end of the day, not lost', async () => {
  const t0 = baseTime() + 10 * HOUR; // 23:00
  const env = createEnv(t0);
  const task = makeTask({ status: 'scheduled', delayed: true, start: isoAt(t0 - 3 * HOUR), end: isoAt(t0 - HOUR) });
  env.seed({ tasks: [task], settings: {}, countdown: { endsAt: null } });
  await env.onInstalled();
  await env.send({ type: 'TASK_ACTION', taskId: task.id, action: 'start' });
  assert.equal(env.task(task.id).status, 'active');
  assert.equal(env.task(task.id).end, isoAt(t0 + HOUR - 1));
});

scenario('Open workspace: switches to the open tab in any window, otherwise opens one', async () => {
  const env = createEnv(baseTime());
  env.setContexts([{ tabId: 3, windowId: 1, documentUrl: 'chrome-extension://offline-workspace/popup.html' }]);
  assert.deepEqual(await env.send({ type: 'OPEN_WORKSPACE' }), { ok: true });
  assert.equal(env.tabsOpened().length, 1, 'other extension pages do not count');
  env.setContexts([{ tabId: 7, windowId: 2, documentUrl: 'chrome-extension://offline-workspace/app.html' }]);
  await env.send({ type: 'OPEN_WORKSPACE' });
  assert.equal(env.tabsOpened().length, 1, 'no second tab');
  assert.deepEqual(env.focused(), [{ tabId: 7, active: true }, { windowId: 2, focused: true }]);
  env.setContexts([{ tabId: 7, windowId: 2, documentUrl: 'chrome-extension://offline-workspace/app.html' }], 'minimized');
  await env.send({ type: 'OPEN_WORKSPACE' });
  assert.deepEqual(env.focused().at(-1), { windowId: 2, state: 'normal', focused: true }, 'a minimised window is restored');
});

scenario('Task finish: a task that has not started cannot be finished', async () => {
  const t0 = baseTime();
  const env = createEnv(t0);
  const task = makeTask({ status: 'scheduled', start: isoAt(t0 + HOUR), end: isoAt(t0 + 2 * HOUR) });
  env.seed({ tasks: [task], settings: {}, countdown: { endsAt: null } });
  await env.onInstalled();
  await env.send({ type: 'TASK_ACTION', taskId: task.id, action: 'finish' });
  assert.equal(env.task(task.id).status, 'scheduled');
  assert.equal(env.task(task.id).start, task.start);
});

scenario('Task finish: an extended task given a later end alerts again at that time', async () => {
  const t0 = baseTime();
  const env = createEnv(t0);
  const task = makeTask({ status: 'extended', reminded: { end: true }, start: isoAt(t0 - HOUR), end: isoAt(t0 - 10 * MIN) });
  const later = makeTask({ status: 'scheduled', start: isoAt(t0 + 10 * MIN), end: isoAt(t0 + 40 * MIN) });
  env.seed({ tasks: [task, later], settings: {}, countdown: { endsAt: null } });
  await env.onInstalled();
  await env.save({ tasks: [{ ...task, status: 'active', end: isoAt(t0 + 20 * MIN), reminded: { end: false } }, later] });
  assert.equal(env.task(later.id).start, isoAt(t0 + 20 * MIN), 'the next task moves behind the new end');
  assert.equal(env.alarmByName('task-extension-tick'), undefined, 'no longer running over');
  env.advance(20 * MIN);
  await env.fireAllDue();
  assert.deepEqual(env.notification(taskNotifId(task.id, 'end')).buttons, [{ title: 'Extend' }, { title: 'Finish' }]);
});

scenario('Time tools: a paused countdown never alerts, and resuming restores the alarm', async () => {
  const t0 = baseTime();
  const env = createEnv(t0);
  env.seed({ tasks: [], settings: {}, countdown: { endsAt: t0 + 5 * MIN, remaining: 0 } });
  await env.onInstalled();
  env.advance(2 * MIN);
  await env.save({ countdown: { endsAt: null, remaining: 3 * MIN } });
  assert.equal(env.alarmByName('countdown'), undefined, 'pausing clears the alarm');
  env.advance(10 * MIN);
  await env.fireAllDue();
  assert.equal(env.notification(COUNTDOWN_NOTIF), undefined);
  assert.equal(env.countdown().remaining, 3 * MIN);
  await env.save({ countdown: { endsAt: t0 + 15 * MIN, remaining: 0 } });
  env.advance(3 * MIN);
  await env.fireAllDue();
  assert.ok(env.notification(COUNTDOWN_NOTIF), 'alerts at the new end');
});

scenario('One task at a time: Start now completes an extended task, and unstarted tasks are left alone', async () => {
  const t0 = baseTime();
  const env = createEnv(t0);
  const a = makeTask({ title: 'A', status: 'active', start: isoAt(t0), end: isoAt(t0 + HOUR) });
  const b = makeTask({ title: 'B', status: 'scheduled', start: isoAt(t0 + 75 * MIN), end: isoAt(t0 + 2 * HOUR) });
  const c = makeTask({ title: 'C', status: 'scheduled', start: isoAt(t0 + 3 * HOUR), end: isoAt(t0 + 4 * HOUR) });
  env.seed({ tasks: [a, b, c], settings: {}, countdown: { endsAt: null } });
  await env.onInstalled();
  env.advance(HOUR);
  await env.fireAllDue();
  await env.clickButton(taskNotifId(a.id, 'end'), 0); // Extend
  env.advance(15 * MIN);
  await env.fireAllDue();
  await env.clickButton(taskNotifId(b.id, 'start'), 0); // Start now
  assert.equal(env.task(a.id).status, 'completed');
  assert.equal(env.task(a.id).end, isoAt(t0 + 75 * MIN));
  assert.equal(env.task(b.id).status, 'active');
  assert.equal(env.task(b.id).start, env.task(a.id).end, 'no time is counted twice');
  assert.equal(env.task(c.id).status, 'scheduled');
  assert.equal(env.task(c.id).start, c.start);
  assert.equal(env.alarmByName('task-extension-tick'), undefined, 'A no longer runs over');
});

scenario('One task at a time: starting a task ends the other task and its break, even with a fixed clock', async () => {
  const t0 = baseTime();
  const a = makeTask({ status: 'paused', pausedAt: isoAt(t0 - 10 * MIN), start: isoAt(t0 - HOUR), end: isoAt(t0 + HOUR) });
  const b = makeTask({ status: 'scheduled', delayed: true, start: isoAt(t0 - 30 * MIN), end: isoAt(t0 - 10 * MIN) });
  const c = makeTask({ status: 'scheduled', delayed: true, start: isoAt(t0 - 30 * MIN), end: isoAt(t0 - 10 * MIN) });
  const env = createEnv(t0);
  env.seed({ tasks: [a, b, c], settings: { timeOverride: { enabled: true, startMinutes: 480, endMinutes: 1320, selectedMinutes: 780 } }, countdown: { endsAt: null } });
  await env.send({ type: 'TASK_ACTION', taskId: b.id, action: 'start' });
  assert.equal(env.task(a.id).status, 'completed');
  assert.equal(env.task(a.id).pausedAt, null);
  assert.deepEqual(env.task(a.id).actualBreaks, [{ start: isoAt(t0 - 10 * MIN), end: isoAt(t0) }]);
  await env.send({ type: 'TASK_ACTION', taskId: c.id, action: 'start' }); // same instant
  assert.equal(env.task(b.id).status, 'completed', 'kept, although it lasted no time');
  assert.equal(env.task(c.id).status, 'active');
});

scenario('One task at a time: saved data with several tasks in progress is repaired without double counting', async () => {
  const t0 = baseTime();
  const a = makeTask({ status: 'extended', start: isoAt(t0 - 2 * HOUR), end: isoAt(t0 - HOUR) });
  const b = makeTask({ status: 'active', start: isoAt(t0 - 45 * MIN), end: isoAt(t0 + 10 * MIN) });
  const env = createEnv(t0);
  env.seed({ tasks: [b, a], settings: {}, countdown: { endsAt: null } });
  await env.onStartup();
  assert.equal(env.task(a.id).status, 'completed');
  assert.equal(env.task(a.id).end, b.start, 'ends when the later task started');
  assert.equal(env.task(b.id).status, 'active');
  const next = makeTask({ status: 'active', start: isoAt(t0), end: isoAt(t0 + HOUR) });
  await env.save({ tasks: [...env.tasks(), next] }); // created in the editor
  assert.equal(env.task(b.id).status, 'completed');
  assert.equal(env.task(next.id).status, 'active');
});

scenario('Clicking a task alert body opens the workspace; clicking the timer alert dismisses it', async () => {
  const t0 = baseTime();
  const env = createEnv(t0);
  const task = makeTask({ status: 'scheduled', start: isoAt(t0 + 5 * MIN), end: isoAt(t0 + 60 * MIN) });
  env.seed({ tasks: [task], settings: {}, countdown: { endsAt: t0 + 5 * MIN } });
  await env.onInstalled();
  env.advance(5 * MIN);
  await env.fireAllDue();

  await env.bodyClick(taskNotifId(task.id, 'start'));
  assert.deepEqual(env.tabsOpened(), [{ url: 'chrome-extension://offline-workspace/app.html' }]);

  await env.bodyClick(COUNTDOWN_NOTIF);
  assert.equal(env.notification(COUNTDOWN_NOTIF), undefined, 'body click also ends the timer occurrence');
  assert.equal(env.countdown().dismissed, true);
});

scenario('Breaks: a break taken from the popup deletes only the scheduled breaks it overlaps', async () => {
  const t0 = baseTime();
  const planned = [[5, 20], [40, 50]].map(([start, end]) => ({ start: isoAt(t0 + start * MIN), end: isoAt(t0 + end * MIN) }));
  const takeBreak = async (minutes, endAction) => {
    const env = createEnv(t0);
    const task = makeTask({ status: 'active', start: isoAt(t0 - HOUR), end: isoAt(t0 + HOUR), breaks: planned, actualBreaks: [] });
    env.seed({ tasks: [task], settings: {}, countdown: { endsAt: null } });
    await env.onInstalled();
    await env.send({ type: 'TASK_ACTION', taskId: task.id, action: 'pause' });
    assert.equal(env.task(task.id).breaks.length, 2, 'kept during the break, so the resume reminder still works');
    env.advance(minutes * MIN);
    await env.send({ type: 'TASK_ACTION', taskId: task.id, action: endAction });
    const saved = env.task(task.id);
    assert.deepEqual(saved.actualBreaks, [{ start: isoAt(t0), end: isoAt(t0 + minutes * MIN) }]);
    return { env, saved };
  };
  const { env, saved } = await takeBreak(10, 'resume');
  assert.deepEqual(saved.breaks, [planned[1]], 'the overlapped break is deleted and the later one stays');
  assert.equal(env.alarmByName(`task-break-end-${saved.id}-${t0 + 20 * MIN}`), undefined, 'its alarm is gone too');
  assert.equal((await takeBreak(5, 'resume')).saved.breaks.length, 2, 'a break that only touches a scheduled one keeps it');
  assert.deepEqual((await takeBreak(10, 'finish')).saved.breaks, [], 'finishing during the break also deletes it');
});

scenario('Extending: a later end on an active or paused task moves the next scheduled task back', async () => {
  const { overlaps } = require('../app.js');
  const t0 = baseTime();
  for (const status of ['active', 'paused']) {
    const env = createEnv(t0);
    const task = makeTask({ status, start: isoAt(t0 - HOUR), end: isoAt(t0 + 15 * MIN), pausedAt: status === 'paused' ? isoAt(t0 - MIN) : null });
    const next = makeTask({ status: 'scheduled', start: isoAt(t0 + 30 * MIN), end: isoAt(t0 + 90 * MIN) });
    const done = makeTask({ status: 'completed', start: isoAt(t0 - 2 * HOUR), end: isoAt(t0 - HOUR) });
    const newEnd = isoAt(t0 + 60 * MIN);
    assert.equal(overlaps([task, next, done], task.start, newEnd, task, t0), false, `${status}: the save is allowed`);
    assert.equal(overlaps([task, next, done], isoAt(t0 - 90 * MIN), newEnd, task, t0), true, 'finished tasks still conflict');
    await env.save({ tasks: [{ ...task, end: newEnd }, next, done], settings: {} });
    assert.deepEqual([env.task(next.id).start, env.task(next.id).end], [newEnd, isoAt(t0 + 2 * HOUR)]);
  }
});

scenario('No end time: a started task grows, pushes later tasks, and never asks to finish', async () => {
  const t0 = baseTime();
  const env = createEnv(t0);
  const open = makeTask({ status: 'scheduled', openEnded: true, start: isoAt(t0 + 5 * MIN), end: isoAt(t0 + 35 * MIN) });
  const next = makeTask({ status: 'scheduled', start: isoAt(t0 + 40 * MIN), end: isoAt(t0 + 60 * MIN) });
  env.seed({ tasks: [open, next], settings: {}, countdown: { endsAt: null } });
  await env.onInstalled();
  await env.send({ type: 'TASK_ACTION', taskId: open.id, action: 'start' });
  assert.equal(env.task(open.id).status, 'extended');
  assert.equal(env.task(next.id).start, next.start, 'the placeholder length pushes nothing');
  await env.send({ type: 'TASK_ACTION', taskId: open.id, action: 'pause' });
  env.advance(50 * MIN);
  await env.fireAllDue();
  await env.onStartup();
  assert.equal(env.task(next.id).start, isoAt(t0 + 50 * MIN));
  assert.equal(env.notification(taskNotifId(open.id, 'end')), undefined);
  await env.send({ type: 'TASK_ACTION', taskId: open.id, action: 'finish' });
  const done = env.task(open.id);
  assert.deepEqual([done.status, done.end, done.openEnded], ['completed', isoAt(t0 + 50 * MIN), undefined]);
});

scenario('Midnight: a task from yesterday that was finished after midnight is also removed', async () => {
  const t0 = baseTime();
  const env = createEnv(t0);
  const old = makeTask({ status: 'completed', start: isoAt(t0 - 14 * HOUR), end: isoAt(t0 - 12 * HOUR) });
  await env.save({ tasks: [old], settings: {} });
  assert.deepEqual(env.tasks(), []);
});
