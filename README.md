# Offline Workspace

Offline Workspace is a Chrome and Edge extension for planning your day and seeing where the time went. It combines a daily calendar, work and break tracking, rich-text notes, a stopwatch, and a countdown timer in one place. Your data stays in your browser, and there is no account.

It is built around **today**: you plan tasks, start them when you actually begin, take breaks, and finish them. The calendar adjusts as the day changes, and the Activity Breakdown shows how much time you really spent on each task.

## Features

**Calendar and tasks**

- Plan today's tasks with a title, color, start time, and optional end time and breaks.
- Pause, resume, extend, delay, and finish tasks.
- Later tasks move back automatically when the current one runs over. Free time is used up first.
- See actual work and break time in the Activity Breakdown chart, updated every second.

**Notes**

- Keep multiple notes, each made of text boxes you can reorder and collapse.
- Format selected text with fonts, sizes, colors, highlights, bold, italic, underline, and lists.
- Type Markdown such as `**bold**`, `*italic*`, `## ` or `> ` and see it formatted right away.
- Paste and resize images.

**Time tools**

- Stopwatch with laps and lap descriptions.
- Countdown timer that finishes even when the workspace is closed, as long as the browser is running.

**Everywhere**

- Browser notifications for tasks, breaks, and timers, with a silent mode.
- Quick controls in the toolbar popup.
- Import and export as JSON.
- Dark and light themes, with a sun or moon that drifts slowly back and forth across the header.

> **Tasks are cleared every day.** The calendar holds only the current day and resets at midnight. To keep a record, use **Import/Export > Export Backup** before then. Notes, timers, and settings are not cleared.

## Installation

Requires desktop Chrome or Edge, version 116 or newer.

1. Download or clone this repository.
2. Open `chrome://extensions` in Chrome or `edge://extensions` in Edge.
3. Turn on **Developer mode**.
4. Select **Load unpacked** and choose the project folder.
5. Click the extension's toolbar icon, then **Open workspace**.

If the workspace is already open in any browser window, **Open workspace** switches to it.

## Usage

### Plan and track tasks

1. In **Calendar**, select **+ New task**, then enter a title and start time. Without an end time, the task runs until you finish it.
2. A task that starts now begins right away. A later task sends a notification when it is due, asking you to start it.
3. Click a task on the calendar to edit or delete it. You can also start a task that has not started, and pause or finish one that has. The popup has the same controls: **Start**, **Take a Break**, **Resume**, and **Finish task**.

Times can be typed quickly: `546` becomes `5:46`, and `3` becomes `3:00`.

### Notifications

| When | Choices |
| --- | --- |
| A task is due to start | **Start now**, or **Delay** until you start it from the popup or the task editor |
| A started task reaches its end time | **Extend** to keep going, or **Finish** |
| A scheduled break begins | **Begin** the break, or **Cancel** to remove it |
| A scheduled break ends while you are on a break | **Resume** work, or **Snooze** for 5 minutes |
| The countdown reaches zero | **Dismiss** |

- Only one task runs at a time. Starting a task finishes the one in progress.
- Starting a task late moves its times and breaks to the moment you start, so waiting is never counted as work.
- Tasks never overlap. A delayed task moves along with the current time and pushes later tasks back until you start or delete it.
- A task that is due while another runs over waits, then asks you to start it as soon as you finish the other one.
- **Silent notifications** in the popup hides alerts. Scheduling and timers keep running.

## Privacy

Notes, tasks, timers, and settings are stored in the browser's local extension storage and are not sent to a server. The extension cannot read or change the websites you visit.

The extension works fully offline. Its fonts are included, and its security policy blocks its pages from connecting to the internet. See the [privacy policy](PRIVACY.md).

| Permission | Why it is needed |
| --- | --- |
| `storage` | Save your workspace in the browser |
| `unlimitedStorage` | Keep saving notes that contain large images |
| `alarms` | Run timers and task reminders while the workspace is closed |
| `notifications` | Show reminders |

## Development

The extension is plain HTML, CSS, and JavaScript on Manifest V3, with no build step or dependencies. After changing the code, reload the extension from the extensions page.

| File | Purpose |
| --- | --- |
| `app.html`, `app.js`, `styles.css` | Workspace: calendar, notes, and time tools |
| `popup.html`, `popup.js` | Toolbar popup |
| `background.js` | Service worker: alarms, notifications, and task actions |
| `scheduling.js` | Scheduling rules shared by all three |
| `fonts/` | Bundled Inter and JetBrains Mono fonts |
| `tests/` | Automated tests |
| `scripts/package.js` | Builds the Chrome Web Store package |
| `store/` | Store listing text and images |

Run the tests with Node.js; no browser is needed:

```
node tests/run-tests.js
```

The tests run `background.js` against simulated Chrome APIs and a virtual clock, and check the scheduling and helper functions directly.

To build the Chrome Web Store package, run `npm run package`. It runs the tests, then creates a zip in `dist/`. Listing text and submission answers are in [store/listing.md](store/listing.md).

Detailed behavior is described in:

- [requirements.md](requirements.md): workspace, scheduling, and storage
- [browsernotificationrequirements.md](browsernotificationrequirements.md): notifications
- [extensionpopuprequirements.md](extensionpopuprequirements.md): toolbar popup

## License

MIT. See [LICENSE](LICENSE). The bundled fonts use the SIL Open Font License; their licenses are in [fonts/](fonts/).
