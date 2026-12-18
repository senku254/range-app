# RANGE

A personal OS for one person. It's an installable web app (PWA) that runs on a Galaxy S22+ and an HP ZBook from one codebase.

- **Today**: a spotlit idea at the top, **Mark done** on the one thing (ticks the matching RANGE Kit step and moves to the next) (if you've pinned one), then the day in five numbered steps (court, one focus block with a timer, calendar, the slate, off the clock), the monthly lock, the briefing, your level and bonus calls, and tiles for the kit fund, Review, Notebook, Body and Life.
- **Wake**: the morning screen. Opens on its own on the first launch between wake time and 9 am until court is logged.
- **Ventures**: the RANGE Kit plan (phases, gates, Next 90 days). Clancy is parked.
- **Ideas**: every idea gets a board with a moodboard (paste Instagram, Pinterest, YouTube, TikTok or image links and they play right on the board), a shot list (add by hand, paste a list, or let AI draft one) and a brief. **Spotlight** a board and it sits at the top of Today.
- **Rewards**: XP for everything you log, levels with crew ranks, a daily streak with rest passes, a daily call sheet with bonus calls, and badges.
- **Money**: kit fund vs the 2027 plan, spent, earned and saved logs, goals, and the studio board.
- **Studio**: the jobs board (Brief → Refs → Draft → Revisions → Delivered), the **skill library**, notebook, presets, and prompts.
- **Skill library** (Studio › Skills): tutorials and references you save from Instagram, TikTok, Pinterest or YouTube, tagged by skill (Resolve and colour, editing, cinematography, filmmaking, videography, Photoshop and design, photography, basketball). RANGE suggests them back when they fit: on a board's **Shoot prep** / **Edit prep** tab (with an AI prep sheet: brief, what to practise from your saves, shots to add), on Today (**Practise today**), on Studio jobs, and as drills when you log ball skills in Body.
  - **Transcripts**: on any saved card, **Listen while it plays** records the embedded video as it plays (the laptop shares the tab's sound; the phone listens through the microphone, so play it out loud), or **Upload the video** file (sound plus a dozen stills from across the clip). Gemini writes the transcript, the steps it teaches and a tip, and those feed the suggestions, prep sheets and Ask RANGE. Uploaded files stay on the device (not synced or backed up); **Free … MB** removes the file and keeps the transcript. Sound is read up to 5 minutes.
- **Capture**: text or voice from anywhere. Use the + button, or press `N` on the laptop. Links can go straight to the skill library or a spotlit board.
- **Share to RANGE** (Android): once installed, RANGE shows up in the share sheet of Instagram, TikTok, Pinterest and YouTube. Pick the skill library, a board's moodboard, or a new board. If it doesn't show up after an update, remove RANGE from the home screen and install it again.
- **Ask RANGE**: Gemini answers from your own records only. A rule-based briefing still works offline.
- **Calendar**: your Google Calendar on Today, in the briefing and in Ask RANGE (read-only).
- **Interests**: F1, NBA and the Sixers, film, camera gear, bikes, anime, games, tech (LTT, MKBHD), wrestling and comics, plus up to 8 of your own (any words: a team, a camera, a director), read from Google News.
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

`api/calendar.ts`, `api/feeds.ts`, `api/pin.ts` and `api/oembed.ts` run as Vercel Functions. They exist because browsers can't read calendar files or news feeds from other sites directly. The calendar function only fetches Google Calendar secret links; the feeds function only fetches the sources listed in it plus Google News searches for your own interests; the pin function only follows `pin.it` short links to the Pinterest pin they point at; the oembed function only asks TikTok, YouTube, Vimeo and Pinterest for the public title of a link on their own domain (Instagram has no public one, so your note is what RANGE goes by). None can be used as an open proxy. Run `npm run check:api` to type-check them.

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

## Rewards

XP is worked out from what you've logged, not stored, so undoing a log takes its XP back and the phone and laptop always agree. The full table is on the Rewards screen. The shape of it:

- Court 40, a focus block 30, a training session 15 plus minutes × effort (about 65 at most), slate tasks 10, RANGE Kit 90-day steps 25, habits 8, sleep 5 (15 for 7 hours or more), money saved to a goal 20, reviews 60 to 200, idea boards (new 15, refs 3, each shot got 8, wrapped 100), the one thing marked done 20, skill library saves 3 and each time you try one 15. Honest logs (a rest day, money spent) still pay a little.
- **Call sheet**: court + one focus block + a clear slate pays 50. Two **bonus calls** a day (25 each) rotate by date.
- **Streak**: a day counts at 50 XP. Every 7 days in a row adds 10% to all XP (up to +50%) and earns a rest pass (hold 2), which covers one missed day.
- **No grinding**: past 300 XP in a day, XP counts half.
- **Levels** follow a curve (level 20 in about two months of good days, 50 in about a year). Every 5 levels is a crew rank: Runner, PA, Grip, Gaffer, Focus puller, Camera op, DP, Editor, Director, Showrunner, Legend.

## Keys (laptop)

`Ctrl+K` command palette · `N` capture · `1–9` switch screens (Today, Ventures, Money, Studio, Ideas, Body, Life, Rewards, Review) · `Ctrl+Enter` save a capture

## Later

Calendar write-back (add events from RANGE), a morning push notification.
