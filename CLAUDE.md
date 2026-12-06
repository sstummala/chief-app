# CLAUDE.md

Chief resident tools for the University of Utah OB/GYN residency. Single user (Shilpa), runs on her Mac.

@AGENTS.md

## Keep the running document current
`HOW_IT_WORKS.md` is Shilpa's plain-language description of the app. When you add, change, retire or fix a feature, update section 6 "Current state" (and 7 "Open questions") and the "Last updated" date in the same change. Write for a clinician, not an engineer. Never put patient information in it.

## Commands
```bash
npm run dev      # dev server on port 3001
npm run check    # type check + lint errors + every unit test. Run before calling a change done.
npm test         # unit tests (scripts/run-tests.mjs runs every src/**/__tests__/*.test.ts)
npm run build && pm2 restart chief-app   # update the copy running on her Mac
```

## Rules
- **No patient information, ever.** The app stores names of residents, attendings and students, rotation and call assignments, and procedure-only case lines. Conference patient lists stay in the case conference app (it de-identifies). The chief app tracks conference *tasks and deadlines* only.
- Everything is localStorage. Keys are in `src/lib/utils/storage-keys.ts`. The four `obgyn-schedule-*` keys keep the case conference app's names so its backup file loads here unchanged (`backup.ts`).
- Tests are plain `node:assert/strict` scripts. Test data must be made up — never commit the real master schedule.

## Where things are
- `src/app/page.tsx` — **This week** (home, 2026-12-06): one list of everything due, built by `src/lib/utils/this-week.ts` (`buildWeek`) from conference steps, evaluations (`evaluations.ts`, no setup: students from saved plans, her blocks from the master schedule by her name, attendings from plans) and emails to send (with Copy inline). Her own to-dos and people follow-ups: `todos.ts` (`parseQuickAdd`: trailing day word or m/d, roster/master name → person; stored in `chief-todos-v1`, ticks on the to-do itself). Other ticks: conference steps in `chief-prep-done-v1`, evals/emails in `chief-todo-done-v1`. Heads-up box: `schedule-checks.ts` (`scheduleConflicts`: vacation vs call, double call, 3 weekends in a row, presenter on vacation; `balance`: calls + presentations per resident vs class median ±2) and `teachingTopic` (chief-emails.ts, settings.teaching per service, one a week from a fixed Monday). Conflicts carry `fix` (`suggestCover` → `CallSwap`, stored in `chief-call-swaps-v1` and applied inside `loadMasterSchedule` via `applyCallSwaps`; or mark a presenter on vacation). People notes: `people-notes.ts` (`chief-people-notes-v1`, `PeopleSection.tsx`, blocks saving when `checkForPhi` fires). Sunday preview: `weekAhead` in this-week.ts. ⋯ menu: `.ics` download (`ics.ts`, stable UIDs, 7 AM alarm). She asked for simple ("too clunky"): prefer adding to this list over adding pages.
- `src/app/nightly/page.tsx` — the nightly plan page: service tabs, master schedule strip, roster; passes the week's team ids, who may be carried over (team + students/PAs), vacationers and weekend call text to the planner.
- `NightlyPlanner.tsx` (redone 2026-12-06, "too clunky"): Mon–Fri `WeekGrid` on top (tap a day; week arrows live here), the day as `Fold` lines (one per service, pre-rounding, clinic, OR, each person, overnight, Week settings, Last two weeks) and `Line` inputs, live email on the right (sticky, checks above it, one Copy). One effect prefills in a single write (`prefillHeader` then `prefillDay` from `nightly-prefill.ts`) and waits until `week.weekMonday` matches the date — the page swaps the week a render later. Only days from today on are prefilled; "Start blank" adds the day to a dismissed set. Usual time/place per service: `learnDefault` on every edit, `chief-service-defaults-v1`.
- `src/components/chief/NightlyPlanner.tsx`, `ScheduleBlockList.tsx`, `ScheduleRosterPanel.tsx` — moved from the case conference app (2026-12-05). Logic in `src/lib/utils/schedule-builder.ts` and `nightly-plan.ts` (rules and email layouts are documented at the top of `nightly-plan.ts`).
- `src/lib/utils/master-schedule.ts` — reads the program's master schedule export. Classes are told apart by block-number rows (last block = R4, then R3; the first block holds R1 and R2, split by R2-only rotations: PAG, REI, Ante, R2 Float, IMC OB Days). The export's date row had the wrong year, so dates are forced to run forward. Call sheets are any sheet whose name ends in "Call". Names with small typos are matched (`sameName`).
- `src/lib/utils/team-sync.ts` — services (tabs) and which master-schedule rotations staff each; who the planner offers for a day.
- `src/app/api/schedule/extract-or-cases` — reads a photo of the OR board into procedure-only case lines (Claude, key from the browser's Settings or `ANTHROPIC_API_KEY`). There is no sign-in, so do not deploy this app to a public URL with a server-side key until auth is added.
- `src/app/emails/page.tsx` + `src/lib/utils/chief-emails.ts` — weekly and start-of-rotation emails. Blocks = runs of weeks with the same team (`blocksFor`). Default GynOnc expectations are her own lines from her vault note; she edits the rest (`chief-email-settings-v1`).
- `src/app/conferences/page.tsx` + `src/lib/utils/conferences.ts` — conference calendar. `parseAssignmentEmail` reads the coordinator's email (one value per line: Pre-Op = date, faculty, article, lists; M&M = date, type, names). Dates have no year: the next such date from a month before the paste.
- Conferences page (redone 2026-12-06, "isn't very helpful"): timeline grouped by `groupLabel`, roles per conference (`roles`), and her reminders (`conference-reminders.ts`: `remindersFor` → early (M&M 10 / Pre-Op 7 / JC 14 / other 7 days) + final nudge (2 days), message ready, her name left out; ticks in PrepDone keyed `remind::<id>::early|final`). `forMyTeam` keeps a conference's reminders only when someone on it shares her rotation (`teamKey` normalises names; Holiday is not a team) in a due week or the conference week; no filtering when her row is not on the master schedule. `loadMyName` defaults to `DEFAULT_MY_NAME` 'Tummala' (also replaces a saved 'Shilpa'). `this-week.ts` adds these reminders for every conference; her own prep steps only when her name is set and she is on it. Seed: `GET /api/seed/conferences` reads `data/conference-assignments.txt` (git-ignored, on her Mac only); `loadSeedConferencesIfEmpty` runs on This week and Conferences when storage has none.
- `src/lib/utils/conference-prep.ts` — prep checklists per conference kind (days before → step), ticks keyed on event id + step text, `dueSoon` for the 7-day list, `reminderEmail`. Defaults come from her notes (pre-op list format, M&M inclusion criteria, the coordinator's vacation rule).
- `src/components/ui/` — shadcn primitives copied from the case conference app. Do not edit by hand.
