# Offline Workspace Requirements

Offline Workspace helps people plan the current day, record the time they actually
spend working and on breaks, and keep notes and timers beside that plan. It works
from local browser storage and needs no account.

This document describes how the workspace, scheduling, and storage must behave. Two
companion documents cover the other surfaces:

- [`browsernotificationrequirements.md`](./browsernotificationrequirements.md):
  system notifications
- [`extensionpopuprequirements.md`](./extensionpopuprequirements.md): toolbar popup

## 1. Principles

- **Today only.** The calendar holds the current local day and resets at midnight.
- **Actual time, not planned time.** Work counts from when a task starts until it is paused
  or finished. Unstarted tasks and gaps count as nothing.
- **The plan adapts.** When a task runs over or starts late, later tasks move only as
  far as needed.
- **Local data.** User data stays in the browser. The extension has no access to
  websites.

## 2. Platform

- The extension uses Manifest V3 and supports desktop Chrome and Edge, version 116
  or newer.
- It consists of:
  - `app.html`, `app.js`, and `styles.css`: the workspace
  - `popup.html` and `popup.js`: the toolbar popup
  - `background.js`: the service worker
  - `scheduling.js`: scheduling rules shared by all three
- It requests only these permissions:
  - `storage`: save user data
  - `unlimitedStorage`: remove the default size limit so notes with images keep saving
  - `alarms`: run timers and reminders in the background
  - `notifications`: show reminders
- Data is shared across the extension and is not separated by website or tab.
- The extension is fully offline. Interface fonts are bundled, and the content security
  policy blocks its pages from loading anything from the internet.

## 3. Workspace

- The workspace has three tabs: **Calendar**, **Notes**, and **Time tools**. It opens
  on Calendar.
- The header contains the title, a theme toggle, and the **Import/Export** menu.
- Results and validation errors appear as short messages.
- Opening the workspace from the popup or a notification switches to an existing
  workspace tab in any browser window, or opens a new tab if there is none.

## 4. Tasks

### 4.1 Data and statuses

A task has an identifier, title, color, start, end, status, scheduled breaks
(`breaks`), and actual breaks (`actualBreaks`). A task without an end time is marked
`openEnded`.

| Status | Meaning |
| --- | --- |
| `scheduled` | Not started. It may also be marked as delayed. |
| `active` | Being worked on |
| `paused` | On a break |
| `extended` | Being worked on past its scheduled end, or without an end time |
| `completed` | Finished |

### 4.2 Creating and editing

- **+ New task**, in the calendar's top banner, opens the editor. Clicking a task on the calendar opens it for
  editing.
- The editor contains the title, color, start time, end time, and breaks. Tasks always
  belong to the current day, so there are no date fields.
- Title and start time are required. The end time is optional (see 4.8).
- The start defaults to the beginning of the next free time longer than 10 minutes, from the
  current time on. If none is left before midnight, it defaults to the current time.
- Times use a 12-hour clock with AM/PM buttons. Compact entries are formatted when the
  field loses focus: `546` becomes `5:46`, `1207` becomes `12:07`, and `3` becomes
  `3:00`.
- AM/PM is predicted when a time is typed, and the user can change it:
  - **Start:** the closest time from the current minute on, before midnight. If both have
    passed, or the task has already begun, it is the latest time that has passed.
  - **End:** the one that gives the shortest valid duration.
- A new task's status depends on its times:
  - Start is the current minute, or start is past and end is future: `active`
  - Start is in the future: `scheduled`
  - Start and end are both past: `completed`
  - No end time: `extended` if the start is now or past, otherwise `scheduled`
- A task must end after it starts, on the same day, and must not overlap any
  other task, including finished ones. Times are compared by the minute. Delayed tasks move
  out of the way instead.
- A started task cannot be given a start in the future.
- Times that are not edited keep their exact values, and only new times cancel a delay or
  notify again.
- For an extended task, the end field follows the current time until the user edits it.
  Saving an edited end time of any started task, compared by minute, has these effects:
  - Before the current time: the task is finished at the entered time.
  - The current time: the task is extended.
  - After the current time: the task becomes active, moves later scheduled tasks back if
    needed, and offers **Extend** or **Finish** again when the new end is reached.
- Changing a finished task so that it starts before and ends after the current time makes it
  active again, and it offers **Extend** or **Finish** when the new end is reached. If it now
  lies entirely ahead, it becomes scheduled.
- Active, extended, and paused tasks offer **Finish Task** and **Pause Task** or
  **Resume Task**. Tasks that have not started, including delayed tasks, offer **Start Task**
  and cannot be finished.
- Every existing task offers **Delete Task**, which requires confirmation. The deleted
  task's time becomes free time and contributes nothing to the Activity Breakdown.
- Enter saves the task. Clicking outside the editor or pressing Escape does not close
  it; Escape closes only the color palette.
- If a task changes in the background while its editor is open, fields the user has
  edited keep their values and the others update.

### 4.3 Colors

- The palette has ten standard colors and a custom color picker.
- A new task gets a random standard color that no task on the calendar uses. Once all ten
  are used, it gets a random custom color instead.
- Typing the title of a task on today's calendar selects that task's color, unless the user has
  picked a color.

### 4.4 Starting, delaying, and finishing

- A scheduled task records no time until it is started.
- When the current time reaches a scheduled task, a notification asks the user to start or
  delay it. If another task was running over, the user is asked again the moment that task is
  finished.
- An unstarted task can be started at any time from the popup or the editor, even if its start
  notification was closed or hidden.
- Starting a task moves its start, end, and scheduled breaks to the current time and
  keeps its duration. If it would run past midnight, it ends at the end of the day.
- A delayed task stays unstarted and moves along with the current time, or stays behind the
  task in progress. It pushes later tasks back, so they do not notify until it is started and
  finished, or deleted. Several delayed tasks follow one another.
- Finishing a task ends it at the current time, along with any active break. Breaks
  after that time are removed, and a break that crosses it is shortened.
- Changing the end of a completed task applies the same break cleanup.

- **Only one task can be in progress at a time**, whether active, extended, or on a break.
  - Starting a task, from a notification, the popup, or the editor, completes any other task
    in progress at the moment the new one starts, including its active break.
  - Tasks that have not started are not completed.
  - If saved or imported data has several tasks in progress, the one that started last
    continues and the others are completed at its start time.

### 4.5 Breaks

- A scheduled break is a plan. It counts as break time only once it is begun.
- Scheduled breaks must fall within the task and must not overlap each other.
- An actual break starts when the user begins a scheduled break or pauses the task. It
  ends when the user resumes or finishes the task.
- When an actual break ends, any scheduled breaks it overlaps are deleted, because it
  replaces them. Until then they stay, so the reminder to resume still appears.
- Breaks entered or edited in the editor that are entirely in the past are recorded as actual
  breaks. A scheduled break that was never begun is not, and neither are breaks of a task that
  has not started.
- The editor lists actual, ongoing, and scheduled breaks in time order. Actual breaks
  can be deleted, and scheduled breaks can be added, edited, or removed.

### 4.6 Running over and moving later tasks

- A started task that reaches its end unfinished keeps running, either as work or as a
  break, until the user finishes it.
- One rule positions later tasks: **unstarted tasks wait for started work, then run in
  order without overlapping.**
  - Free time is used up before any task moves.
  - Each task moves only as far as needed and keeps its duration and break offsets.
  - Started and completed tasks are not moved by this rule.
  - A scheduled task whose start has passed moves to after the started task it conflicts
    with. If nothing is in progress, it stays at its planned time.
  - Tasks that would no longer fit before midnight stay where they are.
- Only the service worker applies this rule. It does so whenever it rebuilds alarms, and
  about once a minute while a task runs over or is delayed.

### 4.7 Example

Painting is planned for 3:00–4:00 PM. Homework is planned for 4:15–5:00 PM with a break
at 4:20–4:30 PM. The user starts painting on time and takes a break at 3:45 PM.

- **Finished at 4:00 PM:** painting has 45 minutes of work and 15 minutes of break. The
  gap until 4:15 PM counts as nothing.
- **Extended at 4:00 PM:** the break continues. Homework stays at 4:15 PM until painting
  reaches that time, then moves back while keeping its 45-minute duration.
- **Homework delayed and started at 4:25 PM:** it runs 4:25–5:10 PM, and its break moves
  to 4:30–4:40 PM.

### 4.8 Tasks without an end time

- Once started, the task grows with the current time until the user finishes it, like a task
  that runs over. It moves later tasks back and never asks to extend or finish.
- Before it starts, it is drawn 30 minutes long, or shorter if another task or midnight comes
  first, and is labeled **No end time**.
- Its breaks can be at any time after its start, before midnight.
- Entering an end time in the editor makes it an ordinary task. Clearing the end time of an
  unfinished task removes its end. A finished task needs an end time.

## 5. Calendar

- The calendar shows the current day on a vertical, scrollable timeline with 30-minute
  grid lines, at 2 pixels per minute, ending at midnight. A marker labeled with the current
  time shows the present, and the time before it is shaded.
- Task positions and heights use exact times.
- The timeline starts at the earliest of 8:00 AM, the current half hour, and the half hour
  of the first task. For example, with a task at 6:01 AM it starts at 6:00 AM.
- **Day start** overrides this while the workspace stays open on that day.
- Tasks use a tint of their color with a colored left edge. The edge is green for
  completed tasks and red for extended tasks. Breaks are striped, except scheduled breaks
  that passed without being taken.
- The calendar opens scrolled to the current time. It refreshes at least every 30 seconds and
  keeps its scroll position.
- In windows wider than 900 pixels, the calendar takes three quarters of the width and the
  Activity Breakdown one quarter. Both fit the window height, so the page itself does not
  scroll. In narrower windows the Activity Breakdown is below the calendar.

### 5.1 Midnight reset

- At local midnight, all tasks and the calendar view settings are cleared. Notes, timers,
  and other settings are kept.
- Nothing about a deleted task is kept, including its color, alarms, and notifications.
- If the browser was closed at midnight, tasks from earlier days are removed the next time
  the service worker schedules tasks, including at browser startup.

### 5.2 Activity Breakdown

- A donut chart shows today's actual work and break time and refreshes
  every second.
- Work is grouped into slices by task color. All breaks share one striped slice.
- The center shows the total tracked time. Hovering over a slice shows its name, duration,
  and percentage.
- The legend lists each task title with its color, percentage, and duration, longest first.
  Tasks with the same title are combined, and breaks are listed last.
- Percentages are shares of total work and break time.
- With no tracked time, the chart shows **No day breakdown to display**.

## 6. Notes

- Users can create, rename, and delete notes. Deleting asks for confirmation, and the last
  note cannot be deleted.
- A new note has an empty title with the cursor in it. **New note** is shown as a placeholder until a
  title is typed.
- A note contains text boxes. Each has a title and can be added, deleted, collapsed, and
  reordered by dragging its handle. The **+** button below the last text box adds one
  and scrolls to the bottom of the page.

### 6.1 Formatting

- The toolbar offers bold, italic, underline, bulleted and numbered lists, font, font size,
  text color, and highlight color.
- Toolbar buttons for formats in use at the caret have a blue border.
- Font, size, and color changes apply only to selected text. With a caret and no selection,
  they apply to text typed next.
- If a text box is empty or has not been clicked into, font and size set its default.
- The font list shows up to eight recently used fonts first.
- The text color button shows the color at the caret. It opens a palette with standard colors,
  up to five recent custom colors, a custom color picker, and an option to remove the color.
- The highlight button applies the last used highlight color, shown as a bar on the button, or
  removes it from text that already has it. Its arrow opens a grid of 15 colors and
  **No Color**. Text without its own color turns black or white to stay readable.
- Markdown is formatted as it is typed:
  - At the start of a line, `# `, `## `, and `### ` create headings, `> ` a quote, `* ` or
    `- ` a bulleted list, and `1. ` or `1) ` a numbered list.
  - `**bold**`, `*italic*` or `_italic_`, and `~~strikethrough~~` format the enclosed text.
  - Undo brings back the typed characters. Enter on an empty quote line ends the quote.

### 6.2 Pasting

- Text is pasted without formatting.
- Image files, screenshots, and copied images are stored in the note. Linked web images
  are not loaded.
- Images are inserted into the text box and can be selected, resized with eight handles, and
  removed with Backspace or Delete.

## 7. Time tools

### 7.1 Stopwatch

- Supports start, pause, resume, reset, and laps with editable descriptions.
- Shows `HH:MM:SS` in a dial that fills once a minute, and keeps counting while the workspace is
  closed.
- The main button matches the saved state after a reload or import.
- Reset clears the time and all laps.

### 7.2 Countdown

- Takes hours, minutes, and seconds. A duration of zero is rejected.
- The ticks around the time show the share of the countdown that is left. All are lit at the
  start, and none at the end.
- The main button shows **Start** when no countdown is set, **Pause** while one is running,
  and **Resume** while one is paused.
- A paused countdown keeps its remaining time, including after a reload, and does not notify.
- Only one countdown can run at a time. **Reset** clears it and sets the
  hours, minutes, and seconds fields to 0.
- It can complete while the workspace is closed. If the browser is closed, it completes at
  the next startup.

## 8. Appearance

- Dark is the default theme, and light is available from the header. The choice applies to
  the workspace and popup and is saved.
- The header shows a landscape, by day in the light theme and by night in the dark theme. Its
  sun or moon drifts across the sky in 4 minutes, then back the other way, without stopping. It
  stays still when the system requests reduced motion.
- Text keeps a contrast of at least 4.5:1 on every standard task color, in both themes.
- Animations are reduced when the system requests reduced motion.
- A background image embedded in imported settings replaces the landscape in the workspace. Links to
  web images are blocked, and there is no control for entering one.

## 9. Import and export

- The menu has two buttons, **Export Backup** and **Import Backup**. A backup is one JSON
  file with all notes, tasks, timers, and settings.
- Importing replaces the notes, tasks, and timers found in the file. Settings are merged with current
  settings.
- Invalid JSON and damaged or incomplete data are rejected without changing anything, as
  are schedules with a task that crosses midnight.
- Imports never change the manual time override.
- Imported tasks from earlier days are removed by the midnight-reset rules.

## 10. Storage and synchronization

- Data is stored in `chrome.storage.local` under `notes`, `tasks`, `stopwatch`, `countdown`,
  `settings`, and `calendar`.
- Changes appear in other open workspace tabs and the popup without a reload.
- A tab does not treat its own saves as outside changes, and changes from another tab do not
  disconnect open note editors from saved data.
- Typing in notes is saved about 400 milliseconds after the user pauses, and immediately
  when the editor loses focus or the workspace is hidden or closed.
- Returning to the workspace tab keeps the selected note, Day start, and unsaved task edits.
- If a workspace save fails, a message says the latest changes are not stored and suggests
  exporting a backup.

## 11. Service worker

- Alarms are rebuilt on installation, at browser startup, and when tasks, settings, or the
  countdown change.
- Task and break alarms that are already due are kept during a rebuild so their
  notifications are not lost.
- Startup removes tasks from earlier days, schedules alarms, then checks for missed
  notifications.
- Repeating work uses one-time alarms that are set again each time.
- Events are handled one at a time, so two that arrive together cannot overwrite each other's
  changes.
- Errors are logged to the service worker console.

## 12. Manual time override

- A development control can fix the extension's clock at a chosen time of day. It is hidden
  in the workspace.
- While it is on, the chosen time replaces the current time for tasks and timers and does
  not advance. Task, break, and countdown alarms are suspended.

## 13. Not supported

- Planning other days, recurring tasks, or task history
- Tasks that cross midnight
- Overlapping unfinished tasks, or more than one task in progress
- More than one countdown at a time
- Accounts, cloud sync, or per-website workspaces
- Reminders shown inside web pages
