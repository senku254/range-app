# RANGE

A personal OS for one person. It's an installable web app (PWA) that runs on a Galaxy S22+ and an HP ZBook from one codebase.

- **Today**: the day in five numbered steps (court, one focus block with a timer, calendar, the slate, off the clock), the monthly lock, the briefing, and tiles for the kit fund, Review, Notebook, Body and Life.
- **Wake**: the morning screen. Opens on its own on the first launch between wake time and 9 am until court is logged.
- **Ventures**: the RANGE Kit plan (phases, gates, Next 90 days). Clancy is parked. Ideas come from captures.
- **Money**: kit fund vs the 2027 plan, spent, earned and saved logs, goals, and the studio board.
- **Studio**: the jobs board (Brief → Refs → Draft → Revisions → Delivered), notebook, presets, and prompts.
- **Capture**: text or voice from anywhere. Use the + button, or press `N` on the laptop.
- **Ask RANGE**: Gemini answers from your own records only. A rule-based briefing still works offline.
- **Calendar**: your Google Calendar on Today, in the briefing and in Ask RANGE (read-only).
- **Interests**: F1, NBA and the Sixers, film, camera gear, bikes, anime, games, tech (LTT, MKBHD), wrestling and comics.
- **Review**: week, month and quarter, following the RANGE Kit review cadence.
- **Body**: weekly sessions (court counts by itself), training log, habits and sleep.
- **Life**: bills and renewals, fixed costs, errands and check-ins with people.

All data lives on the device in IndexedDB and works offline. With sync on, a copy goes to your own Supabase project so the phone and laptop stay in step. Voice recordings and the Gemini key never leave the device. Back up from **Settings → Your data → Export backup**.

## Run locally

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # type-check and production build into dist/
```

## Deploy (Vercel, free)

1. Sign in at vercel.com with GitHub.
2. **Add New → Project**, pick `range-app`, and keep the detected Vite settings (build `npm run build`, output `dist`).
3. Deploy. Every push to `main` redeploys. Installed copies pick up the new version in the background and reload once it's ready (never while you're typing).

## Install

- **Galaxy S22+**: open the Vercel URL in Chrome, then use the menu and choose **Add to Home screen → Install**.
- **ZBook**: open the URL in Edge or Chrome and click the install icon in the address bar (**Install RANGE**).


## First-time setup in the app

1. **Settings → AI**: paste a free Gemini API key from [Google AI Studio](https://aistudio.google.com/apikey). It's stored only on that device and is never included in backups.
2. **Settings → Day**: set wake and court times, then **Add wake, court and briefing alarms to my calendar** (.ics). Web apps can't ring exact alarms while closed, so the calendar handles them.
3. **Settings → Notifications**: turn them on for focus and briefing pings.
4. **Settings → Data**: tap **Keep my data safe** so the browser doesn't clear storage.

## Connect Google Calendar

On the laptop, open Google Calendar → **Settings** → click your calendar under *Settings for my calendars* → **Integrate calendar** → copy **Secret address in iCal format**. Paste it in RANGE under **Settings → Calendar**. RANGE only reads it, through its own `/api/calendar` function, and the link stays on the device (it isn't synced or backed up). Do it on each device. If you ever share that link by mistake, reset it on the same Google page.

## Online helpers

`api/calendar.ts` and `api/feeds.ts` run as Vercel Functions. They exist because browsers can't read calendar files or news feeds from other sites directly. The calendar function only fetches Google Calendar secret links, and the feeds function only fetches the sources listed in it, so neither can be used as an open proxy. Run `npm run check:api` to type-check them.

## Sync the phone and laptop (Supabase, free)

1. Go to supabase.com, sign in with GitHub and create a **New project**. Any name and region (pick the one closest to Nairobi). Save the database password somewhere, but RANGE doesn't need it.
2. Open **SQL Editor → New query**, paste everything in [`supabase/setup.sql`](supabase/setup.sql) and click **Run**.
3. Open **Authentication → URL Configuration** and set **Site URL** to your RANGE link, so the confirm email opens RANGE.
4. Click **Connect** on the project page and copy the **Project URL** and the **Publishable key**.
5. On the device that has your data (the phone): **Settings → Sync**, paste both, then **Connect → Create account**. Tap the confirm link in your email, then **Sign in**. That device becomes the cloud copy.
6. On the other device: paste the same URL and key, **Connect → Sign in** with the same email and password, then **Use the cloud copy**.

After that, changes sync on open, every minute while the app is open, and a few seconds after each edit. Offline edits wait and sync when you're back online. If both devices change the same thing, the latest edit wins. Free Supabase projects pause after about a week with no use. Opening RANGE counts as use, and you can resume a paused project from the dashboard.

## Body and Life

**Body** counts court from Today automatically and logs everything else: gym, runs, ball skills, pickup games and mobility, with minutes and effort. It also tracks daily habits (a 14-day strip, gaps are just gaps) and hours of sleep. Set the weekly session target on the This week card.

**Life** keeps bills and renewals (monthly, yearly or once). Marking one paid moves it to the next due date and, if you chose, logs it in Money as spent. Fixed costs shows what three months of bills come to, a ready emergency-fund target. Errands can be sent to today's slate. Check-ins remind you when it's been a while since you reached someone.

Both show up on Today (Also today tiles), in the morning briefing, and in Ask RANGE. On the phone they're under the grid icon at the top right.

## Keys (laptop)

`Ctrl+K` command palette · `N` capture · `1–9` switch screens (Today, Ventures, Money, Studio, Body, Life, Review, Interests, Settings) · `Ctrl+Enter` save a capture

## Later

Custom feeds, calendar write-back (add events from RANGE), a morning push notification.
