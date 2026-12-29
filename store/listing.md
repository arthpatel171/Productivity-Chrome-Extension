# Chrome Web Store listing

Copy these answers into the Chrome Developer Dashboard.

## Package

Run `npm run package` and upload `dist/offline-workspace-<version>.zip`. Every later upload needs a higher version in both `manifest.json` and `package.json`.

## Store listing

**Title and summary:** taken from `manifest.json`.

**Category:** Productivity (choose the closest option offered, such as Workflow & Planning)

**Language:** English

**Description:**

> Plan today, track what you actually do, and keep your notes and timers beside it.
>
> Offline Workspace is a daily planner that adjusts as your day changes. Start a task when you really begin, take breaks, and extend it if you need longer. Later tasks move back only as far as they need to.
>
> CALENDAR AND TASKS
> • Plan today's tasks with colors and scheduled breaks
> • Pause, resume, extend, delay, or finish a task
> • See your real work and break time in a live chart
>
> NOTES
> • Organize notes into text boxes you can reorder and collapse
> • Use fonts, sizes, colors, highlights, and lists
> • Paste and resize images
>
> TIME TOOLS
> • Stopwatch with labeled laps
> • Countdown timer that keeps running while the workspace is closed
>
> REMINDERS
> • Notifications for tasks, breaks, and timers, with a silent mode
> • Quick controls in the toolbar popup
>
> PRIVATE AND OFFLINE
> • No account, ads, or analytics
> • Your data stays in your browser
> • Export and import backups as JSON
>
> Good to know: the calendar covers the current day only and clears at midnight. Notes, timers, and settings are kept. Export your schedule first if you want a record.

**Images:** `screenshot-1.png` to `screenshot-5.png` (1280x800) and `promo-440x280.png` (optional small promotional image). The icon comes from the package.

**Support URL:** https://github.com/arthpatel171/Productivity-Chrome-Extension/issues

## Privacy

**Single purpose:**

> Help users plan and carry out their current day by scheduling tasks, timing work and breaks, and keeping the notes that go with them, all stored locally.

**Permission justifications:**

| Permission | Justification |
| --- | --- |
| `storage` | Saves the user's tasks, notes, timers, and settings on their device. |
| `unlimitedStorage` | Notes can contain pasted images, which can exceed the default local storage limit. |
| `alarms` | Triggers task, break, and countdown reminders and clears the daily calendar at midnight while the workspace is closed. |
| `notifications` | Shows reminders when a task, break, or countdown needs the user's attention. |

**Remote code:** No. All code is in the package, and the content security policy blocks network access.

**Data usage:** Everything the user enters is stored only on their device and is never sent to the developer or anyone else. Read each data type in the form and answer for the version being submitted. The answers must match the privacy policy.

**Privacy policy URL:** https://github.com/arthpatel171/Productivity-Chrome-Extension/blob/main/PRIVACY.md

## Test instructions

> No account is needed. Click the toolbar icon and choose Open workspace. To see a reminder, create a task that starts in two minutes and wait for the notification.
