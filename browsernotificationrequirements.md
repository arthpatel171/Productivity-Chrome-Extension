# Browser Notification Requirements

Only the Time tools and Calendar sections can trigger system notifications.
Notifications are delivered by the browser and do not require access to any
website or injection into the active page. The browser action popup is a
separate surface that the user opens manually.

## Time tools

- A timer notification is triggered only when a countdown reaches `00:00:00`.
- Stopwatch state does not trigger a notification.
- The timer notification displays **Timer complete** and provides a **Dismiss**
  button.
- Dismissing the notification ends that timer alert occurrence.

No other Time tools condition can trigger a popup.

## Calendar task start

- A task scheduled for a later start time triggers a system notification when its scheduled
  start time arrives.
- The notification displays the task title.
- The notification provides **Begin** and **Delay** buttons.
- **Begin** changes the task to active and begins actual work tracking.
- **Delay** does not start the task. The task remains scheduled, and its
  start, end, and scheduled break times move together until the user starts it
  manually.
- A delayed task produces no further task notifications until it is started
  manually. Starting it schedules its future task and break notifications
  relative to the updated timeline.
- Delaying a task does not create a recurring popup at a fixed interval.

## Calendar task finish

- When a task's effective finish time is reached and it is unfinished, a system
  notification appears.
- The notification displays the task title.
- The notification provides **Finish** and **Extend** buttons.
- **Finish** completes the task at the current time. If an actual break is
  active, the break ends at the same time.
- **Extend** preserves the current phase: active work continues to count as
  work, while an active break continues to count as break time.
- Extension first consumes available whitespace. Later tasks are shifted only
  when the extension reaches their effective start time. Their durations and
  scheduled break offsets are preserved.
- Extension and task shifts stop at the local date boundary. Calendar tasks are
  cleared at midnight, or at the next browser startup if the browser was closed.
- If a shifted task's effective start time has arrived, its start notification
  is sent immediately unless that task was started or delayed.
- Extending a task does not create recurring popups at a fixed interval.

## Scheduled task breaks

- When a scheduled break start time arrives for an active task, a system notification appears.
- The break start notification displays the text **It's time to take a break**.
- The break start notification provides **Begin** and **Cancel** buttons.
  - **Begin** starts an actual break and pauses work tracking.
  - **Cancel** does not start the break and removes that break from the task schedule.
- A scheduled break is not counted as actual break time until it is begun.
- If a manual break is already active when a scheduled break begins, suppress
  the scheduled break-start notification and do not create a second or
  overlapping actual break.
- When a scheduled break end time arrives while its actual break is active, a
  notification appears displaying **Time to resume [Task Name]** with **End**
  and **Extend** buttons.
  - **End** closes the actual break at the current time and resumes work.
  - **Extend** keeps the break active; the break continues to grow and later
    tasks are shifted as the extension consumes whitespace.
- If the break was never begun or has already ended, no break-end notification
  appears.
- If the task's finish time arrives while a break is active, the task-finish
  notification offers **Finish** and **Extend**. Finishing closes both task
  and break; extending keeps the break active.
- A break notification must not create overlapping break intervals or count a
  scheduled interval and its actual pause twice.
