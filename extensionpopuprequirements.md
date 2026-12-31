# Extension Popup Requirements

The popup opens from the extension's toolbar icon. It lets the user check on the
day and control the current task without opening the workspace. Scheduling rules are
in [`requirements.md`](./requirements.md), and system notifications are covered in
[`browsernotificationrequirements.md`](./browsernotificationrequirements.md).

## 1. Layout

The popup contains:

- The **Offline Workspace** title.
- A break control for the current task.
- A **Silent notifications** checkbox with an information tooltip.
- An **Open workspace** button.
- The timer and stopwatch, if in use, and a card for each unfinished task.

The popup uses the same dark or light theme as the workspace and updates when stored
data changes.

## 2. Break control

- The control acts on the current active, extended, or paused task.
- While the user is working, it shows **Take a Break**. Selecting it pauses work
  tracking and starts an actual break immediately, whether or not one was scheduled.
- While the user is on a break, it shows **Resume**. Selecting it records the break
  and continues the task.
- With no such task, it is disabled and shows **No active task**.

## 3. Silent notifications

- When checked, browser notifications are hidden. Timers, alarms, and task
  scheduling continue.
- The setting is saved.

## 4. Open workspace

- If the workspace is open in any browser window, its tab is selected and its window
  is brought to the front. A minimized window is restored.
- Otherwise, the workspace opens in a new tab.

## 5. Status

- **Timer** shows the remaining time of a running or paused countdown.
- **Stopwatch** shows the elapsed time of a running or paused stopwatch, below the timer if
  both are shown.
- Both use `HH:MM:SS` and refresh every second. One that is unused, reset, or finished is
  not shown.
- Every unfinished task has a card in the task's color with its title and start time.
- The rest of the card depends on the task:

| Task | Status text | Button |
| --- | --- | --- |
| Scheduled | Scheduled end time | **Start** |
| Active or extended | Scheduled end time | **Finish task** |
| Scheduled or extended, without an end time | **No end time.** | **Start** or **Finish task** |
| Paused | **Task is paused.** | **Finish task** |
| Delayed | **Scheduled start time has passed.** in red | **Start** |

- **Finish task** completes the task at the current time and ends any active break.
- **Start** begins the task now, even before its scheduled start. Its start, end, and scheduled breaks move to
  the current time. Any other task in progress is completed.
- If an action fails, the popup shows an error message.
