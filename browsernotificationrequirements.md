# Browser Notification Requirements

Notifications tell the user when a task, break, or countdown needs a decision,
even when the workspace is closed. This document defines when they appear and what
their buttons do. Scheduling rules are in [`requirements.md`](./requirements.md),
and the toolbar popup is covered in
[`extensionpopuprequirements.md`](./extensionpopuprequirements.md).

## 1. General rules

- Only countdowns, tasks, and scheduled breaks trigger notifications. The
  stopwatch and notes never do.
- Notifications use the browser's notification system. They need no website access
  and nothing is injected into pages.
- Notifications stay visible until the user acts on or closes them, where the
  operating system allows it.
- Only **Snooze** repeats a notification at a fixed interval.
- Clicking the body of a task or break notification opens the workspace, or
  switches to it if it is already open. Clicking the body of the countdown
  notification dismisses it.
- A notification that no longer applies is removed, for example when its task is
  finished, deleted, delayed, or moved to a later time.

### Silent notifications

- Turning on **Silent notifications** in the popup removes visible notifications
  and prevents new ones.
- Alarms, countdowns, and task shifting continue to run.

### Missed notifications

- At browser startup, the extension shows notifications that came due while the
  browser was closed: a task start, a task finish, a scheduled break still in
  progress, a scheduled break end during an ongoing break, or a completed countdown.
- Tasks from earlier days are removed first and never notify.

## 2. Countdown

- Appears when a countdown reaches `00:00:00`.
- Shows **Timer complete** with a **Dismiss** button.
- **Dismiss** ends that alert.

## 3. Task start

- Appears when a scheduled task's start time arrives. The title is the task title.
- The task does not start by itself, and no time is counted until the user starts it.
- **Start now** makes the task active. Its start, end, and scheduled breaks move to
  the moment it is started, keeping its duration. Any other task in progress is
  completed at that moment.
- When a task that was running over is finished, the task waiting for it notifies
  immediately, even if it notified before. This includes a task that starts in the
  same minute the other one is finished.
- **Delay** leaves the task unstarted. It sends no more notifications until the
  user starts it from the popup or the task editor.
- Closing the notification leaves the task scheduled. It can still be started from
  the popup or the task editor.
- If an unstarted task is moved to a future time, it notifies again at that time.
- If it is pushed minute by minute behind a task that is running over, it does not
  notify again each time it moves.

## 4. Task finish

- Appears when a started task reaches its scheduled end unfinished, including while
  the user is on a break. The title is the task title.
- **Extend** closes the notification and lets the task continue. Work keeps counting
  as work, and an active break stays active and keeps counting as a break.
- **Finish** completes the task at the current time and ends any active break at the
  same moment.
- A task without an end time does not show this notification.
- A task keeps running over until it is finished, even if the notification is
  ignored.

## 5. Scheduled breaks

### Break start

- Appears when a scheduled break begins and the task is being worked on.
- Shows the task title and **It's time to take a break**.
- **Begin** starts an actual break and pauses work tracking.
- **Cancel** removes that break from the task.
- It does not appear if the user is already on a break.

### Break end

- Appears when a scheduled break ends while the user is on a break, whether that
  break began from the schedule or manually.
- Shows **Time to resume [task title]**.
- **Resume** records the break and continues the task.
- **Snooze** keeps the break active and repeats the notification every 5 minutes
  until the user resumes or finishes the task.
- It does not appear if the break was never begun or has already ended.
