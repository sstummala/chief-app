# "Ready for you" card: design and build plan

Shilpa asked (2026-12-24) for an agent inside the app that does the busy work, and picked the built-in-rules version: no AI, nothing sent anywhere.

## What she gets
A card at the top of This week, "Ready for you":
- **Tonight's email**, drafted by the time the page opens: the last planned day carried over, the team from the master schedule or her rotation team, and empty rooms and pagers suggested (the same rules as "Suggest the day"). It says what it started from and what it picked.
- **Still needed:** only what it could not fill (no OR cases, no pager holder, no rounding attending, blank attending call).
- **Emails and reminders due today or overdue**, moved here from Today so nothing is listed twice.
- Each has Open in Outlook, Copy and a tick for sent. Tonight's email also has "Review and edit".

## Rules
- Nothing is sent by the app. A draft is saved only when she reviews, copies or opens it.
- A day she already planned is shown as she left it; nothing in it is changed or suggested.
- Which service: a rotation team she set for the date, else her own rotation on the master schedule, else the service she last used. None when she is on a rotation without a nightly email, or on vacation.
- Patient initials and MRNs: same as the nightly page (`withPhi` at display/copy only, clipboard not link).
- The page re-reads everything when she comes back to the tab, so a tab left open overnight is not a day behind.

## Not included
Typed requests, AI, sending, running while the app is closed.

## Approaches considered
1. Built-in rules in the app (picked): free, private, no typed requests.
2. A request box using Claude: needs an API key and sends names to Anthropic.
3. Connecting the app to the Claude desktop app: work happens outside this app; names also go to Anthropic.

## Plan
1. `src/lib/utils/nightly-draft.ts`, tests first (`nightly-draft.test.ts`): `serviceForNight`, `nightTeam`, `lastPlannedDay`, `postCallOn`, `withWeekChanges`, `draftNight`, `saveNightDraft`. The nightly page and planner use the shared pieces, so the card and the page cannot disagree.
2. `src/components/chief/ReadyNight.tsx` and `src/app/page.tsx`: the card, the split of due emails out of Today, re-read on focus.
3. `npm run check`, build, try it in a browser with made-up data; update HOW_IT_WORKS.md and CLAUDE.md.

## Cases to test
Nothing planned yet and no team (no draft); a day already planned (untouched); someone out or on vacation; Monday after weekend call; she is on a rotation with no nightly email; initials/MRN never saved into the plan.
