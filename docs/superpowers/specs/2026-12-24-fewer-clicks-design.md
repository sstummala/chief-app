# Fewer clicks: fix the gaps, plus one paste box

_2026-12-24. Approved by Shilpa the same day ("Let's build it and see")._

## Why
She starts as chief January 4, 2027, and wants the app to do more before she starts: fewer clicks, less typing. She likes the look, so it stays. "Can't you see the overlapping schedules and see who is on my team for different rotations already?" It can, and the app should act on it.

Goal: in January she opens the app, checks what is written, and sends it.

## What she decided
- Approach: fix the gaps, plus one paste box on This week.
- OB Days, OB Nights, Gyn Nights and Clinics: nothing in particular to send.
- Pre-Op reminders only when that resident is on her rotation.
- She is working January 4-10. The Google calendars win over the master schedule for call and vacation.

## Approaches considered
| | Gains | Costs |
|---|---|---|
| Fix the gaps only | Smallest change | She still opens pages to enter attendings and cases |
| **Fixes plus one paste box (her pick)** | One paste fills what the schedule doesn't have; no AI | Epic's copied layout is untested |
| Paste box plus wider AI requests | One place to type any change | Biggest build; sends more to Claude; the current request box is untried on her real plan |

## What changes

### 1. The team fills itself in
- Residents on a service always come from the master schedule for that date, live, so a mid-block change (April 19, IHC) needs nothing from her.
- The "Set the team" step goes away. The team card shows who is on, and lets her add students and PAs, take someone off, and set the weekly routine.
- Those additions last for her whole rotation block (`myBlocks`), not only until a resident changes. For a service she is not on, they last for that service's block.
- Saved teams keep working: people in one who are not on the schedule count as her additions; its routine is kept.
- Away still comes from the calendars (`awayOn`).

### 2. Only her emails
- Start-of-rotation emails: only blocks whose team includes her. On the current schedule: January 4, January 25, April 12, April 19 (33 before).
- Weekly email: only weeks she is on Beeper, Onc or IHC (10 weeks; 26 before). Its Teams and Teaching sections list her service only. _My call._
- When her name is not on the schedule, nothing is filtered, as with reminders today.
- The Email templates page can still build any service's email.

### 3. Recipients filled in
- Weekly and start-of-rotation emails carry her team's names (without hers), so Open in Outlook fills the To line from the address book. Someone away that week is still included. _My call._
- Names without a known address are named on the email's line, so she sees who is missing before opening Outlook.

### 4. One box on This week: type a to-do, or paste
The existing "What's on your mind?" box takes both, so no box is added to the page.
- A typed line is a to-do, as now. Pasted text with several lines, or with email addresses, is read and shown as a preview. Nothing is saved until she presses the button.
- It recognises, in this order:
  1. **Coordinator's Pre-Op and M&M email** -> conferences (`parseAssignmentEmail`, `mergeEvents`).
  2. **A service's weekly email** -> that week's attendings, rooms, pagers and call, plus addresses (`parseServiceEmail`).
  3. **Epic OR schedule** -> cases by room (`parseOrPaste`).
  4. **Names with email addresses**, such as a copied To line -> address book (`addressesIn`).
- The preview says what it found and where it will go. She can change the service (weekly email, Epic) or the day (Epic). Default: tonight's service and the day tonight's email is for.
- It warns before replacing days already planned, and lists names it could not match.
- Epic cases on a day with no plan yet: the draft is saved as the plan, the cases are added, and rooms with nobody get suggestions ("Suggest the day" rules).
- If it recognises nothing, it says so and saves nothing. The text is never turned into a to-do.
- The paste options on Nightly email and Conferences stay, using the same code.

### 5. Reminder to link the calendars
Until the calendars are linked, This week shows one line: "Vacation and call come from the November schedule. Link the calendars." It opens the existing steps. Without it, the app would write nothing January 4-10. _My call._

### Pre-Op reminders: no change
They already show only for conferences with someone on her rotation, or that she is on.

## Privacy
- The paste is read in the browser: no AI, no server call, nothing logged.
- Epic paste follows the existing rules: only time and procedure are saved in the plan. Initials and MRN are kept only if she ticks the box for that day, in `local-or-phi-v1`.
- The raw paste is held in memory for the preview only and is cleared on Add or Cancel.
- A typed to-do that looks like patient details (`checkForPhi`) is refused, as people notes are.

## Not included
Wider AI requests, sending email by itself, emails for the four other rotations, a phone version, any change to the look.

## What would make it a failure
A paste that quietly overwrites a day she planned, a patient detail saved in a to-do or the plan, or a wrong team in an email.

## Left to the builder
File layout, wording of small labels, and how detection scores a paste, provided an unclear paste asks rather than guesses.

## Checking it
- Unit tests with made-up data for each rule, including mid-block team changes, each paste kind, an unclear paste and a day already planned.
- A run on her real schedule and calendars, not committed: 4 start-of-rotation emails, 10 weekly emails, and a draft for January 4 with Ivey on and Beaman away.
- Epic: tested on made-up layouts only until she tries a real one.
- Aim: live on her Mac before January 1, when her first start-of-rotation email is due.
