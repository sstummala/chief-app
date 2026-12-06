# How the chief app works

_Last updated: 2026-12-06_

Shilpa's plain-language description of the app. No patient information goes in this file.

## 1. What it is for

Cutting the chief's busy work: the nightly assignment email, start-of-rotation and weekly emails, conference preparation, and the evaluations she owes. Only Shilpa uses it for now.

## 2. Where it runs

On her Mac at http://localhost:3001 (the case conference app stays on 3000). Everything she enters is saved in that browser. "Download backup" in the ⋯ menu saves it to a file, and "Load backup" reads it back, including a backup from the case conference app.

To start it the first time, from the app folder: copy `.env.local` from the case conference app (it holds the Claude key used to read OR board photos), then `npm install`, `npm run build`, and `pm2 start ecosystem.config.js`. After a code change: `npm run build && pm2 restart chief-app`.

## 3. Where the information comes from

- **Master schedule export (.xlsx)** from the program: rotation blocks, vacations, and the R4 and R2–R3 weekend call sheets. Load it from the ⋯ menu. When a new half-year comes out, load the new file.
- **Her roster:** residents arrive from the master schedule with their class. Students and PAs, continuity clinic half days and regular days off are added by hand in the roster.
- Nothing about patients is stored. OR case lines are procedures only, and photos of the OR board are read once and thrown away.

## 4. Rules the nightly plan checks

These are warnings, never blocks. She decides.
- GynOnc OR needs an R3 or R4 plus a second learner. An R2 on GynOnc is flagged.
- An R1 alone in a benign room is reminded that it's basic cases only.
- Every pager service needs a holder.
- People who are out, on their regular day off, at continuity clinic or double-booked are flagged.
- Thursday didactics from 12:30, with pagers forwarded.
- IHC: an R3 or R4 takes overnight onc PRN home call, and it should alternate nights.
- Fairness: suggestions pick whoever has had the fewest OR, pager, clinic and overnight days in the last two weeks.

## 5. The three services

UUMC GynOnc (the master schedule's "Onc" rotation), UUMC Beeper (its "UU Gyn" rotation) and IHC / IMED Gyn ("IHC Gyn", including Gyn A and Gyn B). Plans saved under other names in the case conference app show up as extra tabs after a backup is loaded.

## 6. Current state

- **Linked to the case conference app (2026-12-06):** patient lists stay in the case conference app; this app keeps the task and the deadline. A Pre-Op or M&M "build the list in the case conference app" step on This week has a "Build it in Case Conference" button, and each upcoming Pre-Op and M&M on Conferences has "Build the list in Case Conference". Either opens Conference Lists there with the right list (Pre-Op, GYN M&M, or OB M&M when the M&M is marked OB) and the conference date filled in, and a bar at the top: "For the chief app: M&M, Thu, Jan 21 · 6 cases selected". When the list is ready, "List done" on that bar comes back here, ticks the step and shows "List made 1/14 · 6 cases" on the conference, with the next step (sending it to the moderator or faculty). For an M&M, the list there starts with the cases logged since the last M&M of the same kind (GYN or OB) already ticked; untick any that don't meet the criteria. Only the conference and the number of cases come across, never anything about a patient. If the case conference app is not at its usual address, set it in Conferences, ⋯ menu, "Case conference app address".
- **Nightly plan (2026-12-05):** moved over from the case conference app's Schedule Builder, with the same email layouts and rules. New: it reads the master schedule, so each night's team fills in by itself (new residents join the roster with their class), shows who on that rotation is on vacation, and puts the weekend call from the call sheets into Friday's email with one click.
- **Reminders for her team only (2026-12-06, her ask):** reminders now appear only for conferences where someone she reminds is on her team: on the same rotation as her on the master schedule in the week a reminder is due or the week of the conference (so a service she is about to start counts). Rotation names are matched loosely ("ONC" and "Onc", "IHC Gyn A" and "B", "OBD" and "OB Days"); holiday weeks are not a team. On the Jan–Jun 2027 schedule that is the Pre-Op on Jan 20 (UU Gyn), Feb 3 (Onc) and Apr 21 (OB Days). December is before her chief rows, so nothing shows then. Every conference is still on the timeline; ⋯ menu, "Reminders for every conference" shows them all. Her name in the app is now "Tummala" (as the schedules write it), set for her.
- **Conferences redone (2026-12-06):** she said the page wasn't helpful: the job is knowing when conferences are coming, who does what, keeping people on track and reminding them early.
  - *Never empty.* The coordinator's Pre-Op and M&M email is kept on her Mac (in the app's data folder, not in the code online) and loads by itself the first time the app has no conferences. A newer email can still be pasted from the ⋯ menu.
  - *A timeline.* This week, Next week, then by month. Each conference shows its date, kind, how far off it is, and who does what: Pre-Op lists, article and faculty; M&M presenters; anyone on vacation in amber. Replaced days ("CASSC Grand Rounds") show greyed out.
  - *Reminders sent early, by her.* For every conference, two reminders with the message ready: an early one (M&M 10 days before, so there is time to pull cases; Pre-Op 7; journal club 14) that includes the presenters' timeline, and a final nudge 2 days before (M&M: "has your list gone to the moderator?"). Weekend dates move to the Friday before. "Reminders to send this week" sits at the top of the page with Copy, Mail and Sent; each conference also shows its two reminders as chips (tap to mark sent). The same reminders appear on This week, and in the calendar file with a 7 AM alert on the day to send. Her own name is left off reminders.
  - *Out of the way:* adding a conference by hand, pasting a new email, editing the presenters' timelines and showing past conferences are in the ⋯ menu. The "only conferences I'm on" filter is gone: as chief she sees all of them. Her own prep steps still appear on This week for conferences she is on.
- **Simpler nightly plan (2026-12-06):** she found the nightly page clunky and hard to navigate, and picked these changes.
  - *It fills itself in.* Open an upcoming day that has no plan yet and it starts from the last planned workday: rounding attending, time and place, who rounds, pager holder and backup, clinic, and OR rooms (without cases). Anyone marked out that day, or no longer on the team in a new week, is left off; a new week's team from the master schedule is added. The attending set for that weekday in Week settings wins over yesterday's. Census, conference, cases and the overnight PRN are not carried over. A note says where it started from, with "Start blank" to undo.
  - *It remembers her usual time and place* for each service: whatever she last typed becomes the default for the next empty day.
  - *Week settings fill themselves too:* the sign-off and the attending call row names carry from last week (the names in them start blank), "X on vacation" comes from the master schedule, and so does the weekend call for Friday's email. Clearing one of these keeps it clear.
  - *One line per item.* Each service, pre-rounding, clinic, OR, each person and the overnight PRN show as one line saying what is set; tap a line to edit it. Conference, rounds note, floor/consults and anything else are typed right on their line. An amber line means something is missing (no pager, nobody on overnight, someone with nothing assigned).
  - *Week grid on top:* Monday to Friday across, each service, OR, clinic (and overnight at IHC) down. Tap a day to open it. Arrows move a week; "Tonight's plan" jumps back.
  - *The email beside the plan,* updating as she types, with the checks above it and one Copy button. On a narrow window it sits under the plan. The two-week fairness table moved into a folded "Last two weeks" line.
- **Weekly and start-of-rotation emails (2026-12-05):** a new page builds both from the master schedule and the conference calendar. The weekly email lists that week's conferences, each service's team, who is on vacation and the weekend call. The start-of-rotation email welcomes the team for a block (a block starts when the team changes), with logistics, expectations, their conferences in that block and any vacation. GynOnc expectations start from her own "Gyn Onc Rotation Expectations" note; logistics and the other services' expectations are hers to fill in once, and the app keeps them. Every email can be edited before copying into Outlook. Her chief year starts January 2027, so these were written from her notes and her email rule (clean, professional but conversational, direct, bullets fine), not copied from a past email.
- **Conferences (2026-12-05):** paste the coordinator's Pre-Op and M&M assignment email and every date through June is listed with who is on it ("(vacay)" is kept as on vacation). Journal club and anything else can be added by hand.
- **Conference prep checklists (2026-12-06):** every Pre-Op, M&M and journal club gets a checklist that counts back from its date (for example, M&M: pull cases 10 days before, pick cases against the inclusion criteria 7 days before, build the de-identified list in the case conference app 4 days before, send to the moderator 2 days before). Steps that land on a weekend move to the Friday before. "Due in the next 7 days" lists what's coming up and what's overdue. When an M&M resident is marked on vacation, a step is added to review their list with the moderator. Each conference can copy a reminder email to its residents. Set your name to see only the conferences you're on. The steps are hers to edit from the ⋯ menu.
- **This week, the new home page (2026-12-06):** she said the app felt clunky, so the app now opens on one list of everything due in the next 7 days (and anything overdue): her conference prep steps, emails to send and evaluations. Tick each off where it is; emails have a Copy button right on the line, so there is no need to open the email page. The button at the top opens tonight's nightly email. "Coming up" shows the 7 days after. The nightly plan moved to its own page ("Nightly email").
- **Your own to-dos and follow-ups (2026-12-06):** one line at the top of This week. Type the task and, at the end, a day: "today", "tomorrow", a weekday ("fri", the next one) or a date ("12/18"). With no day it is due today. If the task names a resident or student ("Check in with Alder about feedback fri"), it shows as a follow-up with that person. Unfinished to-dos stay on the list until you tick them; later ones wait under "Coming up". The × removes one.
- **New look (2026-12-06):** she still found the app unfriendly, so she was shown three mockups. The app now uses "Warm planner" by day (cream paper, serif headings, terracotta and sage) and "Night shift" when the Mac is in dark mode (deep navy with teal). This week has a warm header with the greeting and progress ring, a row of counts (due today, this week, to keep an eye on), colored tags (conference, email, eval, to-do), friendlier wording ("Long day? Just 2 things left today"), and cards that ease in. All pages share the colors and headings.
- **One-click conflict fixes (2026-12-06):** each schedule conflict in Heads-up comes with a suggested fix button. For call, it offers the shift to a classmate (same class as the call sheet) who is not on vacation that week, is not on call that weekend or the weekends either side, and has the fewest weekend calls so far. Accepting changes the app's copy only: tell the coordinator so the real master schedule matches. Accepted swaps are listed with an Undo, and they survive re-importing the schedule. For a presenter on vacation, the fix marks them on vacation for that conference, which adds the M&M step to review their list with the moderator. On the Jan–Jun 2027 schedule, all 8 conflicts come with a fix.
- **People (2026-12-06):** a folded card on This week with everyone on the master schedule. Open a person to write a Feedback, Wellness, Follow-up or general note (dated), see past notes and their open follow-ups from your to-do list. The row shows the last wellness check-in. Notes are about the person, never patients: the box warns and will not save text that looks like patient details (record numbers, phone numbers, dates of birth and similar). Notes stay on this Mac.
- **Sunday preview (2026-12-06):** on Sundays, a "The week ahead" card at the top of This week: next week's conferences, what is due each day, your weekend call, the teaching topics and any schedule conflicts that week. Copy puts it on the clipboard. Any other day, ⋯ menu, "Preview next week".
- **A friendlier This week (2026-12-06):** she found the app uninviting, so the home page was redone.
  - It greets her by name (from her email sign-off) with how many things are due today and this week, and a ring that fills as she ticks items off.
  - On first use, a three-step card asks for her name, the master schedule file and the coordinator's conference email, right on the page. Each step shows a check when done, and "Skip for now" hides the card (the ⋯ menu brings it back).
  - The list is split into cards she can fold: Today (including anything overdue), This week, Heads-up, Coming up and Balance. A red edge means overdue, amber means due today or tomorrow, green means done.
  - Calmer colors, larger text and rounded cards that stack on a phone.
- **Heads-up box on This week (2026-12-06):** at the top, three kinds of line.
  - *Teaching topic:* this week's topic for each service that has a team, one topic a week in turn. The topic lists start with common topics for each service; edit them (and add a reading after a "|", e.g. "Ectopic pregnancy | ACOG PB 193") under Email templates, Start of rotation. The app never adds a reading itself. The weekly email now has a "Teaching topic this week" section too.
  - *Schedule conflicts in the next 4 weeks,* from the master schedule and conference calendar: weekend call during the person's vacation week, the same person on two call lines one weekend, call three weekends in a row, and a conference presenter on vacation that week who is not marked "(vacay)". Back-to-back weekends are routine in this program (44 in Jan–Jun 2027), so only three in a row is flagged. On the Jan–Jun 2027 schedule this finds 8 conflicts.
  - *Balance:* anyone with 2 or more weekend calls or presentations above or below most of their class (classes of 3 or more). The full count per resident is under "Balance" at the bottom of the page, with conflicts further out.
- **Calendar file (2026-12-06):** This week, ⋯ menu, "Download calendar file". It holds the conferences and everything on the list from today on (prep steps, evals, emails, your to-dos) as all-day events with a reminder at 7 AM. Import it in Google Calendar (Settings, Import & export). Importing a newer file later updates the same events, so download it again after changes. A live link that updates by itself would need the app on the internet, which waits for a sign-in.
- **Evaluations (2026-12-06), with nothing to set up:** weekly medical student evals list every student named in that week's nightly plans (due Friday). For each block of her own rotation on the master schedule, a MedHub rotation eval and a MedHub attending eval line appear on the block's last workday, the attending line naming the attendings from that block's nightly plans. Her name (asked once on the home page) is how the app finds her row on the master schedule.
- Weekly emails show up only for weeks on the master schedule (her chief year), due the Friday before; start-of-rotation emails 3 days before the block. Neither is shown once the week or block has started.

## 7. Open questions

- When she has a real start-of-rotation or weekly email from a past chief, match its layout.

- Should the app suggest the R2 backup plan (who covers beeper, antepartum or REI when someone is out)?
- Should the app also run on the internet (Vercel) so it works from her phone? That needs a sign-in first.
