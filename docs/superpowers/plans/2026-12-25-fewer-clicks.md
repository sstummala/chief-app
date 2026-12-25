# Fewer Clicks Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The app knows her team from the schedule, lists only her emails with recipients, and files whatever she pastes on This week.

**Architecture:** Rules stay in pure functions under `src/lib/utils`; pages only call them. A saved rotation team becomes "her changes on top of the schedule". One new module (`paste-box.ts`) reads a paste with the existing parsers and applies it on Add.

**Tech Stack:** Next.js, React, localStorage, `node:assert/strict` tests run with tsx.

**Spec:** `docs/superpowers/specs/2026-12-24-fewer-clicks-design.md`

## Global Constraints
- No AI and no server call for a paste. Nothing is saved until Add.
- Plans hold time and procedure only; initials and MRN only in `local-or-phi-v1`, only when ticked for that day.
- An unclear paste asks rather than guesses. An unrecognised one is never made a to-do.
- Test data is made up. The look does not change. No new page.
- `HOW_IT_WORKS.md` (plain language) and `CLAUDE.md` are updated in the same change.

## Review Focus
1. An Epic paste under a "Monday 1/4" heading looks like a weekly email: it must never be filed as day notes, which would save patient details (Task 3).
2. An Outlook To line written "Last, First <address>" must still teach the address (Task 3).
3. A weekly email for a week not yet opened names residents not on the roster yet: they must match (Task 3).
4. A team saved before this change must not keep a resident who has rotated off (Task 1).
5. Pasting the same Epic schedule twice must not double the cases (Task 3).

### Task 1: The team from the schedule
**Files:** Modify `rotation-team.ts`, `nightly-draft.ts`, `RotationTeamCard.tsx`, `app/nightly/page.tsx`; tests `rotation-team.test.ts`, `nightly-draft.test.ts`.

**Produces:**
- `RotationTeam` gains `removedIds?: string[]` and `live?: true`. `memberIds` = people she added.
- `liveTeam(team, roster, master): RotationTeam` turns an older team into a live one: residents on the master schedule are dropped from `memberIds`.
- `membersOn(team | undefined, scheduleIds: string[]): string[]` = schedule + added - removed.
- `teamBlock(service: ChiefService, dateIso, master, myName): { start, end } | null` = her own block when it is on this service, else the service's block.
- `startTeam(service, dateIso, block?)` returns a live team with nobody added.
- `nightTeam` returns `memberIds` (everyone on that day) as well.

- [ ] Tests: a mid-block intern change appears with a saved team; a student she added stays through it; someone taken off stays off; an older saved team drops the resident who rotated off; `teamBlock` spans the whole of her block; away people are not offered; her own service wins over a team set elsewhere; on vacation gives no draft.
- [ ] Run, see them fail; implement; run, see them pass; commit.

### Task 2: Only her emails, with recipients
**Files:** Modify `chief-emails.ts`, `this-week.ts`, `outlook.ts`, `app/emails/page.tsx`, `app/page.tsx`; tests `this-week.test.ts`, `emails.test.ts`.

**Produces:**
- `rotationMates(master, service, dateIso): string[]` = everyone on it that week, away included.
- `myServices(master, services, myName, dateIso): ChiefService[]` = services she is on that week; all of them when she is not on the schedule.
- `missingAddresses(names, book): string[]` in `outlook.ts`.

- [ ] Tests: only blocks with her name; weekly email only for weeks on a service, listing that service only; `to` holds the team without her, away included; her name missing from the schedule lists all, as before.
- [ ] Fail, implement, pass, commit.

### Task 3: Reading and filing a paste
**Files:** Create `paste-box.ts`, `__tests__/paste-box.test.ts`; modify `or-paste.ts` (`addCases`, `tagCases`), `nightly-draft.ts` (`draftNight(..., cases?)`), `outlook.ts` (`addressesIn` reads "Last, First <a@b>"), `NightlyPlanner.tsx`, `app/nightly/page.tsx`.

**Produces:**
- `looksPasted(text): boolean` = more than one line, a tab, or a named address.
- `readPaste(text, ctx): Paste[]` best first, `[]` when nothing fits. Kinds `conferences | service | or | addresses`.
- `applyServiceWeek(serviceName, week)`, `applyOrCases(service, dateIso, cases, { master, teams, phi, today })`.
- `addCases(or, cases): AssignmentBlock[]` and `tagCases(store, dateIso, cases): OrPhiStore`.

- [ ] Tests: each kind is recognised; the five Review Focus lines; both kinds offered when unclear; cases on an unplanned day save the draft, drop yesterday's empty rooms and staff the new ones; a planned day keeps what she set; no patient name, MRN or birth date in storage unless ticked, and then only in `local-or-phi-v1`.
- [ ] Fail, implement, pass, commit.

### Task 4: The box and the calendar line on This week
**Files:** Create `components/chief/PastePreview.tsx`; modify `app/page.tsx`.

- [ ] A paste for which `looksPasted` is true opens the preview instead of going into the box; Add files it and refreshes the page; Cancel clears it. A typed to-do that trips `checkForPhi` is refused.
- [ ] While the calendars are not linked: "Vacation and call come from the master schedule, which may be out of date. Link the calendars."
- [ ] Drive it in a browser with made-up data: type a to-do, paste each kind, change day and service, cancel. Commit.

### Task 5: Prove it on her schedule, and document
- [ ] Uncommitted run on the real file with her calendar dates: 4 start-of-rotation emails, 10 weekly emails, a January 4 draft with Ivey and without Beaman.
- [ ] Update `HOW_IT_WORKS.md` and `CLAUDE.md`; `npm run check`; `npm run build`; open the pull request.
