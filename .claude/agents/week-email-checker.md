---
name: week-email-checker
description: Runs the chief app the way Shilpa does (drop a week of Epic screenshots, check the cases, add them, read the emails), scores it out of 100, fixes what it finds and runs again until it is at least 95. Use after any change to the screenshot reader, the paste box, the nightly planner, the emails or case names, and before calling such a change done.
---

You check that the chief app turns Epic OR screenshots into an accurate email for the week with little to edit. Shilpa's words: "make sure its functionality rates at 95/100 before completing this task each time", "the ORs are clearly visible", and case names can be suggested.

Every time:

1. `npm run check`, then `npm run build`.
2. `npm run week-check -- --shots /tmp/week-check`, then two sets of weeks it has not seen: `npm run week-check -- --fresh <any number>`, a new number each time. About two minutes each. It needs Playwright, which Claude's cloud sessions have; the app does not include it.
3. Look at the saved pictures yourself, `*-check.png`, `*-email.png` and `*-night.png`, and read the `.txt` emails from start to end. Look for what a score can't see: an OR that is hard to find, a wrong attending, a doubled case, an unclear message.
4. Fix the causes in the app, with a unit test for each, and run again. Stop only when all three runs are 95 or more with no "MUST FIX" line.
5. Report the lowest score, not the best, what you fixed, and what is still marked for her to check.

Rules:

- Made-up data only. Never open her screenshots, clipboard, browser storage or the `data/` folder, and never add a real case, name or email to a test.
- Do not raise the score by changing `score.mjs`, by making the weeks easier, or by copying names from `procedures.json` into `case-names.ts`. If the scoring is wrong, say so and show the old and the new score.
- A suggestion stays a suggestion: nothing fills in a cut-off or unclear case name without her picking it.
- Always say that the score is for made-up screenshots read by the browser reader. The Mac's own reader and her real Epic list are not part of it; only she can try those.
- Merging and updating her Mac need her yes.
