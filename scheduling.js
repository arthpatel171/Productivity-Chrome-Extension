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
// Completes a started task at the given time, along with any active break.
function finishStartedTask(task, end) {
  // A task that ends as it starts keeps a valid, practically empty, interval.
  if (new Date(task.start).getTime() >= end) task.start = new Date(end - 1).toISOString();
  const endedAt = new Date(end).toISOString();
  if (task.status === 'paused' && task.pausedAt) task.actualBreaks = [...(task.actualBreaks || []), { start: task.pausedAt, end: endedAt }];
  task.pausedAt = null;
  task.status = 'completed';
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
// True once a started task reaches its scheduled end, whether working or on a break.
function isRunningOver(task, current) {
  return isStarted(task) && (task.status === 'extended' || new Date(task.end).getTime() <= current);
}
// Scheduled tasks wait for started work, then run in order without overlapping. Free time
// is used up first. Returns whether any task moved.
function resolveOverlaps(tasks, current) {
  // Whole minutes keep repeated calls from moving tasks by a few milliseconds each time.
  const minute = Math.floor(current / 60000) * 60000;
  const endOf = task => new Date(task.end).getTime();
  const waiting = tasks.filter(task => task.status === 'scheduled' && !task.delayed)
    .sort((first, second) => new Date(first.start) - new Date(second.start));
  let freeAt = Math.max(0, ...tasks.filter(isStarted).map(task => isRunningOver(task, current) ? Math.max(endOf(task), minute) : endOf(task)));
  let changed = false;
  for (const task of waiting) {
    const start = new Date(task.start).getTime();
    if (start < freeAt) {
      // Tasks that no longer fit before midnight stay where they are.
      if (!sameLocalDay(new Date(start), new Date(freeAt + endOf(task) - start))) break;
      moveTask(task, freeAt);
      // A task moved into the future alerts again at its new start.
      if (freeAt > current) task.reminded = { ...(task.reminded || {}), start: false };
      changed = true;
    }
    freeAt = Math.max(freeAt, endOf(task));
  }
  return changed;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { effectiveNow, sameLocalDay, isSingleDayTask, setCompletedTaskEnd, moveTask, isStarted, finishStartedTask, keepOneStarted, isRunningOver, resolveOverlaps };
}
