## Browser action popup status

When the user opens the extension's browser action popup:

- An extended task shows its scheduled end time in the same white text style as
  its start time.
- The extended-task status includes a **Finish task** button.
- An active task includes a **Finish task** button.
- An active or extended task has a top-right **Take a Break** control.
- Clicking **Take a Break** immediately pauses work tracking and begins an
  actual break at the current timestamp, whether or not a scheduled break
  exists.
- While a task is paused, the top-right control is **Finish Break**.
- Clicking **Finish Break** records the actual break end and resumes work
  tracking at that timestamp. The task remains unfinished.
- If a scheduled break begins while a manual break is already active, the
  popup continues to show one active break; it must not create or count a
  second overlapping break.
- A scheduled task whose start time was delayed is shown with red text stating
  that its scheduled start time has passed.
- The delayed-task status includes a **Start** button.
- **Finish task** completes the extended task.
- **Finish task** also completes an active task.
- **Start** starts the delayed task, begins actual work tracking, and uses the
  shifted task start/end and break schedule.
- Finishing a task while a break is active closes both at the same timestamp.
- The popup does not count whitespace before, between, or after tasks as work
  or break time.

These browser action popup notices remain available until the corresponding task
action is taken or the task is finished from the workspace. The extension must
not use them as a recurring notification.

## Browser action popup interface

- The popup provides Offline Workspace branding, a top-right
  **Take a Break**/**Finish Break** task control, a **Silent notifications**
  checkbox, and an **Open workspace** button.
- **Open workspace** switches to the workspace tab if it is already open in any
  browser window, and opens a new tab otherwise.
- Checking **Silent notifications** suppresses browser notifications while
  timers, task alarms, and task scheduling continue to operate.
- The popup shows the countdown status in `HH:MM:SS` format.
- The countdown status refreshes at least once per second while the popup is
  open, using the stored end timestamp to show the current remaining time.
- The popup can show non-completed task status, including each task's title,
  start time, and scheduled end time.
- Task cards use the stored task color as their background color.
- Extended task end text uses the same white style as the start time.
- The popup includes an informational tooltip explaining browser notifications.
- The silent-notifications setting is persisted.
- The Take a Break/Finish Break control targets the current active, extended,
  or paused task and is disabled when no such task exists.
