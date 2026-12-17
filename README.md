# GMAT Prep Hub

Personal GMAT Focus practice app built for **Sankalp** (first profile). Friends can be added later; each person gets their own profile, plan and data.

## What it does
- **Practice in a test-style interface** laid out like the official practice screens: title bar with bookmark and "N of M", a Questions list, notes pad, calculator (Data Insights), timer, Confidence Rating (Low / Medium / High), Pause, Next, then Question Review & Edit with 3 edits.
- **Question bank** in Supabase, tagged by section, type, sub-topic and a score band (for example "645-675 level"). Every answer is solved twice before it goes in. It grows in batches written by Claude.
- **Bank size**: 1,560 questions in use (Quant 440, Verbal 704, Data Insights 416), all original. Answer letters are balanced, and wrong choices are written so the correct one isn't simply the longest.
- **GMAT Focus scope**: Quant is arithmetic and algebra only, Verbal is Critical Reasoning and Reading Comprehension only, and Data Sufficiency in Data Insights uses the same math. In December 2026, 33 geometry questions (shapes, areas, circles, triangle and circle coordinate work, polygons) were retired: `pool = 'retired'`, `active = false`, tagged `not-on-gmat-focus`. Simple slope and integer-point counting stay, since the Focus edition treats them as algebra. (Those sprints, sets 16 and 21, are now retired too.)
- **Ratings, version 2 (December 2026)**: the first ratings ran one to two bands too high (an Official Guide "hard" was treated as 675–755). Every question was re-rated on a stricter scale, and 141 new hard and very hard questions were added: batches b11–b16 (675–805) and b17, six Graphics questions and three Multi-Source sets at 645–755. Batch b19 (December 15) added 26 more for the thinnest areas: 10 Critical Reasoning (645–755), two Reading Comprehension passages with 4 questions each, two Table sets with 2 questions each and four Graphics questions (675–755). The old values are kept in `questions.level_band_v1` / `difficulty_v1`; `rating_version` marks questions, sets and attempts (1 = old, 2 = new).
  - 405–455: one arithmetic step, no trap. 455–505: one concept, one or two steps. 505–555: standard single concept, two or three steps. 555–605: textbook setup or one mild trap. 605–645: two concepts, or one real trap.
  - 645–675: three or four steps, abstraction, or a trap most people fall for. 675–705: two or three concepts plus a trap, no template. 705–755: also needs an insight or a non-obvious approach. 755–805: very rare and subtle.
  - Long but routine arithmetic (common in DI) doesn't by itself lift a question above 605–645. Reading Comprehension is rated with the passage's density in mind.
  - Version 2 is itself superseded by bank version 3 below. Attempts taken on version 1 or 2 now show the single "previous bank" note; the separate "old ratings" note, re-score and folded old-rating sprints were removed once all three sections reached v3.
- **Bank version 3 (December 2026, rolled out one section at a time)**: the bank is being rewritten to match official length and difficulty, measured against the official practice exams (nothing copied). Critical Reasoning stems run 68–150 words with choices of about 20 words. Reading Comprehension passages run 205–275 words (3 questions) or 315–405 words (4 questions). A hard question is harder because its reasoning is subtler, not because its text is longer. **Verbal is on v3** (504 questions): 280 topic CR and 80 topic RC (24 passages) for the 36 Verbal topic sprints, plus an adaptive pool of 80 CR (10 per band, 455–805) and 16 passages with 4 questions each. The old Verbal questions and the four Verbal level sprints are retired (`pool = 'retired'`, `sets.retired = true`). `BANK_VERSION` in js/app.js gives each section's current version. Attempts taken on an earlier bank stay viewable, marked "previous bank", and are left out of scores and analytics. A trigger copies the set's `rating_version` onto each new attempt. **Data Insights is on v3** (416 questions, December 17): 240 topic questions (batches `v3-dsnp-*`, `v3-dsalg-*`, `v3-tpa-*`, `v3-ta-*`, `v3-gi-*`, `v3-msr-*`, 10 per topic and level) for the 24 DI topic sprints, plus an adaptive pool of 56 DS (7 per band, 455–805), 24 each of Two-Part, Table and Graphics (3 per band) and 16 Multi-Source cases of 3 questions (2 per band). Adaptive and topic items were checked against each other for reused settings or data. The old DI questions and the four DI level sprints are retired. **Quant is on v3** (440 questions, December 17): 320 topic Problem Solving questions (batches `v3-np-*`, `v3-prf-*`, `v3-aer-*`, `v3-iav-*`, `v3-sf-*`, `v3-rw-*`, `v3-sos-*`, `v3-cp-*`, 10 per topic and level, 2 per answer letter) for the 32 Quant topic sprints, plus an adaptive pool of 120 PS (`v3-adaptive-ps`: 12 per band from 405–455 to 755–805, with 18 each at 455–505 and 505–555 so that a low ability still reads correctly on a third sectional). No geometry. New questions that repeated an old-bank question's numbers, or shared a template with another v3 question, were replaced. The old Quant questions and the four Quant level sprints (sets 16, 17, 31, 32) are retired. All three sections are now on v3. **Verbal RC expansion (December 17)**: 57 more topic passages (200 questions; batches `v3-rcC-*` for 3-question passages and `v3-rcD-*` for 4-question ones), so each level has 10 short and 10 long passages (Medium has one spare long passage, stimulus 482, not in any sprint). Answer letters in the 48 new Verbal sprints were evened out by swapping choice positions (`authoring.swap`, which also rewrites the explanation's letters) only on questions nobody had answered.
- **Pools** (`questions.pool`): `adaptive` (sectionals), `sprint` (the level sprints), `custom` (topic sprints, the set builder and each account's own questions) and `retired` (not used). A question belongs to one pool only, so sectionals and sprints never share questions.
- **Section pages**: Quant, Verbal and Data Insights each have their own page with parts: Sectional mocks, Sprints (shown only while a level sprint is active; all are retired now) and Topic sprints, shown under level tabs (Easy, Medium, Hard, 700+; the last choice is kept in localStorage, otherwise the level matching the latest sectional score). Today shows a 205–805 score scale split into those levels (adaptive total, target, last official mock), the three section scores, a Next up list (reviews due, then per section a sectional or the least-practised topic sprint at your level) and recent attempts.
- **Look (December 17 redesign)**: off-white page, white panels with 1px borders, one cobalt accent (#2e55e6), Geist font, no gradients. Motion is limited to the score marker on Today, level-tab switches and hovers, and is off under reduced motion. The sign-in page has a faint answer-sheet backdrop crossed by the 205–805 score scale. The test screen (css/exam.css) is unchanged. Local preview with fake data: tools/section-test.html (gitignored).
- **Topic sprints** (`sets.kind = 'topic'`, with `sets.topic` and `sets.level`; the same for every account): Quant and DI have one 10-question sprint per topic and level (sets 63–98 and 135–158); Verbal has several numbered sprints per level (sets 159–206), shown as numbered chips in the grid. All run at real pace (118 seconds a question). Levels follow the score bands: Easy 405–555, Medium 555–645, Hard 645–705, 700+ 705–805. Within a sprint, questions rise by band; within a band the order is shuffled so the answer letters show no pattern. RC and MSR keep each passage's or case's questions together.
  - Quant (8 topics): number properties; percents, ratios & fractions; algebra, exponents & roots; inequalities & absolute value; sequences & functions; rates, work & word problems; statistics & overlapping sets; counting & probability.
  - Verbal (2 topics, as on the real exam): **Critical Reasoning**, 7 mixed sprints per level (sets 159–186), each of 10 questions covering all seven CR types (the 280 topic CR questions, rotated so every sprint gets each type once or twice, 2 per answer letter); and **Reading Comprehension**, 5 sprints per level (sets 187–206), each with 2 short and 2 long passages (13–15 questions). Each question keeps its CR type or RC question type in `subtopic` for analytics. The nine older Verbal topic sprints per level (sets 99–134) are retired; their attempts stay viewable.
  - Data Insights (6 topics): DS number properties, DS algebra & word problems, Two-Part Analysis, Table Analysis, Graphics Interpretation (bar, line and scatter charts drawn as SVG) and Multi-Source Reasoning (3 cases of 3–4 questions, with tabs).
  - All topic-sprint questions are in the `custom` pool, now in the `v3-*` batches for every section (the old ts1–ts23 batches are retired), and were written for these sprints. None are taken from the adaptive or sprint pools.
- **Adaptive sectionals** (Quant, Verbal, Data Insights 1–3; `sets.kind = 'adaptive'`): 21 / 23 / 20 questions in 45 minutes, picked one at a time from the account's unseen adaptive pool, so two accounts get different questions. Verbal follows the real CR/RC order (4 passages of 4, 3, 3, 3); DI mixes DS ×7, TPA ×3, TA ×3, GI ×3 and two 2-question MSR sets.
- **Sprints** (fixed, the same questions for every account): Quant, Verbal and Data Insights, each in a Hard (675–805) and a Medium (555–645) version on the new ratings, 10 questions at real pace (sets 31–36). All twelve level sprints (sets 16–21 and 31–36) are now retired with their old questions; the topic sprints replace them. Past attempts on them stay viewable.
- **No repeats**: a question (or a passage or data set) that an account has already seen in any test never appears in a new set for that account.
- **Pause, save and resume** (December 18): Pause offers Resume, Save and exit, and End exam. Save and exit (or closing the tab) keeps the test in `attempt_drafts` (one row per account and set, private by row-level security): answers, bookmarks, confidence, notes, edits, position, time left and, for sectionals, the adaptive engine state, so it continues with the same picks. Progress saves after every answer, on pause, every 30 seconds and when the page is hidden. A paused test shows only Resume (Today, section pages, sprint chips), counts nowhere, and holds its questions back from other sets. It becomes an attempt only when ended or timed out; End exam scores it as it stands (unanswered = wrong and seen; in a sectional, questions not reached lower the score) and shows all solutions. The finished attempt replaces the draft.
- **My questions**: each account can add its own PS, DS, CR and RC questions (for example from books they own). They are private to that account (row-level security on `questions.owner` and `stimuli.owner`) and can be used in custom sets.
- **Results**: question-by-question time, accuracy, explanations, flag a question, add to error log.
- **Error log** with spaced review (1, 3, 7, 14, 30 days), for app questions and for outside ones (Official Guide, official mocks, GMAT Club links).
- **Analytics**: official mock history and sub-skill percentiles, accuracy and timing by section, type, sub-topic and difficulty, practice volume.

## Stack
Static site (no build step): plain HTML, CSS and ES modules, `@supabase/supabase-js` from esm.sh. Hosted on Vercel. Data and sign-in on Supabase (free tiers).

```
index.html
css/app.css      hub pages
css/exam.css     test-style screens
js/app.js        router and pages
js/exam.js       section runner (fixed or adaptive)
js/adaptive.js   adaptive question choice and scoring
js/calc.js       on-screen calculator
js/render.js     question types (PS, CR, RC, DS, MSR, TA, GI, TPA)
js/db.js, js/config.js
profiles/        per-user notes Claude uses to tailor sets
tools/serve.ps1  local static server for testing
```

## Question formats (`questions` table)
| qtype | `choices` | `answer` |
|---|---|---|
| PS, CR, RC | array of 5 HTML strings | `{"choice": i}` |
| DS | null (standard five shown) | `{"choice": i}` |
| MSR (multiple choice) | array of strings | `{"choice": i}` |
| MSR / TA (yes-no style) | `{"format":"yesno","labels":["Yes","No"],"statements":[...]}` | `{"rows":[...]}` |
| TPA | `{"columns":["A","B"],"options":[...]}` | `{"cols":[rowForA,rowForB]}` |
| GI | `{"blanks":[[opts],[opts]]}`, stem uses `[[0]]`, `[[1]]` | `{"blanks":[i,j]}` |

RC passages, MSR tabs and TA tables live in `stimuli` and are linked by `stimulus_id`. `owner` is null for the shared bank and set to the account's id for private questions. A unique index on (owner, stimulus, normalized stem) blocks duplicates.

## Adding a user
Sign-in is username + password. There is no public sign-up: the database refuses any account not created by the admin function.
1. Claude runs `select public.admin_create_user('Username', 'Display Name', 'password');` in Supabase SQL.
2. Claude fills in their `profiles` row (target, test date, focus), loads any official mock data, and adds a note in `profiles/`.
3. Sets with `for_user = null` (all sectionals and mocks so far) are shared by everyone; each person's attempts, stats and analysis are their own. Sets made for one person use `sets.for_user`.
4. They can change their password on the Profile page.

Row-level security keeps every user's attempts, responses, error log and mocks private to them.

## Adaptive scoring (`js/adaptive.js`)
GMAC does not publish its algorithm, so this follows the published facts and standard item response theory (3-parameter logistic model):
- Each question's difficulty comes from its level band: b = (band midpoint − 505) / 100. Guessing chance is 1/5 for five-choice questions, lower for TPA, TA and GI.
- Ability is estimated after every answer (EAP with a wide prior). The next question is one of the 4 most informative unseen ones, spread across sub-topics.
- The final score uses the final answers (after Review & Edit). Questions not reached count as wrong.
- Section score = 75 + 5 × ability, clamped to 60–90. Total = 205 + (Q + V + DI − 180) × 20/3, rounded to end in 5. This reproduces the published anchors: all sections 78 → 565 (median), all 85 → 705.
- Percentiles come from GMAC's 2026 concordance; the DI table is approximate.
- Checked by simulation on the real pools (re-run after re-rating v2): for section levels from 70 to 88, three sectionals in a row each score within about 1 point of the true level on average, ±1.5 points per test. At level 85, the last ten questions average about 680 level in Quant, 660 in Verbal and 650–670 in Data Insights (first two sectionals). By a third DI sectional, the hardest items start to run out. Verbal v3 (December 17, 20 runs per level, levels 505–765): every sectional averages within 1 point of the true level, ±1.1–1.9 points per test. Quant v3 (December 17, 40 runs per level, three sectionals in a row): for levels 70–88 every sectional averages within about 0.6 points of the true level, ±1.1–2.4 points per test; at level 88 the last ten questions average about the 735 level. Level 66 reads 1–5 points high on the second and third sectionals because the pool's easiest band is 405–455.
