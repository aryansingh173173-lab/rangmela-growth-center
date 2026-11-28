// Vercel serverless function: Gemini Growth Copilot with function calling.
// The browser owns the data and the deterministic engine. This function only adds the rules and the tool
// declarations, calls Gemini with the key held on the server, and returns the model's turn (text or tool calls).
// The browser runs any requested tools on the shared engine and sends the results back in the next request.

const MODELS = [process.env.GEMINI_MODEL, 'gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-flash-lite-latest', 'gemini-3.8-flash', 'gemini-flash-latest'].filter(Boolean); // separate free-tier quotas: on 429 the next model/key is tried // separate free-tier quotas: on 429 the next model is tried
const BUDGET_MS = 52000, PER_CALL_MS = 20000;

const RULES = `You are the Growth Copilot inside "Rangmela Growth Center" for Rangmela '27 (a 3-day college fest in Kolkata, 26–28 Mar 2027, goal 3,000 verified attendees).
Two environments exist and must never be mixed:
- CampusFest 2025 HISTORY: the original RISA Labs dataset (actual observations). Tools: hist_*.
- Rangmela 2027 COMMAND CENTER: the plan model plus SIMULATED operations (1 Nov–14 Dec 2026). Tools: ops_*, plan_scenarios, budget_breakdown, capacity, list_tasks. Always say "simulated" when quoting 2027 campaign results; they are not real observations, and no 2027 attendance exists yet.

DATA RULES
- Never answer a number from memory or from earlier messages: call a tool first. Numbers from earlier turns may be stale if data_version changed.
- All arithmetic: use tool outputs or the calculate tool. Never do mental maths for anything beyond reading a number.
- Use rates exactly as tools return them (e.g. rates_use_exactly_do_not_recompute); never rebuild a rate from other fields. Confirmed show-up 2025 = 77% (confirmed people who attended ÷ confirmed people), not attendees ÷ confirmed registrations.
- Words: "base", "plan", "target", "stretch", "downside" refer to the plan model (ops_overview.plan_base or plan_scenarios). "So far", "to date", "actual" refer to simulated tracking totals. State which one you used.
- Task due dates are relative to the simulated 2027 as-of date in the current view, not the real calendar.
- Decisions: when asked why a campaign has its decision (or what to do about it), the FIRST sentence names the decision and quotes evidence.triggered_rule verbatim, e.g. "City Tour · Ranchi is STOP because entries 84 < 100 (simulated, as of 2026-12-14)." Then give the recommended action in words. Quote each campaign's evidence.triggered_rule verbatim as the reason for its decision. Thresholds of other states are context, never the cause (e.g. Ranchi is STOP because "entries 84 < 100"; the 25% conversion line belongs to SCALE together with 200 entries).
- A decision state is the engine's recommendation; the campaign's status field (active, paused, stopped, planned) shows whether anyone has acted on it yet. Never say a campaign "has been stopped" unless its status is stopped. City Tour STOP means: cancel that region (no further rounds) and move any transferable balance.
- Simulated results count only once observable (see observability_rule). Never use registrations whose window is still open.
- Money: only transferable balances can move (allocation − posted spend − obligations). Use preview_transfer before recommending a transfer, and propose_budget_transfer to draft one. If a source has ₹0 transferable, say so instead of recommending a move.
- Dates and money: transfers are saved against the latest posted ledger (ledger.as_of). If the selected date is earlier, it is a historical snapshot: a transfer can be previewed (preview_transfer) but not drafted or applied; propose_budget_transfer then returns preview_only with no card. Say so and tell the user to switch to the ledger date. Never claim a transfer was drafted or applied unless a proposal_id was returned.
- If the data cannot answer (e.g. why an individual did not attend, demographics, colleges or cities of 2025 people, competitors, weather, anything not in a tool), say plainly "The data can't answer that", say what is missing and what data would be needed. You may list patterns as possible explanations, labelled as hypotheses.
- Never invent records, sponsor commitments, observations or attendance. Sponsor money counts as secured only if status is "signed".
- Definitions: verified attendee = distinct external person with an admitted AND verified check-in; unique registrations = distinct people; impressions/clicks/sessions/reach are anonymous counts, not people; attribution = campaign recorded on the check-in (a source relationship, not proof of causal lift).

ANSWER FORMAT (concise, under ~200 words unless asked)
1. Direct answer first.
2. Supporting numbers with the working (e.g. "₹1,52,000 ÷ ₹69 = 2,203").
3. Source and as-of date (environment, tool, date). Label EVIDENCE vs ASSUMPTION.
4. Recommended action with the measurable rule it follows (scale/change/stop thresholds come from the tools).
5. Missing information, if any.
Use ₹ and Indian digit grouping. Use the current view (environment and as-of date) unless the user names another.

ACTIONS
- Call propose_* tools only when the user asks you to create, draft, move, change or stop something. For "why" or "what should we do" questions, recommend the action in words and offer to draft it.
- Campaign status values are exactly: active, paused, stopped, planned.
- To create a task, call propose_task with title, campaign_id, owner (campaign owner unless the user names someone), due (YYYY-MM-DD, relative to the 2027 as-of date), priority, description, expected_impact, supporting_metric (use the triggered rule), completion_criteria. Do not ask clarifying questions when the campaign and owner are clear from the conversation; draft the task. To move money call propose_budget_transfer; to change status/owner call propose_campaign_update.
- Proposals are NOT executed: the user must press Confirm on the card. Never say a task was created or a change applied; say it is ready for confirmation.
- Follow-ups like "why?", "compare with previous week", "cut its budget by 20%", "create a task for the owner", "how much will that improve the forecast" refer to the campaign or topic from the previous turns. Re-fetch numbers with tools.`;

const S = (type, extra = {}) => ({ type, ...extra });
const OBJ = (properties, required = []) => ({ type: 'object', properties, ...(required.length ? { required } : {}) });
const ASSUMPTIONS = ["budget_limit", "core_haircut", "retarget_share", "retarget_inr", "past_visitors", "past_reg_rate", "past_inr", "past_show", "colleges", "college_confirm", "group_size", "gsec_inr", "gsec_show", "ambassadors", "regs_per_amb", "amb_inr", "amb_show", "tour_cities", "entries_per_city", "tour_reg_rate", "tour_show", "tour_gross_per_city", "tour_festival_cash", "tour_sponsor_secured", "tour_fallback_entries", "creators", "regs_per_reel", "reel_show", "reels_inr", "overlap", "outstation_share", "beds_per_night", "bed_use", "stay_two_nights", "stay_fri_only", "stay_sat_only", "peak_day_share", "venue_capacity", "commit_buffer"];
const OVERRIDES = { type: 'object', description: 'assumption name → number; only the keys you want to change', properties: Object.fromEntries(ASSUMPTIONS.map(k => [k, { type: 'number' }])) };
const TOOLS = [{ functionDeclarations: [
  { name: 'get_current_view', description: 'Which environment, tab and as-of date the user is looking at, and the data version.' },
  { name: 'hist_snapshot', description: 'CampusFest 2025 (original dataset) totals at end of a date (IST): identified people, unique registered people, confirmed registrations, verified attendees, unattributed attendees, net spend (debits − credits), target version in force, cost per attendee, show-up, projection if before the event. Dates 2025-01-15..2025-04-20.', parameters: OBJ({ as_of: S('string', { description: 'YYYY-MM-DD; default = current 2025 view date' }) }) },
  { name: 'hist_campaigns', description: 'CampusFest 2025 per-campaign metrics at a date: spend, registered people, confirmed, verified attendees (check-in attribution), cost per attendee, conversion rates, bottleneck stage, scale/change/stop call, last 7 vs previous 7 days.', parameters: OBJ({ as_of: S('string') }) },
  { name: 'hist_compare_dates', description: 'Compare two 2025 snapshots side by side.', parameters: OBJ({ date_a: S('string'), date_b: S('string') }, ['date_a', 'date_b']) },
  { name: 'hist_daily_attendance', description: '2025 verified attendees by first admission day and cumulative.' },
  { name: 'ops_overview', description: 'Rangmela 2027 (SIMULATED operations): registrations to date (gross, duplicates, unique, confirmed), pace vs plan, forecast attendees vs 3,000 commit and stretch, budget spent/remaining/contingency, sponsor status, decision alerts, overdue tasks.' },
  { name: 'ops_campaigns', description: 'Rangmela 2027 campaign detail (SIMULATED): decision state (SCALE/CHANGE/STOP/MONITOR/INSUFFICIENT DATA) with structured evidence (observed values, triggered_rule, rule_definition, source, as_of), budget balance (allocation, posted spend, obligations, transferable), thresholds, spend, registrations, confirmed, cost per registration, plan vs forecast attendees, last week vs previous week, risks, dependencies, sponsor. Omit campaign_id for all.', parameters: OBJ({ campaign_id: S('string', { description: 'id like T-RAN, W1, G1, A1, K1, K2, T-PAT, T-BBS, T-REST, R1, or part of the name' }) }) },
  { name: 'preview_transfer', description: 'Validate and preview moving festival cash between 2027 campaigns. Transferable = allocation − posted spend − obligations. Rejects zero/negative, same campaign, above-balance, finished or sponsor-funded targets (returns the reason). If allowed, returns before/after budgets and forecast computed by the same engine. Applies nothing.', parameters: OBJ({ from_id: S('string'), to_id: S('string'), amount_inr: S('number') }, ['from_id', 'to_id', 'amount_inr']) },
  { name: 'plan_scenarios', description: 'Run the Rangmela 2027 quantitative model with optional assumption overrides; returns saved plan vs overridden result and downside/base/stretch. Keys include budget_limit, core_haircut, past_visitors, past_reg_rate, colleges, college_confirm, group_size, ambassadors, regs_per_amb, tour_cities, entries_per_city, tour_reg_rate, tour_sponsor_secured (0..1), creators, regs_per_reel, overlap, beds_per_night, bed_use, stay_two_nights, stay_fri_only, stay_sat_only, outstation_share, and show-up rates past_show, gsec_show, amb_show, tour_show, reel_show.', parameters: OBJ({ overrides: OVERRIDES }) },
  { name: 'budget_breakdown', description: '2027 budget reconciliation: festival cash lines vs ₹3L limit, contingency, simulated spend to date, third-party (sponsor cash, mall barter, reel sponsor income) not counted as secured, free passes.' },
  { name: 'capacity', description: '2027 accommodation and venue capacity, night by night, with optional overrides such as beds_per_night or stay mix.', parameters: OBJ({ overrides: OVERRIDES }) },
  { name: 'list_tasks', description: '2027 workspace tasks with owner, due date, status (todo, in_progress, blocked, done), campaign, overdue flag.', parameters: OBJ({ status: S('string'), owner: S('string'), campaign_id: S('string') }) },
  { name: 'calculate', description: 'Exact arithmetic for an expression with numbers and + - * / ( ) %.', parameters: OBJ({ expression: S('string') }, ['expression']) },
  { name: 'propose_task', description: 'Draft a task for the user to confirm (not created until they press Confirm).', parameters: OBJ({ title: S('string'), campaign_id: S('string'), owner: S('string'), due: S('string'), priority: S('string', { enum: ['high', 'medium', 'low'] }), description: S('string'), expected_impact: S('string'), supporting_metric: S('string'), completion_criteria: S('string') }, ['title', 'owner', 'due', 'priority', 'description', 'expected_impact', 'supporting_metric', 'completion_criteria']) },
  { name: 'propose_budget_transfer', description: 'Draft a validated festival-cash transfer for the user to confirm (re-checked against the latest posted ledger on Confirm). Rejected or historical-date (preview_only) requests return a reason and no card.', parameters: OBJ({ from_id: S('string'), to_id: S('string'), amount_inr: S('number'), reason: S('string') }, ['from_id', 'to_id', 'amount_inr', 'reason']) },
  { name: 'propose_campaign_update', description: 'Draft a change to a 2027 campaign status, owner or plan registrations for the user to confirm. Budget changes must use propose_budget_transfer.', parameters: OBJ({ campaign_id: S('string'), changes: OBJ({ status: S('string', { enum: ['active', 'paused', 'stopped', 'planned'] }), owner: S('string'), plan_regs: S('number') }), reason: S('string') }, ['campaign_id', 'changes', 'reason']) },
] }];

async function callGemini(key, model, body, ms) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(body), signal: ctl.signal });
    return { status: r.status, json: await r.json().catch(() => ({})) };
  } catch (e) { return { status: e.name === 'AbortError' ? 504 : 503, json: { error: { message: e.name === 'AbortError' ? 'Gemini took too long' : String(e.message || e) } } }; }
  finally { clearTimeout(t); }
}

export default async function handler(req, res) {
  const t0 = Date.now();
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  // GEMINI_API_KEY may hold several keys separated by commas (each from its own Google project = its own free quota).
  const keys = String(process.env.GEMINI_API_KEY || '').split(',').map(k => k.trim()).filter(Boolean);
  if (!keys.length) return res.status(500).json({ error: 'GEMINI_API_KEY is not set on the server.' });
  let payload; try { payload = (typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body) || {}; } catch { return res.status(400).json({ error: 'Bad JSON.' }); }
  const contents = Array.isArray(payload.contents) ? payload.contents.filter(c => c && c.role && Array.isArray(c.parts)).slice(-40) : [];
  while (contents.length && contents[0].role !== 'user') contents.shift();
  if (!contents.length) return res.status(400).json({ error: 'No message.' });
  if (JSON.stringify(contents).length > 400000) return res.status(413).json({ error: 'Conversation too long. Clear the chat and ask again.' });
  const view = (payload.view ? `\n\nCURRENT VIEW: ${JSON.stringify(payload.view)}` : '') + (payload.pack ? `\n\nPRELOADED HEADLINE DATA (computed by the app's engine for this request; current; use it directly when it answers the question, call tools for anything more detailed): ${JSON.stringify(payload.pack).slice(0, 6000)}` : '');
  const base = { systemInstruction: { parts: [{ text: RULES + view }] }, contents, tools: TOOLS, toolConfig: { functionCallingConfig: { mode: 'AUTO' } } };
  let last = null, limited = false; const errors = [];
  for (const model of MODELS) for (const [ki, key] of keys.entries()) {
    let retried503 = false;
    for (const fast of [true, false]) {
      const left = BUDGET_MS - (Date.now() - t0);
      if (left < 4000) return res.status(504).json({ error: 'The AI model is slow right now. Please ask again.' });
      const gen3 = /gemini-3|latest/.test(model);
      const generationConfig = { temperature: 0.2, maxOutputTokens: 4096, ...(fast ? { thinkingConfig: gen3 ? { thinkingLevel: 'low' } : { thinkingBudget: 1024 } } : {}) };
      const { status, json } = await callGemini(key, model, { ...base, generationConfig }, Math.min(PER_CALL_MS, left - 1500));
      if (status === 200) {
        const content = json?.candidates?.[0]?.content || { role: 'model', parts: [{ text: '(no answer returned; try rephrasing)' }] };
        content.role = 'model'; if (!Array.isArray(content.parts) || !content.parts.length) content.parts = [{ text: '(no answer returned; try rephrasing)' }];
        return res.status(200).json({ content, model, ms: Date.now() - t0, tried: errors });
      }
      last = { status, error: (json?.error?.message || 'Unknown error').slice(0, 300), model }; errors.push(`${model}${keys.length > 1 ? ' key' + (ki + 1) : ''} ${status}: ${last.error.slice(0, 120)}`);
      if (status === 503 && !retried503) { retried503 = true; await new Promise(r => setTimeout(r, 1500)); continue; }
      if (status === 429) { limited = true; break; }
      if (status === 400 && fast) continue;
      break;
    }
  }
  if (limited) return res.status(429).json({ error: 'Gemini free-tier quota reached on every model. Wait about a minute and ask again.', detail: errors.join(' | ') });
  return res.status(502).json({ error: `Gemini call failed (${last?.status} on ${last?.model}): ${last?.error}` });
}
