# Rangmela Growth Center: RISA Labs Growth APM Assignment

**Author:** Rahul Ranwa · **Challenge:** A, Attendee Growth · **Fest:** Rangmela ’27, Kolkata, Fri–Sun 26–28 March 2027

- **Part 1:** 3-slide strategy deck (PDF, submitted separately)
- **Part 2:** this repository, a working growth command center: funnel dashboard, campaign and task manager, and an embedded Gemini "Growth Copilot"
- **Live link:** _added after deployment_

---

## 1. What the product does

| Brief requirement | Where it lives |
|---|---|
| **Measure:** full funnel, campaign KPIs, targets vs actuals, conversion rates, budget, projected outcome | **Overview** tab: 4 KPI tiles against the target version in force, a people funnel (identified → registered → confirmed → verified visitors), cumulative registrations vs goal, and a campaign table |
| **Diagnose:** winners, laggards, bottlenecks, what changed | **Diagnose** tab: stage-by-stage conversion vs the portfolio average (bottleneck = 15%+ below), weekly registrations by campaign, last-7 vs previous-7 days, engagement and opt-outs |
| **Support decisions:** prioritise, reallocate, scale / change / stop | Scale / change / stop call on every campaign with its reasons, plus a **Decisions to make** panel: budget reallocation with net-visitor impact, and top bottlenecks with one-click **Create task** |
| **Manage execution:** campaigns, tasks, owners, deadlines; edits update analytics | **Campaigns** tab (edit owner, status, budget and notes; add or delete campaigns; edit or add daily spend and traffic rows) and **Tasks** board (To do / In progress / Done, owner, due date, priority, campaign link, overdue flag). Every edit is saved and re-runs all analytics and the copilot context |
| **AI copilot** | **Ask the Copilot** drawer: answers from the live app data, shows its working, recommends with reasons, drafts a task or campaign change that is saved **only after you press Confirm**, handles follow-up questions, and says when the data can't answer |
| Time travel | The **Data as of** date re-computes everything as of the end of that day (IST), with no future leakage. Quick buttons: Launch, Targets revised, Fest eve, Final |

### Metric definitions (from the dataset's own guidance)

- Duplicate rows (same stable ID after an import retry) are removed before anything is counted.
- **Verified visitors** are distinct *external* people with an `admitted` **and** `verified` check-in on or before the as-of date. Walk-ins have no campaign.
- **Registrations** are distinct external people with a registration created by the as-of date.
- **Registration status** uses the latest status version per registration effective by the as-of date: confirmed, cancelled, waitlisted or interested.
- **Identified people** are external people whose `first_seen_at` is on or before the as-of date, attributed to their first campaign.
- **Targets** use the latest target version effective by the as-of date. The launch plan applies from 15 Jan; the revised plan from 15 Mar raised visitors from 1,800 to 2,200 and the budget from ₹2.4L to ₹3L.
- **Impressions, clicks, reach, sessions and form starts** are anonymous platform counts, not unique people. They are shown for direction only.

### Decision rules (used on screen and given to the copilot)

**After the fest**, the cost basis is ₹ per verified visitor against the blended rate (total spend ÷ campaign-traced visitors):
- **Scale:** ≤ 0.8× blended **and** at least 70% of registrants showed up.
- **Stop:** ≥ 1.8× blended **or** under 55% showed up.
- **Change:** everything else, fixing the bottleneck stage.

**Before the fest**, the same rules apply to ₹ per registration and the confirmed rate.

**Reallocation estimate:** move 50% of the "stop" campaigns' spend to the "scale" campaigns at their average cost per result. Treat this as an upper bound, because it assumes no diminishing returns.

**Projection before the fest:** registrations so far ÷ the share of final registrations that had usually arrived by this point on the 2025 curve, interpolated by day, then × 72% (2025 registration → visitor rate). Back-test on the 2025 data: on 15 Mar it projects 2,046 visitors against an actual 2,050. This is in-sample, so it flatters the method.

### Final 2025 numbers the app reproduces (checked against an independent pandas analysis)

- **Visitors:** 2,050 verified outside visitors against a 2,200 goal (93%). 1,925 are traced to campaigns and 125 are walk-ins.
- **Registrations:** 2,800 distinct people against a 3,200 goal. Current status: 2,500 confirmed, 183 cancelled, 88 waitlisted, 29 interested.
- **Identified:** 3,625 people against a 3,600 goal.
- **Spend:** ₹2,74,000 against a ₹3,00,000 budget, which is ₹142 per campaign-traced visitor.
- **Cost per visitor by campaign:**

  | Campaign | ₹ per visitor |
  |---|---|
  | Student Referrals | 69 |
  | Organic Search | 72 |
  | College Partnerships | 81 |
  | Community Groups | 97 |
  | Campus Ambassadors | 108 |
  | Paid Social | 274 |
  | Creator Partners | 337 |

---

## 2. Growth Copilot (Gemini)

- **Grounding:** every question sends a fresh JSON snapshot of the *current* app state at the selected date. That covers totals, targets, the projection, per-campaign metrics, rates, bottlenecks, recommendations, weekly series, the reallocation estimate, open tasks, recent edits, and an explicit `not_in_data` list. Change a number in the app and the next answer uses it.
- **Rules (server-side system prompt in `api/chat.js`):** answer only from the data, and quote numbers with their source. Show the working, with every division and multiplication double-checked before answering. Label assumptions. Say "the data can't answer that", with what would be needed, when it can't. Recommend scale / change / stop with trade-offs.
- **Insight → action:** the model may append an `action` block, either `create_task` or `update_campaign`. The app shows it as a card, and nothing is written until the user presses **Confirm**. The confirmation is fed back into the conversation so follow-ups know it happened.
- **Safety:** the Gemini key lives only in the Vercel environment and is never sent to the browser.
- **Model and speed:** `GEMINI_MODEL` if set, otherwise `gemini-2.5-flash` → `gemini-flash-latest` → `gemini-2.5-flash-lite`. It uses a small reasoning budget (1,536 tokens) so the maths is right while answers still come back in about 2–8 seconds. A 50-second time budget means the function always returns a clear message rather than timing out.

**Suggested test questions:**
- "Which campaigns should we scale, change or stop?"
- "Why did we miss the visitor goal?"
- "If we move half of Creator Partners' spend to Student Referrals, what happens?"
- "Create a task for the weakest campaign"
- Then change Paid Social's spend in **Campaigns → Daily data** and ask again.
- "How many visitors came from Kolkata colleges?" It should say the data can't answer this, because there is no college or city field.

---

## 3. Part 1 model: research, assumptions and calculations

Tags: **(D)** CampusFest 2025 dataset · **(W)** public web source · **(A)** my assumption, each with a stop line on slide 3.

### Context

- **Host city:** Kolkata, the only Tier 1 metro in eastern India.
- **Colleges nearby:** 6,150 across West Bengal (1,561), Bihar (1,175), Odisha (1,370), Chhattisgarh (965), Assam (655) and Jharkhand (425) (W: AISHE 2022-23 provisional, Ministry of Education).
- **Dates:** Good Friday falls on 26 Mar 2027, giving a Fri–Sun long weekend (W). That sits between the mid-Feb and mid-Apr university exams.
- **Benchmarks:** Spring Fest (IIT Kharagpur) runs city qualifier rounds in eastern cities such as Kolkata, Bhubaneswar, Patna, Ranchi, Guwahati and Raipur, and charged ₹2,240 for a 4-day stay package in 2024 (W, press releases and event listings).

### Base model: 3,152 → committed 3,000 (+46% on 2025)

| Piece | Calculation | Base | Stretch |
|---|---|---|---|
| Kolkata core | 5 kept 2025 channels (1,410 visitors) + 125 walk-ins + 20% of paid social/creator visitors kept via ₹30k retargeting (103) = 1,638 × 0.85 for a paid ₹799 pass (A) | 1,392 | 1,392 |
| 1 Past-visitor win-back | 7,000 reachable past visitors (A) × 9% register (12% stretch) × 76% show-up (D) | 479 | 638 |
| 2 GSec college groups | 400 colleges (600) × 25% send a group (30%) × 8 students (10) × 86% show-up (D, college partners) | 688 | 1,548 |
| 3 Campus ambassadors | 42 ambassadors (48) × 12 registrations (16) × 75% (D, ambassadors) | 378 | 576 |
| 4 Rangmela City Tour | 12 cities × 200 entries (300) × 25% register (30%) × 80% (83%) show-up (A) | 480 | 896 |
| 5 Sponsor-funded creator reels | 15 creators (25) × 23.3 registrations each (D: 350 creator-channel registrations in 2025) × 50% (D) | 175 | 292 |
| Overlap | −20% of ideas 1–5 (A) | −440 | −790 |
| Free-stay cap | 1,200 beds × 3 nights ÷ 2 nights each = 1,800 outstation guests (A). Outstation = 80% of ideas 2+3+4 | 0 | −616 |
| **Total** | | **3,152** | **3,936** |

### Supporting numbers

- **Registrations behind the base:** 4,094, at a 78% blended show-up.
- **Pace check:** 54% of registrations must be in by 26 Feb, because 46% of 2025 registrations came in the last 4 weeks (D).
- **Marketing budget:** ₹2.98L in total.

  | Item | Amount |
  |---|---|
  | Core channels at 2025 spend | ₹1.22L |
  | Retargeting | ₹30k |
  | Win-back | ₹25k |
  | GSec | ₹40k |
  | Ambassadors | ₹21k |
  | City Tour, net | ₹60k |
  | Creator reels | ₹0 cash |

  The City Tour's gross ₹4.8L is paid by city sponsors and mall barter (A).
- **Ticket revenue (A):** about ₹35L. That is 1,724 day passes (1,000 early-bird at ₹699, the rest at ₹799) plus 1,113 stay bundles at ₹1,999, with 90% of visitors paying. The early-bird gives up about ₹1.0L in discounts and the extra visitors earn back about ₹0.8L.
- **Prioritisation score:** base visitors × confidence ÷ effort (1–5). Win-back 383, GSec 275, ambassadors 113, City Tour 48, creator reels 44.
  - Confidence is 0.8 when the rate comes from 2025 data and 0.25–0.6 when it is new.
- **Deprioritised:**
  - Boosted paid social (₹274 per visitor, 50% show-up; D).
  - Paying creators in cash (₹337 per visitor; D).
  - Online city rounds.
  - Booking a big-name artist to pull crowds, because one headline act costs more than the whole ₹3L budget. Artists are the sponsorship team's call.

---

## 4. Setup (all free tiers)

1. **Supabase:** create a project, open **SQL Editor**, paste `schema.sql` and run it. Copy the Project URL and the anon key from **Project Settings → API**.
2. **Gemini:** create an API key at aistudio.google.com/apikey.
3. **Vercel:** import this GitHub repo (Framework preset: *Other*, no build step) and add these environment variables, then deploy:
   - `SUPABASE_URL`
   - `SUPABASE_ANON_KEY`
   - `GEMINI_API_KEY`
   - optionally `GEMINI_MODEL`
4. **First run:** open the site. Because the database is empty, it offers **Load the 2025 dataset** (about 20k rows, under a minute).
   - **Targets & data → Reset** restores the original data at any time.
5. **Local:** run `GEMINI_API_KEY=... SUPABASE_URL=... SUPABASE_ANON_KEY=... node server.js` and open http://localhost:3000.
   - Without Supabase variables, the app runs in browser-storage mode on the same seed.

### Files

| Path | Contents |
|---|---|
| `index.html`, `styles.css`, `app.js` | Front end: metrics engine, tabs, copilot UI (vanilla JS, no build) |
| `api/chat.js` | Gemini proxy and copilot rules |
| `api/config.js` | Public Supabase settings for the browser |
| `data/seed.json` | The 2025 attendee dataset, de-duplicated, timestamps in IST; interactions aggregated to campaign × day × event type |
| `schema.sql` | Tables and demo access policies |
| `server.js` | Local dev server |
| `vendor/` | Chart.js 4 and supabase-js 2 (bundled, so no CDN is needed) |

---

## 5. Tools used

- **Claude:** AI assistant for research, modelling, deck build and code. I reviewed and tested its output.
- **Data and modelling:** Python with pandas for the analysis and seed.
- **Deck:** pptxgenjs, rendered with LibreOffice.
- **Graphics:** OpenMoji illustrations (CC BY-SA 4.0) and Natural Earth boundaries via `world-atlas` for the map.
- **App:** Chart.js, supabase-js, Google Gemini API, Supabase (free plan), Vercel (Hobby plan).

### Reuse and verification

- **Reused:** libraries as-is.
- **Written for this project:** all app code.
- **Verified:**
  - App totals against an independent pandas analysis.
  - The projection back-test.
  - Headless-browser tests of editing daily data, pausing a campaign, the as-of switch, and creating and moving tasks.
  - Copilot action confirm.
  - Persistence across a reload.

## 6. Known limitations

- **No login:** the demo database lets anyone with the link read and write. Production would add Supabase Auth and role-based policies.
- **Raw records are read-only in the UI:** person-level registrations, status changes and check-ins can be edited in the Supabase table editor, and the app picks the changes up on reload. Campaigns, daily data, targets and tasks are editable in the app.
- **Attribution and anonymous counts:** attribution is first-recorded campaign only. Impression and click rates are directional, because those counts are anonymous.
- **Projection and reallocation are estimates:** the projection uses the 2025 curve, and the reallocation ignores diminishing returns.
- **Copilot limits:** answers depend on Gemini and can be rate-limited on the free tier. Every answer is constrained to the app data, but should still be checked before acting. That is why actions need confirmation.
- **Part 1 assumptions are flagged:** past-visitor pool, college list size, beds per night, creator reel uplift, City Tour turnout and sponsor fees are assumptions (A). Each one has a scale / change / stop line on slide 3.
