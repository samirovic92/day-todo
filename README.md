# Day todo

A small daily todo list that looks and feels like a Mac app. It has a sidebar with a month calendar, a plain task list, light and dark themes, and gentle reminders of what's still open. It also has a **Companion Mode**: a floating buddy with a speech bubble that shows today's tasks in a corner of your screen.

It is plain HTML, CSS and JavaScript, with no build step and no dependencies.

## Features

- **Tasks by day:** add a task with an optional planned time, tick it off, click it to edit, delete it (with Undo).
- **Carry-over:** unfinished tasks from earlier days move to today automatically, tagged with the day they were first planned for.
- **Calendar sidebar:** Today and Tomorrow shortcuts with counts, and a month calendar with dots on days that have open tasks. The arrow keys move between days. The toolbar button shows or hides it (⌃⌘S in the app). On narrow windows it slides in as a drawer.
- **Reminders:** every 2 hours by default, with an adjustable interval and active hours. Overdue tasks say so, with their time in orange.
- **Light and dark mode:** follows your system, with a toggle in the toolbar.
- **Desktop extras** (when installed as a Mac app, see below): macOS notifications, a menu bar item with the open-task count, a Dock badge, and Companion Mode.

## Files

| File | What it does |
| --- | --- |
| `index.html` | Page structure: sidebar, toolbar, task list, reminder settings, Companion Mode widget |
| `styles.css` | Mac-style layout, light and dark themes, Companion Mode and mascot styles |
| `app.js` | Tasks, carry-over, calendar, reminders, desktop features and Companion Mode |
| `mac/` | Standalone macOS app: native wrapper, build script and icon |

## Run it in a browser

Serve the folder locally, then open it:

```bash
cd day-todo
python3 -m http.server 8080
# then open http://localhost:8080
```

You can also double-click `index.html`, but some browsers limit storage for `file://` pages, so the local server is more reliable.

Tasks are saved in your browser's `localStorage`, so they stay on that browser and computer only. If saved tasks are ever damaged, the app keeps the readable ones and stores a copy of the damaged data under a `dt.damaged.` key. In a plain browser, reminders appear as an in-page banner while the page is open. Notifications, the menu bar item and Companion Mode need the desktop install below.

## Install it as a macOS app

### Option 1: Claude desktop app (full features)

This gives you the complete app: notifications, the menu bar count, the Dock badge and Companion Mode. These features use the desktop API that the Claude desktop app provides to installed artifacts.

1. Install the [Claude desktop app](https://claude.ai/download) for macOS and sign in.
2. In a chat, attach `index.html`, `styles.css` and `app.js` and ask Claude to publish them as an artifact with the `desktop` capability.
3. Open the artifact, open its menu and choose **Install as app**. You can also click **Install as app** in the app's sidebar.
4. Open **Day todo** from Launchpad or your Applications. The first time, click **Turn on notifications** in the sidebar to allow notifications and the menu bar item.
5. To switch to Companion Mode, click the small-window button in the toolbar, or choose **View → Companion Mode** (⇧⌘M). Allow the floating window when asked. Click the mascot to show or hide the bubble, drag the small bar under it to move it, and use the ⤢ button to go back to the full window.

### Option 2: Standalone Mac app (full features, no Claude needed)

```bash
bash mac/build.sh
```

This builds `Day todo.app`, installs it in `/Applications`, adds it to Login Items so it opens when you log in, and opens it. It needs Apple's Command Line Tools (`xcode-select --install`). Run `bash mac/build.sh --no-install` to only build it in `mac/build`.

Notifications, the menu bar count, the Dock badge and Companion Mode all work. `mac/main.swift` is the native app and `mac/shim.js` gives `app.js` the same desktop API that Claude provides. Tasks are stored on this Mac only and don't sync. Use **File → Export Tasks…** to back them up and **File → Import Tasks…** to add them back.

### Option 3: Safari web app (no Claude needed, basic features)

macOS Sonoma and later can turn a web page into a Dock app.

1. Start the local server as shown in **Run it in a browser** and open `http://localhost:8080` in Safari.
2. Choose **File → Add to Dock…**, name it "Day todo" and click **Add**.
3. Open it from the Dock or Launchpad. It runs in its own window.

The local server has to be running while you use it. Companion Mode, notifications and the menu bar item aren't available this way; everything else works.

## License

Add the license of your choice (for example MIT) before publishing.
