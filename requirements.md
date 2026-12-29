# Offline Workspace Requirements

This document defines the required behavior of **Offline Workspace**. The
task, break, calendar, and Activity Breakdown requirements include intended
behavior that may differ from the current implementation.

## 1. Product and platform

- The product name is **Offline Workspace**.
- The extension uses Manifest V3 and is intended for desktop Chrome and Edge.
- The extension contains:
  - `popup.html` and `popup.js` for the browser action popup.
  - `app.html`, `app.js`, and `styles.css` for the full workspace.
  - `background.js` as the Manifest V3 service worker.
  - `scheduling.js` for the scheduling rules shared by all three.
- User data is stored in the browser's `chrome.storage.local` area.
- Data is global to the extension and is not separated by website, tab, or
  browser origin.
- Notes, tasks, timers, theme settings, recent fonts, and calendar settings do
  not require an external server or cloud account.
- The extension requests storage, unlimited storage, alarms, and notifications
  permissions only. Unlimited storage removes the default local storage limit so
  notes with pasted images can keep saving.
- The extension does not require access to or rewrite host-page content.
- Users can silence browser notifications without disabling timers, task alarms,
  or task scheduling.

## 2. Workspace shell and navigation

The full workspace is opened from the browser popup or by clicking a task or break
notification. If it is already open in any browser window, that window and tab are
brought to the front instead of opening another. The workspace contains three tabs:

1. **Calendar**
2. **Notes**
3. **Time tools**

- The Calendar tab is active and visible when the workspace first loads.
- The selected tab controls which workspace section is visible.
- Switching between Calendar, Notes, and Time tools uses a brief fade-and-rise
  transition, and the active tab indicator transitions smoothly.
- The Calendar page uses the motto **Plan the day** and the title
  **Calendar and tasks**.
- The Notes page uses the motto **Write freely** and the title **Notes**.
- The Time tools page uses the motto **Keep momentum** and the title
  **Time tools**.
- The workspace header displays Offline Workspace branding, a theme toggle,
  and an Import/Export menu.
- The Offline Workspace title uses a bold, clean sans-serif display treatment
  in the workspace and browser popup.
- The workspace Settings button/menu has been removed.
- The workspace uses the current theme and persisted state when it loads.
- Status messages appear in the workspace status region when an operation
  reports a result or validation error.

## 3. Notes

### 3.1 Note management

- Users can create multiple notes with the **+ New Note** button.
- Every note has an editable title.
- The sidebar lists all notes.
- Selecting a note displays that note's text boxes in the editor area.
- The selected note is visually distinguished from unselected notes.
- Each note row includes a red trash button.
- Deleting a note requires confirmation.
- The final remaining note cannot be deleted; an explanatory status message is
  shown instead.
- Notes, titles, text boxes, ordering, and formatting are persisted in
  `chrome.storage.local`.

### 3.2 Text boxes

- A note can contain multiple text boxes.
- The active note's top bar contains the note title and an **+ Add Text Box**
  button.
- Each text box has an editable title.
- Each text box has a content-editable WYSIWYG editor.
- Pasting text into a text box inserts plain text without clipboard formatting.
- Pasting an image file, screenshot, or copied web image into a text box
  inserts it as a resizable image.
- Pasted images can be selected to show eight resize handles and resized
  horizontally or vertically within the text box. Their resized dimensions are
  persisted with the text-box content.
- Pressing Backspace or Delete while a pasted image is selected removes it.
- Text boxes can be deleted from their toolbar.
- Text boxes can be collapsed and expanded.
- Text boxes can be reordered vertically by dragging their six-dot drag handle.
- Dragging displays a dashed insertion placeholder.
- Dragging preserves the stored block identifiers and saves the resulting order.
- Text-box content, title, order, width, height, collapsed state, font, and
  color-related settings are persisted.
- Text boxes use saved width values and a saved minimum height.
- Typing content updates the saved height based on the editor's scroll height.
- New text boxes start with an empty editor, the title **Text box**, Arial font,
  and the default saved dimensions.
- The editor displays **Start typing...** when empty.

### 3.3 Editor shortcuts and toolbar

The WYSIWYG toolbar provides:

- Bold
- Italic
- Underline
- Bulleted list
- Numbered list
- Font family
- Font size
- Text color
- Highlight color
- Collapse/expand
- Delete text box

Typing shortcuts are supported:

- `# ` at the start of a line converts the line to an H1.
- `* ` or `- ` at the start of a line starts a bulleted list.
- `1) ` or `1. ` at the start of a line starts a numbered list.

### 3.4 Fonts

- The font selector includes common system fonts and additional named fonts.
- Font options are displayed using their own font where the browser supports
  that preview.
- The font selector includes Arial, Calibri, Cambria, Candara, Comic Sans MS,
  Consolas, Courier New, Georgia, Helvetica, Impact, Inter, Lucida Console,
  Lucida Sans, Merriweather, Monaco, Montserrat, Nunito, Palatino, Roboto,
  Segoe UI, Tahoma, Times New Roman, Trebuchet MS, Verdana, and Handlee.
- Up to eight recently used fonts are persisted.
- Recently used fonts are placed before the remaining font options without
  duplicates.
- Choosing a font records it as recently used.
- Font, font size, text color, and highlight color apply only to the selected
  text. With a caret and no selection, they apply to text typed next.
- If the text box is empty or has not been clicked into, font and font size set
  the default for the whole text box.
- Selecting text or placing the caret in formatted text attempts to synchronize
  the font selector with the browser's reported font name.
- Font behavior depends on browser support for `document.execCommand` and
  `queryCommandValue`.

### 3.5 Editor colors

- Text color and highlight color use native browser color inputs.
- The default text color comes from workspace settings.
- The default highlight color is dark blue.
- User-selected text colors are retained for the text box when they are used.
- Custom text colors are tracked only while they are still represented in the
  saved HTML.

## 4. Stopwatch and laps

- The Stopwatch appears in the Time tools tab.
- The stopwatch starts at `00:00:00`.
- It supports Start, Pause, Resume, and Reset.
- The display uses `HH:MM:SS` format.
- A Lap button records the elapsed time at that moment.
- Every lap has an editable description.
- Reset clears the elapsed time and all lap records.
- Stopwatch elapsed time, running state, and lap descriptions are persisted.
- The display updates once per second while the workspace is open.
- Stopwatch state remains stored when the workspace is closed or reloaded.
- The main stopwatch button always matches the stored state, including after a
  reload or import: **Pause** while running, **Resume** while paused with elapsed
  time, and **Start** after a reset.

## 5. Countdown

- The Countdown appears in the Time tools tab.
- It has separate numeric inputs for hours, minutes, and seconds.
- The inputs default to zero.
- Minutes and seconds are entered as non-negative values, with seconds limited
  to 0 through 59.
- The Countdown display starts at `00:00:00`.
- The display uses `HH:MM:SS` format.
- Start begins a single countdown when the entered duration is greater than zero.
- Reset clears the active countdown and its alarm state.
- A second countdown cannot be started while one is already active.
- Countdown state is persisted using an end timestamp.
- The service worker schedules the countdown alarm so the countdown can finish
  when the workspace page is closed.
- When the countdown reaches zero, the service worker marks it as alarm-active
  and processes the corresponding alert according to
  [`browsernotificationrequirements.md`](./browsernotificationrequirements.md).
- Invalid or zero-duration countdowns are rejected with a workspace status
  message.

## 6. Tasks and task form

### 6.1 Task data

Each task stores:

- A unique identifier, title, and color.
- Start and end timestamps for its scheduled or actual timeline.
- A status and optional actual start/completion timestamps.
- Optional reminder state.
- Scheduled break times in `breaks`, distinct from actual intervals in
  `actualBreaks`.
- The current break state, when paused, and recorded actual break intervals.

Task statuses include:

- `scheduled`
- `active`
- `paused`
- `extended`
- `completed`

Scheduled task times describe the plan. Actual work begins when the user
starts a task or resumes from a break and ends when the user pauses or finishes
it. Scheduled duration alone is not evidence that work was performed.
Ongoing work and ongoing breaks continue through the current time until the
user changes state.

Different task timeline intervals must not overlap. Actual breaks are intervals
inside their parent task and separate actual breaks must not overlap. The
parent task and its own break are an intentional overlay, not a conflict.
Intervals that meet at the same timestamp do not overlap.

### 6.2 Creating and editing tasks

- The Calendar page has a **+ New task** button.
- The task form contains:
  - Title
  - Color
  - Start time
  - End time (required for tasks that start immediately)
  - Save task
  - Cancel
- The form does not show start-date or end-date fields.
- The form does not show Start now or Schedule later radio options.
- New tasks use the current local day automatically.
- Start and end times are entered as clock text with compact, vertically stacked
  AM/PM radio buttons.
- The start-time field is required.
- When the new-task form opens, the start time defaults to the current local
  time.
- The end-time field is required when the task starts immediately and optional
  for a task scheduled to start later.
- The end-time field has no placeholder or prefilled time when the new-task form
  opens.
- If the end-time field is blank for a later-scheduled task, the task end is
  automatically set to one hour after the entered start time.
- When a new-task form opens, both AM/PM radio groups default to the current
  local period: AM in the morning and PM in the afternoon or evening.
- If the entered start time is the current local minute, the new task is
  created as active and starts immediately.
- If the entered start time is later than the current local time, the new task
  is created as scheduled.
- If both the entered start and end times are in the past, the new task is
  created as completed, with its scheduled end recorded as its actual end.
- If the entered start time is in the past and its end time is in the future,
  the new task is created as active.
- While editing an extended task, its end-time field follows the current time
  until the user manually edits that field.
- A scheduled task does not accrue work time until the user chooses **Begin**.
  Beginning moves the task's start, end, and scheduled breaks to the actual start
  time, keeping its duration. Waiting time before the actual start is never
  counted as work.
- If beginning late makes a task overlap later scheduled tasks, those tasks are
  pushed back. A task that would then run past midnight ends at the end of the day.
- Delaying a task moves its planned start, end, and scheduled break times
  together while preserving task duration and break offsets. The delayed task
  remains unstarted, sends no further task notifications, and contributes no
  work or break time until manually begun.
- New tasks may have a start time earlier than, equal to, or later than the
  current time.
- Existing tasks can be opened by clicking their calendar event.
- Clicking outside the task editor or pressing Escape does not dismiss it; use
  its close button, Cancel, or Save Task controls. Escape closes the color
  palette when that palette is open.
- Task details use a modal-style editor layout with a colored task badge,
  grouped title/color controls, a schedule card, a **BREAKS** section,
  and a separate action footer.
- The **BREAKS** section displays recorded past breaks, an ongoing break, and
  scheduled upcoming breaks for the task.
- Logged breaks can be removed from the **BREAKS** section; the removal is
  saved with the task.
- The task editor matches the dark reference layout: compact header with close
  control, uppercase field labels, rounded dark inputs, a schedule summary pill,
  compact break rows, and colored footer actions.
- The task-details action footer places Delete Task on the left and Cancel,
  pause/resume, finish, and Save Task controls on the right.
- Pressing Enter while focused on a task form input activates Save Task.
- Tab navigation skips task and break AM/PM toggle buttons; they remain clickable.
- Editing an existing task uses the task's stored local day and populates its
  stored start and end times.
- Editing does not expose date fields.
- While entering a task end time, AM/PM is selected to give the shortest valid
  same-day duration after the start time; the user can change it manually.
- Task start/end and break time fields accept compact digits such as `546`,
  `1207`, `135`, and `3`, then format them as `5:46`, `12:07`, `1:35`, and
  `3:00` when focus leaves the field.
- Saving an edit updates the task's title, color, start, and end values while
  preserving its existing task identity.
- Task details allow adding, editing, and removing break intervals.
- A newly added break defaults its AM/PM controls to the task's start and end
  periods.
- A scheduled break must have an end after its start, remain within the task's
  timeline, and not overlap another scheduled break.
- A scheduled break is a plan and does not count as break time until it is
  actually begun.
- When saving a task, a break with both start and end strictly before the
  current time is recorded as an actual break and removed from the scheduled
  breaks. Ongoing and future breaks remain scheduled.
- Starting a break manually from the browser popup records an actual break at
  that instant, even if the task had no scheduled break.
- An actual break remains active until the user ends it, finishes the task, or
  resumes work. Its actual interval ends at that action's timestamp.
- If a manually started break is already active when a scheduled break begins,
  do not start a second break or show a duplicate break-start notification.
  Count one actual break interval, not overlapping scheduled and actual
  intervals.
- Shifting a task shifts its scheduled breaks by the same amount, preserving
  their offsets from the task start.
- When a scheduled break start time arrives for an active task, a browser
  notification appears with "It's time to take a break" and Begin / Cancel
  buttons. Begin starts the break as scheduled (pausing the task), while Cancel
  does not start the break and removes that break from the task schedule.
- If no actual break is active at a scheduled break's end, no resume
  notification is shown.
- When a scheduled break end time arrives while an actual break is active, a
  browser notification appears displaying "Time to resume [Task Name]" with
  **End** and **Extend** buttons.
- **End** records the actual break end and resumes work. **Extend** keeps the
  break active and continues shifting later tasks after whitespace is consumed.
- If an actual manual break is already active at a scheduled break's start,
  suppress that break-start notification. At the scheduled break end, notify
  if the task is still on an actual break, whether that break began manually
  or through the scheduled break.
- The title is required.
- Invalid time text, invalid AM/PM combinations, or missing required values
  produce a status message.
- The end time must be after the start time.
- Tasks cannot overlap another non-completed task.
- Actual break intervals associated with one task cannot overlap one another.
- Task validation errors prevent saving.

### 6.3 Task colors

- The task form provides standard color swatches:
  - Dark Red
  - Red
  - Orange
  - Yellow
  - Light Green
  - Green
  - Teal
  - Blue
  - Dark Blue
  - Purple
- The selected standard color is visibly highlighted.
- Clicking the task color dot in the editor header opens the color palette.
- Opening a new task selects a random color from the ten standard presets.
- While creating or editing a task, typing a title matching another existing
  task immediately selects that task's color. A manual color selection takes
  precedence.
- A **Choose custom color** button opens the browser's native color picker.
- Standard and custom colors are stored in the task's `color` field.
- Task events use the stored task color.
- Invalid stored task colors fall back to the default blue task color.

### 6.4 Completing and deleting tasks

- Clicking a task opens its details at the top of the Calendar page.
- Task details display the scheduled time and, when available, the actual end
  time.
- An unfinished task always has a **Finish Task** button.
- Clicking **Finish Task** ends the task at the exact current time, regardless
  of the scheduled end time shown in the form.
- Finishing a task changes its status to completed, updates its effective end
  time, and stores its actual completion time.
- A completed task no longer shows the Finish Task button.
- An active or extended task can be paused from the browser popup or task
  details. Pausing records the exact pause timestamp and does not complete the
  task.
- A paused task can be resumed from the browser popup or task details.
- Resuming records the pause interval's exact end timestamp. A paused task
  remains unfinished until the user finishes it.
- Finishing while paused ends both the task and its active break at the same
  current timestamp.
- Finishing a task ends its actual work/break history at that timestamp;
  subsequent whitespace is not counted as task or break time.
- Finishing a task removes scheduled and actual breaks starting at or after its
  effective end, and clips any break that crosses that end.
- Editing a completed task's end time updates its chart end and applies the
  same break cleanup.
- Clicking **Delete task** asks for confirmation before removing the task.
- The task delete control uses the same compact red trash button as note
  deletion.
- Deleted tasks are removed from persisted state and subsequent calendar,
  popup, chart, and export output.

## 7. Calendar

### 7.1 Calendar view

- The Calendar tab shows the current local date only.
- The calendar has a vertical time axis.
- Grid lines and labels use 30-minute intervals.
- The calendar scale is 2 pixels per minute, or 60 pixels per 30 minutes.
- Task positions and heights use exact minute values rather than rounding task
  boxes to grid lines.
- The current time is shown with a current-time marker.
- The calendar body is vertically scrollable.
- Calendar scroll position is preserved when the calendar rerenders.
- Calendar tasks start and end on the same local date. The calendar does not
  display or schedule a task across a date boundary.
- The header always shows the current local date, even when the calendar body
  is scrolled.
- The calendar rerenders periodically while open.

### 7.2 Automatic visible start

- The calendar timeline is limited to the current local date.
- The visible calendar range ends at local midnight and has no add or remove
  hour controls.
- There is no visible-end textbox and no draggable calendar boundary.
- The automatic visible start is calculated from the current local time rounded
  down to the preceding 30-minute boundary, capped at 8:00 AM.
- The earliest valid task start on the current local day is also rounded down to
  its preceding 30-minute boundary.
- The calendar chooses the earlier of the current-time boundary, the earliest
  current-day task boundary, and 8:00 AM.
- For example, at 7:28 AM with a task starting at 6:01 AM, the calendar starts
  at 6:00 AM rather than 7:00 AM so the task is visible.
- At 12:41 AM without an earlier task, the automatic start is 12:30 AM.
- At 12:59 AM without an earlier task, the automatic start is 12:30 AM.
- At 12:01 AM without an earlier task, the automatic start is 12:00 AM.
- The Day start control in the calendar header allows the user to enter a
  different start time with a clock textbox and AM/PM selector.
- A manually selected start time takes precedence over the automatic
  calculation during the current extension session. The automatic start is
  calculated in memory when the extension is first opened for the day and is
  not stored as a day-specific value.
- Tasks whose start and end fall on different local dates are rejected,
  including tasks imported from JSON.

### 7.3 Task event display

- Events are clipped to the current-day calendar viewport.
- Clipping does not modify task data.
- Tasks outside the displayed timeline window are not displayed in that view.
- Scheduled task events use the task's selected color for their fill and side
  accent.
- Completed task events use a green side accent.
- Extended task events retain the original user-selected fill color.
- Extended task events replace only the left side accent with a solid red bar.
- Extended task events do not use a dashed border.
- Task event labels show the task title and displayed start/end times.
- Actual work portions use the task color as a solid fill.
- Actual break portions use the task color with diagonal dashed/hatched
  treatment, from the exact pause timestamp through the exact resume timestamp
  (or through the current time while the break remains active).
- A paused task event keeps its scheduled height. Its actual break portion is
  dashed from the pause timestamp through the current time, without styling
  future scheduled time as a break.
- Clicking or keyboard-activating a task event opens its task details.

### 7.4 Extended tasks and later tasks

- At a started task's scheduled end, if it has not been finished, the user is offered
  **Finish** or **Extend**.
- Extending preserves the task's current phase: actual work continues to grow
  if work is active; actual break time continues to grow if a break is active.
- One rule places later tasks: scheduled tasks wait for started work, then run in
  order without overlapping. It covers extending, extending during a break, and
  starting a task late.
- A scheduled task whose start passed without being started moves to directly
  after the started task it conflicts with, and alerts again at its new start.
  While no task is in progress, it stays at its planned time.
- Tasks that no longer fit before midnight stay where they are.
- Extension first occupies available whitespace after the task. Later tasks
  are shifted only when extension reaches their effective start time.
- When a later task is shifted, its duration is preserved. Its start, end, and
  scheduled breaks move together. Later tasks must remain non-overlapping.
- Each later task moves only as far as needed to avoid an overlap, so whitespace
  between later tasks is also consumed before the next task moves.
- Tasks that have already started keep their actual start time and are not
  shifted.
- As extension continues, it consumes whitespace in timeline order and pushes
  subsequent tasks forward as needed; whitespace is never counted as work or
  break time.
- If an extended task is finished during a break, both the break and task end
  at that timestamp. If finished during work, only the task ends.
- Task extension and cascading shifts stop at the local date boundary.
- When a shifted task's effective start time has arrived, its start
  notification is delivered immediately if it has not already been started
  or delayed.
- If finishing an extended task makes a later task's effective start equal to
  or earlier than the current time, notify the user immediately to begin or
  delay that task. If its effective start is still in the future, notify at
  that time.
- Extension and task-shift calculations preserve task durations and must not
  introduce task/task or actual-break/actual-break overlaps.
- Only the service worker moves tasks. It does so whenever it rebuilds alarms and
  about once a minute while a task runs past its scheduled end.

### 7.5 Task color pie chart

- The workspace has a full-width manual-time slider above its navigation tabs.
- Start and end time inputs define the slider range; the selected time is shown
  with the range controls. The range must be a valid, increasing interval in
  the current local day.
- **Allow override** makes the selected fixed time the current time throughout
  the extension, including the workspace, popup, task actions, countdowns, and
  background task checks. With override off, the real local clock is used.
- The fixed selected time does not advance on its own. Moving the slider updates
  workspace time-dependent displays and background task checks; Chrome real-time
  alarms and midnight cleanup are suspended while override is on.
- Moving the override past an active task's end or an ongoing break's end shows
  the corresponding notification once.
- An **Activity Breakdown** donut chart is placed below the calendar.
- The chart header displays the displayed activity day's total tracked time and
  a Live Sync indicator.
- The donut center displays the total tracked duration and the label
  **Total tracked**.
- Donut slices are separated by dark rounded gaps and grow slightly on hover.
- Hovering a slice replaces the center content with that slice's elapsed time,
  category name, and percentage; moving away restores the total tracked view.
- It is populated while the Calendar view is rendered and is not shown in the
  Notes or Time tools sections.
- The chart is empty when there are no valid task durations.
- When there are no valid task durations, the chart displays a grey pie with
  horizontal white text reading **No day breakdown to display** and a white
  border. Populated donuts do not have an outer border.
- The chart represents actual work and actual break time, not planned schedule
  duration. A scheduled task that has not been started contributes no time.
- A task contributes actual work from its actual start or most recent resume
  until its next pause or finish. While work is active, the interval ends at
  the current time.
- An actual break contributes to a separate **Breaks** category from its
  actual start until its actual end, or through the current time while it
  remains active.
- A scheduled break contributes no time by itself. It contributes only when
  it is actually begun.
- An unstarted delayed task contributes no time, even if its planned start
  time has passed.
- A task scheduled to start in the future contributes no time until it actually
  starts; future time and whitespace are excluded from the tracked total.
- Whitespace between tasks and after a task finishes is not counted.
- The chart clips work and break intervals to the displayed activity-day
  window. Calendar tasks cannot cross a local date boundary.
- The chart displays an activity day from its defined day start to its defined
  day end, even when those boundaries are not midnight.
- A whitespace interval longer than four hours during night-time hours starts
  a new activity day. The exact night-time clock range must be defined before
  implementation; the four-hour threshold is strictly greater than four hours.
- Each color's percentage is its total worked duration divided by the total
  worked and break duration of all included tasks.
- The chart refreshes at least once per second so elapsed work on an active task
  contributes through the current time without requiring another task action.
- The Break legend entry displays the total break share using the same
  percentage format as color entries.
- For example, three hours of red tasks and one hour of blue tasks produce a
  75% red and 25% blue chart.
- The legend uses the standard color names from the task form.
- A non-standard color is labeled with the associated task name or names.
- The chart includes a colored legend marker and percentage for each color.
- Tasks with the same color share a pie slice; their separate task names and
  work durations remain available as individual legend rows.
- The chart's day window is independent of task boundaries and whitespace. Its
  start and end come from activity-day boundaries, not the first task start or
  current task end.
- The chart legend displays each task's elapsed worked time in hours and
  minutes. Total break time is also displayed when breaks exist.
- The legend uses one bordered row per distinct task title, showing its color, title,
  percentage, and elapsed duration. Breaks use a diagonal stripe swatch and
  are shown as **Breaks**.
- Tasks with matching titles combine their elapsed work durations and
  percentages into one legend row.
- Task legend rows are sorted by elapsed duration, longest first.

### 7.6 Activity-day boundaries and historical data

- At local midnight, all stored calendar tasks and calendar view settings are
  cleared. Notes, timers, and general settings remain stored.
- If the browser is closed at midnight, tasks from earlier days are removed the
  next time the service worker schedules tasks, including at browser startup.
  Removed tasks do not produce notifications, and tasks for the current day are
  kept.
- Tasks cannot continue into a new local date. A task still active at midnight
  is removed with the rest of the calendar data.
- A nighttime whitespace interval strictly longer than four hours begins a
  new activity day. The clock range that qualifies as night-time is not defined
  by this example and requires a product decision.
- Product input is also required to decide whether that new day starts at the
  beginning or end of the qualifying whitespace interval.
- Imported or previously stored tasks that cross local dates are discarded.

### 7.7 Worked task, break, and whitespace example

Use the following schedule to verify task shifting, break accounting, and
chart totals:

- Painting is scheduled from 3:00 PM to 4:00 PM with no scheduled break.
- Homework is scheduled from 4:15 PM to 5:00 PM with a scheduled break.
- At 3:45 PM, **Take a Break** begins an actual painting break.
- If painting is extended at 4:00 PM, its break remains active and its event
  grows with break styling. The 4:00–4:15 PM whitespace is consumed first;
  homework retains its 45-minute duration and is shifted only as the
  extension reaches its effective start. Ending the break changes subsequent
  painting time to work time.
- If painting is finished at 4:00 PM while the break is active, painting ends
  with 45 minutes of work and 15 minutes of break. The 4:00–4:15 PM whitespace
  adds no pie-chart time. At 4:15 PM, notify the user to begin or delay
  homework; if schedule changes make homework due at 4:00 PM, notify then.
- If homework is delayed, its timeline and scheduled break times move
  together, but it adds no chart time until manually begun. Its first work
  interval begins at the actual Begin timestamp.
- If the user manually begins a homework break before its scheduled break
  starts, count one actual break interval. Suppress the scheduled break-start
  notification while that actual break is active. At the scheduled break end,
  offer **End** or **Extend** if the task remains on an actual break.
- Ending a break adds its actual duration to the Breaks category and resumes
  work tracking. Extending it continues break time and shifts later tasks only
  after whitespace is consumed.
- At the task's finish time, extending grows whichever phase is active. Finish
  ends the task and any active break. Whitespace after finish does not change
  the pie total.
- Editing past task or break timing recalculates the affected activity-day
  chart totals.
- The example describes homework's scheduled break as 4:20–4:30 PM, but also
  describes its first break as 20 minutes after a 4:25 PM delayed start. Those
  imply different break times if the 20-minute offset is relative to actual
  start; the schedule for that delayed branch requires clarification.

## 8. Popup and notification behavior

All popup triggers, popup destinations, popup content, popup controls, and
popup-specific task status are defined in
[`extensionpopuprequirements.md`](./extensionpopuprequirements.md). This
document intentionally does not repeat those requirements or define an
alternative popup behavior.

The browser action popup provides a **Finish task** button for active tasks,
allowing them to be completed without opening the workspace.

The remaining requirements in this document describe workspace, persistence,
calendar, and background implementation behavior independently of popup
presentation.

## 9. Theme and appearance

- The extension supports Dark and Light themes.
- The workspace header has a theme toggle.
- Theme state is stored in `chrome.storage.local`.
- The light theme background is `#f7f6f2`.
- The dark theme background is `#020011`.
- Theme-sensitive colors transition over 0.3 seconds.
- Theme transitions do not intentionally re-render the workspace layout.
- The workspace uses rounded buttons with a lower visual shadow and pressed
  movement where appropriate.
- WYSIWYG toolbar buttons are flat and do not have a shadow.
- Specialized controls such as tabs, drag handles, note trash buttons, color
  swatches, and custom color controls suppress the general button shadow where
  appropriate.
- The Notes sidebar has a transparent background and no vertical divider.
- The light workspace header spans the viewport width and has the configured
  light-theme header treatment.
- A saved background image URL can still be applied when present in imported
  settings or persisted state.
- Applied background images are centered, non-repeating, fixed, and scaled
  with `cover`.
- The current workspace UI does not provide a visible Settings menu or
  background-image entry form.

## 10. Import and export

The Import/Export menu provides separate controls for:

- Combined backup
- Notes
- Schedules/tasks
- Settings
- Timers

Export behavior:

- Exports are JSON downloads.
- A combined backup contains the current workspace state.
- Notes export contains the notes collection.
- Schedules export contains the tasks collection.
- Settings export contains settings data.
- Timers export contains stopwatch and countdown data.

Import behavior:

- Imports read a selected JSON file.
- Invalid JSON is rejected with a status message.
- Combined imports merge the imported top-level state with the current state and
  merge imported settings with current settings.
- Category imports update the selected category.
- Settings imports apply the imported theme and background-image state.
- Timer imports replace the stopwatch/countdown values when present.
- Missing category data is reported as an import error.
- Imports are persisted to `chrome.storage.local` and trigger a workspace
  rerender.
- Imports do not provide a replace-versus-merge choice.

## 11. Persistence and live synchronization

- Workspace state is persisted using granular keys in `chrome.storage.local`:
  `notes`, `tasks`, `stopwatch`, `countdown`, `settings`, and `calendar`.
- Persisted state includes notes, tasks, stopwatch data, countdown data,
  settings, recent fonts, custom text-box colors, and calendar start settings.
- The workspace listens for storage changes across open tabs, the popup, and the
  service worker.
- If a task changes in the background while its editor is open, fields the user
  has edited keep their unsaved values and the other fields update.
- External state changes update in-memory state and refresh the workspace so
  that multiple open tabs always display current data.
- Returning focus to the workspace refreshes time-based displays only. It keeps
  the selected note, the chosen calendar start, and unsaved task edits.
- Typing in notes is saved about 400 milliseconds after the user pauses, and
  immediately when the editor loses focus or the workspace is hidden or closed.
- If a workspace save fails, a status message says that the latest changes are
  not stored and suggests exporting a backup.
- A tab's own saves are never treated as outside changes, and changes from another
  tab do not disconnect open note editors from saved data.
- Theme changes are applied when synchronized state changes.
- Stopwatch and countdown displays update every second while the workspace is
  open.
- The calendar refreshes periodically while open.
- The service worker recreates relevant alarms after installation, startup, and
  state changes.

## 12. Background service-worker behavior

- Installation schedules persisted tasks, breaks, and countdowns.
- Browser startup removes tasks from earlier days, then schedules persisted tasks,
  breaks, and countdowns, and then checks for missed reminders.
- Storage changes cause task, break, and countdown alarms to be rebuilt.
- Existing task-start, task-end, task-break-start, task-break-end, task-extension, and countdown alarms are
  cleared before rebuilding, except task and break alarms that are already due.
- Completed tasks do not receive future task or break alarms.
- Silent notifications suppress alerts only. Alarms, timers, and task shifting
  continue to run.
- Tasks running past their scheduled end receive an extension tick each minute.
- Active breaks remain active until ended or until their task is finished;
  extending a break continues its duration and shifts later tasks after
  available whitespace is consumed.
- Countdown alarms clear or recreate correctly when a countdown starts or resets.
- Background task actions update shared storage and reschedule affected alarms.
- Timer, break, and task alerts use browser system notifications and do not require
  website host permissions or injected content scripts.
- Background failures are logged to the service worker console.

## 13. Current limitations and intentionally unsupported behavior

The following are not implemented:

- Dragging calendar start or end boundaries.
- A user-editable calendar end time.
- Multiple simultaneous countdowns.
- A per-website workspace.
- External synchronization or cloud storage.
- Access to all websites or injected active-page reminder overlays.
- A workspace Settings menu.
- A visible workspace control for entering a background-image URL.
- Replace-versus-merge import selection.
- Overlapping task schedules or overlapping actual breaks.

## 14. Definition of done for the required behavior

- The extension loads as Offline Workspace in desktop Chrome or Edge.
- The extension can enable or disable notifications and open the
  workspace.
- The workspace opens on Calendar and provides Calendar, Notes, and Time tools
  tabs.
- Notes can be created, selected, titled, formatted, reordered, collapsed, and
  deleted with state persisted locally.
- Font selection includes previews and persisted recently used fonts.
- Tasks can be created with title, color, start time, and optional end time.
- A task entered for the current local minute is created as active; other task
  start times are created as scheduled, including start times in the past.
- Tasks can be edited, finished at the current time, and deleted.
- The calendar displays exact-time task boxes on a scrollable 30-minute grid.
- Calendar automatic start calculation keeps every current-day task visible.
- Extended tasks retain their fill color and use a solid red side bar.
- Task extensions and later-task shifts remain within the same local date.
- Actual work and break intervals are distinct; scheduled tasks and whitespace
  do not count as activity.
- The Activity Breakdown clips actual work and break time to activity-day
  boundaries. Calendar tasks cannot cross local dates.
- A nighttime whitespace interval longer than four hours begins a new activity
  day; the qualifying night-time range remains to be specified.
- The stopwatch, laps, and countdown operate and persist through reloads.
- Dark and Light themes synchronize across the extension.
- Notes, tasks, settings, and timers can be imported and exported as JSON.
- The extension does not require or intentionally rewrite host-page content.
