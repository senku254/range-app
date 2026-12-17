# RANGE

A personal OS for one person. It's an installable web app (PWA) that runs on a Galaxy S22+ and an HP ZBook from one codebase.

- **Today**: the monthly lock, one focus block with a timer, court check-in and streak, kit fund progress, and the slate.
- **Wake**: the morning screen. Opens on its own on the first launch between wake time and 9 am until court is logged.
- **Ventures**: the RANGE Kit plan (phases, gates, Next 90 days). Clancy is parked. Ideas come from captures.
- **Money**: kit fund vs the 2027 plan, spent, earned and saved logs, goals, and the studio board.
- **Studio**: the jobs board (Brief → Refs → Draft → Revisions → Delivered), notebook, presets, and prompts.
- **Capture**: text or voice from anywhere. Use the + button, or press `N` on the laptop.
- **Ask RANGE**: Gemini answers from your own records only. A rule-based briefing still works offline.

All data stays on the device in IndexedDB. Nothing is sent anywhere except the questions you send to Gemini. Back up from **Settings → Data → Export backup**.

## Run locally

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # type-check and production build into dist/
```

## Deploy (Vercel, free)

1. Sign in at vercel.com with GitHub.
2. **Add New → Project**, pick `range-app`, and keep the detected Vite settings (build `npm run build`, output `dist`).
3. Deploy. Every push to `main` redeploys.

## Install

- **Galaxy S22+**: open the Vercel URL in Chrome, then use the menu and choose **Add to Home screen → Install**.
- **ZBook**: open the URL in Edge or Chrome and click the install icon in the address bar (**Install RANGE**).

The data on each device is separate until sync arrives. Use Export and Import to move it.

## First-time setup in the app

1. **Settings → AI**: paste a free Gemini API key from [Google AI Studio](https://aistudio.google.com/apikey). It's stored only on that device and is never included in backups.
2. **Settings → Day**: set wake and court times, then **Add wake, court and briefing alarms to my calendar** (.ics). Web apps can't ring exact alarms while closed, so the calendar handles them.
3. **Settings → Notifications**: turn them on for focus and briefing pings.
4. **Settings → Data**: tap **Keep my data safe** so the browser doesn't clear storage.

## Keys (laptop)

`Ctrl+K` command palette · `N` capture · `1–5` switch screens · `Ctrl+Enter` save a capture

## Later

Cloud sync (Supabase), Google Calendar sync, Body and Life modules, Gemini voice transcription.
