# Request box: design and build plan

Shilpa (2026-12-24): "Okay lets continue with the rest of the plan", meaning step 2 of the agent: type "Swap two residents Thursday and redo the email", see the change, approve it. Asked whether her program allows resident names and schedules to go to Anthropic: "Yes, it should be fine." She will make the API key.

## What she gets
A box at the bottom of "Ready for you" on This week. She types a change to the nightly plan, for today and the next nine workdays of the service whose email she writes tonight. The app shows what would change (was / now), anything new to check, and the new email. **Approve** saves it; **Discard** drops it. After approving she can copy the redone email or open it in Outlook.

Without a key the box is not shown and nothing is ever sent.

## Rules
- Claude only proposes edits from a fixed list: swap two people, put someone in or take someone off a place, mark someone out, change a line of text (conference, rounds note, floor/consults, anything else), rounding details, a person's note, a room's note. Code checks and applies them to a copy. One invalid edit refuses the whole request.
- Nothing is saved until Approve. If the plan changed in the meantime (another tab), approving refuses and asks her to try again.
- Sent to Anthropic: her request, the team's names and levels, and for each day who is where, room and clinic names, attendings, and the short text lines. **Never sent:** OR case lines, pre-rounding lines (room numbers), people's notes, reasons for being out, anything in `local-or-phi-v1`, emails, addresses.
- A request or text line that looks like it has patient details (MRN, long number, birth date, phone, "patient Jane Doe") is stopped in the browser and again on the server. A bare patient name cannot be recognised, so the box says not to type one.
- The app never sends an email.
- The key lives in `.env.local` on her Mac (git-ignored), read only by the server route. The route answers only this app's own pages.

## Approaches considered
1. One call that returns edits from a fixed list, applied by code (picked): predictable, easy to preview, cheap.
2. Claude rewrites the plan or email itself: could silently drop or alter lines.
3. A chat agent with tools and several turns: slower, dearer, more to go wrong for one-line changes.

Stand-ins for names (R3-A) were considered and dropped: she types real names in the request, and she confirmed names may be sent.

## Not included
Conferences, call swaps, to-dos, other services, adding a new room or clinic. The box says so and points to the right page.

## Plan
1. `draftNight` takes an optional what-if plan, so a preview is the same email the card would show.
2. `src/lib/utils/plan-request.ts` + tests: schema, `requestDays`, `requestPayload`, `requestProblem`, `previewRequest`, `approveRequest`.
3. `src/app/api/request/route.ts`: GET says whether it is on; POST asks Claude.
4. `src/components/chief/RequestBox.tsx`, `src/app/page.tsx`.
5. `scripts/set-key.sh` (`npm run set-key`): hidden prompt for the key.
6. Checks, build, browser run against a stand-in for Claude with made-up names; HOW_IT_WORKS.md, CLAUDE.md.
