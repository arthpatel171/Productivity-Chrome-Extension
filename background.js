const START_ALARM = taskId => `task-start-${taskId}`;
const END_ALARM = taskId => `task-end-${taskId}`;
const BREAK_START_ALARM = (taskId, breakTime) => `task-break-start-${taskId}-${breakTime}`;
const BREAK_END_ALARM = (taskId, breakTime) => `task-break-end-${taskId}-${breakTime}`;
const BREAK_SNOOZE_ALARM = (taskId, breakTime) => `task-break-snooze-${taskId}-${breakTime}`;
const COUNTDOWN_ALARM = 'countdown';
const TASK_TICK = 'task-extension-tick';
const MIDNIGHT_CLEANUP = 'midnight-task-cleanup';
const COUNTDOWN_NOTIFICATION = 'offline-workspace-countdown';
const TASK_NOTIFICATION = (taskId, kind) => `offline-workspace-task-${kind}-${taskId}`;
const BREAK_NOTIFICATION = (taskId, breakTime, kind) => `offline-workspace-task-break-${kind}-${taskId}-${breakTime}`;
const sameLocalDay = (first, second) => first.getFullYear() === second.getFullYear() && first.getMonth() === second.getMonth() && first.getDate() === second.getDate();
const isSingleDayTask = task => {
  const start = new Date(task?.start);
  const end = new Date(task?.end);
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || end <= start || !sameLocalDay(start, end)) return false;
  for (const value of [task.actualEnd, task.completedAt, task.pausedAt, task.originalStart, task.originalEnd].filter(Boolean)) {
    const date = new Date(value);
    if (!Number.isFinite(date.getTime()) || !sameLocalDay(start, date)) return false;
  }
  const intervals = [...(Array.isArray(task.breaks) ? task.breaks : []), ...(Array.isArray(task.actualBreaks) ? task.actualBreaks : [])];
  return intervals.every(interval => {
    const breakStart = new Date(interval?.start);
    const breakEnd = new Date(interval?.end);
    return Number.isFinite(breakStart.getTime()) && Number.isFinite(breakEnd.getTime()) && breakEnd > breakStart && sameLocalDay(start, breakStart) && sameLocalDay(start, breakEnd);
  });
};
const ICON_URL = 'icon-128.png';

chrome.runtime.onInstalled.addListener(() => {
  initialize().catch(reportBackgroundError);
});
chrome.runtime.onStartup.addListener(() => {
  initialize().catch(reportBackgroundError);
});
async function initialize() {
  // Scheduling removes tasks left over from earlier days, so it must finish first.
  await scheduleAllTasks();
  await checkMissedTasks();
}
chrome.storage.onChanged.addListener(changes => {
  if (changes.tasks || changes.settings || changes.countdown || changes.todoState) {
    const timeOverrideChanged = changes.settings &&
      JSON.stringify(changes.settings.oldValue?.timeOverride || null) !==
      JSON.stringify(changes.settings.newValue?.timeOverride || null);
    scheduleAllTasks()
      .then(() => timeOverrideChanged ? checkMissedTasks() : undefined)
      .catch(reportBackgroundError);
  }
});

function reportBackgroundError(error) {
  console.error('Offline Workspace background error:', error);
}

function effectiveNow(settings, actualNow = Date.now()) {
  const override = settings?.timeOverride;
  if (!override?.enabled || !Number.isInteger(override.startMinutes) || !Number.isInteger(override.endMinutes) ||
      override.startMinutes < 0 || override.endMinutes >= 1440 || override.startMinutes >= override.endMinutes ||
      !Number.isInteger(override.selectedMinutes) || override.selectedMinutes < override.startMinutes ||
      override.selectedMinutes > override.endMinutes) return actualNow;
  const date = new Date(actualNow);
  date.setHours(0, override.selectedMinutes, 0, 0);
  return date.getTime();
}

function setCompletedTaskEnd(task, end) {
  const endTime = new Date(end).getTime();
  if (!Number.isFinite(endTime)) return;
  const endIso = new Date(endTime).toISOString();
  task.end = endIso;
  task.actualEnd = endIso;
  for (const key of ['breaks', 'actualBreaks']) {
    if (!Array.isArray(task[key])) continue;
    task[key] = task[key].flatMap(interval => {
      const start = new Date(interval.start).getTime();
      const intervalEnd = new Date(interval.end).getTime();
      if (!Number.isFinite(start) || !Number.isFinite(intervalEnd) || intervalEnd <= start || start >= endTime) return [];
      return [{ ...interval, end: new Date(Math.min(intervalEnd, endTime)).toISOString() }];
    });
  }
}

async function getState() {
  const result = await chrome.storage.local.get(['tasks', 'settings', 'countdown', 'todoState']);
  let tasks = result.tasks;
  let settings = result.settings;
  let countdown = result.countdown;
  if (!tasks && result.todoState) {
    tasks = result.todoState.tasks;
    settings = result.todoState.settings;
    countdown = result.todoState.countdown;
  }
  const today = new Date().setHours(0, 0, 0, 0);
  const validTasks = Array.isArray(tasks) ? tasks.filter(isSingleDayTask) : [];
  tasks = validTasks.filter(task => new Date(task.start).getTime() >= today);
  const hasPastDayTasks = tasks.length !== validTasks.length;
  settings = settings || {};
  settings = { ...settings, silentNotifications: settings.silentNotifications ?? settings.enabled === false };
  countdown = countdown || { endsAt: null };
  return { tasks, settings, countdown, hasPastDayTasks };
}
async function scheduleAllTasks() {
  const state = await getState();
  // The midnight alarm is missed when the browser is closed, so catch up here.
  if (state.hasPastDayTasks) await clearCalendarTasks();
  const current = effectiveNow(state.settings);
  const timeOverrideEnabled = state.settings.timeOverride?.enabled === true;
  const countdown = state.countdown || {};
  if (countdown.endsAt && countdown.endsAt <= current && !countdown.dismissed) {
    // The countdown reached zero while the browser was closed. Deliver the missed
    // completion alert now instead of leaving the timer stuck at 00:00:00.
    state.countdown = { ...countdown, endsAt: null, remaining: 0, alarmActive: true, dismissed: false };
    await chrome.storage.local.set({ countdown: state.countdown });
    await showCountdownNotification();
  }
  const currentTasks = state.tasks || [];
  const alarms = await chrome.alarms.getAll();
  const needsTick = state.settings.silentNotifications !== true && !timeOverrideEnabled && currentTasks.some(task => isOverrunning(task, current));
  // A pending tick is kept: the open workspace saves every 30 seconds while tasks are
  // being pushed, and re-arming on each save would stop the tick from ever firing.
  const tickPending = alarms.some(alarm => alarm.name === TASK_TICK);
  await Promise.all(alarms.filter(alarm =>
    alarm.name.startsWith('task-start-') ||
    alarm.name.startsWith('task-end-') ||
    alarm.name.startsWith('task-break-start-') ||
    alarm.name.startsWith('task-break-end-') ||
    alarm.name === COUNTDOWN_ALARM ||
    (alarm.name === TASK_TICK && !needsTick) ||
    alarm.name === MIDNIGHT_CLEANUP
  ).map(alarm => chrome.alarms.clear(alarm.name)));

  for (const alarm of alarms.filter(a => a.name.startsWith('task-break-snooze-'))) {
    const match = alarm.name.match(/^task-break-snooze-(.+)-(\d+)$/);
    if (match) {
      const t = (state.tasks || []).find(item => item.id === match[1]);
      if (!t || t.status === 'completed' || t.status !== 'paused') {
        await chrome.alarms.clear(alarm.name);
      }
    }
  }

  await chrome.alarms.create(MIDNIGHT_CLEANUP, { when: nextLocalMidnight() });
  if (state.settings?.silentNotifications === true) {
    await chrome.notifications.clear(COUNTDOWN_NOTIFICATION);
    await Promise.all((state.tasks || []).flatMap(task => [
      chrome.notifications.clear(TASK_NOTIFICATION(task.id, 'start')),
      chrome.notifications.clear(TASK_NOTIFICATION(task.id, 'end')),
      clearTaskBreakNotifications(task.id)
    ]));
    return;
  }
  if (timeOverrideEnabled) {
    await pruneStaleNotifications(state);
    return;
  }
  for (const task of state.tasks || []) {
    if (task.status === 'completed') continue;
    const start = new Date(task.start).getTime();
    const end = new Date(task.end).getTime();
    if (start > Date.now() && task.status === 'scheduled' && !task.delayed) await chrome.alarms.create(START_ALARM(task.id), { when: start });
    // Finish alerts are only for started tasks that are still unfinished; a task paused
    // mid-break counts as unfinished, so its end alarm must survive the pause.
    if (['active', 'paused', 'running', 'in-progress'].includes(task.status) && !task.delayed && end > Date.now()) await chrome.alarms.create(END_ALARM(task.id), { when: end });

    for (const b of task.breaks || []) {
      const bStart = new Date(b.start).getTime();
      const bEnd = new Date(b.end).getTime();
      if (!Number.isNaN(bStart) && bStart > Date.now()) {
        await chrome.alarms.create(BREAK_START_ALARM(task.id, bStart), { when: bStart });
      }
      if (!Number.isNaN(bEnd) && bEnd > Date.now()) {
        await chrome.alarms.create(BREAK_END_ALARM(task.id, bEnd), { when: bEnd });
      }
    }
  }
  // Chrome clamps repeating alarms below 30 minutes, so the extension tick is a
  // self-re-arming one-shot instead of a 1-minute repeating alarm.
  if (needsTick && !tickPending) await chrome.alarms.create(TASK_TICK, { when: Date.now() + 60 * 1000 });
  if (state.countdown?.endsAt > Date.now()) await chrome.alarms.create(COUNTDOWN_ALARM, { when: state.countdown.endsAt });
  await pruneStaleNotifications(state);
}

chrome.alarms.onAlarm.addListener(alarm => {
  handleAlarm(alarm).catch(reportBackgroundError);
});
function nextLocalMidnight() {
  const midnight = new Date();
  midnight.setHours(24, 0, 0, 0);
  return midnight.getTime();
}
async function handleAlarm(alarm) {
  const clockState = await getState();
  if (alarm.name === MIDNIGHT_CLEANUP) {
    await clearCalendarTasks();
    await scheduleAllTasks();
    return;
  }
  if (clockState.settings.timeOverride?.enabled) return;
  if (alarm.name === TASK_TICK) {
    const state = await getState();
    const shifted = pushLaterTasks(state.tasks, effectiveNow(state.settings));
    const reached = markReachedStarts(state);
    if (shifted || reached.length) await chrome.storage.local.set({ tasks: state.tasks });
    for (const task of reached) await showTaskNotification(task, 'start');
    if (state.tasks.some(task => isOverrunning(task, Date.now()))) {
      await chrome.alarms.create(TASK_TICK, { when: Date.now() + 60 * 1000 });
    }
    return;
  }

  if (alarm.name === COUNTDOWN_ALARM) {
    const state = await getState();
    state.countdown = { ...(state.countdown || {}), endsAt: null, remaining: 0, alarmActive: true, dismissed: false };
    await chrome.storage.local.set({ countdown: state.countdown });
    await showCountdownNotification();
    return;
  }

  const breakMatch = alarm.name.match(/^task-break-(start|end|snooze)-(.+)-(\d+)$/);
  if (breakMatch) {
    const kind = breakMatch[1];
    const taskId = breakMatch[2];
    const breakTime = Number(breakMatch[3]);
    const state = await getState();
    const task = (state.tasks || []).find(item => item.id === taskId);
    if (!task || task.status === 'completed') return;

    if (kind === 'start') {
      if (['active', 'extended', 'running', 'in-progress'].includes(task.status) && !task.delayed) {
        await showBreakNotification(task, breakTime, 'start');
      }
      return;
    }

    if (kind === 'end' || kind === 'snooze') {
      // Only alert while the user is actually on a break
      if (task.status === 'paused' && !task.delayed) {
        await showBreakNotification(task, breakTime, 'end');
        // Chrome clamps repeating alarms below 30 minutes, so every snooze firing
        // re-arms the next 5-minute one-shot alert until the user clicks Resume.
        if (kind === 'snooze') {
          await chrome.alarms.create(BREAK_SNOOZE_ALARM(task.id, breakTime), { when: Date.now() + 5 * 60 * 1000 });
        }
      }
      return;
    }
    return;
  }

  const match = alarm.name.match(/^task-(start|end)-(.+)$/);
  if (!match) return;
  const state = await getState();
  const task = (state.tasks || []).find(item => item.id === match[2]);
  if (!task || task.status === 'completed') return;
  if (match[1] === 'start') {
    // Only tasks scheduled for a later start alert here; started or delayed tasks stay silent.
    if (task.delayed || task.status !== 'scheduled') return;
  } else {
    // A finish alert is for started, unfinished tasks. A task paused mid-break is still
    // unfinished, so it alerts too and stays paused; a task that never started stays
    // scheduled and silent.
    if (task.delayed || !['active', 'paused', 'running', 'in-progress'].includes(task.status)) return;
    if (task.status === 'paused') task.endReached = true;
    else task.status = 'extended';
  }
  task.reminded = { ...(task.reminded || {}), [match[1]]: true };
  await chrome.storage.local.set({ tasks: state.tasks });
  await showTaskNotification(task, match[1]);
}
// Keeps only tasks from today onward. scheduleAllTasks then clears the removed tasks'
// alarms and notifications.
async function clearCalendarTasks() {
  const { tasks } = await getState();
  await chrome.storage.local.set({
    tasks,
    calendar: { visibleEnd: 1440, visibleStartUserSet: false, visibleEndDay: null }
  });
}

async function checkMissedTasks() {
  const state = await getState();
  const current = effectiveNow(state.settings);
  for (const task of state.tasks || []) {
    if (task.status === 'completed') continue;
    const start = new Date(task.start).getTime();
    const end = new Date(task.end).getTime();
    if (task.status === 'scheduled' && !task.delayed && start <= current && !task.reminded?.start) {
      task.reminded = { ...(task.reminded || {}), start: true };
      await showTaskNotification(task, 'start');
    }
    if (['active', 'paused', 'running', 'in-progress'].includes(task.status) && !task.delayed && end <= current && !task.reminded?.end) {
      if (task.status === 'paused') task.endReached = true;
      else task.status = 'extended';
      task.reminded = { ...(task.reminded || {}), end: true };
      await showTaskNotification(task, 'end');
    }
    for (const b of task.breaks || []) {
      const bStart = new Date(b.start).getTime();
      const bEnd = new Date(b.end).getTime();
      const bKey = `break-start-${bStart}`;
      const breakEndKey = `break-end-${bEnd}`;
      if (['active', 'extended', 'running', 'in-progress'].includes(task.status) && !task.delayed && bStart <= current && bEnd > current && !task.reminded?.[bKey]) {
        task.reminded = { ...(task.reminded || {}), [bKey]: true };
        await showBreakNotification(task, bStart, 'start');
      }
      if (task.status === 'paused' && !task.delayed && task.pausedAt &&
          new Date(task.pausedAt).getTime() < bEnd && bEnd <= current &&
          !task.reminded?.[breakEndKey]) {
        task.reminded = { ...(task.reminded || {}), [breakEndKey]: true };
        await showBreakNotification(task, bEnd, 'end');
      }
    }
  }
  await chrome.storage.local.set({ tasks: state.tasks });
}

// Moves a task to a new start, keeping its duration and its scheduled break offsets.
function moveTask(task, newStart) {
  const delta = newStart - new Date(task.start).getTime();
  const shift = value => new Date(new Date(value).getTime() + delta).toISOString();
  task.end = shift(task.end);
  task.start = new Date(newStart).toISOString();
  if (Array.isArray(task.breaks)) task.breaks = task.breaks.map(item => ({ ...item, start: shift(item.start), end: shift(item.end) }));
}
// True while a task runs past its scheduled end, either working or on a break.
function isOverrunning(task, current) {
  return task.status === 'extended' || (task.status === 'paused' && !task.delayed && new Date(task.end).getTime() <= current);
}
// Pushes scheduled tasks planned at or after `from` just far enough to start no earlier
// than `cursor` and not overlap each other. Free time is used up first.
function pushFollowingTasks(tasks, source, from, cursor) {
  let changed = false;
  const startOf = task => new Date(task.start).getTime();
  const endOf = task => new Date(task.end).getTime();
  const later = tasks
    .filter(task => task.id !== source.id && task.status !== 'completed' && !task.delayed && startOf(task) >= from)
    .sort((a, b) => startOf(a) - startOf(b));
  for (const task of later) {
    const start = startOf(task);
    // Tasks that already started keep their real start time.
    if (task.status === 'scheduled' && start < cursor) {
      const newEnd = cursor + endOf(task) - start;
      if (!sameLocalDay(new Date(start), new Date(cursor)) || !sameLocalDay(new Date(cursor), new Date(newEnd))) break;
      task.originalStart = task.originalStart || task.start;
      task.originalEnd = task.originalEnd || task.end;
      moveTask(task, cursor);
      changed = true;
    }
    cursor = Math.max(cursor, endOf(task));
  }
  return changed;
}
// Keep these scheduling helpers in sync with the copies in app.js.
function pushLaterTasks(tasks, current) {
  let changed = false;
  tasks.filter(task => isOverrunning(task, current)).sort((a, b) => new Date(a.end) - new Date(b.end)).forEach(source => {
    const sourceEnd = new Date(source.end).getTime();
    if (pushFollowingTasks(tasks, source, sourceEnd, Math.max(sourceEnd, current))) changed = true;
  });
  return changed;
}

// Starts a scheduled task now: its times and breaks move to the actual start, so waiting
// time is never counted as work, and tasks it would now overlap are pushed back.
function beginScheduledTask(tasks, task, current) {
  const plannedStart = new Date(task.start).getTime();
  if (plannedStart === current) return;
  task.originalStart = task.originalStart || task.start;
  task.originalEnd = task.originalEnd || task.end;
  moveTask(task, current);
  const dayEnd = new Date(current).setHours(23, 59, 59, 999);
  if (new Date(task.end).getTime() > dayEnd) {
    task.end = new Date(dayEnd).toISOString();
    task.breaks = (task.breaks || []).filter(item => new Date(item.start).getTime() < dayEnd)
      .map(item => ({ ...item, end: new Date(Math.min(new Date(item.end).getTime(), dayEnd)).toISOString() }));
  }
  pushFollowingTasks(tasks, task, plannedStart, new Date(task.end).getTime());
}

// Marks and returns scheduled tasks whose start time has arrived without an alert.
function markReachedStarts(state) {
  const current = effectiveNow(state.settings);
  const reached = state.tasks.filter(task => task.status === 'scheduled' && !task.delayed && !task.reminded?.start && new Date(task.start).getTime() <= current);
  reached.forEach(task => { task.reminded = { ...(task.reminded || {}), start: true }; });
  return reached;
}

async function showCountdownNotification() {
  const state = await getState();
  if (state.settings?.silentNotifications === true) {
    await chrome.notifications.clear(COUNTDOWN_NOTIFICATION);
    return;
  }
  await chrome.notifications.create(COUNTDOWN_NOTIFICATION, {
    type: 'basic',
    iconUrl: ICON_URL,
    title: 'Timer complete',
    message: '',
    priority: 2,
    requireInteraction: true,
    buttons: [{ title: 'Dismiss' }]
  });
}

async function showTaskNotification(task, kind) {
  const state = await getState();
  if (state.settings?.silentNotifications === true) {
    await chrome.notifications.clear(TASK_NOTIFICATION(task.id, kind));
    return;
  }
  const options = kind === 'start'
    ? {
        type: 'basic',
        iconUrl: ICON_URL,
        title: task.title || 'Task starting',
        message: '',
        priority: 2,
        requireInteraction: true,
        buttons: [{ title: 'Start now' }, { title: 'Delay' }]
      }
    : {
        type: 'basic',
        iconUrl: ICON_URL,
        title: task.title || 'Task finish time',
        message: '',
        priority: 2,
        requireInteraction: true,
        buttons: [{ title: 'Extend' }, { title: 'Finish' }]
      };
  await chrome.notifications.create(TASK_NOTIFICATION(task.id, kind), options);
}

async function showBreakNotification(task, breakTime, kind) {
  const state = await getState();
  if (state.settings?.silentNotifications === true) {
    await chrome.notifications.clear(BREAK_NOTIFICATION(task.id, breakTime, kind));
    return;
  }
  const notifId = BREAK_NOTIFICATION(task.id, breakTime, kind);
  const options = kind === 'start'
    ? {
        type: 'basic',
        iconUrl: ICON_URL,
        title: task.title || 'Break time',
        message: "It's time to take a break",
        priority: 2,
        requireInteraction: true,
        buttons: [{ title: 'Begin' }, { title: 'Cancel' }]
      }
    : {
        type: 'basic',
        iconUrl: ICON_URL,
        title: 'Time to resume ' + (task.title || 'task'),
        message: '',
        priority: 2,
        requireInteraction: true,
        buttons: [{ title: 'Resume' }, { title: 'Snooze' }]
      };
  await chrome.notifications.create(notifId, options);
}

async function clearTaskBreakNotifications(taskId) {
  const notifs = await chrome.notifications.getAll();
  for (const notifId of Object.keys(notifs || {})) {
    if (notifId.startsWith('offline-workspace-task-break-') && notifId.includes(`-${taskId}-`)) {
      await chrome.notifications.clear(notifId);
    }
  }
}

async function pruneStaleNotifications(state) {
  const notifications = await chrome.notifications.getAll();
  const tasksById = new Map((state.tasks || []).map(task => [task.id, task]));
  const stale = [];
  for (const id of Object.keys(notifications || {})) {
    const breakMatch = id.match(/^offline-workspace-task-break-(start|end)-(.+)-(\d+)$/);
    const taskMatch = breakMatch ? null : id.match(/^offline-workspace-task-(start|end)-(.+)$/);
    if (!breakMatch && !taskMatch) continue;
    const taskId = (breakMatch || taskMatch)[2];
    const task = tasksById.get(taskId);
    if (!task || task.status === 'completed' || task.delayed) { stale.push(id); continue; }
    if (breakMatch) {
      const kind = breakMatch[1];
      const time = Number(breakMatch[3]);
      if (task.status === 'scheduled') { stale.push(id); continue; }
      if (kind === 'start' && !['active', 'extended', 'running', 'in-progress'].includes(task.status)) { stale.push(id); continue; }
      if (kind === 'end' && task.status !== 'paused') { stale.push(id); continue; }
      const stillScheduled = (task.breaks || []).some(b => new Date(kind === 'start' ? b.start : b.end).getTime() === time);
      if (!stillScheduled) stale.push(id);
      continue;
    }
    if (taskMatch[1] === 'start' && task.status !== 'scheduled') stale.push(id);
    if (taskMatch[1] === 'end' && task.status === 'scheduled') stale.push(id);
  }
  await Promise.all(stale.map(id => chrome.notifications.clear(id)));
}

async function clearTaskNotifications(taskId) {
  await Promise.all([
    chrome.notifications.clear(TASK_NOTIFICATION(taskId, 'start')),
    chrome.notifications.clear(TASK_NOTIFICATION(taskId, 'end')),
    clearTaskBreakNotifications(taskId)
  ]);
  const alarms = await chrome.alarms.getAll();
  await Promise.all(alarms
    .filter(a => a.name.startsWith(`task-break-start-${taskId}-`) ||
                 a.name.startsWith(`task-break-end-${taskId}-`) ||
                 a.name.startsWith(`task-break-snooze-${taskId}-`))
    .map(a => chrome.alarms.clear(a.name)));
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  handleMessage(message)
    .then(() => sendResponse({ ok: true }))
    .catch(error => {
      reportBackgroundError(error);
      sendResponse({ ok: false, error: error instanceof Error ? error.message : String(error) });
    });
  return true;
});
async function handleMessage(message) {
  if (message.type === 'START_COUNTDOWN') {
    await chrome.alarms.clear(COUNTDOWN_ALARM);
    await chrome.alarms.create(COUNTDOWN_ALARM, { when: message.endsAt });
  }
  if (message.type === 'RESET_COUNTDOWN') await chrome.alarms.clear(COUNTDOWN_ALARM);
  if (message.type === 'DISMISS_COUNTDOWN') {
    const state = await getState();
    state.countdown = { ...(state.countdown || {}), alarmActive: false, dismissed: true };
    await chrome.storage.local.set({ countdown: state.countdown });
    await chrome.notifications.clear(COUNTDOWN_NOTIFICATION);
  }
  if (message.type === 'TASK_ACTION') {
    const state = await getState();
    const task = (state.tasks || []).find(item => item.id === message.taskId);
    if (!task) return;
    if (message.action === 'break-begin') {
      task.status = 'paused';
      task.pausedAt = new Date(effectiveNow(state.settings)).toISOString();
      await chrome.notifications.clear(BREAK_NOTIFICATION(task.id, message.breakTime, 'start'));
      await chrome.storage.local.set({ tasks: state.tasks });
      await scheduleAllTasks();
      return;
    }
    if (message.action === 'break-cancel') {
      const bTime = Number(message.breakTime);
      const interval = (task.breaks || []).find(b => new Date(b.start).getTime() === bTime);
      const bEnd = interval ? new Date(interval.end).getTime() : null;
      task.breaks = (task.breaks || []).filter(b => new Date(b.start).getTime() !== bTime);
      await chrome.notifications.clear(BREAK_NOTIFICATION(task.id, message.breakTime, 'start'));
      await chrome.alarms.clear(BREAK_START_ALARM(task.id, message.breakTime));
      await chrome.alarms.clear(BREAK_END_ALARM(task.id, message.breakTime));
      await chrome.alarms.clear(BREAK_SNOOZE_ALARM(task.id, message.breakTime));
      if (bEnd) {
        await chrome.notifications.clear(BREAK_NOTIFICATION(task.id, bEnd, 'end'));
        await chrome.alarms.clear(BREAK_END_ALARM(task.id, bEnd));
        await chrome.alarms.clear(BREAK_SNOOZE_ALARM(task.id, bEnd));
      }
      await chrome.storage.local.set({ tasks: state.tasks });
      await scheduleAllTasks();
      return;
    }
    if (message.action === 'break-resume') {
      const current = effectiveNow(state.settings);
      const resumedAt = new Date(current).toISOString();
      if (task.status === 'paused') {
        if (task.pausedAt) task.actualBreaks = [...(task.actualBreaks || []), { start: task.pausedAt, end: resumedAt }];
        task.pausedAt = null;
        task.status = new Date(task.end).getTime() <= current ? 'extended' : 'active';
      }
      await chrome.alarms.clear(BREAK_SNOOZE_ALARM(task.id, message.breakTime));
      await chrome.notifications.clear(BREAK_NOTIFICATION(task.id, message.breakTime, 'end'));
      await chrome.storage.local.set({ tasks: state.tasks });
      await scheduleAllTasks();
      return;
    }
    if (message.action === 'break-snooze') {
      if (['active', 'extended', 'running', 'in-progress'].includes(task.status)) {
        task.status = 'paused';
        task.pausedAt = task.pausedAt || new Date(effectiveNow(state.settings)).toISOString();
      }
      // One-shot alarm that re-arms itself on each firing. Chrome clamps repeating
      // alarms below 30 minutes, which would break the 5-minute cadence.
      await chrome.alarms.create(BREAK_SNOOZE_ALARM(task.id, message.breakTime), {
        when: Date.now() + 5 * 60 * 1000
      });
      await chrome.notifications.clear(BREAK_NOTIFICATION(task.id, message.breakTime, 'end'));
      await chrome.storage.local.set({ tasks: state.tasks });
      await scheduleAllTasks();
      return;
    }
    if (message.action === 'finish') {
      const endedAt = new Date(effectiveNow(state.settings)).toISOString();
      if (task.status === 'paused' && task.pausedAt) {
        task.actualBreaks = [...(task.actualBreaks || []), { start: task.pausedAt, end: endedAt }];
        task.pausedAt = null;
      }
      task.status = 'completed'; setCompletedTaskEnd(task, endedAt); task.completedAt = task.end;
      const allAlarms = await chrome.alarms.getAll();
      await Promise.all(allAlarms
        .filter(a => a.name.startsWith(`task-break-snooze-${task.id}-`))
        .map(a => chrome.alarms.clear(a.name)));
      await clearTaskBreakNotifications(task.id);
    }
    if (message.action === 'extend' && task.status === 'paused') {
      // Extending during a break keeps the break running and any snooze armed.
      pushLaterTasks(state.tasks, effectiveNow(state.settings));
      await chrome.storage.local.set({ tasks: state.tasks });
      await chrome.notifications.clear(TASK_NOTIFICATION(task.id, 'end'));
      await scheduleAllTasks();
      return;
    }
    if (message.action === 'extend') { task.status = 'extended'; task.delayed = false; }
    if (message.action === 'start') {
      if (task.status === 'scheduled') beginScheduledTask(state.tasks, task, effectiveNow(state.settings));
      task.status = 'active'; task.delayed = false; task.reminded = { ...(task.reminded || {}), start: true };
    }
    if (message.action === 'pause' && ['active', 'extended'].includes(task.status)) {
      task.status = 'paused';
      task.pausedAt = new Date(effectiveNow(state.settings)).toISOString();
    }
    if (message.action === 'resume' && task.status === 'paused') {
      const current = effectiveNow(state.settings);
      const resumedAt = new Date(current).toISOString();
      if (task.pausedAt) task.actualBreaks = [...(task.actualBreaks || []), { start: task.pausedAt, end: resumedAt }];
      task.pausedAt = null;
      task.status = new Date(task.end).getTime() <= current ? 'extended' : 'active';
      const allAlarms = await chrome.alarms.getAll();
      await Promise.all(allAlarms
        .filter(a => a.name.startsWith(`task-break-snooze-${task.id}-`))
        .map(a => chrome.alarms.clear(a.name)));
      await clearTaskBreakNotifications(task.id);
    }
    if (message.action === 'delay') { task.delayed = true; task.reminded = { ...(task.reminded || {}), start: true }; }
    if (message.action === 'extend') pushLaterTasks(state.tasks, effectiveNow(state.settings));
    const reached = ['extend', 'finish'].includes(message.action) ? markReachedStarts(state) : [];
    await chrome.storage.local.set({ tasks: state.tasks });
    await clearTaskNotifications(task.id);
    await scheduleAllTasks();
    for (const item of reached) await showTaskNotification(item, 'start');
  }
}

chrome.notifications.onButtonClicked.addListener((notificationId, buttonIndex) => {
  handleNotificationAction(notificationId, buttonIndex).catch(reportBackgroundError);
});
chrome.notifications.onClicked.addListener(notificationId => {
  handleNotificationClick(notificationId).catch(reportBackgroundError);
});

async function handleNotificationAction(notificationId, buttonIndex) {
  if (notificationId === COUNTDOWN_NOTIFICATION) {
    await dismissCountdown();
    return;
  }
  const breakMatch = notificationId.match(/^offline-workspace-task-break-(start|end)-(.+)-(\d+)$/);
  if (breakMatch) {
    const kind = breakMatch[1];
    const taskId = breakMatch[2];
    const breakTime = Number(breakMatch[3]);
    const action = kind === 'start'
      ? (buttonIndex === 0 ? 'break-begin' : 'break-cancel')
      : (buttonIndex === 0 ? 'break-resume' : 'break-snooze');
    await handleMessage({ type: 'TASK_ACTION', taskId, breakTime, action });
    return;
  }
  const match = notificationId.match(/^offline-workspace-task-(start|end)-(.+)$/);
  if (!match) return;
  const action = match[1] === 'start'
    ? (buttonIndex === 0 ? 'start' : 'delay')
    : (buttonIndex === 0 ? 'extend' : 'finish');
  await handleMessage({ type: 'TASK_ACTION', taskId: match[2], action });
}

async function handleNotificationClick(notificationId) {
  if (notificationId === COUNTDOWN_NOTIFICATION) {
    await dismissCountdown();
    return;
  }
  const match = notificationId.match(/^offline-workspace-task-(start|end)-(.+)$/);
  const breakMatch = notificationId.match(/^offline-workspace-task-break-(start|end)-(.+)-(\d+)$/);
  if (!match && !breakMatch) return;
  await chrome.tabs.create({ url: chrome.runtime.getURL('app.html') });
}

async function dismissCountdown() {
  const state = await getState();
  state.countdown = { ...(state.countdown || {}), alarmActive: false, dismissed: true };
  await chrome.storage.local.set({ countdown: state.countdown });
  await chrome.notifications.clear(COUNTDOWN_NOTIFICATION);
}
