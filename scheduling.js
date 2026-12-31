// Scheduling rules shared by the service worker, the workspace, and the popup.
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

// Places the sun or moon of the page's landscape for the time of day.
function positionSun(current) {
  const date = new Date(current);
  const progress = (date.getHours() * 60 + date.getMinutes()) / 1440;
  document.documentElement.style.setProperty('--day-progress', progress.toFixed(4));
  document.documentElement.style.setProperty('--orb-lift', Math.sin(progress * Math.PI).toFixed(4));
}

function sameLocalDay(first, second) {
  return first.getFullYear() === second.getFullYear() && first.getMonth() === second.getMonth() && first.getDate() === second.getDate();
}
function isSingleDayTask(task) {
  const start = new Date(task?.start);
  const isSameDay = value => sameLocalDay(start, new Date(value));
  const isValidInterval = item => new Date(item?.end) > new Date(item?.start) && isSameDay(item.start) && isSameDay(item.end);
  return isValidInterval(task) &&
    [task.actualEnd, task.completedAt, task.pausedAt].filter(Boolean).every(isSameDay) &&
    [task.breaks, task.actualBreaks].filter(Array.isArray).flat().every(isValidInterval);
}
// The calendar holds only the current day, so tasks from earlier days are dropped, along with
// damaged ones and ones that ran past midnight.
function tasksFromToday(tasks, current = Date.now()) {
  const today = new Date(current).setHours(0, 0, 0, 0);
  return tasks.filter(task => isSingleDayTask(task) && new Date(task.start).getTime() >= today);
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

// Moves a task to a new start, keeping its duration and its scheduled break offsets.
function moveTask(task, newStart) {
  const delta = newStart - new Date(task.start).getTime();
  const shift = value => new Date(new Date(value).getTime() + delta).toISOString();
  task.end = shift(task.end);
  task.start = new Date(newStart).toISOString();
  if (Array.isArray(task.breaks)) task.breaks = task.breaks.map(item => ({ ...item, start: shift(item.start), end: shift(item.end) }));
}
function isStarted(task) {
  return ['active', 'extended', 'paused', 'running', 'in-progress'].includes(task.status) && !task.delayed;
}
// Starts a break on a task being worked on. Returns whether it changed.
function pauseTask(task, current) {
  if (!isStarted(task) || task.status === 'paused') return false;
  task.status = 'paused';
  task.pausedAt = new Date(current).toISOString();
  return true;
}
// Records the active break and removes the scheduled breaks it overlaps, since it replaces them.
function recordActiveBreak(task, current) {
  if (!task.pausedAt) return;
  const start = new Date(task.pausedAt).getTime();
  task.actualBreaks = [...(task.actualBreaks || []), { start: task.pausedAt, end: new Date(current).toISOString() }];
  if (current > start && Array.isArray(task.breaks)) {
    task.breaks = task.breaks.filter(item => new Date(item.start).getTime() >= current || new Date(item.end).getTime() <= start);
  }
}
// Records the active break and continues the task. Returns whether it changed.
function resumeTask(task, current) {
  if (task.status !== 'paused') return false;
  recordActiveBreak(task, current);
  task.pausedAt = null;
  task.status = new Date(task.end).getTime() <= current ? 'extended' : 'active';
  return true;
}
// Starts an unstarted task now and completes any other task in progress. Its times and breaks
// move to the actual start, so waiting is never counted as work. Returns whether it changed.
function startTask(tasks, task, current) {
  if (isStarted(task) || task.status === 'completed') return false;
  if (task.status === 'scheduled') {
    moveTask(task, current);
    const dayEnd = new Date(current).setHours(23, 59, 59, 999);
    if (task.openEnded) task.end = new Date(current + 1).toISOString();
    if (task.openEnded || new Date(task.end).getTime() > dayEnd) {
      if (!task.openEnded) task.end = new Date(dayEnd).toISOString();
      task.breaks = (task.breaks || []).filter(item => new Date(item.start).getTime() < dayEnd)
        .map(item => ({ ...item, end: new Date(Math.min(new Date(item.end).getTime(), dayEnd)).toISOString() }));
    }
  }
  // A task without an end time runs over from the start, so it never asks to extend or finish.
  task.status = task.openEnded ? 'extended' : 'active';
  task.delayed = false;
  task.reminded = { ...(task.reminded || {}), start: true, ...(task.openEnded && { end: true }) };
  keepOneStarted(tasks, current, task);
  return true;
}
// Completes a started task at the given time, along with any active break.
function finishStartedTask(task, end) {
  // A task that ends as it starts keeps a valid, practically empty, interval.
  if (new Date(task.start).getTime() >= end) task.start = new Date(end - 1).toISOString();
  const endedAt = new Date(end).toISOString();
  if (task.status === 'paused') recordActiveBreak(task, end);
  task.pausedAt = null;
  task.status = 'completed';
  delete task.openEnded;
  setCompletedTaskEnd(task, endedAt);
  task.completedAt = endedAt;
}
// Only one task can be in progress. Keeps the given task, or the one that started last, and
// completes the others when it started, so no time is counted twice. Returns whether any changed.
function keepOneStarted(tasks, current, keep = null) {
  const started = tasks.filter(isStarted);
  if (started.length < 2) return false;
  const startOf = task => new Date(task.start).getTime();
  const kept = keep || started.reduce((latest, task) => startOf(task) >= startOf(latest) ? task : latest);
  const end = Math.min(current, startOf(kept));
  started.filter(task => task !== kept).forEach(task => finishStartedTask(task, end));
  return true;
}
// Times are shown in minutes, so a task is due from the start of its minute.
function isDue(task, current) {
  return Math.floor(new Date(task.start).getTime() / 60000) <= Math.floor(current / 60000);
}
// Marks tasks that are due while nothing is in progress and returns the ones to ask about.
// startFree records that the user was asked with nothing in progress, so a task that alerted
// while another was running over asks again once that one is finished.
function takeDueTasks(tasks, current) {
  if (tasks.some(isStarted)) return [];
  const due = tasks.filter(task => task.status === 'scheduled' && !task.delayed &&
    isDue(task, current) && !(task.reminded?.start && task.reminded.startFree));
  due.forEach(task => { task.reminded = { ...(task.reminded || {}), start: true, startFree: true }; });
  return due;
}
// True once a started task reaches its scheduled end, whether working or on a break.
function isRunningOver(task, current) {
  return isStarted(task) && (task.status === 'extended' || new Date(task.end).getTime() <= current);
}
// Keeps tasks from overlapping: unstarted tasks wait for started work, then run in order.
// Delayed tasks move along with the clock and push later ones back. Free time is used up
// first. Returns whether any task moved.
function resolveOverlaps(tasks, current) {
  // Whole minutes keep repeated calls from moving tasks by a few milliseconds each time.
  const minute = Math.floor(current / 60000) * 60000;
  const endOf = task => new Date(task.end).getTime();
  const earliestStart = task => Math.max(new Date(task.start).getTime(), task.delayed ? minute : 0);
  const waiting = tasks.filter(task => task.status !== 'completed' && !isStarted(task))
    .sort((first, second) => earliestStart(first) - earliestStart(second) || Boolean(second.delayed) - Boolean(first.delayed));
  let freeAt = Math.max(0, ...tasks.filter(isStarted).map(task => isRunningOver(task, current) ? Math.max(endOf(task), minute) : endOf(task)));
  let changed = false;
  for (const task of waiting) {
    const start = new Date(task.start).getTime();
    const target = Math.max(earliestStart(task), freeAt);
    if (start < target) {
      // Tasks that no longer fit before midnight stay where they are.
      if (!sameLocalDay(new Date(start), new Date(target + endOf(task) - start))) {
        if (task.delayed) continue;
        break;
      }
      moveTask(task, target);
      // A task moved into the future alerts again at its new start.
      // One pushed back by started work asks again once that work is finished.
      if (!task.delayed) task.reminded = { ...(task.reminded || {}), startFree: false, ...(target > current && { start: false }) };
      changed = true;
    }
    freeAt = Math.max(freeAt, endOf(task));
  }
  return changed;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { effectiveNow, sameLocalDay, isSingleDayTask, tasksFromToday, setCompletedTaskEnd, moveTask, isStarted, pauseTask, resumeTask, startTask, finishStartedTask, keepOneStarted, isDue, takeDueTasks, isRunningOver, resolveOverlaps };
}
