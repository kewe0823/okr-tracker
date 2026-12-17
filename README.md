# OKR Tracker

Track Objectives, Key Results, owners (team members) and status updates with history.

The same app runs in two modes. A badge in the header shows which one you're using:

| Mode | How | Where data lives |
|---|---|---|
| 📱 **Saved on this device** | Open the hosted HTTPS site (e.g. GitHub Pages) and install it | In the browser/app on that device. It works offline. |
| 🖥️ **Shared server** | `node server.js` (or double-click `start.bat`) → http://localhost:3000 | `data.json` on the PC |

## Install on Android (no Play Store)

1. Open the app's HTTPS link in **Chrome** on the phone.
2. Tap **⬇ Install app** in the header, or use Chrome menu **⋮ → Add to Home screen → Install**.
3. It now opens from your home screen like a normal app, full screen, and works offline.

Your data stays on the phone. Use **Export** regularly as a backup. If you uninstall
the app or clear Chrome's site data, the data on the phone is deleted.
To move data between devices, **Export** on one and **Import** on the other.

## Files

- `public/`: the app (HTML/CSS/JS, PWA manifest, service worker, icons). Host this folder.
- `public/okr-core.js`: data rules shared by the server and the standalone app
- `server.js`: optional zero-dependency Node server
- `scripts/make-icons.js`: regenerates the app icons

After changing files in `public/`, bump `CACHE` in `public/sw.js` so installed apps pick up the update.
