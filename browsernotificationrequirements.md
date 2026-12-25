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
- The notification provides **Start now** and **Delay** buttons.
- **Start now** changes the task to active.
- **Delay** does not start the task. The task remains scheduled, and its
  position in the day timeline continues to be pushed back until the user
  starts it manually.
- Delaying a task does not create a recurring popup at a fixed interval.

## Calendar task finish

- A task created to start immediately must have a finish time.
- When that finish time is reached and the task is unfinished, a system
  notification appears.
- The notification displays the task title.
- The notification provides **Extend** and **Finish** buttons.
- **Finish** completes the task.
- **Extend** leaves the task active, changes it to extended status, and allows
  the task to continue growing while later tasks are pushed back.
- Extending a task does not create recurring popups at a fixed interval.

## Scheduled task breaks

- When a scheduled break start time arrives for an active task, a system notification appears.
- The break start notification displays the text **It's time to take a break**.
- The break start notification provides **Begin** and **Cancel** buttons.
  - **Begin** starts the break as scheduled (pausing the task).
  - **Cancel** does not start the break and removes that break from the task schedule.
- When a scheduled break end time arrives, a system notification appears displaying **Time to resume [Task Name]**.
- The break end notification only appears if the task is active (in active, extended, or paused status, and not completed or delayed).
- The break end notification provides **Resume** and **Snooze** buttons.
  - **Resume** resumes the task as scheduled (returning it to active work).
  - **Snooze** continues the break. Every 5 minutes, the user receives the same notification again until the user clicks resume.
