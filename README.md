# 🍅 Pomodoro Study Logger

**English** · [فارسی](README.fa.md)

An Obsidian plugin that combines a **Pomodoro timer** with a **study logger** for your daily notes. Pick a book (start page auto-fills), run a session, log it. Reports, streaks and book progress are generated for you.

## Features
- ⏱ **Built-in timer**: focus, short/long breaks, auto-start breaks, sound, status-bar countdown, survives restarts
- ✍️ **Real duration & start time** per session + short note; **free topic** mode for page-less study
- 📅 **Day navigation**: log, view and delete entries for any day
- 🔄 **Refresh** button + automatic refresh
- 📊 Day/week/month/all-time totals, weekly & monthly goals, trend chart, most productive hours
- 📚 Per-book progress: percent, pace, estimated finish date
- 🔥 Streaks, cups, rest days, heatmap
- 🌐 English & Persian UI, Gregorian/Jalali calendar, modern light/dark/mobile design

## Install
**Manual:** copy `main.js`, `manifest.json`, `styles.css` (from Releases) to `<Vault>/.obsidian/plugins/pomodoro-study-logger/` and enable the plugin.
**BRAT:** add this repository in BRAT.

## Build from source
```bash
npm install
npm test
npm run build   # outputs main.js
```

## Usage
- Ribbon icon 🍅 or the command "Open Pomodoro logger". Default open mode (separate tab/popup/sidebar/code block) is in settings.
- Code block:
  ````
  ```pomodoro-logger
  tab: stats      # optional: log | stats | books | streak | timer
  ```
  ````
- Two commands: "Open Pomodoro" and "Start / pause Pomodoro timer" (bind hotkeys as you like).

## Line format
```
- [x] 🍅1 [book:: Name] [from:: 10] [to:: 25] [dur:: 25] [time:: 09:30] [note:: ...]
```
`dur`, `time`, `note` are optional; older lines (book/from/to only) are still read. Field labels follow your template (new installs with an English UI get English labels by default).

## Releasing
`npm version patch` (or minor), then push the tag; GitHub Actions builds and drafts the release with `main.js`, `manifest.json`, `styles.css`.

License: MIT
