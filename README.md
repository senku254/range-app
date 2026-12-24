# RANGE

A personal OS for one person. It's an installable web app (PWA) that runs on a Galaxy S22+ and an HP ZBook from one codebase.

- **Today**: the one thing (with a timer), a slim line for the idea you've spotlit, one task list, and what's safe to spend. RANGE suggests the next open RANGE Kit step as the one thing; **Swap** changes it in one tap. Ten minutes on it makes the day count, and **Mark done** ticks the record it came from.
- **Morning plan**: opens in place of Today the first time you open RANGE after court is logged, or from 8 AM. Leftovers get Today, Later or Delete, then you confirm the one thing. **Skip** is one tap.
- **Evening close**: optional, offered on Today from 8 PM. Add any spends you missed and pick tomorrow's one thing.
- **Tasks**: errands, tasks, RANGE Kit steps and job deadlines read as one list, and ticking a line ticks the original. After three rollovers RANGE asks whether you still want a task. It never deletes one by itself.
- **Weekly targets**: 4 court days, 5 training sessions (court counts), 5 days under the daily cap, and 2 skips. The week starts on Monday. Change them in You.
- **Wake**: the morning screen. Opens by itself on the first launch around wake time until court is logged.
- **RANGE Kit**: the next 90 days, the plan (phases and gates), and Bookings, which is a placeholder for now and stores nothing.
- **Ideas**: every idea gets a board with a moodboard (paste Instagram, Pinterest, YouTube, TikTok or image links and they play right on the board), a shot list (add by hand, paste a list, or let AI draft one) and a brief. **Spotlight** a board and it sits at the top of Today.
- **Money**: built on a daily cap (KES 750) inside a weekly envelope. **Safe to spend today** is the main number on Money, and a line on Today. One-tap spends for your usual (matatu, Uber boda, work lunch), categories, and a **Big one-off** switch that keeps appliances and the like outside the cap. Tabs:
  - **Week**: your usual, the week day by day against the cap, where it went, habits to watch (what each Uber boda cost over the matatu), Fuliza, recent entries, and from Sunday evening the money check-in that sweeps what's left to the kit fund.
  - **Pots**: Business (kit fund, damage reserve) and Personal (emergency, big buys, home, laptop), each with a target, a date, a monthly amount and where it's kept (Ziidi). The emergency target follows your bills and cap. A pot with money in it can't be deleted until the money is moved out.
  - **Plan**: the payday split (salary at the end of the month onto M-Pesa: bills, pots, family, the everyday envelope, and where the rest goes), bills (a loan drops off after its last month; a bill can log itself when you tap Paid, or leave that to its M-Pesa text), Fuliza, your numbers, and your one-tap spends.
  - **Wishlist**: things to buy with prices, a 72-hour cooling-off before Bought lights up, and when each is affordable from its pot.
  - **Month**: money in, spent, into pots, the share kept, spending by category, money in by source, and the 2027 kit fund plan.
  - **M-Pesa texts**: long-press the text in Messages → Share → RANGE (or paste several in Money → M-Pesa text). RANGE reads the amount, payee, fee, balance and code, guesses the category from the payee (and remembers your corrections), keeps fees as their own line, updates Fuliza (an older text can't bring back a debt you've cleared), and never logs the same code twice, even when one text is pasted twice.
  - **Income routing**: design-gig money goes 100% to the kit fund; RANGE Kit commission puts 10% in the damage reserve and the rest in the kit fund. A job marked Paid in Studio does the same.
- **Studio**: the jobs board (Brief → Refs → Draft → Revisions → Delivered), the **skill library**, the inbox (things Capture couldn't place, plus older notebook pages), and kit notes (Resolve presets, camera notes and prompts in one tab). Jobs carry a fee; **Paid** logs it as gig income.
- **Skill library** (Studio › Skills): tutorials and references you save from Instagram, TikTok, Pinterest or YouTube, tagged by skill (Resolve and colour, editing, cinematography, filmmaking, videography, Photoshop and design, photography, basketball). RANGE suggests them back when they fit: on a board's **Shoot prep** / **Edit prep** tab (with an AI prep sheet: brief, what to practise from your saves, shots to add), on Studio jobs, and as drills when you log ball skills in You.
  - **Transcripts**: on any saved card, **Listen while it plays** records the embedded video as it plays (the laptop shares the tab's sound; the phone listens through the microphone, so play it out loud), or **Upload the video** file (sound plus a dozen stills from across the clip). Gemini writes the transcript, the steps it teaches and a tip, and those feed the suggestions, prep sheets and Ask RANGE. Uploaded files stay on the device (not synced or backed up); **Free … MB** removes the file and keeps the transcript. Sound is read up to 5 minutes.
- **Capture**: type or speak from anywhere with the + button, or press `N` on the laptop. One clear entry saves straight away with **Undo**. Several things at once ("450 lunch, gym 45 minutes, call the bank tomorrow"), or something RANGE isn't sure about, go to a short check screen first. Money lines become spends or money in, links can go to the skill library or a board, and a pasted M-Pesa text opens the M-Pesa check.
- **Share to RANGE** (Android): once installed, RANGE shows up in the share sheet of Instagram, TikTok, Pinterest and YouTube. Pick the skill library, a board's moodboard, or a new board. If it doesn't show up after an update, remove RANGE from the home screen and install it again.
- **Ask RANGE**: Gemini answers from your own records only. The names of people in your check-ins are swapped for "Person 1", "Person 2" before saved records are sent, and put back in the answer. Voice notes and video sound are sent as recorded. (Renters and gear owners will join that list when bookings arrive.) A rule-based briefing still works offline.
- **Calendar**: your Google Calendar on Today, in the briefing and in Ask RANGE (read-only).
- **Interests**: F1, NBA and the Sixers, film, camera gear, bikes, anime, games, tech (LTT, MKBHD), wrestling and comics, plus up to 8 of your own (any words: a team, a camera, a director), read from Google News.
- **Review**: week, month and quarter, following the RANGE Kit review cadence: how the week went against your targets, then a few short questions. **Money in detail** folds out for days under the cap, where it went, habits, pots and tips worked out from your own numbers. "Draft with AI" gets the same numbers.
- **You**: training (court counts by itself), habits and sleep, and check-ins with people.
- **Reminders**: 8 AM to plan the day, 8 PM to close it, and the day before a bill is due, with RANGE closed. See the setup below.

On the phone the bar holds Today, Ideas, +, Money and Studio. Everything else is under the grid icon at the top right.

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
2. **Settings → Day**: set wake and court times, then **Add wake and court alarms to my calendar** (.ics). Web apps can't ring exact alarms while closed, so the calendar handles them.
3. **Settings → Timer alerts**: turn them on to hear when the one-thing timer ends while RANGE is open.
4. **Settings → Your data**: tap **Keep my data safe** so the browser doesn't clear storage.

## Connect Google Calendar

On the laptop, open Google Calendar → **Settings** → click your calendar under *Settings for my calendars* → **Integrate calendar** → copy **Secret address in iCal format**. Paste it in RANGE under **Settings → Calendar**. RANGE only reads it, through its own `/api/calendar` function, and the link stays on the device (it isn't synced or backed up). Do it on each device. If you ever share that link by mistake, reset it on the same Google page.

## Online helpers

`api/calendar.ts`, `api/feeds.ts`, `api/pin.ts`, `api/oembed.ts` and `api/push.ts` run as Vercel Functions. They exist because browsers can't read calendar files or news feeds from other sites directly. The calendar function only fetches Google Calendar secret links; the feeds function only fetches the sources listed in it plus Google News searches for your own interests; the pin function only follows `pin.it` short links to the Pinterest pin they point at; the oembed function only asks TikTok, YouTube, Vimeo and Pinterest for the public title of a link on their own domain (Instagram has no public one, so your note is what RANGE goes by). The push function passes an already signed reminder on to the browser makers' own push services and refuses any other address. None can be used as an open proxy. Run `npm run check:api` to type-check them.

## Sync the phone and laptop (Supabase, free)

1. Go to supabase.com, sign in with GitHub and create a **New project**. Any name and region (pick the one closest to Nairobi). Save the database password somewhere, but RANGE doesn't need it.
2. Open **SQL Editor → New query**, paste everything in [`supabase/setup.sql`](supabase/setup.sql) and click **Run**.
3. Open **Authentication → URL Configuration** and set **Site URL** to your RANGE link, so the confirm email opens RANGE.
4. Click **Connect** on the project page and copy the **Project URL** and the **Publishable key**.
5. On the device that has your data (the phone): **Settings → Sync**, paste both, then **Connect → Create account**. Tap the confirm link in your email, then **Sign in**. That device becomes the cloud copy.
6. On the other device: paste the same URL and key, **Connect → Sign in** with the same email and password, then **Use the cloud copy**.

After that, changes sync on open, every minute while the app is open, and a few seconds after each edit. Offline edits wait and sync when you're back online. If both devices change the same thing, the latest edit wins. Free Supabase projects pause after about a week with no use. Opening RANGE counts as use, and you can resume a paused project from the dashboard.

## Reminders with RANGE closed

They run from the same Supabase project as Sync, so set up Sync first.

1. On the laptop: **Settings → Reminders → Copy the setup text**, then **Open the SQL editor**, paste it and click **Run**. The button takes [`supabase/reminders.sql`](supabase/reminders.sql) and fills in your RANGE link. Running it again is safe.
2. Back in **Settings → Reminders**, tap **Turn on for this device**. Do the same on the phone, from the installed app.
3. Tap **Send a test** and close RANGE. It should arrive within five minutes.

The database checks every five minutes and sends each reminder once a day at most, trying again if a send fails. Bill reminders go out at 10 AM the day before. The 8 AM and 8 PM ones are skipped if you've already planned or closed the day. Each device's push keys sit in your own project, readable only by you. If they arrive late on the Galaxy, set **Settings → Apps → Chrome → Battery** to **Unrestricted**.

## Keys (laptop)

`Ctrl+K` command palette · `N` capture · `1–9` switch screens (Today, Ideas, Money, Studio, RANGE Kit, You, Review, Interests, Ask RANGE) · `Ctrl+Enter` save a capture

## Later

A booking tracker with handover photos, a shoot-day shot list, bringing old ideas back, and adding calendar events from RANGE.
