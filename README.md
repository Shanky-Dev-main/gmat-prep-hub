# GMAT Prep Hub

Personal GMAT Focus practice app built for **Sankalp** (first profile). Friends can be added later; each person gets their own profile, plan and data.

## What it does
- **Practice in a test-style interface** laid out like the official practice screens: title bar with bookmark and "N of M", a Questions list, notes pad, calculator (Data Insights), timer, Confidence Rating (Low / Medium / High), Pause, Next, then Question Review & Edit with 3 edits.
- **Question bank** in Supabase, tagged by section, type, sub-topic and a score band (for example "645-675 level"). Every answer is solved twice before it goes in. It grows in batches written by Claude.
- **Bank size**: 400 original questions (Quant 110, Verbal 145, Data Insights 145), with difficulty calibrated against the Official Guide's easy/medium/hard splits. Answer letters are balanced, and wrong choices are written so the correct one isn't simply the longest.
- **Sets**: 10 shared timed sets use 200 questions: Quant, Verbal and Data Insights Sectionals 1–3 (21 / 23 / 20 questions, 45 minutes each) and a Quant Sprint (8 hard questions). The other 200 are left for the custom set builder (section, types, difficulty, sub-topic, questions from the bank and/or your own).
- **No repeats**: a question (or a passage or data set) that an account has already seen in any test never appears in a new set for that account.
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
js/exam.js       section runner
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
