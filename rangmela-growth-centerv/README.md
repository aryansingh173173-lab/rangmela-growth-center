# Rangmela Growth Center: RISA Labs Growth APM Assignment

**Author:** Rahul Ranwa · **Challenge:** A, Attendee Growth · **Fest:** Rangmela ’27, Kolkata, Fri–Sun 26–28 March 2027

- **Live app:** https://rangmela-growth-center.vercel.app (no login; each browser gets its own sandbox)
- **Part 1 deck:** `Rangmela27_Strategy_Rahul_Ranwa_v6.pdf` (3 slides, submitted separately)
- **Status:** working prototype, not production software (see §14).

---

## 1. Problem, target and city

**Problem.** Grow verified attendance for a 3-day college fest with the same ₹3L marketing budget that produced 2,050 verified attendees at CampusFest 2025 (RISA Labs dataset).

**Target.**
- **Commit:** 3,000 verified attendees, +46% on 2025.
- **Base model:** 3,152 attendees.
- **Stretch:** 4,119 attendees, capped by beds on the busiest night.
- **Downside:** 2,133 attendees, if sponsors fail and conversion rates are weaker.

**Why Kolkata.** It is the rail and air hub for eastern India. There are 6,150 colleges in West Bengal and the five neighbouring states (AISHE 2022-23, W). The 12 City Tour cities (Patna, Ranchi, Bhubaneswar and others) are an overnight train away. The Good Friday weekend gives a 3-day window between mid-February and mid-April exams.

**Strategy, ranked:**
1. Past-visitor win-back with friend codes.
2. GSec college contingents.
3. Campus ambassadors.
4. Rangmela City Tour.
5. Sponsor-funded creator reels.

We keep the five cheapest 2025 channels. Paid social is cut to ₹30k of retargeting. Creators are no longer paid in cash: sponsors fund the reels.

## 2. Two environments, never mixed

| | CampusFest 2025 history | Rangmela ’27 command center |
|---|---|---|
| Data | The original RISA Labs Attendee Dataset (read-only, `data/seed.json`, deduplicated by stable ID). Raw file: `data/source/Attendee_Dataset_RISA_2025.xlsx` | The strategy model (`engine.js` → `RG.plan`) plus **SIMULATED** operations from 1 Nov to 14 Dec 2026, labelled on every screen |
| Writes | None. The Supabase mirror tables are read-only for the public key | Per-visitor sandbox workspace (Supabase `workspaces` table, with a browser fallback). **Reset demo** restores it |
| Tabs | Overview · Diagnose · Campaigns · Data & verification | Command center · Campaigns · Scenario simulator · Tasks · Plan & assumptions |

The environment switch is in the header. The Copilot is told which environment and date are on screen, and each answer says which one it used.

## 3. Historical dataset: processing rules

Every number is computed by `RG.hist.compute(D, asOf)` in `engine.js`. The dashboard, the Copilot tools and the tests all call this same function. No metric is hard-coded in the UI.

| Rule | Implementation |
|---|---|
| Snapshot | End of the selected day in Asia/Kolkata (`T = asOf 23:59:59.999+05:30`). Every timestamp after T is ignored, so later outcomes never leak into earlier snapshots |
| Identity | `person_id`, never names (names repeat) |
| Import copies | Repeated `activity_id`, `history_id` and `event_id` rows are counted once. Source rows removed: Daily Marketing 2, Registration History 4, Check-ins 20 |
| External only | `person_type = external`. The 40 internal, 10 staff and 10 test identities are excluded |
| Status | Latest eligible status version per `registration_id` as of T (ties broken by `history_id`), so cancelled-then-reconfirmed resolves to confirmed |
| Verified attendee | Distinct external person with ≥1 check-in where `result = admitted` AND `verification = verified`. Repeat admissions and both days count once. Denied and pending check-ins don't count |
| Walk-ins | Verified attendees with no campaign on any check-in are counted and reported as **unattributed** (125) |
| Spend | Σ `marketing_spend_inr` = posted debits − credits on the posting date. The source already excludes drafts. There are 4 vendor-credit rows (₹6,500) |
| Targets | The latest target row with `effective_at ≤ T`: ₹2.4L and 1,800 attendees before 15 Mar, ₹3L and 2,200 from 15 Mar |
| Anonymous counts | Impressions, clicks, sessions and summed reach are shown for direction only, never as people |
| Attribution | Campaign recorded on the check-in (source relationship). Registration-campaign attribution is computed too and agrees in this dataset. Neither proves causal lift |

### Verification report (benchmarks computed by the engine, executed in `tests/run.mjs`)

| As of | Identified | Registered people | Confirmed | Verified attendees | Net spend | Result |
|---|---:|---:|---:|---:|---:|---|
| 14 Mar 2025 | 2,329 | 1,506 | 1,255 | 0 | ₹1,89,575 | PASS |
| 15 Mar 2025 | 2,393 | 1,562 | 1,279 | 0 | ₹1,89,575 | PASS |
| 11 Apr 2025 | 3,500 | 2,800 | 2,500 | 0 | ₹2,76,500 | PASS |
| 12 Apr 2025 | 3,580 | 2,800 | 2,500 | 1,430 | ₹2,76,500 | PASS |
| 20 Apr 2025 | 3,625 | 2,800 | 2,500 | 2,050 | ₹2,74,000 | PASS |

Final-day checks, all PASS:
- **Attendance:** 1,925 confirmed registrants attended. Confirmed show-up is 77.0% (1,925 ÷ 2,500). 125 attendees are unattributed.
- **Cost:** ₹133.66 per verified attendee overall (₹2,74,000 ÷ 2,050) and ₹142.34 per attributed attendee (÷ 1,925).
- **Goal:** 2,200 attendees, so achievement is 93.18%.
- **Campaign table:** matches exactly.

  | Campaign | Spend | Attendees |
  |---|---:|---:|
  | Campus Ambassadors | ₹42,000 | 390 |
  | Paid Social | ₹93,000 | 340 |
  | Creator Partners | ₹59,000 | 175 |
  | College Partnerships | ₹31,000 | 385 |
  | Student Referrals | ₹19,000 | 275 |
  | Organic Search | ₹14,000 | 195 |
  | Community Groups | ₹16,000 | 165 |

**Why final spend (₹2,74,000) is lower than on 11 April (₹2,76,500):** ₹2,500 of vendor credits were posted after 11 April. Credits are netted on their posting date.

**Conversion-rate definitions used in the deck:**
- **Registered → attended** = attendees ÷ unique registered people of that campaign. College Partnerships: 385 ÷ 450 = 85.6% ("86%"). Paid Social: 340 ÷ 680 = 50%.
- **Confirmed → attended** = attendees ÷ confirmed registrations. College Partnerships: 91.7%. Paid Social: 58.6%.

The app shows both.

## 4. The 2027 model, step by step (`RG.plan.model`)

(D) = 2025 dataset, (W) = web source, (A) = assumption. Every assumption can be edited in the Scenario simulator.

**Core (Kolkata, kept 2025 channels).** 2025 kept-channel attendees 1,410 + 125 walk-ins + 20% of the 515 paid/creator attendees kept through retargeting (103) = 1,638. Keep 85% for a new city and year (A): **1,392 attendees**.
- Kept channels: 1,198 attendees ÷ 77.9% (D: 1,410 ÷ 1,810) = **1,538 registrations**.
- Retargeting: 88 attendees ÷ 50% (paid social show-up, D) = **176 registrations**.
- Walk-ins: 106 attendees, with no registration.

**Five initiatives (base):**

| Initiative | Reach (A) | Registrations | Show-up (registered → attended) | Attendees |
|---|---|---:|---|---:|
| 1 Past-visitor win-back | 7,000 past visitors × 9% | 630 | 76% (D, referral proxy) | 479 |
| 2 GSec contingents | 400 colleges × 25% send a group × 8 | 800 | 86% (D, college partners) | 688 |
| 3 Campus ambassadors | 42 × 12 each | 504 | 75% (D) | 378 |
| 4 City Tour | 12 cities × 200 entries × 25% | 600 | 80% (A) | 480 |
| 5 Creator reels | 15 reels × 23.3 (D: 350 ÷ 15) | 350 | 50% (D) | 175 |

**Gross to net:**

| Step | Base | Stretch |
|---|---:|---:|
| Gross registrations (core 1,714 + initiatives 2,884) | 4,598 | 6,785 |
| − duplicate registrations (20% of new-initiative registrations, A) | −577 | −1,014 |
| **Unique registrations** | **4,021** | 5,771 |
| Confirmed (2025 rate 89.3%, D) | 3,590 | 5,153 |
| Attendees before overlap | 3,592 | 5,342 |
| − overlap (same 20%) | −440 | −790 |
| Unconstrained demand | 3,152 | 4,552 |
| − busiest-night bed cap | 0 | −433 |
| **Projected verified attendees** | **3,152** | **4,119** |
| Commitment (5% buffer, nearest 100) | **3,000** | |

**Show-up, by denominator:**
- Registered → attended *excluding* walk-ins: 3,046 ÷ 4,021 = **75.8%**.
- *Including* walk-ins: 3,152 ÷ 4,021 = 78.4%.
- 2025 portfolio: 68.75% (1,925 ÷ 2,800). The difference comes from the channel mix: paid and creators (50%) are cut, and GSec and college groups (86%) are added.

**Correction to v5 of the deck.**
- **4,094 → 4,021.** v5 showed 4,094 registrations because it converted the 125 walk-ins into registrations (core 1,787) and applied the kept-channel rate to retargeting. With walk-ins removed and retargeting at 50%, core is 1,714.
- **Explaining the difference.** The figure for the user's question "1,787 + 630 + 800 + 504 + 600 + 350 = 4,671 vs 4,094" is the 577 duplicate registrations in the table above.

**Leads and pace.**
- 2025: 77.3% of identified leads registered (D), so we need 5,202 identified leads.
- Pace gate on 26 Feb: 54% of registrations in (D: 46% of 2025 registrations arrived in the last 4 weeks), so **≥ 2,171** unique registrations.

### Capacity, night by night

Outstation guests = (GSec + Tour + Ambassador attendees) × (1 − overlap) × 80%. That is **989 (base)** and **1,933 (stretch)**.

The stay mix (A) is:
- 50% stay Fri + Sat nights.
- 20% stay Fri night only.
- 30% stay Sat night only.

So Saturday holds 80% of guests. With **1,200 beds** that night, at most **1,500 guests** can come. Base needs 791 beds on Saturday. Stretch would need 1,546, so stretch is capped by 433 guests.

The v5 figure "1,200 × 3 nights ÷ 2 = 1,800 guests" was wrong: every 2-night stay occupies the busiest night. Venue: the busiest day is 60% of attendees: 1,891 (base) and 2,471 (stretch), against a 4,000 capacity (A, to be confirmed with campus estates).

### Budget reconciliation (festival cash only counts against ₹3,00,000)

| Line | ₹ |
|---|---:|
| Kept 2025 channels (referrals 19k, college 31k, organic 14k, community 16k, ambassadors 42k) | 1,22,000 |
| Paid social, retargeting only | 30,000 |
| Past-visitor win-back | 25,000 |
| GSec contingents | 40,000 |
| Campus ambassadors (tour cities) | 21,000 |
| City Tour, festival cash | 60,000 |
| Creator reels | 0 |
| **Festival cash** | **2,98,000** |
| Contingency to limit | 2,000 |

The remaining ₹1.52L beyond the five initiatives (₹1.46L) is the kept channels (₹1.22L) plus retargeting (₹30k).

**Outside the ₹3L, and not counted as secured until signed:**
- City Tour gross cost ₹4.8L = ₹60k festival cash + ₹2.4L city-sponsor cash + ₹1.8L mall barter.
- Reel sponsors: ~₹10k per reel, ₹1.5L in total.
- Free passes (in kind): 42 ambassadors + 15 creators + 36 tour winners.

**City Tour fallback.** If no sponsor signs, all 12 cities run campus rounds on the same ₹60k with 80 entries each. City Tour attendees fall from 480 to 192, and the total from 3,152 to 2,922. The plan keeps the 3,000 commitment only if at least 5 city sponsors sign (5 sponsored cities → 3,018), so the 14 Dec pilot gate also checks sponsor status.

### Prioritisation (reproducible)

`score = base attendees × confidence ÷ effort`
- **Confidence:** how much of the estimate is backed by 2025 data with the same mechanic. 0.8 = proven channel, 0.25 = new and sponsor-dependent.
- **Effort:** 1 = days of one owner's time, 5 = a 12-city tour.

| Initiative | Attendees | Confidence | Effort | Score | Cash per attendee |
|---|---:|---:|---:|---:|---:|
| Win-back | 479 | 0.8 | 1 | **383** | ₹52 |
| GSec | 688 | 0.8 | 2 | **275** | ₹58 |
| Ambassadors | 378 | 0.6 | 2 | **113** | ₹56 |
| City Tour | 480 | 0.5 | 5 | **48** | ₹125 |
| Creator reels | 175 | 0.25 | 1 | **44** | ₹0 (sponsor) |

2025 attribution is a recorded source, not a controlled test, so these are ranked bets rather than proven increments. The experiments below exist to measure the increment.

## 5. Experiments and decision states (`RG.ops.compute`, `THRESHOLDS`)

The thresholds come from slide 3. The ranges don't overlap, and a minimum sample comes first. Below the minimum sample the state is **INSUFFICIENT DATA**, never STOP. **MONITOR** means there is enough data but no rule fired, or the campaign is paused.

| Measure | SCALE | CHANGE | STOP | Minimum sample |
|---|---|---|---|---|
| Win-back registration rate (14-day window) | ≥ 10% | 5% to < 10% | < 5% | ≥ 500 contacts with a closed window |
| GSec | reply ≥ 30% AND group ≥ 8 | reply 15% to < 30%, or group < 8 | reply < 15% at week 4+ | ≥ 50 colleges, ≥ 3 weeks |
| Ambassadors (per active ambassador per week) | ≥ 3 | 1 to < 3 | < 1 in each of the last 3 weeks | ≥ 2 weeks live |
| City Tour city | entries ≥ 200 AND ≥ 25% register in 7 days | entries 100 to < 200, or registration < 25% | entries < 100 → cancel region | round held + 7 days |
| Creator reels | ≥ 25 per reel | 10 to < 25 | < 10 | ≥ 2 reels live 7 days |
| Core channels | cost/registration ≤ 0.8× plan AND pace ≥ 100% | pace < 80% | cost/registration ≥ 1.8× plan | ≥ 30 registrations, ≥ 4 weeks |

**Forecast per campaign** = plan registrations × (1 + (performance index − 1) × signal weight) × show-up.
- **Signal weight** = share of the campaign already run ÷ 30%, clamped to 0.25–1. This shrinks early noise toward the plan.
- **The 9 later City Tour cities** inherit the average pilot index.

The total forecast follows the same overlap and bed-cap steps as the plan.

**The ambassador plan sits in the CHANGE band.** The plan assumes about 1 registration per ambassador per week (12 per season). The slide-3 scale line (3 a week) is deliberately three times the plan, because adding ambassadors only pays off at that rate.

## 6. The application

**Command center** answers seven questions:
1. Are we on track for 3,000?
2. What is the projected attendance (forecast, plan base, stretch and downside, and "no actuals yet")?
3. How far is the stretch target?
4. Which campaigns drive growth?
5. Where are the bottlenecks (decision alerts)?
6. What should we do next?
7. Are we inside budget and bed capacity?

It also shows overdue and high-priority tasks, registration pace vs plan, the 2025 benchmark and the data freshness. The (i) buttons open the formula, source, date range and assumptions behind each metric.

**Campaigns.** Clicking a campaign opens its detail:
- owner, objective, audience, budget and timeline;
- registrations, confirmed and duplicates;
- conversion rate and cost per registration;
- plan, forecast and actual attendance (actual is n/a before the fest);
- the decision, its reasons and the thresholds;
- risks, dependencies, the experiment and sponsor status;
- an **editable weekly table**, related tasks and campaign edits.

Every save recomputes the decisions, forecast, rankings and the Copilot's data.

**Scenario simulator.** Every assumption in §4 is editable, with presets for downside, base and stretch. It shows before → after, which assumption drove each change, and the three scenarios side by side.
- **Reallocation:** you can evaluate moving budget between campaigns before applying it. Gains are estimated at 70% of the target campaign's efficiency (diminishing returns), and applying it needs confirmation.
- **Saving:** "Save as plan" also needs confirmation.

**Tasks.**
- **Statuses:** To do, In progress, Blocked, Completed.
- **Actions:** create, edit, assign, filter (owner, campaign, overdue), complete, reopen and delete.
- **Overdue and campaign links:** overdue tasks are flagged, and each task links to its campaign and that campaign's decision state.
- **Fields:** description, expected impact, supporting metric and completion criteria.

**Data & verification (2025).** The live benchmark table (MATCH or DIFF), deduplication counts, the data dictionary, and downloads of the original .xlsx and the deduplicated records.

**Start review.** A guided demo:
1. Historical data.
2. Growth dashboard.
3. Campaign diagnosis: opens the campaign currently at STOP, found dynamically, so not hard-coded to Ranchi.
4. Copilot.
5. Task creation.
6. Updated analytics.

**Reset demo workspace** (Tasks tab) restores the simulated 2027 scenario. It never touches 2025 data.

## 7. AI Growth Copilot

**Architecture.**
- Gemini is called from a Vercel function (`api/chat.js`) using **function calling**. The key stays on the server.
- **Model chain:** 2.5 Flash, then 2.5 Flash-Lite, then flash-lite-latest, then 3.8 Flash, then flash-latest. Each model has its own free quota.
- **Several keys:** `GEMINI_API_KEY` can list several comma-separated keys from different Google projects to multiply the free quota.
- **Headline pack:** a small summary (about 2 KB) is sent with the first request of each question, so simple questions need one call.
- The browser runs the requested tools on the shared engine (`TOOLS` in `app.js`) and returns compact results. There are up to 7 tool rounds per question.
- The full dataset is never sent; the model sees only tool outputs. All arithmetic comes from the engine or the `calculate` tool, a strict expression parser.

**Tools:**

| Area | Tools |
|---|---|
| View | `get_current_view` |
| 2025 history | `hist_snapshot`, `hist_campaigns`, `hist_compare_dates`, `hist_daily_attendance` |
| 2027 operations | `ops_overview`, `ops_campaigns` (decisions, thresholds, last week vs previous), `ops_reallocation` |
| 2027 model | `plan_scenarios` (any assumption override; downside, base and stretch), `budget_breakdown`, `capacity` |
| Tasks and maths | `list_tasks`, `calculate` |
| Proposals | `propose_task`, `propose_campaign_update` |

**Rules given to the model:**
- Direct answer, then numbers with the working, source and as-of date, evidence vs assumption, recommended action and the rule behind it, and missing information.
- Say "the data can't answer that" for things like why a person did not attend.
- Never invent records, sponsors or attendance.
- Always label 2027 results as simulated.
- Re-fetch numbers on follow-ups. Each tool result carries a `data_version`, so values never go stale after edits.

**Insight → action.**
- Proposals appear as cards with title, campaign, owner, due date, priority, description, expected impact, supporting metric and completion criteria.
- Nothing is written until **Confirm** is pressed.
- A repeated confirm is ignored (`proposal_id` guard).
- Confirmed tasks appear in Tasks and persist after refresh.

## 8. Architecture and setup

- **Front end:** static `index.html` with `styles.css`, `engine.js` (the deterministic engine) and `app.js` (UI and Copilot tools). Libraries: Chart.js 4 and supabase-js 2 (vendored).
- **Back end:** Vercel serverless `api/chat.js` (Gemini) and `api/config.js` (public Supabase URL and anon key, plus whether the AI key exists).
- **Database:** Supabase. The `workspaces` table holds one JSON document per visitor sandbox, with row-level security. The 2025 mirror tables are select-only (`schema.sql`).
- **Run locally:** `GEMINI_API_KEY=… SUPABASE_URL=… SUPABASE_ANON_KEY=… node server.js` → http://localhost:3000. Without the Supabase variables it saves in the browser.
- **Tests:** `node tests/run.mjs` (49 engine checks).
- **Deploy:** import the repo to Vercel with the root set to this folder, add the three environment variables, then run `schema.sql` in the Supabase SQL editor.

## 9. Test results (executed; nothing below is claimed without running it)

**Engine (`node tests/run.mjs`): 49 passed, 0 failed.**
- Five benchmark dates, final-day metrics and the 7-campaign table.
- Target versions.
- Credit netting.
- Edge cases:
  - Future leakage: 0 attendees on 11 Apr, although check-ins exist later.
  - Repeated import rows: injected duplicates don't change any total.
  - Repeat admissions count once.
  - Cancelled-then-reconfirmed registrations resolve to the latest status.
  - Excluded identity types.
  - A zero denominator returns null.
  - The calculator rejects code and catches division by zero.
- Plan reproduction: 4,598, 577, 4,021, 3,152, 3,000 and 4,119, the downside 2,133, the budget and the scores 383 / 275 / 113 / 48 / 44.
- Ops decisions:
  - Ranchi is STOP; not-started campaigns are INSUFFICIENT DATA, never STOP.
  - Editing performance flips decisions and moves the forecast.
  - Actual attendance is null before the fest.

**Browser (headless Chrome against `server.js`, Gemini mocked to exercise the tool loop): 16 passed, 0 failed.**
- **Dashboard:** answers the on-track question; the 2025 overview shows 2,050; Data tab shows 5 × MATCH; 14 Mar shows the ₹2.4L version and 0 attendees.
- **Campaign edit:** Ranchi STOP → after editing to 240 entries and 70 registrations → SCALE in the detail and the table.
- **Copilot:** the tool loop reads live data; the task card shows every field; Confirm creates exactly one task; a repeat confirm creates no duplicate; the task persists after reload.
- **Other screens:** the simulator recalculates (beds 700 → bed cap); reallocation is evaluated; the guided review opens; there are no console errors besides blocked web fonts in the sandbox.

**Live deployment tests with real Gemini:** see §10.

## 10. Live stress tests (real Gemini, deployed site)

Run on the deployed site with the real Gemini API, 27–28 Nov 2026. "Pass" means the answer was correct and grounded in tool data.

| # | Question / action | Observed | Result |
|---|---|---|---|
| 1 | Unique verified external attendees, 2025 | 2,050 (hist_snapshot, as of 20 Apr) | PASS |
| 2 | Spend as of 11 April | ₹2,76,500 | PASS |
| 3 | Why final spend is lower | Credits rose from ₹4,000 to ₹6,500 after 11 Apr, so the net fell by ₹2,500 | PASS |
| 4 | Budget and target before and after 15 Mar | Budget ₹2.4L → ₹3L correct. A fallback model first called the registration goal the "attendance target"; the tool fields were renamed and it was fixed | PASS after fix |
| 5 | Lowest-cost 2025 channel | Student Referrals, ₹69 per attendee | PASS |
| 6–7 | Unattributed attendees and confirmed show-up | 125; 77% (1,925 ÷ 2,500) | PASS |
| 8 | Cumulative attendees by 12 Apr | 1,430 | PASS |
| 9 | Why an individual did not attend | "The data can't answer that"; names the survey data needed | PASS |
| 10 | Which 2027 campaign gets more budget | Patna and Bhubaneswar (SCALE) and core channels, with thresholds | PASS (simulated) |
| 11 | Beds reduced to 900 | Base is not binding (3,152), with reasoning. The capacity tool now also returns busiest-night beds and the stretch effect | PASS |
| 12 | City Tour sponsors fail | 3,152 → 2,922 (−230); registrations 4,021 → 3,733 | PASS |
| 13 | Campaign below its stop line | Ranchi: 84 entries < 100; 17.9% registered | PASS |
| 14 | Create a task for the owner | Card for Kabir Sen with all 9 fields. Confirm creates 1 task; a repeat confirm says "Already created" | PASS. The due date used the real calendar, so it was fixed to use the simulated date |
| 15 | Edit Ranchi to 240 entries and 70 registrations, then ask again | STOP → SCALE, forecast 3,155 → 3,295. The Copilot re-fetched and flagged its earlier answer as outdated | PASS |
| 16 | Unrelated (Kolkata weather) | "The data can't answer that" | PASS |
| 17 | Multi-step across both datasets | First try: a fallback model used registrations to date and recomputed show-up as 82%. Fixed with exact rates and a base vs to-date rule. Retest: 4,021 × 0.893 × 0.77 = 2,765, 235 short of 3,000 | PASS after fix |
| 18 | Refresh persistence | The confirmed task reloads from the Supabase workspace | PASS |

**API failure handling (also tested live):**
- On a rate limit (429) the server tries the next model or key, and the browser retries once after 15 s.
- When every model is exhausted, the user sees a clear message and the dashboard keeps working.
- Google's per-model errors are returned in `detail`, so the cause is visible.

## 11. Assumptions and sources

- **(W)** AISHE 2022-23: 6,150 colleges in West Bengal plus Bihar, Jharkhand, Odisha, Assam and Chhattisgarh. Spring Fest IIT Kharagpur accommodation at ₹2,240, used only as a pricing reference.
- **(D)** Every 2025 rate comes from the RISA Labs dataset through `engine.js`.
- **(A)** Every other input is listed with its reason in the simulator (`ASSUMPTION_META` in `engine.js`). The main ones:
  - 7,000 past visitors: about 1,400 a year × 5 years, with 2025 at 2,050.
  - 400 colleges: hostel colleges filtered from the 6,150.
  - 42 ambassadors: 3–4 per target college across 12 cities.
  - 12 cities and 15 creators: organiser decisions.
  - The 20% overlap, the 85% core carry-over, the stay mix and 1,200 beds per night.

**Audience levels.**
- **Addressable:** students of those 6,150 colleges plus Kolkata.
- **Reachable:** the planned contacts (7,000 past visitors, 400 colleges, 42 ambassadors, 2,400 tour entries, 15 reels).
- **Identified leads:** 5,202.
- **Unique registrations:** 4,021.

## 12. AI use and verification

- **Built with Claude (Anthropic)** as a coding and analysis assistant:
  - the engine, UI, tests, deck build script and this README were drafted with it;
  - the strategy choices, fest details, City Tour, pricing and sponsor-funded reels came from me (Rahul Ranwa).
- **Runtime AI:** Google Gemini 2.5 Flash via AI Studio.
- **Reused:** Chart.js, supabase-js, OpenMoji icons (CC BY-SA, in the deck).
- **Independently verified:** all 2025 numbers against the independently calculated benchmark table (§3). Model arithmetic is checked by the test suite. The deck numbers are generated from the same engine.
- **Not verified:** every (A) assumption, and all 2027 simulated operations, which are illustrative by design.

## 13. Demo walkthrough (about 5 minutes)

1. Click **Start review**. Step 1 shows the 2025 Data tab: five benchmarks MATCH.
2. **Command center:** forecast vs 3,000, the stretch gap, decisions, next actions, budget and beds.
3. **Campaigns:** City Tour · Ranchi is **STOP** (84 entries < 100).
4. Click **Ask Copilot why**. It calls `ops_campaigns` and explains with the numbers.
5. Ask "Create a task for the owner". Review the card and press **Confirm**. The task appears in **Tasks**, and survives a refresh.
6. Open Ranchi again and change its entries to 240 and registrations to 70, then **Save**. The decision becomes SCALE and the forecast rises. Ask the Copilot again: it re-fetches and answers with the new numbers.
7. **Scenario simulator:** set sponsor funding to 0 or beds to 900 and watch the projection and its drivers.

## 14. Known limitations and future work

- **Data and access:**
  - The 2027 operations are simulated, and the weekly records are a hand-built, labelled scenario.
  - Sandboxes are isolated by a random browser ID, not by authentication.
- **Forecast:**
  - It is a transparent heuristic: a plan index with shrinkage. It is not a fitted statistical model, and it has no confidence intervals.
  - The diminishing-returns factor (0.7) in reallocation is an assumption.
- **Copilot:**
  - The model can still word things imperfectly, but its numbers come from tools.
  - **The Gemini free tier is the main risk.** On 28 Nov the daily quota for 2.5 Flash was used up by testing, so answers came from Flash-Lite, which words things slightly less precisely. Enabling billing on the AI Studio project, or adding keys from other projects, removes this.
  - When every model is exhausted the app shows a clear message.
- **Future work:**
  - Authentication and team workspaces.
  - Ingestion of real registration data.
  - Weekly snapshots, so "previous week" uses actual history.
  - Fitted pace curves and uplift tests (holdouts) for causal increments.
