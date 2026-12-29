# Productivity-Chrome-Extension

Offline workspace for scheduling tasks, tracking time, and organizing notes-all stored locally in your browser.

## Features

- Create, edit, complete, and delete scheduled tasks
- Add breaks to task schedules
- Monitor active tasks and view task time by calendar and color\
- Get insight of how you spent your day
- Track elapsed time with a stopwatch and laps
- Run countdown timers
- Create rich-text notes with multiple text boxes
- Paste and resize images inside notes
- Reorder text boxes
- Browser notifications and task reminders
- Import and export workspace data
- Light and dark themes
- Fully local storage with no account required

## Installation

1. Download or clone this repository.
2. Open `chrome://extensions` in Google Chrome or `edge://extensions` Microsoft Edge.
3. Enable **Developer mode**.
4. Select **Load unpacked**.
5. Choose the project folder.
6. Open the extension from the browser toolbar.

## Usage

- Use **Calendar** to schedule and manage tasks.
- Use **Notes** to create and format text boxes or paste images.
- Use **Time tools** to use the stopwatch and countdown timer.
- Use **Import/Export** to back up or restore workspace data.

## Notifications

- **Timer**: a notification appears when a countdown reaches 00:00:00; **Dismiss** ends that alert.
- **Task start**: tasks scheduled for a later start alert when their start time arrives with **Start now** and **Delay**. A delayed task stays scheduled and slides down the timeline until you start it manually, without recurring popups.
- **Task finish**: when a started task's finish time passes and it is unfinished (including while on a break), a notification offers **Extend** (the task keeps growing, using up free time before it pushes later tasks and their breaks back) and **Finish**, without recurring popups.
- **Breaks**: at a scheduled break start, **Begin** or **Cancel** (Cancel removes that break); at the break end, if you are on a break, **Resume** or **Snooze** (Snooze repeats the alert every 5 minutes until you resume).
- **Overdue tasks**: a scheduled task you never started moves to after the task you are working on and alerts again at its new time.
- Turn alerts off with the **Silent notifications** toggle in the browser action popup. Scheduling and timers keep running.

## Privacy and Storage

This extension stores notes, tasks, timers, and settings in Chrome's local extension storage. It does not require an account or send workspace data to a server.

## Development

Load the repository as an unpacked extension after making changes. Reload the extension from `chrome://extensions` to test updated code.

### Automated tests

The notification and scheduling logic is covered by an offline test suite that needs no browser and no dependencies:

```
node tests/run-tests.js
```

(or `npm test`). The harness loads `background.js` into a sandbox with fake Chrome storage/alarm/notification APIs and a virtual clock, then drives every scenario from `browsernotificationrequirements.md`: timer alerts at zero, task start (Start now / Delay), finish (Extend / Finish), break Begin / Cancel / Resume, 5-minute snooze repetition, missed alerts after a browser restart, stale-alert cleanup, silent mode, and night rollover. Shared scheduling rules live in `scheduling.js`. That file and `app.js` expose their pure helpers (`resolveOverlaps`, `delayedAnchors`, etc.) for unit testing without the DOM; the browser build is unaffected.

## Technologies

- HTML
- CSS
- JavaScript
- Chrome Extension Manifest V3
- Chrome Storage, Alarm, and Notification APIs

## License

This project is licensed under the MIT License - see the LICENSE file for details.
