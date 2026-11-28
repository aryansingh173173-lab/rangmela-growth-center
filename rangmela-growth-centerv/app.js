'use strict';
/* Rangmela Growth Center — UI. All numbers come from engine.js (RG); nothing is hard-coded here.
   Two environments, never mixed:
   - hist2025 : CampusFest 2025 historical analysis on the original RISA Labs dataset (read-only, data/seed.json).
   - ops2027  : Rangmela '27 command center: the strategy model + clearly labelled SIMULATED operations, saved per visitor sandbox. */
const U = RG.util; const { div, inr, pc, addDays, istDay, weekStart } = U;
const S = { env: 'ops2027', tab: { ops2027: 'command', hist2025: 'overview' }, hist: null, histAsOf: '2025-04-20', ws: null, cfg: {}, db: null, sandbox: null, charts: {}, chat: [], busy: false, sim: null, filters: {}, dataVersion: 1, saving: null };
const $ = s => document.querySelector(s);
const fmt = n => (n == null || !isFinite(n)) ? '–' : Math.round(n).toLocaleString('en-IN');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const today = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('show'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), 2800); }
const DEC = { 'SCALE': 'scale', 'CHANGE': 'change', 'STOP': 'stop', 'MONITOR': 'monitor', 'INSUFFICIENT DATA': 'insufficient' };
const chip = c => `<span class="chip ${DEC[c] || 'monitor'}">${esc(c)}</span>`;
const STATUS = [['todo', 'To do'], ['in_progress', 'In progress'], ['blocked', 'Blocked'], ['done', 'Completed']];
const statusLabel = s => (STATUS.find(x => x[0] === s) || [0, s])[1];

// ---------------- persistence: 2027 workspace per visitor sandbox ----------------
const WSStore = {
  key: 'rangmela_ws_v2',
  async load() {
    let doc = null;
    if (S.db) { try { const { data, error } = await S.db.from('workspaces').select('doc').eq('id', S.sandbox).maybeSingle(); if (error) throw error; doc = data && data.doc; S.persist = 'supabase'; } catch (e) { console.warn('workspace load (Supabase) failed, using browser storage', e); S.persist = 'local'; } }
    if (!doc) { try { doc = JSON.parse(localStorage.getItem(this.key + ':' + S.sandbox) || 'null'); } catch (e) { doc = null; } }
    if (!doc || doc.version !== 3) { doc = RG.ops.seed(); await this.save(doc); }
    return doc;
  },
  async save(doc) {
    doc.updated_at = new Date().toISOString(); S.dataVersion++;
    try { localStorage.setItem(this.key + ':' + S.sandbox, JSON.stringify(doc)); } catch (e) { /* ignore */ }
    if (S.db && S.persist !== 'local') { const { error } = await S.db.from('workspaces').upsert({ id: S.sandbox, doc, updated_at: doc.updated_at }); if (error) { console.error(error); toast('Saved in this browser only (database error: ' + error.message + ')'); return false; } }
    return true;
  },
};
async function commit(kind, detail) { S.ws.activity = (S.ws.activity || []).concat({ id: uid('L'), at: new Date().toISOString(), kind, detail }).slice(-200); await WSStore.save(S.ws); render(); }

// ---------------- boot ----------------
async function init() {
  // ?demo opens a disposable demo workspace (its own sandbox, kept in the URL so a reload returns to it; the visitor's normal sandbox is untouched)
  const qd = new URLSearchParams(location.search).get('demo');
  if (qd !== null) { const id = /^[a-z0-9]{6,24}$/i.test(qd) ? qd : uid('').replace(/[^a-z0-9]/gi, '').slice(0, 12); S.sandbox = 'demo-' + id; S.disposable = true; history.replaceState(null, '', `${location.pathname}?demo=${id}`); }
  else { try { S.sandbox = localStorage.getItem('rangmela_sandbox') || uid('sbx-'); localStorage.setItem('rangmela_sandbox', S.sandbox); } catch (e) { S.sandbox = uid('sbx-'); } }
  try { S.cfg = await (await fetch('/api/config')).json(); } catch (e) { S.cfg = {}; }
  if (S.cfg.supabaseUrl && S.cfg.supabaseAnonKey && window.supabase) S.db = window.supabase.createClient(S.cfg.supabaseUrl, S.cfg.supabaseAnonKey);
  const seed = await (await fetch('data/seed.json')).json();
  S.hist = RG.hist.normalise(RG.hist.expandSeed(seed));
  S.ws = await WSStore.load();
  $('#asof').value = S.ws.asOf; buildChips(); render();
  if (!S.cfg.copilot) $('#chatModel').textContent = ' · AI key not configured on this deployment';
}
function asOf() { return S.env === 'ops2027' ? S.ws.asOf : S.histAsOf; }

// ---------------- render shell ----------------
const TABS = { ops2027: [['command', 'Command center'], ['campaigns', 'Campaigns'], ['simulator', 'Scenario simulator'], ['tasks', 'Tasks'], ['plan', 'Plan & assumptions']],
  hist2025: [['overview', 'Overview'], ['diagnose', 'Diagnose'], ['hcampaigns', 'Campaigns'], ['data', 'Data & verification']] };
function render() {
  document.body.dataset.env = S.env;
  document.querySelectorAll('[data-env]').forEach(b => b.classList.toggle('on', b.dataset.env === S.env));
  const cur = S.tab[S.env];
  $('#tabs').innerHTML = TABS[S.env].map(([k, l]) => `<button data-tab="${k}" class="${k === cur ? 'on' : ''}">${l}</button>`).join('');
  const a = $('#asof'); a.value = asOf(); a.min = S.env === 'ops2027' ? '2026-11-01' : '2025-01-15'; a.max = S.env === 'ops2027' ? RG.ops.ledgerDate(S.ws) : '2025-04-20';
  $('#quick').innerHTML = S.env === 'ops2027' ? [['2026-11-30', 'End Nov'], ['2026-12-07', 'Pilot week'], ['2026-12-14', 'Pilot gate']].map(([d, l]) => `<button data-date="${d}">${l}</button>`).join('')
    : [['2025-03-14', '14 Mar'], ['2025-03-15', 'Targets revised'], ['2025-04-11', 'Fest eve'], ['2025-04-12', 'Day 1'], ['2025-04-20', 'Final']].map(([d, l]) => `<button data-date="${d}">${l}</button>`).join('');
  if (S.env === 'ops2027') {
    const M = S.M = RG.ops.compute(S.ws, S.ws.asOf);
    $('#mode').innerHTML = `<span class="badge sim">SIMULATED 2027 OPERATIONS</span> Rangmela ’27, Kolkata, 26–28 Mar 2027 · campaign data is a labelled simulation from 1 Nov to 14 Dec 2026 · as of end of <b>${S.ws.asOf}</b> (IST)${M.ledger.historical ? ` · <span class="badge hist">HISTORICAL SNAPSHOT · preview only (ledger posted to ${esc(M.ledger.as_of)})</span>` : ''} · ${S.persist === 'supabase' ? 'saved to Supabase' : 'saved in this browser'}, ${S.disposable ? `<b>disposable demo workspace</b> <code>${esc(S.sandbox.slice(5))}</code>` : `sandbox <code>${esc(S.sandbox.slice(-6))}</code>`} · updated ${esc(String(S.ws.updated_at).slice(0, 16).replace('T', ' '))} UTC`;
    ({ command: renderCommand, campaigns: renderOpsCampaigns, simulator: renderSimulator, tasks: renderTasks, plan: renderPlan }[cur])(M);
  } else {
    const M = S.HM = RG.hist.compute(S.hist, S.histAsOf);
    $('#mode').innerHTML = `<span class="badge src">ORIGINAL 2025 SOURCE DATA</span> CampusFest 2025, 12–13 Apr 2025 · RISA Labs Attendee Dataset, read-only · as of end of <b>${S.histAsOf}</b> (IST) · phase: <b>${{ pre: 'before the fest', during: 'fest days', post: 'after the fest' }[M.phase]}</b> · target version: <b>${esc(M.target ? M.target.version : 'none yet')}</b>`;
    ({ overview: renderHistOverview, diagnose: renderHistDiagnose, hcampaigns: renderHistCampaigns, data: renderHistData }[cur])(M);
  }
  document.querySelectorAll('.tab').forEach(s => s.classList.remove('on')); $('#view').classList.add('on');
  wrapTables($('#view'));
}
function wrapTables(root) { root.querySelectorAll('table').forEach(t => { if (!t.parentElement.classList.contains('tscroll')) { const d = document.createElement('div'); d.className = 'tscroll'; t.parentElement.insertBefore(d, t); d.appendChild(t); } }); }
function chart(id, cfg) { if (S.charts[id]) S.charts[id].destroy(); const el = document.getElementById(id); if (!el || !window.Chart) return; S.charts[id] = new Chart(el, cfg); }
if (window.Chart) { Chart.defaults.font.family = 'Poppins, system-ui, sans-serif'; Chart.defaults.color = '#4a4a4a'; Chart.defaults.animation = false; }
const CAP_KEYS = ['budget_limit', 'beds_per_night', 'bed_use', 'stay_two_nights', 'stay_fri_only', 'stay_sat_only', 'outstation_share', 'venue_capacity', 'peak_day_share'];
const capOf = A => Object.fromEntries(CAP_KEYS.map(k => [k, A[k]]));
const info = key => `<button class="info" data-explain="${key}" title="How is this calculated?" aria-label="How is this calculated?">i</button>`;
function tile(label, big, sub, key, cls = '') { return `<div class="card kpi ${cls}"><div class="label">${label} ${key ? info(key) : ''}</div><div class="big">${big}</div><div class="sub">${sub || ''}</div></div>`; }
function bar(v, goal, cls) { const r = goal ? Math.min(1, v / goal) : 0; return `<div class="bar"><i class="${cls}" style="width:${(r * 100).toFixed(1)}%"></i></div>`; }

// ---------------- explainability ----------------
function explain(key) {
  const M = S.M, H = S.HM, P = M && M.plan; const A = S.ws.assumptions;
  const E = {
    forecast: ['Projected verified attendees (forecast, not actual)', `Σ campaign forecasts + kept walk-ins − overlap − bed cap = ${fmt(M.forecast.core_attendees)} + ${fmt(M.forecast.idea_attendees)} − ${fmt(-M.forecast.overlap)} − ${fmt(-M.forecast.capacity_cut)} = <b>${fmt(M.forecast.projected_attendees)}</b>`,
      'SIMULATED 2027 campaign data + plan model', `1 Nov – ${M.asOf}`, ['Campaign forecast = plan registrations × (1 + (performance index − 1) × signal weight) × show-up. Signal weight = share of the campaign already run ÷ 30% (0.25–1), so early noise is shrunk toward plan.', 'Show-up per campaign = 2025 registered→attended for the matching channel (D).', `Overlap ${pc(A.overlap)} of new-initiative attendees (A).`, 'No attendance exists before 26 Mar 2027; this is an estimate.']],
    unique: ['Unique registrations to date', `gross ${fmt(M.totals.registrations_gross)} − duplicates ${fmt(M.totals.duplicate_registrations)} = <b>${fmt(M.totals.unique_registrations)}</b>; pace = gross ÷ expected by now (${fmt(M.totals.expected_gross_by_now)}) = ${pc(M.totals.pace_vs_plan)}`, 'SIMULATED weekly campaign records', `1 Nov – ${M.asOf}`, ['Duplicate = a registration by someone already registered through another campaign.', 'Expected by now = Σ plan registrations × each campaign’s planned schedule share at this date.']],
    budget: ['Marketing budget', `spent ${inr(M.budget.spent)} of ${inr(M.budget.limit)} limit; planned festival cash ${inr(M.budget.festival_cash_planned)}; contingency ${inr(M.budget.contingency)}`, 'SIMULATED spend + plan budget lines', `1 Nov – ${M.asOf}`, ['Only festival cash counts against the ₹3L limit. Sponsor cash and mall barter are tracked separately and never counted as secured unless signed.']],
    funding: ['City Tour funding', `festival cash ${inr(M.funding.festival_cash)} (counted in the ₹3L) + sponsor cash ${inr(M.funding.sponsor_cash_assumed)} + mall barter ${inr(M.funding.mall_barter_assumed)} assumed by the plan for ${M.funding.cities_assumed} cities`, 'Plan assumptions + SIMULATED sponsor status', `as of ${M.asOf}`, [`Signed in the simulation: ${inr(M.funding.sponsor_cash_signed)} sponsor cash and ${inr(M.funding.mall_barter_signed)} barter (${M.funding.cities_signed.join(', ') || 'none'}).`, `Not signed: ${M.funding.not_signed.join('; ') || 'none'}.`, 'Only signed funding counts as secured. If no sponsor signs, the plan falls back to campus rounds on the same ₹60k (base forecast 2,922).']],
    beds: ['Busiest-night beds', `outstation guests ${fmt(M.forecast.outstation)} × bed use ${A.bed_use} × busiest-night share ${pc(P.capacity.peak_share)} vs ${fmt(A.beds_per_night)} beds`, 'Plan model + forecast', 'Fri 26 & Sat 27 Mar 2027', [`Stay mix (A): ${pc(A.stay_two_nights)} Fri+Sat, ${pc(A.stay_fri_only)} Fri only, ${pc(A.stay_sat_only)} Sat only.`, 'Every two-night guest occupies the busiest night, so beds × nights ÷ 2 overstates capacity.']],
    h_visitors: ['Verified external attendees', `distinct external person_id with ≥1 check-in where result = admitted AND verification = verified, occurred_at ≤ end of ${H && H.asOf} IST = <b>${fmt(H && H.tot.visitors)}</b>`, 'Check-ins + People (original dataset)', `to ${H && H.asOf}`, ['Repeat admissions and both fest days count once per person.', 'Internal, staff and test identities excluded.', 'Walk-ins without a registration are included; check-ins with no campaign are reported as unattributed.']],
    h_spend: ['Net marketing spend', `posted debits ${inr(H && H.tot.debits)} − credits ${inr(H && H.tot.credits)} = <b>${inr(H && H.tot.spend)}</b>`, 'Daily Marketing (ledger net of credits; drafts excluded at source)', `activity_date ≤ ${H && H.asOf}`, ['Repeated activity_id rows counted once.', 'Credits are posted on their own date, which is why the final figure is lower than on 11 Apr.']],
    h_regs: ['Unique registered people', `distinct external person_id with registered_at ≤ end of day = <b>${fmt(H && H.tot.registrations)}</b> (from ${fmt(H && H.tot.registration_records)} registration records)`, 'Registrations', `to ${H && H.asOf}`, ['A second registration by the same person is not a new person.']],
    h_confirmed: ['Confirmed registrations', `registrations whose latest status version (effective_at ≤ end of day) is confirmed = <b>${fmt(H && H.tot.confirmed_registrations)}</b>`, 'Registration History', `to ${H && H.asOf}`, ['Cancelled then reconfirmed resolves to the latest version.', 'History IDs repeated by import retries are counted once.']],
    h_cpa: ['Cost per attendee', `overall: ${inr(H && H.tot.spend)} ÷ ${fmt(H && H.tot.visitors)} = ${H && H.cost_per_verified_attendee ? '₹' + H.cost_per_verified_attendee.toFixed(2) : '–'}; attributed: ÷ ${fmt(H && H.tot.campaign_visitors)} campaign-attributed = ${H && H.cost_per_attributed_attendee ? '₹' + H.cost_per_attributed_attendee.toFixed(2) : '–'}`, 'Daily Marketing + Check-ins', `to ${H && H.asOf}`, ['Attribution = campaign recorded on the check-in (source relationship, not proof of causal impact).']],
  };
  const e = E[key]; if (!e) return;
  modal(`<h3>${e[0]}</h3><p class="formula">${e[1]}</p><p><b>Source:</b> ${e[2]}<br><b>Date range:</b> ${e[3]}</p><ul>${e[4].map(x => `<li>${x}</li>`).join('')}</ul><div class="toolbar"><button class="btn g" data-close>Close</button></div>`);
}

// ---------------- 2027: command center ----------------
function renderCommand(M) {
  const F = M.forecast, T = M.totals, P = M.plan, A = S.ws.assumptions, H = M.headline, FU = M.funding;
  const onTrack = F.projected_attendees >= 3000;
  const peak = Math.round(Math.min(F.outstation, P.capacity.max_guests_by_peak_night) * A.bed_use * P.capacity.peak_share);
  const alerts = M.list.filter(x => ['STOP', 'CHANGE'].includes(x.decision)).sort((a, b) => (a.decision === 'STOP' ? 0 : 1) - (b.decision === 'STOP' ? 0 : 1));
  const tasks = S.ws.tasks.filter(t => t.status !== 'done' && (t.priority === 'high' || (t.due && t.due < M.asOf))).sort((a, b) => String(a.due).localeCompare(String(b.due)));
  $('#view').innerHTML = `
  <div class="targets">
    <div class="tg"><div class="k">Commitment</div><div class="v">3,000</div><div class="s">verified attendees we promise</div></div>
    <div class="tg"><div class="k">Base plan</div><div class="v">${fmt(H.base_plan)}</div><div class="s">model on saved assumptions (stretch ${fmt(H.stretch)}, downside ${fmt(H.downside)})</div></div>
    <div class="tg fc"><div class="k">Forecast at ${esc(M.asOf)} ${info('forecast')}</div><div class="v">${fmt(H.forecast_at_date)}</div><div class="s">from <b>simulated</b> campaign data observable on this date</div></div>
    <div class="tg act"><div class="k">Actual verified attendance</div><div class="v">–</div><div class="s">none yet: the fest is 26–28 Mar 2027</div></div>
  </div>
  <div class="answer ${onTrack ? 'ok' : 'risk'}"><div><div class="q">Are we on track for 3,000 verified attendees?</div>
    <div class="a">${onTrack ? 'Yes, on forecast' : 'At risk'}: forecast <b>${fmt(F.projected_attendees)}</b> vs commitment <b>3,000</b> (${F.gap_to_commit >= 0 ? '+' : ''}${fmt(F.gap_to_commit)}); ${fmt(F.stretch_target - F.projected_attendees)} short of stretch.</div></div></div>
  <div class="row r4">
    ${tile('Unique registrations', fmt(T.unique_registrations), `${bar(T.registrations_gross, T.expected_gross_by_now, T.pace_vs_plan >= 0.95 ? 'good' : 'warn')}pace <b>${pc(T.pace_vs_plan)}</b> of plan · ${fmt(T.duplicate_registrations)} duplicates removed · ${fmt(T.confirmed)} confirmed${T.pending_registrations_window_open ? ` · ${fmt(T.pending_registrations_window_open)} awaiting a closing window` : ''}`, 'unique')}
    ${tile('Posted spend', inr(M.budget.spent), `${bar(M.budget.spent, M.budget.limit, 'neutral')}${inr(M.budget.obligations)} obligations · ${inr(M.budget.transferable)} transferable · limit ${inr(M.budget.limit)}`, 'budget')}
    ${tile('Busiest-night beds', `${fmt(peak)} / ${fmt(A.beds_per_night)}`, `${bar(peak, A.beds_per_night, peak > A.beds_per_night ? 'bad' : 'good')}${fmt(F.outstation)} outstation guests forecast · bed cap ${F.capacity_cut ? '−' + fmt(-F.capacity_cut) : 'not binding'}`, 'beds')}
    ${tile('City Tour funding', inr(FU.festival_cash), `festival cash (in the ₹3L) · plan also assumes <b>${inr(FU.sponsor_cash_assumed)}</b> sponsor cash + <b>${inr(FU.mall_barter_assumed)}</b> mall barter · signed in simulation: ${inr(FU.sponsor_cash_signed)} sponsor + ${inr(FU.mall_barter_signed)} barter`, 'funding')}
  </div>
  <div class="row r2">
    <div class="card"><h3>Decisions needed now <small>engine evidence, slide-3 thresholds</small></h3>
      ${alerts.length ? alerts.map(x => `<div class="decision">${chip(x.decision)} <b>${esc(x.name)}</b> <span class="muted">· ${esc(x.owner)}</span><div class="reason"><b>Triggered:</b> ${esc(x.evidence.triggered_rule)}</div>${x.evidence.context.length ? `<div class="reason">${x.evidence.context.map(esc).join(' · ')}</div>` : ''}
        <div class="toolbar"><button class="btn sm g" data-open-camp="${x.id}">Open campaign</button><button class="btn sm o" data-ask="${esc(askFor(x))}">Ask Copilot why</button></div></div>`).join('') : '<div class="muted">No campaign is below a change or stop line on this date.</div>'}</div>
    <div class="card"><h3>What the team should do next</h3>
      ${nextActions(M).map(a => `<div class="next">→ ${a}</div>`).join('') || '<div class="muted">Nothing urgent on this date.</div>'}
      <h3 style="margin-top:14px">Overdue and high-priority tasks</h3>
      ${tasks.length ? tasks.map(t => `<div class="next ${t.due && t.due < M.asOf ? 'overdue' : ''}"><b>${esc(t.title)}</b> <span class="muted">· ${esc(t.owner)} · due ${esc(t.due)} · ${statusLabel(t.status)}${t.due && t.due < M.asOf ? ' · OVERDUE' : ''}</span></div>`).join('') : '<div class="muted">None.</div>'}</div>
  </div>
  <div class="row r2">
    <div class="card"><h3>Forecast build-up <small>how the ${esc(M.asOf)} forecast is made</small></h3><div class="chart-box"><canvas id="cWaterfall"></canvas></div>
      <table class="compact"><tbody><tr><td>Commitment</td><td class="n">3,000</td></tr><tr><td>Base plan (saved assumptions)</td><td class="n">${fmt(H.base_plan)}</td></tr><tr><td>Forecast at ${esc(M.asOf)} (simulated tracking)</td><td class="n"><b>${fmt(F.projected_attendees)}</b></td></tr><tr><td>Actual verified attendees</td><td class="n muted">none yet: fest 26–28 Mar 2027</td></tr><tr><td>2025 benchmark (D)</td><td class="n">2,050 attendees · ₹133.66 each</td></tr></tbody></table></div>
    <div class="card"><h3>Registrations vs plan pace <small>cumulative, counted only once observable</small></h3><div class="chart-box"><canvas id="cPace27"></canvas></div>
      <div class="note">26 Feb gate: ≥ ${fmt(P.pace_gate_26feb)} unique registrations (54% of ${fmt(P.funnel.unique_registrations)}; in 2025, 46% of registrations came in the last 4 weeks (D)).</div></div>
  </div>
  <div class="card"><h3>Campaigns driving growth <small>forecast attendees and decision state; click a row for detail</small></h3>${opsTable(M)}</div>`;
  const wf = [['Core + walk-ins', F.core_attendees], ['New initiatives', F.idea_attendees], ['Overlap', F.overlap], ['Bed cap', F.capacity_cut]];
  let run = 0; const bars = wf.map(([l, v]) => { const s = run; run += v; return [l, Math.min(s, run), Math.max(s, run), v]; });
  chart('cWaterfall', { type: 'bar', data: { labels: wf.map(x => x[0]).concat('Forecast', 'Base plan', 'Commit'), datasets: [{ data: bars.map(b => [b[1], b[2]]).concat([[0, F.projected_attendees], [0, H.base_plan], [0, 3000]]), backgroundColor: ['#0D3B66', '#1E5288', '#C8323B', '#C8323B', '#E2602B', '#7A8796', '#B8C0CA'] }] },
    options: { maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => { const i = c.dataIndex; return i < 4 ? `${wf[i][1] >= 0 ? '+' : ''}${fmt(wf[i][1])}` : fmt(c.raw[1]); } } } }, scales: { y: { beginAtZero: true, grid: { color: '#eee' } }, x: { grid: { display: false } } } } });
  const series = RG.ops.series(S.ws, M.asOf);
  chart('cPace27', { type: 'line', data: { labels: series.map(p => p.date.slice(5)), datasets: [{ label: 'Observed (simulated)', data: series.map(p => p.observed), borderColor: '#0D3B66', borderWidth: 2.5, pointRadius: 3 }, { label: 'Plan pace', data: series.map(p => p.plan), borderColor: '#E2602B', borderDash: [6, 4], borderWidth: 1.5, pointRadius: 0 }] },
    options: { maintainAspectRatio: false, plugins: { legend: { position: 'bottom' } }, scales: { y: { beginAtZero: true, grid: { color: '#eee' } }, x: { grid: { display: false } } } } });
}
const shortName = n => String(n).replace('City Tour · ', '').replace(' (pilot)', '');
const askFor = x => `Why is ${x.name} at ${x.decision}, and what should we do?`;
function nextActions(M) {
  const out = []; const best = M.transfer_targets[0]; const order = { STOP: 0, CHANGE: 1, SCALE: 2 };
  for (const x of M.list.slice().sort((a, b) => (order[a.decision] ?? 3) - (order[b.decision] ?? 3))) {
    const bal = x.balance.transferable;
    if (x.decision === 'STOP' && x.initiative === 'tour') out.push(`<b>Cancel the ${esc(shortName(x.name))} region</b> (${esc(x.evidence.triggered_rule)}). ${bal > 0 ? `Move its unspent ${inr(bal)}${best ? ' to ' + esc(best.name) : ''}.` : `Nothing to move: its ${inr(x.balance.allocation)} allocation is fully spent.`}`);
    else if (x.decision === 'STOP') out.push(`<b>Stop ${esc(x.name)}</b> (${esc(x.evidence.triggered_rule)}). ${bal > 0 ? `${inr(bal)} is transferable.` : 'No unspent balance.'}`);
    else if (x.decision === 'CHANGE') out.push(`<b>Change ${esc(x.name)}</b> (${esc(x.owner)}): ${esc(x.evidence.triggered_rule)}.`);
    else if (x.decision === 'SCALE' && x.initiative === 'tour') out.push(`<b>${esc(shortName(x.name))} cleared the gate</b>: counts toward running the other 9 cities.`);
  }
  const rest = M.list.find(x => x.id === 'T-REST'); if (rest && rest.index != null) out.push(`City Tour: the pilot average index is ${U.r3(rest.index)}, so the 9 later cities are forecast at ${fmt(rest.forecast_att)} attendees vs ${fmt(rest.plan_att)} planned.`);
  if (M.totals.pace_vs_plan != null && M.totals.pace_vs_plan < 0.9) out.push(`Registrations are at ${pc(M.totals.pace_vs_plan)} of plan pace.`);
  return out.slice(0, 7);
}
function opsTable(M) {
  return `<div class="tscroll"><table class="click"><thead><tr><th>Campaign</th><th>Owner</th><th>Decision and triggered rule</th><th class="n">Posted spend</th><th class="n">Transferable</th><th class="n">Regs</th><th class="n">Confirmed</th><th class="n">₹/reg</th><th class="n">Plan att.</th><th class="n">Forecast att.</th><th class="n">Actual att.</th></tr></thead><tbody>
  ${M.list.map(x => `<tr data-open-camp="${x.id}"><td><b>${esc(x.name)}</b><div class="muted">${esc(x.kpi_label || '')}</div></td><td>${esc(x.owner)}</td><td>${chip(x.decision)}<div class="reason">${esc(x.evidence.triggered_rule)}</div></td>
    <td class="n">${inr(x.spend)}</td><td class="n">${inr(x.balance.transferable)}</td><td class="n">${fmt(x.registrations)}${x.pending_registrations ? `<div class="muted">+${fmt(x.pending_registrations)} pending</div>` : ''}</td><td class="n">${fmt(x.confirmed)}</td><td class="n">${x.cpr ? inr(x.cpr) : '–'}</td><td class="n">${fmt(x.plan_att)}</td><td class="n"><b>${fmt(x.forecast_att)}</b></td><td class="n muted">n/a yet</td></tr>`).join('')}</tbody></table></div>`;
}
function evidenceBlock(e) {
  const obs = Object.entries(e.observed || {}).map(([k, v]) => `${esc(k.replace(/_/g, ' '))}: <b>${esc(typeof v === 'number' && v < 1 && v > 0 && /rate|conversion|pace/.test(k) ? pc(v) : (typeof v === 'number' ? fmt(v) : v))}</b>`).join(' · ');
  return `<div class="evidence"><div><span class="ev-k">Decision</span> ${chip(e.decision)}</div><div><span class="ev-k">Triggered rule</span> ${esc(e.triggered_rule)}</div><div><span class="ev-k">Rule definition</span> ${esc(e.rule_definition || '–')}</div>${obs ? `<div><span class="ev-k">Observed</span> ${obs}</div>` : ''}${e.context && e.context.length ? `<div><span class="ev-k">Context</span> ${e.context.map(esc).join(' · ')}</div>` : ''}<div><span class="ev-k">Source</span> ${esc(e.source)} · as of end of ${esc(e.as_of)} IST</div></div>`;
}

// ---------------- 2027: campaigns + detail ----------------
function renderOpsCampaigns(M) {
  $('#view').innerHTML = `<div class="card"><h3>Campaign intelligence <small>${S.ws.label}</small></h3>
    <div class="toolbar"><button class="btn o" id="addCamp27">+ New campaign</button><span class="muted">Click a campaign for its evidence, thresholds, weekly data (editable), budget balance, tasks and experiment. Every edit recalculates the decision, forecast, rankings and the Copilot’s data.</span></div>${opsTable(M)}
    <div class="note">${esc(M.observability_rule)}</div></div>
  <div class="card"><h3>Experiment thresholds in force <small>from slide 3; ranges do not overlap; minimum samples stop premature calls</small></h3><div class="tscroll"><table><thead><tr><th>Measure</th><th>SCALE</th><th>CHANGE</th><th>STOP</th><th>Minimum sample before any call</th></tr></thead><tbody>
    ${Object.entries(RG.THRESHOLDS).map(([k, t]) => `<tr><td><b>${esc(RG.KPI[k].label)}</b></td><td>${esc(t.scale)}</td><td>${esc(t.change)}</td><td>${esc(t.stop)}</td><td>${esc(t.min_sample)}</td></tr>`).join('')}</tbody></table></div>
    <div class="note">Below the minimum sample, or while an observation window is still open, the state is INSUFFICIENT DATA, never STOP. MONITOR = enough data, no rule triggered (or campaign paused).</div></div>`;
}
const UNIT = { reg_rate: ['Contacts sent', null], gsec: ['Colleges contacted', 'Colleges replied'], per_amb: ['Active ambassadors', null], tour_city: ['Round entries', null], per_reel: ['Reels posted', null], cpr: [null, null] };
function openCampaign(id) {
  S.M = RG.ops.compute(S.ws, S.ws.asOf); const M = S.M; const x = M.list.find(y => y.id === id); if (!x) return; const c = x.c; const u = UNIT[c.kpi] || [null, null];
  const tasks = S.ws.tasks.filter(t => t.campaign_id === id);
  const rows = S.ws.weekly.filter(w => w.campaign_id === id).sort((a, b) => a.week.localeCompare(b.week));
  const cols = [['spend_inr', 'Spend ₹'], ['registrations', 'Regs'], ['duplicates', 'Dups'], ['confirmed', 'Confirmed']].concat(u[0] ? [['units', u[0]]] : []).concat(u[1] ? [['units2', u[1]]] : []).concat(c.kpi === 'gsec' ? [['students', 'Students committed']] : []);
  const inTour = !$('#tour').hidden && S.tourStep != null;
  modal(`<div class="detail"><div class="modal-top"><h3>${esc(c.name)} ${chip(x.decision)}</h3><button class="btn sm ${inTour ? 'o' : 'g'}" data-close-continue>${inTour ? 'Close and continue →' : 'Close'}</button></div>
    <div class="muted">${esc(c.id)} · owner ${esc(c.owner)} · ${esc(c.start)} → ${esc(c.end)} · status ${esc(c.status)} · <span class="badge sim">SIMULATED DATA</span></div>
    ${evidenceBlock(x.evidence)}
    <div class="grid2"><div><p><b>Objective:</b> ${esc(c.objective)}<br><b>Audience:</b> ${esc(c.audience)}<br><b>Risks:</b> ${esc(c.risks || '–')}<br><b>Dependencies:</b> ${esc(c.dependencies || '–')}<br><b>Experiment:</b> ${esc(c.experiment || '–')}</p>
      <div class="tscroll"><table class="compact"><tbody><tr><td>SCALE</td><td>${esc(x.thresholds.scale)}</td></tr><tr><td>CHANGE</td><td>${esc(x.thresholds.change)}</td></tr><tr><td>STOP</td><td>${esc(x.thresholds.stop)}</td></tr><tr><td>Min. sample</td><td>${esc(x.thresholds.min_sample)}</td></tr></tbody></table></div></div>
    <div><div class="tscroll"><table class="compact"><tbody><tr><td>Allocation (festival cash)</td><td class="n">${inr(x.balance.allocation)}</td></tr><tr><td>− Posted spend to ${esc(M.asOf)}</td><td class="n">${inr(x.balance.posted_spend)}</td></tr><tr><td>− Outstanding obligations</td><td class="n">${inr(x.balance.obligations)}</td></tr><tr class="tot"><td>= Transferable</td><td class="n">${inr(x.balance.transferable)}</td></tr>
      <tr><td>Observed registrations / unique</td><td class="n">${fmt(x.registrations)} / ${fmt(x.unique_registrations)}${x.pending_registrations ? ` (+${fmt(x.pending_registrations)} pending)` : ''}</td></tr><tr><td>Confirmed (${pc(x.confirm_rate)})</td><td class="n">${fmt(x.confirmed)}</td></tr>
      <tr><td>Cost per registration</td><td class="n">${x.cpr ? inr(x.cpr) : '–'} (plan ${x.plan_cpr ? inr(x.plan_cpr) : '–'})</td></tr><tr><td>Plan registrations → attendees</td><td class="n">${fmt(x.plan_regs)} → ${fmt(x.plan_att)} (show-up ${pc(c.show)})</td></tr>
      <tr><td>Forecast attendees</td><td class="n"><b>${fmt(x.forecast_att)}</b></td></tr><tr><td colspan="2" class="muted">${esc(x.forecast_basis)}</td></tr><tr><td>Actual attendees</td><td class="n muted">not available before the fest</td></tr>
      ${c.sponsor ? `<tr><td>Sponsor cash</td><td class="n">${inr(c.sponsor.cash)}: <b>${esc(c.sponsor.status)}</b>${c.sponsor.status !== 'signed' ? ' (not secured)' : ''}</td></tr>` : ''}${c.barter ? `<tr><td>Mall barter</td><td class="n">${inr(c.barter.value)}: <b>${esc(c.barter.status)}</b>${c.barter.status !== 'signed' ? ' (not secured)' : ''}</td></tr>` : ''}</tbody></table></div></div></div>
    <h4>Edit campaign</h4><form id="campEdit" class="inline"><label>Owner <input class="cell" name="owner" value="${esc(c.owner)}"></label><label>Status <select class="cell" name="status">${['active', 'paused', 'stopped', 'planned'].map(s => `<option ${c.status === s ? 'selected' : ''}>${s}</option>`).join('')}</select></label>
      <label>Allocation ₹ <input class="cell num" type="number" name="budget_inr" value="${c.budget_inr}"></label><label>Obligations ₹ <input class="cell num" type="number" name="obligations_inr" value="${c.obligations_inr || 0}"></label><label>Plan regs <input class="cell num" type="number" name="plan_regs" value="${c.plan_regs}"></label><button class="btn sm o">Save campaign</button></form>
    <h4>Weekly performance <small>simulated records; a row counts only once observable (dates shown)</small></h4><div class="tscroll"><table class="compact" id="wkTable"><thead><tr><th>Week of</th><th>Observable</th>${cols.map(([, l]) => `<th class="n">${l}</th>`).join('')}<th></th></tr></thead><tbody>
      ${rows.map(r => { const o = RG.ops.observability(r, c); const st = o.activity_on > M.asOf ? `<span class="pill fut">after ${esc(M.asOf)}</span>` : o.result_on > M.asOf ? `<span class="pill pend">results ${esc(o.result_on)}</span>` : `<span class="pill ok">yes</span>`;
        return `<tr data-wid="${esc(r.id)}"><td>${esc(r.week)}</td><td>${st}<div class="muted">activity ${esc(o.activity_on)}, results ${esc(o.result_on)}</div></td>${cols.map(([f]) => `<td><input class="cell num" type="number" data-f="${f}" value="${r[f] ?? 0}"></td>`).join('')}<td><button class="btn sm" data-save-week>Save</button></td></tr>`; }).join('') || `<tr><td colspan="${cols.length + 3}" class="muted">No data yet.</td></tr>`}</tbody></table></div>
    <div class="toolbar"><input type="date" class="cell" id="newWeek" style="width:160px" value="${weekStart(S.ws.asOf)}"><button class="btn sm g" id="addWeek" data-cid="${esc(id)}">Add week</button></div>
    <h4>Related tasks</h4>${tasks.length ? tasks.map(t => `<div class="next"><b>${esc(t.title)}</b> <span class="muted">· ${esc(t.owner)} · due ${esc(t.due)} · ${statusLabel(t.status)}</span></div>`).join('') : '<div class="muted">No tasks linked.</div>'}
    <div class="toolbar"><button class="btn sm o" data-new-task-for="${esc(id)}">+ Task for this campaign</button><button class="btn sm g" data-ask="${esc(askFor(x))}">Ask Copilot</button><button class="btn ${inTour ? 'o' : 'g'}" data-close-continue>${inTour ? 'Close and continue →' : 'Close'}</button></div></div>`);
  $('#campEdit').onsubmit = async e => { e.preventDefault(); const f = Object.fromEntries(new FormData(e.target)); const alloc = Number(f.budget_inr) || 0, ob = Math.max(0, Number(f.obligations_inr) || 0);
    const lp = x.ledger_balance.posted_spend; if (alloc < lp + ob) { toast(`Allocation cannot be below posted spend on the latest ledger (${esc(M.ledger.as_of)}) + obligations (${inr(lp + ob)}).`); return; }
    Object.assign(c, { owner: f.owner, status: f.status, budget_inr: alloc, obligations_inr: ob, plan_regs: Number(f.plan_regs) || 0 }); await commit('campaign updated', `${c.name}: ${f.status}, ${f.owner}, allocation ₹${alloc}, obligations ₹${ob}, plan ${f.plan_regs}`); openCampaign(id); toast('Campaign saved; analytics recalculated'); };
}

// ---------------- 2027: simulator ----------------
const SIM_GROUPS = [['Budget and core', ['budget_limit', 'core_haircut', 'retarget_share', 'retarget_inr']], ['1 · Past-visitor win-back', ['past_visitors', 'past_reg_rate', 'past_inr', 'past_show']], ['2 · GSec contingents', ['colleges', 'college_confirm', 'group_size', 'gsec_inr', 'gsec_show']],
  ['3 · Campus ambassadors', ['ambassadors', 'regs_per_amb', 'amb_inr', 'amb_show']], ['4 · City Tour', ['tour_cities', 'entries_per_city', 'tour_reg_rate', 'tour_show', 'tour_sponsor_secured', 'tour_fallback_entries', 'tour_festival_cash']], ['5 · Creator reels', ['creators', 'regs_per_reel', 'reel_show']],
  ['Overlap and capacity', ['overlap', 'outstation_share', 'beds_per_night', 'bed_use', 'stay_two_nights', 'stay_fri_only', 'stay_sat_only', 'venue_capacity']]];
const pickAssump = A => Object.fromEntries(Object.keys(RG.PRESETS.base).filter(k => k !== 'label').map(k => [k, A[k]]));
function renderSimulator() {
  if (!S.sim) S.sim = { ...S.ws.assumptions };
  const before = RG.plan.model(S.ws.assumptions), after = RG.plan.model(S.sim);
  const changed = Object.keys(RG.PRESETS.base).filter(k => k !== 'label' && S.sim[k] !== S.ws.assumptions[k]);
  const drivers = changed.map(k => { const one = RG.plan.model({ ...S.ws.assumptions, [k]: S.sim[k] }); return [k, one.funnel.projected_attendees - before.funnel.projected_attendees, one.budget.festival_cash - before.budget.festival_cash]; }).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
  const sc = RG.plan.scenarios(capOf(S.sim));
  const row = (l, f, money) => { const a = f(before), b = f(after), d = b - a; return `<tr><td>${l}</td><td class="n">${money ? inr(a) : fmt(a)}</td><td class="n"><b>${money ? inr(b) : fmt(b)}</b></td><td class="n ${d > 0 ? 'good' : d < 0 ? 'bad' : ''}">${d ? (d > 0 ? '+' : '') + (money ? inr(d) : fmt(d)) : '–'}</td></tr>`; };
  const LG = S.M.ledger; const fromOpts = S.M.list.map(x => `<option value="${x.id}">${esc(x.name)}: ${LG.historical ? `${inr(x.balance.transferable)} on ${esc(S.ws.asOf)} · ${inr(x.ledger_balance.transferable)} on the ledger` : `${inr(x.balance.transferable)} transferable`}</option>`).join(''); const toOpts = S.M.list.map(x => `<option value="${x.id}">${esc(x.name)}</option>`).join('');
  $('#view').innerHTML = `<div class="row r2e"><div class="card"><h3>Assumptions <small>edit any input; results follow the documented model in engine.js</small></h3>
    <div class="toolbar">${['downside', 'base', 'stretch'].map(k => `<button class="btn sm ${k === 'base' ? 'o' : 'g'}" data-preset="${k}">Load ${k}</button>`).join('')}<button class="btn sm g" data-preset="saved">Back to saved plan</button></div>
    ${SIM_GROUPS.map(([g, ks]) => `<fieldset><legend>${g}</legend>${ks.map(k => `<label class="as"><span>${esc(RG.ASSUMPTION_META[k][0])}<small>${esc(RG.ASSUMPTION_META[k][1])}</small></span><input class="cell num ${S.sim[k] !== S.ws.assumptions[k] ? 'chg' : ''}" type="number" step="any" data-as="${k}" value="${S.sim[k]}"></label>`).join('')}</fieldset>`).join('')}</div>
  <div><div class="card"><h3>Before → after</h3><table><thead><tr><th></th><th class="n">Saved plan</th><th class="n">This scenario</th><th class="n">Change</th></tr></thead><tbody>
    ${row('Gross registrations', m => m.funnel.gross_registrations)}${row('− Duplicate registrations', m => m.funnel.duplicate_registrations)}${row('Unique registrations', m => m.funnel.unique_registrations)}${row('Confirmed registrations', m => m.funnel.confirmed_registrations)}
    ${row('Attendees before overlap', m => m.funnel.projected_attendees_before_overlap)}${row('− Overlap', m => m.funnel.overlap_attendees)}${row('− Bed cap', m => m.funnel.capacity_cut)}${row('<b>Projected attendees</b>', m => m.funnel.projected_attendees)}
    ${row('Busiest-night beds used', m => Math.max(m.capacity.night_fri, m.capacity.night_sat))}${row('Festival cash', m => m.budget.festival_cash, true)}${row('Contingency vs limit', m => m.budget.contingency, true)}${row('Cash per attendee', m => m.budget.cost_per_attendee, true)}</tbody></table>
    <div class="note">${after.budget.contingency < 0 ? '<b class="bad">Over the budget limit.</b> ' : ''}${after.funnel.projected_attendees < 3000 ? '<b class="bad">Below the 3,000 commitment.</b> ' : ''}${after.capacity.venue_ok ? '' : '<b class="bad">Busiest day exceeds venue capacity.</b>'}</div>
    <h4>What drove the change</h4>${drivers.length ? `<table class="compact"><tbody>${drivers.map(([k, d, b]) => `<tr><td>${esc(RG.ASSUMPTION_META[k][0])}: ${S.ws.assumptions[k]} → <b>${S.sim[k]}</b></td><td class="n ${d > 0 ? 'good' : d < 0 ? 'bad' : ''}">${d > 0 ? '+' : ''}${fmt(d)} attendees</td><td class="n">${b ? (b > 0 ? '+' : '') + inr(b) : ''}</td></tr>`).join('')}</tbody></table>` : '<div class="muted">No change yet. Edit an assumption.</div>'}
    <div class="toolbar"><button class="btn o" id="saveSim" ${changed.length ? '' : 'disabled'}>Save as plan assumptions…</button></div></div>
    <div class="card"><h3>Downside / base / stretch <small>with this scenario’s capacity settings</small></h3><table><thead><tr><th></th>${['downside', 'base', 'stretch'].map(k => `<th class="n">${k}</th>`).join('')}</tr></thead><tbody>
      ${[['Unique registrations', m => m.funnel.unique_registrations], ['Projected attendees', m => m.funnel.projected_attendees], ['Bed cap', m => (m.funnel.capacity_cut ? -m.funnel.capacity_cut : 0)], ['Festival cash', m => inr(m.budget.festival_cash)], ['City Tour cities with sponsor', m => m.ideas.tour.full_cities]].map(([l, f]) => `<tr><td>${l}</td>${['downside', 'base', 'stretch'].map(k => `<td class="n">${typeof f(sc[k]) === 'string' ? f(sc[k]) : fmt(f(sc[k]))}</td>`).join('')}</tr>`).join('')}</tbody></table>
      <div class="note">Downside: sponsors fail (campus fallback rounds), weaker conversion and a 75% core carry-over. Stretch is capped by the busiest night, not by beds × nights.</div></div>
    <div class="card"><h3>Evaluate a budget reallocation <small>before applying it</small></h3>${LG.historical ? `<div class="reject" id="histNote"><b>Historical snapshot (end of ${esc(S.ws.asOf)}): preview only.</b> Transfers are saved against the latest posted ledger (${esc(LG.as_of)}). Switch to ${esc(LG.as_of)} to apply one.</div>` : ''}<div class="note">Transferable = allocation − posted spend − outstanding obligations. The preview re-runs the same engine on a copy at the selected date; Apply reloads the saved workspace and re-checks funds against the latest posted ledger (${esc(LG.as_of)}) before saving.</div><form id="realloc" class="inline"><label>From <select class="cell" name="from">${fromOpts}</select></label><label>To <select class="cell" name="to">${toOpts}</select></label><label>Amount ₹ <input class="cell num" type="number" name="amount" value="10000"></label><button class="btn sm o">Preview</button></form><div id="reallocOut"></div></div></div></div>`;
  const f = $('#realloc'); f.from.value = 'K2'; f.to.value = 'W1';
}

// ---------------- 2027: tasks ----------------
function renderTasks(M) {
  const F = S.filters; const camps = Object.fromEntries(S.ws.campaigns.map(c => [c.id, c.name]));
  const owners = [...new Set(S.ws.tasks.map(t => t.owner).concat(S.ws.campaigns.map(c => c.owner)).filter(Boolean))].sort();
  const vis = S.ws.tasks.filter(t => (!F.owner || t.owner === F.owner) && (!F.campaign || t.campaign_id === F.campaign) && (!F.overdue || (t.status !== 'done' && t.due && t.due < M.asOf)));
  const col = ([k, title]) => { const items = vis.filter(t => (t.status || 'todo') === k).sort((a, b) => String(a.due || '9').localeCompare(String(b.due || '9')));
    return `<div class="col"><h4>${title} <span class="pill">${items.length}</span></h4>${items.map(t => { const od = t.status !== 'done' && t.due && t.due < M.asOf; const dep = t.campaign_id && M.list.find(x => x.id === t.campaign_id);
      return `<div class="task ${od ? 'od' : ''}" data-tid="${esc(t.id)}"><div class="t">${esc(t.title)} ${t.source === 'copilot' ? '<span class="ai">from Copilot</span>' : ''}</div>
      <div class="meta">${esc(t.owner || 'unassigned')} · due <span class="${od ? 'overdue' : ''}">${esc(t.due || '–')}${od ? ' (overdue)' : ''}</span> · <span class="pri ${esc(t.priority)}">${esc(t.priority || 'medium')}</span></div>
      ${dep ? `<div class="meta">Campaign: <a href="#" data-open-camp="${dep.id}">${esc(dep.name)}</a> ${chip(dep.decision)}</div>` : ''}
      ${t.description ? `<div class="muted">${esc(t.description)}</div>` : ''}${t.expected_impact ? `<div class="muted">Impact: ${esc(t.expected_impact)}</div>` : ''}${t.completion_criteria ? `<div class="muted">Done when: ${esc(t.completion_criteria)}</div>` : ''}
      <div class="toolbar">${STATUS.filter(s => s[0] !== k).map(s => `<button class="btn xs g" data-set-status="${s[0]}">${s[0] === 'done' ? 'Complete' : k === 'done' && s[0] === 'todo' ? 'Reopen' : s[1]}</button>`).join('')}<button class="btn xs g" data-edit-task>Edit</button><button class="btn xs r" data-del-task>Delete</button></div></div>`; }).join('') || '<div class="muted">Nothing here.</div>'}</div>`; };
  const open = S.ws.tasks.filter(t => t.status !== 'done'), overdue = open.filter(t => t.due && t.due < M.asOf).length;
  $('#view').innerHTML = `<div class="toolbar"><button class="btn o" id="addTask">+ New task</button>
    <select class="cell" id="fOwner" style="width:auto"><option value="">All owners</option>${owners.map(o => `<option ${F.owner === o ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>
    <select class="cell" id="fCamp" style="width:auto"><option value="">All campaigns</option>${S.ws.campaigns.map(c => `<option value="${c.id}" ${F.campaign === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
    <label class="muted"><input type="checkbox" id="fOverdue" ${F.overdue ? 'checked' : ''}> overdue only</label>
    <span class="muted">${open.length} open · <b class="${overdue ? 'bad' : ''}">${overdue} overdue</b> as of ${M.asOf}</span><span style="flex:1"></span><button class="btn sm r" id="resetDemo">Reset demo workspace</button></div>
    <div class="board four">${STATUS.map(col).join('')}</div>`;
}
function taskForm(t = {}) {
  const camps = S.ws.campaigns.map(c => `<option value="${esc(c.id)}" ${t.campaign_id === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('');
  const owners = [...new Set(S.ws.campaigns.map(c => c.owner))];
  modal(`<h3>${t.id ? 'Edit task' : 'New task'}</h3><form id="taskForm" class="grid2f"><label class="full">Title<input class="cell" name="title" required value="${esc(t.title || '')}"></label>
    <label>Owner<input class="cell" name="owner" value="${esc(t.owner || '')}" list="owners"><datalist id="owners">${owners.map(o => `<option value="${esc(o)}">`).join('')}</datalist></label>
    <label>Due date<input class="cell" type="date" name="due" value="${esc(t.due || addDays(S.ws.asOf, 7))}"></label>
    <label>Priority<select class="cell" name="priority">${['high', 'medium', 'low'].map(p => `<option ${(t.priority || 'medium') === p ? 'selected' : ''}>${p}</option>`).join('')}</select></label>
    <label>Status<select class="cell" name="status">${STATUS.map(([v, l]) => `<option value="${v}" ${(t.status || 'todo') === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    <label class="full">Campaign<select class="cell" name="campaign_id"><option value="">(none)</option>${camps}</select></label>
    <label class="full">Description<textarea class="cell" name="description" rows="2">${esc(t.description || '')}</textarea></label>
    <label>Expected impact<input class="cell" name="expected_impact" value="${esc(t.expected_impact || '')}"></label><label>Supporting metric<input class="cell" name="supporting_metric" value="${esc(t.supporting_metric || '')}"></label>
    <label class="full">Completion criteria<input class="cell" name="completion_criteria" value="${esc(t.completion_criteria || '')}"></label>
    <div class="toolbar full"><button class="btn o" type="submit">Save task</button><button class="btn g" type="button" data-close>Cancel</button></div></form>`);
  $('#taskForm').onsubmit = async e => { e.preventDefault(); const f = Object.fromEntries(new FormData(e.target)); const row = { ...t, ...f, id: t.id || uid('TK-'), campaign_id: f.campaign_id || null, source: t.source || 'manual', updated_at: new Date().toISOString() };
    const i = S.ws.tasks.findIndex(x => x.id === row.id); if (i >= 0) S.ws.tasks[i] = row; else S.ws.tasks.push(row); closeModal(); await commit(t.id ? 'task updated' : 'task created', row.title); toast('Task saved'); };
}

// ---------------- 2027: plan & assumptions ----------------
function renderPlan(M) {
  const P = M.plan, A = S.ws.assumptions;
  $('#view').innerHTML = `<div class="row r2"><div class="card"><h3>Gross-to-net funnel <small>base plan, every step computed</small></h3><table><tbody>
    <tr><td>Core: kept 2025 channels + retargeting registrations</td><td class="n">${fmt(P.core.registrations)}</td></tr>${Object.values(P.ideas).map(i => `<tr><td>${esc(i.name)}: ${fmt(i.reach)} ${esc(i.reach_label)}</td><td class="n">${fmt(i.regs)}</td></tr>`).join('')}
    <tr class="tot"><td>Gross registrations</td><td class="n">${fmt(P.funnel.gross_registrations)}</td></tr><tr><td>− Duplicates (${pc(A.overlap)} of new-initiative registrations)</td><td class="n">−${fmt(P.funnel.duplicate_registrations)}</td></tr>
    <tr class="tot"><td>Unique registrations</td><td class="n">${fmt(P.funnel.unique_registrations)}</td></tr><tr><td>Confirmed (2025 rate ${pc(RG.H25.reg_to_confirmed)})</td><td class="n">${fmt(P.funnel.confirmed_registrations)}</td></tr>
    <tr><td>Attendees before overlap (each line × its 2025 show-up) + ${fmt(P.core.walkins)} walk-ins</td><td class="n">${fmt(P.funnel.projected_attendees_before_overlap)}</td></tr><tr><td>− Overlap</td><td class="n">−${fmt(P.funnel.overlap_attendees)}</td></tr><tr><td>− Busiest-night bed cap</td><td class="n">−${fmt(P.funnel.capacity_cut)}</td></tr>
    <tr class="tot"><td>Projected verified attendees</td><td class="n">${fmt(P.funnel.projected_attendees)}</td></tr><tr><td>Registered → attended (excl. walk-ins)</td><td class="n">${pc(P.funnel.registered_to_attended_excl_walkins)}</td></tr><tr><td>Commitment (5% buffer, nearest 100)</td><td class="n"><b>${fmt(P.commit_target)}</b></td></tr></tbody></table></div>
  <div class="card"><h3>Prioritisation <small>score = base attendees × confidence ÷ effort</small></h3><table><thead><tr><th>Initiative</th><th class="n">Attendees</th><th class="n">Confidence</th><th class="n">Effort (1–5)</th><th class="n">Score</th><th class="n">Cash/attendee</th></tr></thead><tbody>
    ${Object.entries(P.scores).sort((a, b) => b[1].score - a[1].score).map(([k, s]) => `<tr><td>${esc(P.ideas[k].name)}</td><td class="n">${fmt(s.attendees)}</td><td class="n">${s.confidence}</td><td class="n">${s.effort}</td><td class="n"><b>${fmt(s.score)}</b></td><td class="n">${s.cash_per_attendee ? inr(s.cash_per_attendee) : '₹0 (sponsor)'}</td></tr>`).join('')}</tbody></table>
    <div class="note">Confidence: share of the estimate backed by 2025 data (0.8 = channel exists in 2025 with the same mechanic; 0.25 = new and sponsor-dependent). Effort: 1 = days of one owner’s time, 5 = a 12-city tour. Attribution in 2025 is a recorded source, not proof of causal lift, so these are ranked bets, not guaranteed increments.</div></div></div>
  <div class="row r2"><div class="card"><h3>Budget reconciliation <small>only festival cash counts against ${inr(A.budget_limit)}</small></h3><table><tbody>${P.budget.lines.map(l => `<tr><td>${esc(l.line)} <span class="muted">${l.type}</span></td><td class="n">${inr(l.inr)}</td></tr>`).join('')}
    <tr class="tot"><td>Festival cash planned</td><td class="n">${inr(P.budget.festival_cash)}</td></tr><tr><td>Contingency to limit</td><td class="n">${inr(P.budget.contingency)}</td></tr><tr><td>Spent to date (simulated)</td><td class="n">${inr(M.budget.spent)}</td></tr><tr><td>Committed, not yet spent</td><td class="n">${inr(M.budget.committed_not_spent)}</td></tr>
    <tr><td colspan="2"><b>City Tour funding: assumed by the plan vs signed in the simulation</b></td></tr><tr><td>Festival cash (inside the ₹3L)</td><td class="n">${inr(M.funding.festival_cash)}</td></tr><tr><td>Sponsor cash: assumed (${M.funding.cities_assumed} cities × ₹20k) / signed</td><td class="n">${inr(M.funding.sponsor_cash_assumed)} / <b>${inr(M.funding.sponsor_cash_signed)}</b></td></tr><tr><td>Mall barter: assumed (${M.funding.cities_assumed} cities × ₹15k) / signed</td><td class="n">${inr(M.funding.mall_barter_assumed)} / <b>${inr(M.funding.mall_barter_signed)}</b></td></tr><tr><td>Signed cities</td><td class="n">${esc(M.funding.cities_signed.join(', ') || 'none')}</td></tr><tr><td>Not signed</td><td class="n">${esc(M.funding.not_signed.join('; ') || 'none')}</td></tr><tr><td>Reel sponsor income expected (not secured)</td><td class="n">${inr(P.budget.third_party.reel_sponsor_income_expected)}</td></tr><tr><td>Free passes (in kind)</td><td class="n">${fmt(P.budget.in_kind_free_passes)}</td></tr>

    <div class="note">Fallback if City Tour sponsors fail: all 12 cities run as campus rounds on the same ₹60k festival cash (${fmt(A.tour_fallback_entries)} entries each). City Tour attendees fall from ${fmt(P.ideas.tour.att)} to ${fmt(RG.plan.model({ ...A, tour_sponsor_secured: 0 }).ideas.tour.att)}; total ${fmt(RG.plan.model({ ...A, tour_sponsor_secured: 0 }).funnel.projected_attendees)}.</div></div>
  <div class="card"><h3>Capacity, night by night</h3><table><tbody><tr><td>Outstation guests (GSec + Tour + Ambassadors, after overlap × ${pc(A.outstation_share)})</td><td class="n">${fmt(P.capacity.outstation_guests)}</td></tr>
    <tr><td>Fri 26 Mar night</td><td class="n">${fmt(P.capacity.night_fri)} / ${fmt(A.beds_per_night)}</td></tr><tr><td>Sat 27 Mar night (busiest)</td><td class="n">${fmt(P.capacity.night_sat)} / ${fmt(A.beds_per_night)}</td></tr><tr><td>Max guests the busiest night allows</td><td class="n">${fmt(P.capacity.max_guests_by_peak_night)}</td></tr>
    <tr><td>Busiest day on campus (${pc(A.peak_day_share)} of attendees)</td><td class="n">${fmt(P.capacity.peak_day_visitors)} / ${fmt(A.venue_capacity)}</td></tr></tbody></table><div class="note">${esc(P.capacity.note)} Old figure: 1,200 × 3 ÷ 2 = 1,800 guests; night by night the limit is ${fmt(P.capacity.max_guests_by_peak_night)}.</div>
    <h3 style="margin-top:12px">Audience: addressable → reachable → leads → registrations</h3><table class="compact"><tbody><tr><td>Addressable</td><td>students of 6,150 colleges in WB + 5 states (AISHE 2022-23, W) + Kolkata</td></tr><tr><td>Reachable (plan)</td><td>${fmt(A.past_visitors)} past visitors, ${fmt(A.colleges)} colleges, ${fmt(A.ambassadors)} ambassadors, ${fmt(A.tour_cities)} cities × ${fmt(A.entries_per_city)} entries, ${fmt(A.creators)} reels</td></tr><tr><td>Identified leads needed</td><td>${fmt(P.funnel.identified_leads_needed)} (2025: 77.3% of leads registered, D)</td></tr><tr><td>Unique registrations</td><td>${fmt(P.funnel.unique_registrations)}</td></tr></tbody></table></div></div>`;
}

// ---------------- 2025 historical ----------------
function renderHistOverview(M) {
  const t = M.target || {}, T = M.tot; const pre = M.phase === 'pre';
  const bn = M.list.filter(x => x.bottleneck).sort((a, b) => a.bottleneck.ratio - b.bottleneck.ratio).slice(0, 3);
  $('#view').innerHTML = `<div class="row r4">
    ${pre ? tile('Verified attendees', '0', `fest not started · estimate ${fmt(M.proj.projected_visitors)} (${M.proj.confidence} confidence, not actual)`, 'h_visitors') : tile('Verified external attendees', fmt(T.visitors), `${bar(T.visitors, t.visitors_goal, T.visitors >= t.visitors_goal ? 'good' : 'warn')}<b>${pc(M.target_achievement)}</b> of ${fmt(t.visitors_goal)} goal · ${fmt(T.unattributed_visitors)} unattributed`, 'h_visitors')}
    ${tile('Unique registered people', fmt(T.registrations), `${bar(T.registrations, t.registration_goal, 'neutral')}${pc(div(T.registrations, t.registration_goal))} of ${fmt(t.registration_goal)} · ${fmt(T.confirmed_registrations)} confirmed`, 'h_regs')}
    ${tile('Identified external people', fmt(T.identified), `${bar(T.identified, t.identified_goal, 'neutral')}${pc(div(T.identified, t.identified_goal))} of ${fmt(t.identified_goal)} goal`)}
    ${tile('Net marketing spend', inr(T.spend), `${bar(T.spend, t.budget_inr, 'neutral')}of ${inr(t.budget_inr)} approved · debits ${inr(T.debits)} − credits ${inr(T.credits)}`, 'h_spend')}</div>
  <div class="row r4">${tile('Confirmed registrant show-up', pre ? '–' : pc(T.rates.confirmed_showup), pre ? 'available after the fest' : `${fmt(T.confirmed_attended)} of ${fmt(T.confirmed_people)} confirmed people attended`)}
    ${tile('Cost per verified attendee', pre ? '–' : '₹' + (M.cost_per_verified_attendee || 0).toFixed(2), pre ? '' : `attributed only: ₹${(M.cost_per_attributed_attendee || 0).toFixed(2)}`, 'h_cpa')}
    ${tile('Registered → attended', pre ? '–' : pc(T.rates.reg_to_visit), pre ? '' : 'attendees ÷ unique registered people (includes walk-ins)')}${tile('Target version in force', esc(t.version || '–'), `${inr(t.budget_inr)} budget · ${fmt(t.visitors_goal)} attendance goal`)}</div>
  <div class="row r2"><div class="card"><h3>Funnel <small>distinct external people, end of ${M.asOf} IST</small></h3><div class="chart-box"><canvas id="cFunnel"></canvas></div>
      <div class="note">Anonymous counts (not people): ${fmt(T.impressions)} impressions → ${fmt(T.clicks)} clicks → ${fmt(T.sessions)} sessions → ${fmt(T.reg_starts)} form starts. Summed platform reach (${fmt(T.reach_reported_sum)}) is not unique people.</div></div>
    <div class="card"><h3>Campaign performance <small>recorded check-in attribution</small></h3>${histTable(M)}</div></div>
  <div class="card"><h3>Largest funnel bottlenecks</h3>${bn.length ? bn.map(x => `<div class="decision"><b>${esc(x.c.name)}: ${x.bottleneck.label}</b> ${pc(x.bottleneck.rate)} vs ${pc(x.bottleneck.portfolio)} portfolio ${chip(x.rec.call)}</div>`).join('') : '<div class="muted">None at this date.</div>'}</div>`;
  const F = [T.identified, T.registrations, T.confirmed_registrations, pre ? 0 : T.visitors];
  chart('cFunnel', { type: 'bar', data: { labels: ['Identified people', 'Registered people', 'Confirmed registrations', pre ? 'Attendees (none yet)' : 'Verified attendees'], datasets: [{ data: F, backgroundColor: ['#0D3B66', '#1E5288', '#E2602B', '#F4A81D'] }] },
    options: { indexAxis: 'y', maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { x: { grid: { color: '#eee' } }, y: { grid: { display: false } } } } });
}
function histTable(M) {
  const pre = M.phase === 'pre';
  return `<div style="overflow-x:auto"><table><thead><tr><th>Campaign</th><th class="n">Spend</th><th class="n">Reg. people</th><th class="n">Confirmed</th><th class="n">Attendees</th><th class="n">₹/attendee</th><th class="n">Reg→attend</th><th class="n">Conf→attend</th><th>Call</th></tr></thead><tbody>
  ${M.list.map(x => `<tr><td><b>${esc(x.c.name)}</b><div class="muted">${esc(x.c.owner || '')}</div></td><td class="n">${inr(x.spend)}</td><td class="n">${fmt(x.registrations)}</td><td class="n">${fmt(x.confirmed)}</td><td class="n">${pre ? '–' : fmt(x.visitors)}</td><td class="n">${pre ? '–' : inr(x.cpv)}</td><td class="n">${pc(x.rates.reg_to_visit)}</td><td class="n">${pc(x.rates.confirmed_to_visit)}</td><td>${chip(x.rec.call)}<div class="reason">${x.rec.reasons.map(esc).join(' · ')}</div></td></tr>`).join('')}
  <tr class="tot"><td>Unattributed (walk-ins)</td><td class="n">–</td><td class="n">–</td><td class="n">–</td><td class="n">${pre ? '–' : fmt(M.tot.unattributed_visitors)}</td><td colspan="4" class="muted">no campaign on the check-in; not proof of zero acquisition cost</td></tr></tbody></table></div>`;
}
function renderHistDiagnose(M) {
  const st = Object.keys(RG.STAGES);
  $('#view').innerHTML = `<div class="card"><h3>Where each campaign leaks <small>stage conversion vs portfolio; red = 15%+ below</small></h3><div style="overflow-x:auto"><table><thead><tr><th>Campaign</th>${st.map(s => `<th class="n">${RG.STAGES[s]}</th>`).join('')}<th>Bottleneck</th></tr></thead><tbody>
    ${M.list.map(x => `<tr><td><b>${esc(x.c.name)}</b></td>${st.map(s => { const a = x.rates[s], b = M.portfolio[s]; return `<td class="n ${a != null && b ? (a / b < 0.85 ? 'stage-low' : a / b > 1.15 ? 'stage-high' : '') : ''}">${pc(a)}</td>`; }).join('')}<td>${x.bottleneck ? esc(x.bottleneck.label) : '<span class="muted">none</span>'}</td></tr>`).join('')}
    <tr class="tot"><td>Portfolio</td>${st.map(s => `<td class="n">${pc(M.portfolio[s])}</td>`).join('')}<td></td></tr></tbody></table></div>
    <div class="note">The first three stages use anonymous platform counts, so they show direction, not individual conversion. The data does not record why any person did not attend.</div></div>
  <div class="card"><h3>Last 7 days vs previous 7 <small>to ${M.asOf}</small></h3><table><thead><tr><th>Campaign</th><th class="n">Regs prev</th><th class="n">Regs last</th><th class="n">Spend prev</th><th class="n">Spend last</th></tr></thead><tbody>${M.list.map(x => `<tr><td>${esc(x.c.name)}</td><td class="n">${fmt(x.prev7.regs)}</td><td class="n">${fmt(x.last7.regs)}</td><td class="n">${inr(x.prev7.spend)}</td><td class="n">${inr(x.last7.spend)}</td></tr>`).join('')}</tbody></table></div>`;
}
function renderHistCampaigns(M) {
  $('#view').innerHTML = `<div class="card"><h3>2025 campaigns <small>read-only source records</small></h3><table><thead><tr><th>ID</th><th>Name</th><th>Channel</th><th>Owner</th><th>Audience</th><th>Objective</th><th>Planned</th></tr></thead><tbody>
    ${S.hist.campaigns.map(c => `<tr><td>${esc(c.id)}</td><td><b>${esc(c.name)}</b></td><td>${esc(c.channel)}</td><td>${esc(c.owner)}</td><td>${esc(c.audience)}</td><td>${esc(c.objective)}</td><td>${esc(String(c.planned_start).slice(0, 10))} → ${esc(String(c.planned_end).slice(0, 10))}</td></tr>`).join('')}</tbody></table>
    <div class="note">Two attribution views: <b>check-in campaign</b> (used for the benchmarks) and <b>registration campaign</b>. They agree in this dataset: ${M.list.map(x => `${esc(x.c.name)} ${fmt(x.visitors)}/${fmt(x.visitors_by_reg_campaign)}`).join(', ')}.</div></div>${'<div class="card"><h3>Performance</h3>' + histTable(M) + '</div>'}`;
}
function renderHistData(M) {
  const st = S.hist.source_stats || {};
  const B = [['2025-03-14', [2329, 1506, 1255, 0, 189575]], ['2025-03-15', [2393, 1562, 1279, 0, 189575]], ['2025-04-11', [3500, 2800, 2500, 0, 276500]], ['2025-04-12', [3580, 2800, 2500, 1430, 276500]], ['2025-04-20', [3625, 2800, 2500, 2050, 274000]]];
  const rows = B.map(([d, w]) => { const t = RG.hist.compute(S.hist, d).tot; const g = [t.identified, t.registrations, t.confirmed_registrations, t.visitors, t.spend]; const ok = g.every((v, i) => v === w[i]);
    return `<tr><td>${d}</td>${g.map((v, i) => `<td class="n">${i === 4 ? inr(v) : fmt(v)}</td>`).join('')}<td>${ok ? '<span class="chip scale">MATCH</span>' : '<span class="chip stop">DIFF</span>'}</td></tr>`; }).join('');
  $('#view').innerHTML = `<div class="row r2"><div class="card"><h3>Benchmark verification <small>computed live by the engine vs independently calculated values</small></h3><table><thead><tr><th>As of</th><th class="n">Identified</th><th class="n">Registered</th><th class="n">Confirmed</th><th class="n">Attendees</th><th class="n">Net spend</th><th></th></tr></thead><tbody>${rows}</tbody></table>
    <div class="note">The same checks run as automated tests (tests/run.mjs, 49 checks).</div>
    <h3 style="margin-top:14px">Downloads</h3><p><a class="btn sm o" href="data/source/Attendee_Dataset_RISA_2025.xlsx" download>Original source file (.xlsx)</a> <a class="btn sm g" href="data/seed.json" download>Deduplicated records used by the app (.json)</a></p></div>
  <div class="card"><h3>Deduplication and identity rules</h3><table class="compact"><thead><tr><th>Table</th><th class="n">Source rows</th><th class="n">Unique IDs</th><th class="n">Import copies removed</th></tr></thead><tbody>${Object.entries(st).filter(([, v]) => v && v.source_rows != null).map(([k, v]) => `<tr><td>${esc(k)}</td><td class="n">${fmt(v.source_rows)}</td><td class="n">${fmt(v.unique_ids)}</td><td class="n">${fmt(v.duplicate_rows_removed)}</td></tr>`).join('')}</tbody></table>
    <p class="muted">People by type: ${Object.entries(st.person_types || {}).map(([k, v]) => `${esc(k)} ${fmt(v)}`).join(' · ')} (only external count). Check-ins: ${Object.entries(st.checkin_results || {}).map(([k, v]) => `${esc(k)} ${fmt(v)}`).join(' · ')} (only admitted/verified count). Vendor credits: ${fmt(st.credit_rows)} rows, ${inr(st.credit_total)}.</p></div></div>
  <div class="card"><h3>Data dictionary <small>metric definitions used everywhere (dashboard, Copilot, tests)</small></h3><table class="compact"><tbody>
    ${[['Snapshot', 'End of the selected day in Asia/Kolkata. Records with timestamps after it are ignored (no future leakage).'], ['Identified external people', 'Distinct person_id, person_type = external, first_seen_at ≤ snapshot.'], ['Unique registered people', 'Distinct external person_id with registered_at ≤ snapshot.'], ['Confirmed registrations', 'Registrations whose latest status version (effective_at ≤ snapshot, ties by history_id) is confirmed.'], ['Verified external attendees', 'Distinct external person_id with an admitted AND verified check-in ≤ snapshot. Repeat admissions and both days count once.'], ['Unattributed attendees', 'Verified attendees with no campaign on any check-in (walk-ins).'], ['Net marketing spend', 'Σ marketing_spend_inr (debits − credits, posted date ≤ snapshot); drafts excluded at source; repeated activity_id counted once.'], ['Target version', 'Latest target row with effective_at ≤ snapshot (₹2.4L / 1,800 before 15 Mar; ₹3L / 2,200 from 15 Mar).'], ['Attribution', 'Campaign recorded on the check-in (source relationship, not causal proof). Registration-campaign attribution shown for comparison.'], ['Impressions, clicks, sessions, reach', 'Anonymous daily counts, never treated as unique people.'], ['Confirmed show-up', 'Confirmed people who attended ÷ confirmed people (1,925 ÷ 2,500 = 77%).'], ['Registered → attended', 'Attendees ÷ unique registered people, per campaign (e.g. College Partnerships 385 ÷ 450 = 85.6%).']].map(([a, b]) => `<tr><td><b>${a}</b></td><td>${b}</td></tr>`).join('')}</tbody></table></div>`;
}

// ---------------- modal, events ----------------
function modal(html) { $('#modalCard').innerHTML = html; $('#modal').hidden = false; wrapTables($('#modalCard')); }
function closeModal() { $('#modal').hidden = true; }
$('#modal').addEventListener('click', e => { if (e.target.id === 'modal' || e.target.dataset.close != null) closeModal(); });
document.addEventListener('change', e => {
  const el = e.target;
  if (el.dataset.as) { const v = Number(el.value); if (isFinite(v) && v !== S.sim[el.dataset.as]) { S.sim[el.dataset.as] = v; setTimeout(renderSimulator, 0); } return; }
  if (el.id === 'fOwner') { S.filters.owner = el.value; render(); } if (el.id === 'fCamp') { S.filters.campaign = el.value; render(); } if (el.id === 'fOverdue') { S.filters.overdue = el.checked; render(); }
  if (el.id === 'asof' && el.value) { if (S.env === 'ops2027') { S.ws.asOf = el.value; WSStore.save(S.ws); } else S.histAsOf = el.value; render(); }
});
document.addEventListener('submit', async e => {
  if (e.target.id === 'realloc') { e.preventDefault(); const f = e.target; showTransferPreview(f.from.value, f.to.value, Number(f.amount.value)); }
});
document.addEventListener('click', async e => {
  const a = e.target.closest('a[data-open-camp]'); if (a) { e.preventDefault(); openCampaign(a.dataset.openCamp); return; }
  const tr = e.target.closest('tr[data-open-camp]'); if (tr && !e.target.closest('button')) { openCampaign(tr.dataset.openCamp); return; }
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.env) { S.env = b.dataset.env; render(); return; }
  if (b.dataset.tab) { S.tab[S.env] = b.dataset.tab; render(); return; }
  if (b.dataset.date) { if (S.env === 'ops2027') { S.ws.asOf = b.dataset.date; WSStore.save(S.ws); } else S.histAsOf = b.dataset.date; render(); return; }
  if (b.dataset.explain) return explain(b.dataset.explain);
  if (b.dataset.openCamp) return openCampaign(b.dataset.openCamp);
  if (b.dataset.ask) { closeModal(); openChat(); ask(b.dataset.ask); return; }
  if (b.dataset.preset) { S.sim = b.dataset.preset === 'saved' ? { ...S.ws.assumptions } : { ...S.ws.assumptions, ...pickAssump(RG.PRESETS[b.dataset.preset]) }; renderSimulator(); return; }
  if (b.id === 'saveSim') { if (!confirm('Replace the saved plan assumptions with this scenario? Forecasts, targets and the Copilot will use it.')) return; S.ws.assumptions = { ...S.sim }; await commit('plan assumptions changed', 'scenario saved from simulator'); toast('Plan updated'); return; }
  if (b.id === 'applyRealloc') { const p = S.lastTransfer; if (!p || !p.can_apply) return; if (!confirm(`Move ${inr(p.amount_inr)} from ${p.from.name} to ${p.to.name}? Forecast ${fmt(p.forecast_before)} → ${fmt(p.forecast_after)}.`)) return; b.disabled = true; const r = await applyTransferSaved(p.from.id, p.to.id, p.amount_inr, { asOf: p.as_of }); toast(r.ok ? `Transfer applied. Forecast now ${fmt(r.forecast)} (preview ${fmt(p.forecast_after)}).` : 'Not applied: ' + r.reason); return; }
  if (b.id === 'addTask') return taskForm();
  if (b.dataset.newTaskFor) { const c = S.ws.campaigns.find(x => x.id === b.dataset.newTaskFor); return taskForm({ campaign_id: c.id, owner: c.owner, priority: 'high' }); }
  if (b.id === 'resetDemo') { if (!confirm('Reset your 2027 demo workspace to the original simulated scenario? Your tasks and edits in this sandbox are removed. The 2025 historical data is never touched.')) return; S.ws = RG.ops.seed(); S.sim = null; await commit('demo reset', 'workspace restored'); toast('Demo workspace reset'); return; }
  if (b.id === 'addCamp27') { modal(`<h3>New campaign</h3><form id="newCamp" class="grid2f"><label class="full">Name<input class="cell" name="name" required></label><label>Owner<input class="cell" name="owner"></label><label>Budget ₹<input class="cell" type="number" name="budget_inr" value="0"></label><label>Plan registrations<input class="cell" type="number" name="plan_regs" value="100"></label><label>Show-up (0–1)<input class="cell" type="number" step="0.01" name="show" value="0.75"></label><label>Start<input class="cell" type="date" name="start" value="${S.ws.asOf}"></label><label>End<input class="cell" type="date" name="end" value="2027-03-25"></label><div class="toolbar full"><button class="btn o">Create</button><button class="btn g" type="button" data-close>Cancel</button></div></form>`);
    $('#newCamp').onsubmit = async ev => { ev.preventDefault(); const f = Object.fromEntries(new FormData(ev.target)); S.ws.campaigns.push({ id: uid('X'), name: f.name, initiative: 'core', kpi: 'cpr', owner: f.owner, objective: '', audience: '', budget_inr: +f.budget_inr, plan_regs: +f.plan_regs, show: +f.show, start: f.start, end: f.end, status: 'active', schedule: [[f.start, 0], [f.end, 1]] }); closeModal(); await commit('campaign created', f.name); }; return; }
  if (b.id === 'addWeek') { const cid = b.dataset.cid, wk = weekStart($('#newWeek').value || S.ws.asOf), id = `${cid}-${wk}`; if (S.ws.weekly.some(w => w.id === id)) return toast('That week already exists');
    S.ws.weekly.push({ id, campaign_id: cid, week: wk, spend_inr: 0, registrations: 0, duplicates: 0, confirmed: 0, units: 0, units2: null }); await commit('week added', id); openCampaign(cid); return; }
  if (b.dataset.saveWeek != null) { const row = b.closest('tr'); const w = S.ws.weekly.find(x => x.id === row.dataset.wid); row.querySelectorAll('[data-f]').forEach(i => { w[i.dataset.f] = Number(i.value) || 0; }); await commit('performance updated', `${w.campaign_id} week ${w.week}: ${w.registrations} regs, ${w.units ?? '–'} units`); openCampaign(w.campaign_id); toast('Saved; decisions and forecast recalculated'); return; }
  const card = b.closest('.task');
  if (card) { const t = S.ws.tasks.find(x => x.id === card.dataset.tid); if (!t) return;
    if (b.dataset.setStatus) { t.status = b.dataset.setStatus; t.updated_at = new Date().toISOString(); await commit('task status', `${t.title} → ${statusLabel(t.status)}`); return; }
    if (b.dataset.editTask != null) return taskForm(t);
    if (b.dataset.delTask != null) { if (!confirm('Delete this task?')) return; S.ws.tasks = S.ws.tasks.filter(x => x.id !== t.id); await commit('task deleted', t.title); return; } }
  if (b.id === 'startReview' || b.id === 'startReview2') return tour(0);
  if (b.dataset.tour != null) return tour(Number(b.dataset.tour));
  if (b.dataset.confirm) return confirmProposal(b.dataset.confirm, b);
  if (b.dataset.dismiss) return dismissProposal(b.dataset.dismiss, b);
  if (b.dataset.retry) { b.disabled = true; return ask(b.dataset.retry); }
});

// ---------------- budget transfers (engine-validated) ----------------
function showTransferPreview(fromId, toId, amount) {
  const p = RG.ops.previewTransfer(S.ws, fromId, toId, amount, S.ws.asOf); S.lastTransfer = p;
  $('#reallocOut').innerHTML = !p.ok ? `<div class="reject"><b>Not allowed:</b> ${esc(p.reason)}</div>`
    : `<div class="tscroll"><table class="compact"><thead><tr><th></th><th class="n">Before</th><th class="n">After</th></tr></thead><tbody><tr><td>${esc(p.from.name)} allocation</td><td class="n">${inr(p.from.budget_before)}</td><td class="n">${inr(p.from.budget_after)}</td></tr><tr><td>${esc(p.to.name)} allocation</td><td class="n">${inr(p.to.budget_before)}</td><td class="n">${inr(p.to.budget_after)}</td></tr><tr><td>Total allocated cash</td><td class="n">${inr(p.allocated_before)}</td><td class="n">${inr(p.allocated_after)}</td></tr><tr><td>${esc(p.from.name)} forecast attendees</td><td class="n">${fmt(p.from.forecast_attendees_before)}</td><td class="n">${fmt(p.from.forecast_attendees_after)}</td></tr><tr><td>${esc(p.to.name)} forecast attendees</td><td class="n">${fmt(p.to.forecast_attendees_before)}</td><td class="n">${fmt(p.to.forecast_attendees_after)}</td></tr><tr class="tot"><td>Forecast at ${esc(p.as_of)}</td><td class="n">${fmt(p.forecast_before)}</td><td class="n">${fmt(p.forecast_after)}</td></tr></tbody></table></div><div class="note">${esc(p.method)}</div>${p.can_apply ? '<button class="btn sm o" id="applyRealloc">Apply this transfer…</button>' : `<div class="reject" id="previewOnly"><b>No Apply:</b> ${esc(p.apply_block || (p.ledger_check && p.ledger_check.reason) || 'not applicable')}</div>`}`;
}
/** The single write path for budget transfers (Simulator Apply and Copilot Confirm).
 *  Reloads the saved workspace, then RG.ops.commitTransfer refuses historical views, re-checks funds against the latest posted ledger and ignores repeats. */
async function applyTransferSaved(fromId, toId, amount, opts = {}) {
  const saved = await WSStore.load();
  const r = RG.ops.commitTransfer(saved, fromId, toId, amount, { asOf: opts.asOf || S.ws.asOf, transfer_id: opts.transfer_id || null });
  if (!r.ok) { S.ws = saved; S.sim = null; render(); return r; }
  S.ws = r.ws; S.sim = null;
  if (opts.transfer_id && S.ws.proposals && S.ws.proposals[opts.transfer_id]) S.ws.proposals[opts.transfer_id].status = 'confirmed';
  await commit('budget transferred', `${inr(r.amount)} ${fromId} → ${toId} (funds re-checked against the posted ledger to ${r.ledger_as_of})`);
  return { ok: true, forecast: r.forecast, allocated: r.allocated, ledger_as_of: r.ledger_as_of };
}

// ---------------- guided review ----------------
const stopCampaign = () => { const M = RG.ops.compute(S.ws, S.ws.asOf); return M.list.find(y => y.decision === 'STOP') || M.list.find(y => y.decision === 'CHANGE') || M.list[0]; };
const TOUR = [
  ['Historical data', 'CampusFest 2025 from the original dataset: 2,050 verified attendees, ₹2,74,000 net spend. This tab re-checks five benchmark dates live.', () => { closeModal(); S.env = 'hist2025'; S.tab.hist2025 = 'data'; render(); }],
  ['Growth dashboard', 'Rangmela ’27 command center: commitment, base plan, forecast on the selected date and actual attendance are shown separately; decisions come with the triggered rule.', () => { closeModal(); S.env = 'ops2027'; S.tab.ops2027 = 'command'; render(); }],
  ['Campaign diagnosis', 'The campaign below its stop line is open, with the engine’s evidence: decision, observed value, triggered rule, source and date. Use “Close and continue” when done.', () => { closeChat(); S.env = 'ops2027'; S.tab.ops2027 = 'campaigns'; render(); openCampaign(stopCampaign().id); }],
  ['AI Copilot', 'The Copilot is asked why. It calls the same engine through tools; the evidence card under its answer comes straight from the engine.', () => { closeModal(); S.tourAsk = ask(askFor(stopCampaign())); }],
  ['Task creation', 'The Copilot drafts a task for the owner. Review the card, then Confirm (creates one task) or Dismiss (creates nothing).', () => { closeModal(); const x = stopCampaign(); S.tourDraftFrom = (S.ws.proposals ? Object.keys(S.ws.proposals).length : 0); S.tourAsk = ask(`Create a task for ${x.owner}, the owner of ${x.name}, to act on its ${x.decision} decision, due ${addDays(S.ws.asOf, 3)}.`); }],
  ['Updated analytics', 'Edit the campaign’s weekly numbers (for example raise entries to 240 and registrations to 70) and Save: the decision, forecast and the Copilot’s next answer all change.', () => { closeChat(); S.env = 'ops2027'; S.tab.ops2027 = 'campaigns'; render(); openCampaign(stopCampaign().id); }],
];
function tour(i) { S.tourStep = i; S.tourFailed = false; $('#tour').hidden = false; TOUR[i][2](); renderTour(); }
function tourDraft() { const ids = Object.entries(S.ws.proposals || {}).filter(([, p]) => p.kind === 'task' && p.tour_step === 4).map(([id]) => id); return ids.length ? S.ws.proposals[ids[ids.length - 1]] : null; }
function tourBlock() {
  const i = S.tourStep; if (i == null) return null;
  if ((i === 3 || i === 4) && S.pending > 0) return 'Waiting for the Copilot… Next unlocks when the answer arrives.';
  if ((i === 3 || i === 4) && S.tourFailed) return 'The Copilot request failed. Retry, or use the rule-based draft.';
  if (i === 4) { const d = tourDraft(); if (!d) return 'No task draft yet. Retry, or draft from the rule.'; if (!d.status || d.status === 'pending') return 'Review the draft card in the Copilot panel, then Confirm or Dismiss.'; }
  return null;
}
function renderTour() {
  const i = S.tourStep; if (i == null || $('#tour').hidden) return; const [title, text] = TOUR[i]; const block = tourBlock();
  const d = i === 4 ? tourDraft() : null;
  const extra = (i === 3 || i === 4) && S.tourFailed ? `<button class="btn sm g" data-tour-retry>Retry</button>` : '';
  const fallback = i === 4 && !S.pending && (!d) ? `<button class="btn sm g" data-tour-draft>Draft from the rule (no AI)</button>` : '';
  const done = d && d.status === 'confirmed' ? '<div class="tour-ok">✓ Task created. Check the Tasks tab; it survives a refresh.</div>' : d && d.status === 'dismissed' ? '<div class="tour-ok">Dismissed: no task was created.</div>' : '';
  $('#tour').innerHTML = `<div class="tour-head"><b>Review ${i + 1}/${TOUR.length}: ${title}</b><button data-close-tour aria-label="Close">×</button></div><div>${text}</div>${done}${block ? `<div class="tour-wait">${esc(block)}</div>` : ''}
    <div class="toolbar">${i ? `<button class="btn sm g" data-tour="${i - 1}">Back</button>` : ''}${extra}${fallback}${i < TOUR.length - 1 ? `<button class="btn sm o" data-tour-next ${block ? 'disabled' : ''}>Next: ${TOUR[i + 1][0]}</button>` : '<button class="btn sm o" data-close-tour>Finish</button>'}</div>`;
}
function tourNext() { if (S.tourStep == null) return; if (tourBlock()) { renderTour(); return; } if (S.tourStep < TOUR.length - 1) tour(S.tourStep + 1); else { $('#tour').hidden = true; S.tourStep = null; } }
document.addEventListener('click', e => {
  if (e.target.closest('[data-close-tour]')) { $('#tour').hidden = true; S.tourStep = null; return; }
  if (e.target.closest('[data-tour-next]')) { tourNext(); return; }
  if (e.target.closest('[data-tour-retry]')) { tour(S.tourStep); return; }
  if (e.target.closest('[data-tour-draft]')) { draftFromRule(stopCampaign().id, 4); return; }
  if (e.target.closest('[data-close-continue]')) { closeModal(); if (S.tourStep != null && !$('#tour').hidden) tourNext(); return; }
});

// ---------------- Copilot (Gemini function calling; tools run here on the shared engine) ----------------
function openChat() { document.body.classList.add('chat-open'); buildChips(); }
function closeChat() { document.body.classList.remove('chat-open'); }
$('#openChat').onclick = () => (document.body.classList.contains('chat-open') ? closeChat() : openChat());
$('#closeChat').onclick = closeChat;
function suggestions() { const x = stopCampaign(); return [askFor(x), 'Are we on track for 3,000? Show the working.', 'Which campaign should get the remaining money, and why?', 'What happens if City Tour sponsor funding fails?', 'What happens if beds drop to 1,000 a night?', 'How many verified attendees did CampusFest 2025 have by the end of 12 April 2025?', 'Why is final 2025 spend lower than on 11 April?', 'Why did a specific person decide not to attend?']; }
function buildChips() { $('#chips').innerHTML = suggestions().map(q => `<button type="button" class="chipq">${esc(q)}</button>`).join('');
  if (!S.greeted) { S.greeted = true; addMsg('bot', 'I answer from the app’s own data by calling the same calculation engine as the dashboard, show the engine’s evidence under each answer, and can draft tasks or budget transfers. Nothing is saved until you press Confirm.'); } }
$('#chips').addEventListener('click', e => { const b = e.target.closest('.chipq'); if (b) ask(b.textContent); });
function addMsg(role, html, cls = '') { const d = document.createElement('div'); d.className = 'msg ' + (role === 'user' ? 'user' : 'bot') + ' ' + cls; d.innerHTML = html; $('#chatBody').appendChild(d); $('#chatBody').scrollTop = 1e9; return d; }
function md(s) { return esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/^#{1,4}\s*(.+)$/gm, '<b>$1</b>').replace(/^\s*[-*]\s+/gm, '• ').replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\n/g, '<br>'); }
$('#chatForm').onsubmit = e => { e.preventDefault(); ask($('#chatInput').value); };
$('#chatInput').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask($('#chatInput').value); } });

const brief = x => ({ id: x.id, name: x.name, owner: x.owner, status: x.status, decision: x.decision, evidence: x.evidence, budget: x.balance, registrations_observed: x.registrations, registrations_pending_window_open: x.pending_registrations, duplicates: x.duplicates, confirmed: x.confirmed, cost_per_registration: U.rnd(x.cpr), plan_registrations: x.plan_regs, plan_attendees: x.plan_att, forecast_attendees: x.forecast_att, forecast_basis: x.forecast_basis, kpi: x.kpi_label, thresholds: x.thresholds,
  last_closed_week: x.last_week && { week: x.last_week.week, spend: x.last_week.spend_inr, registrations: x.last_week.registrations, units: x.last_week.units }, previous_closed_week: x.prev_week && { week: x.prev_week.week, spend: x.prev_week.spend_inr, registrations: x.prev_week.registrations, units: x.prev_week.units },
  sponsor: x.c.sponsor || null, barter: x.c.barter || null, risks: x.c.risks, dependencies: x.c.dependencies, experiment: x.c.experiment });
const hBrief = (M) => ({ as_of_end_of_day_IST: M.asOf, phase: M.phase, target_in_force: M.target && { version: M.target.version, effective_at: M.target.effective_at, approved_marketing_budget_inr: M.target.budget_inr, attendance_goal_verified_attendees: M.target.visitors_goal, registration_goal_unique_people: M.target.registration_goal, identified_people_goal: M.target.identified_goal }, identified_external_people: M.tot.identified, unique_registered_people: M.tot.registrations, registration_records: M.tot.registration_records, confirmed_registrations: M.tot.confirmed_registrations, confirmed_people: M.tot.confirmed_people,
  status_now: { confirmed: M.tot.confirmed, cancelled: M.tot.cancelled, waitlisted: M.tot.waitlisted, interested: M.tot.interested }, verified_external_attendees: M.tot.visitors, unattributed_attendees: M.tot.unattributed_visitors, campaign_attributed_attendees: M.tot.campaign_visitors, confirmed_registrants_who_attended: M.tot.confirmed_attended,
  rates_use_exactly_do_not_recompute: { confirmed_registrant_showup: { value: U.r3(M.tot.rates.confirmed_showup), formula: `${M.tot.confirmed_attended} confirmed people who attended ÷ ${M.tot.confirmed_people} confirmed people` }, registered_to_attended_incl_walkins: { value: U.r3(M.tot.rates.reg_to_visit), formula: `${M.tot.visitors} attendees ÷ ${M.tot.registrations} registered people` }, registration_to_confirmed: { value: U.r3(div(M.tot.confirmed_registrations, M.tot.registrations)), formula: `${M.tot.confirmed_registrations} confirmed registrations ÷ ${M.tot.registrations} registered people` } }, net_spend_inr: M.tot.spend, posted_debits_inr: M.tot.debits, credits_inr: M.tot.credits, cost_per_verified_attendee: M.cost_per_verified_attendee && Math.round(M.cost_per_verified_attendee * 100) / 100, cost_per_attributed_attendee: M.cost_per_attributed_attendee && Math.round(M.cost_per_attributed_attendee * 100) / 100,
  target_achievement: U.r3(M.target_achievement), projection_if_before_event: M.proj, anonymous_counts_not_people: { impressions: M.tot.impressions, clicks: M.tot.clicks, sessions: M.tot.sessions, reach_summed: M.tot.reach_reported_sum },
  evidence: { claim: 'verified external attendees (cumulative)', value: M.tot.visitors, source: 'CampusFest 2025 original dataset · hist_snapshot', as_of: M.asOf, rule: 'distinct external people with an admitted AND verified check-in by end of day IST' } });
const newProposal = (kind, a) => { const id = 'P-' + uid(''); S.ws.proposals = S.ws.proposals || {}; S.ws.proposals[id] = { kind, ...a, status: 'pending', tour_step: S.tourStep === 4 ? 4 : null, created_at: new Date().toISOString() }; (S.turnProposals = S.turnProposals || []).push(id); return id; };
const TOOLS = {
  get_current_view: () => ({ environment: S.env === 'ops2027' ? 'Rangmela 2027 command center (SIMULATED operations)' : 'CampusFest 2025 historical (original dataset)', as_of: asOf(), simulated_2027_as_of_use_for_task_due_dates: S.ws.asOf, tab: S.tab[S.env], data_version: S.dataVersion }),
  hist_snapshot: ({ as_of } = {}) => { const d = clampHist(as_of); return { source: 'CampusFest 2025 original dataset', ...hBrief(RG.hist.compute(S.hist, d)) }; },
  hist_campaigns: ({ as_of } = {}) => { const M = RG.hist.compute(S.hist, clampHist(as_of)); return { as_of: M.asOf, attribution: 'campaign recorded on the check-in', campaigns: M.list.map(x => ({ id: x.c.id, name: x.c.name, owner: x.c.owner, spend_inr: x.spend, registered_people: x.registrations, confirmed: x.confirmed, verified_attendees: M.phase === 'pre' ? null : x.visitors, cost_per_attendee: U.rnd(x.cpv), cost_per_registration: U.rnd(x.cpr), registered_to_attended: U.r3(x.rates.reg_to_visit), confirmed_to_attended: U.r3(x.rates.confirmed_to_visit), bottleneck: x.bottleneck && x.bottleneck.label, call: x.rec.call, why: x.rec.reasons, last_7_days: x.last7, previous_7_days: x.prev7 })) }; },
  hist_compare_dates: ({ date_a, date_b }) => ({ a: hBrief(RG.hist.compute(S.hist, clampHist(date_a))), b: hBrief(RG.hist.compute(S.hist, clampHist(date_b))) }),
  hist_daily_attendance: () => { const M = RG.hist.compute(S.hist, '2025-04-20'); let c = 0; return { new_verified_attendees_by_first_day: M.visitorsByFirstDay, cumulative: Object.fromEntries(Object.keys(M.visitorsByFirstDay).sort().map(d => [d, (c += M.visitorsByFirstDay[d])])), source: 'CampusFest 2025 original dataset' }; },
  ops_overview: () => { const M = RG.ops.compute(S.ws); return { simulated: true, label: S.ws.label, as_of: M.asOf, ledger: M.ledger, observability_rule: M.observability_rule, headline: M.headline, totals: M.totals, forecast: M.forecast, budget: M.budget, city_tour_funding: M.funding, alerts: M.alerts, transfer_sources: M.transfer_sources, transfer_targets: M.transfer_targets, overdue_tasks: M.overdue_tasks, plan_base: { unique_registrations: M.plan.funnel.unique_registrations, projected_attendees: M.plan.funnel.projected_attendees, commit: M.plan.commit_target, pace_gate_26feb: M.plan.pace_gate_26feb } }; },
  ops_campaigns: ({ campaign_id } = {}) => { const M = RG.ops.compute(S.ws); const q = String(campaign_id || '').toLowerCase(); const L = M.list.filter(x => !q || x.id.toLowerCase() === q || x.name.toLowerCase().includes(q)); return { simulated: true, as_of: M.asOf, observability_rule: M.observability_rule, campaigns: (L.length ? L : M.list).map(brief), valid_ids: M.list.map(x => `${x.id} = ${x.name}`) }; },
  preview_transfer: ({ from_id, to_id, amount_inr }) => RG.ops.previewTransfer(S.ws, from_id, to_id, Number(amount_inr), S.ws.asOf),
  plan_scenarios: ({ overrides } = {}) => { const o = cleanOverrides(overrides); const base = RG.plan.model(S.ws.assumptions), sc = RG.plan.scenarios({ ...capOf(S.ws.assumptions), ...o }); const what = RG.plan.model({ ...S.ws.assumptions, ...o });
    const f = m => ({ unique_registrations: m.funnel.unique_registrations, confirmed: m.funnel.confirmed_registrations, projected_attendees: m.funnel.projected_attendees, capacity_cut: m.funnel.capacity_cut, busiest_night_beds: Math.max(m.capacity.night_fri, m.capacity.night_sat), festival_cash: m.budget.festival_cash, contingency: m.budget.contingency, city_tour: { full_cities: m.ideas.tour.full_cities, fallback_cities: m.ideas.tour.fallback_cities, attendees: m.ideas.tour.att } });
    return { applied_overrides: o, saved_plan: f(base), with_overrides: f(what), change_in_attendees: what.funnel.projected_attendees - base.funnel.projected_attendees, scenarios_with_overrides: { downside: f(sc.downside), base: f(sc.base), stretch: f(sc.stretch) }, assumption_names: Object.keys(RG.ASSUMPTION_META) }; },
  budget_breakdown: () => { const M = RG.ops.compute(S.ws); return { plan_lines: M.plan.budget.lines, festival_cash: M.plan.budget.festival_cash, limit: M.budget.limit, contingency: M.budget.contingency, posted_spend_simulated: M.budget.spent, obligations: M.budget.obligations, transferable: M.budget.transferable, campaign_balances: M.list.map(x => ({ id: x.id, name: x.name, ...x.balance })), city_tour_funding: M.funding, third_party_not_secured: M.plan.budget.third_party, free_passes: M.plan.budget.in_kind_free_passes }; },
  capacity: ({ overrides } = {}) => { const o = cleanOverrides(overrides); const f = (m) => ({ outstation_guests: m.capacity.outstation_guests, busiest_night_beds_needed: Math.round(m.capacity.outstation_guests * m.assumptions.bed_use * m.capacity.peak_share), beds_per_night: m.capacity.beds_per_night, max_guests_allowed: m.capacity.max_guests_by_peak_night, bed_cap_binding: m.funnel.capacity_cut > 0, attendees_cut_by_beds: m.funnel.capacity_cut, projected_attendees: m.funnel.projected_attendees, busiest_day_visitors: m.capacity.peak_day_visitors, venue_capacity: m.capacity.venue_capacity });
    const A = S.ws.assumptions; return { applied_overrides: o, base_saved: f(RG.plan.model(A)), base_with_overrides: f(RG.plan.model({ ...A, ...o })), stretch_saved: f(RG.plan.model({ ...RG.PRESETS.stretch, ...capOf(A) })), stretch_with_overrides: f(RG.plan.model({ ...RG.PRESETS.stretch, ...capOf(A), ...o })), method: 'busiest night (Sat) holds bed_use × peak_share of outstation guests; guests beyond beds ÷ that share are cut' }; },
  list_tasks: ({ status, owner, campaign_id } = {}) => ({ as_of: S.ws.asOf, tasks: S.ws.tasks.filter(t => (!status || t.status === status) && (!owner || t.owner === owner) && (!campaign_id || t.campaign_id === campaign_id)).map(t => ({ ...t, overdue: t.status !== 'done' && t.due < S.ws.asOf })) }),
  calculate: ({ expression }) => RG.calculate(expression),
  propose_task: (a) => { if (!a.owner || !a.due) return { error: 'owner and due are required' }; const id = newProposal('task', a); return { proposal_id: id, status: 'shown to the user as a card; NOT created until they press Confirm' }; },
  propose_budget_transfer: (a) => { const p = RG.ops.previewTransfer(S.ws, a.from_id, a.to_id, Number(a.amount_inr), S.ws.asOf); if (!p.ok) return { rejected: true, reason: p.reason, from_balance: p.from_balance, ledger_check: p.ledger_check }; if (!p.can_apply) return { preview_only: true, reason: p.apply_block || (p.ledger_check && p.ledger_check.reason), preview: p, status: 'NOT drafted (no card): historical snapshot or not fundable on the latest posted ledger' }; const id = newProposal('transfer', { from_id: a.from_id, to_id: a.to_id, amount_inr: p.amount_inr, reason: a.reason || '', preview: p }); return { proposal_id: id, preview: p, status: 'shown as a card; NOT applied until the user presses Confirm (re-checked against the latest posted ledger then)' }; },
  propose_campaign_update: (a) => { const c = S.ws.campaigns.find(x => x.id === a.campaign_id); if (!c) return { error: 'unknown campaign_id', valid_ids: S.ws.campaigns.map(x => x.id) }; const ch = { ...(a.changes || {}) }; if ('budget_inr' in ch) return { error: 'Budget changes must use propose_budget_transfer (validated against the transferable balance).' }; if (ch.status != null && !['active', 'paused', 'stopped', 'planned'].includes(String(ch.status).toLowerCase())) return { error: `status must be one of active, paused, stopped, planned (got "${ch.status}")` }; if (ch.status != null) ch.status = String(ch.status).toLowerCase(); const id = newProposal('campaign', { ...a, changes: ch }); return { proposal_id: id, status: 'shown as a card; NOT applied until the user presses Confirm' }; },
};
// Small headline pack sent with the first request of each question (about 2 KB), so simple questions need one model call.
function pack() {
  const M = RG.ops.compute(S.ws), H = RG.hist.compute(S.hist, '2025-04-20'), P = M.plan;
  return { data_version: S.dataVersion,
    ops2027_simulated: { as_of: M.asOf, ledger: M.ledger, headline: M.headline, unique_registrations_observed: M.totals.unique_registrations, pace_vs_plan: U.r3(M.totals.pace_vs_plan), posted_spend: M.budget.spent, budget_limit: M.budget.limit,
      decisions: M.list.map(x => `${x.id} ${x.name}: ${x.decision}; triggered rule: ${x.evidence.triggered_rule}`) },
    plan_base: { gross_registrations: P.funnel.gross_registrations, duplicates: P.funnel.duplicate_registrations, unique_registrations: P.funnel.unique_registrations, confirmed: P.funnel.confirmed_registrations, projected_attendees: P.funnel.projected_attendees, commit: P.commit_target, festival_cash: P.budget.festival_cash },
    hist2025_final: { verified_attendees: H.tot.visitors, unique_registered: H.tot.registrations, confirmed_registrations: H.tot.confirmed_registrations, unattributed: H.tot.unattributed_visitors, net_spend: H.tot.spend, confirmed_showup: { value: U.r3(H.tot.rates.confirmed_showup), formula: '1,925 ÷ 2,500 confirmed people' }, cost_per_verified_attendee: Math.round(H.cost_per_verified_attendee * 100) / 100, goal: H.target.visitors_goal, note: 'for any other 2025 date call hist_snapshot' } };
}
function clampHist(d) { if (!d) return S.histAsOf; d = String(d).slice(0, 10); return d < '2025-01-15' ? '2025-01-15' : d > '2025-04-20' ? '2025-04-20' : d; }
function cleanOverrides(o) { const out = {}; for (const [k, v] of Object.entries(o || {})) if (k in RG.PRESETS.base && k !== 'label' && isFinite(Number(v))) out[k] = Number(v); return out; }

// Questions run one at a time in order; a question asked while another is pending is queued, never dropped.
S.chain = Promise.resolve(); S.pending = 0;
function ask(q) {
  q = String(q || '').trim(); if (!q) return Promise.resolve({ ok: false });
  $('#chatInput').value = ''; openChat(); S.pending++; S.busy = true; renderTour();
  const queued = S.pending > 1; const userMsg = addMsg('user', esc(q) + (queued ? ' <span class="muted">(queued)</span>' : ''));
  const p = S.chain.then(() => runAsk(q, userMsg));
  S.chain = p.catch(() => {});
  return p.finally(() => { S.pending--; S.busy = S.pending > 0; renderTour(); });
}
async function runAsk(q, userMsg) {
  const wait = addMsg('bot', '<span class="muted">Checking the data…</span>');
  const mark = S.chat.length; S.chat.push({ role: 'user', parts: [{ text: q }] }); S.turnProposals = []; const used = [], results = [];
  try {
    for (let round = 0; round < 7; round++) {
      const call = () => fetch('/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ contents: S.chat.slice(-40), view: TOOLS.get_current_view(), pack: round === 0 ? pack() : null }) });
      let r = await call(); if (r.status === 429) { wait.innerHTML = '<span class="muted">AI rate limit, retrying in 15 s…</span>'; await new Promise(res => setTimeout(res, 15000)); r = await call(); }
      const j = await r.json().catch(() => ({ error: 'The Copilot service did not answer.' }));
      if (!r.ok || j.error) { if (j.detail) console.warn('Gemini:', j.detail); throw new Error(j.error || ('HTTP ' + r.status)); }
      if (j.model) $('#chatModel').textContent = ' · ' + j.model;
      S.chat.push(j.content);
      const calls = (j.content.parts || []).filter(p => p.functionCall);
      if (!calls.length) { const text = (j.content.parts || []).filter(p => p.text && !p.thought).map(p => p.text).join('\n').trim();
        wait.innerHTML = ruleLine(results, text, q) + md(text || '(no answer)') + evidenceCard(results, text, q) + (used.length ? `<div class="tools">data used: ${used.map(esc).join(', ')}</div>` : '');
        S.turnProposals.forEach(id => actionCard(wait, id)); if (S.turnProposals.length) WSStore.save(S.ws);
        if (S.tourStep === 3 || S.tourStep === 4) S.tourFailed = false;
        return { ok: true, proposals: S.turnProposals.slice() }; }
      wait.innerHTML = `<span class="muted">Calling ${calls.map(c => esc(c.functionCall.name)).join(', ')}…</span>`;
      const resp = calls.map(c => { const fn = TOOLS[c.functionCall.name]; let out; try { out = fn ? fn(c.functionCall.args || {}) : { error: 'unknown tool' }; } catch (err) { out = { error: String(err.message || err) }; } used.push(c.functionCall.name); results.push([c.functionCall.name, out]); return { functionResponse: { name: c.functionCall.name, response: { result: out, data_version: S.dataVersion } } }; });
      S.chat.push({ role: 'user', parts: resp });
    }
    wait.innerHTML = '<span class="muted">Stopped after too many tool calls. Please ask a narrower question.</span>'; S.chat.length = mark; return { ok: false };
  } catch (err) {
    S.chat.length = mark; if (S.tourStep === 3 || S.tourStep === 4) S.tourFailed = true;
    wait.className = 'msg bot err'; wait.innerHTML = `Copilot error: ${esc(err.message)} The dashboard still works. <button class="btn xs o" data-retry="${esc(q)}">Retry</button>`;
    return { ok: false, error: err.message };
  }
}
/** If the model's wording does not quote the engine's triggered rule for a campaign it discusses, state it first, verbatim from the engine. */
/** Campaigns a decision question or answer is about, when no campaign tool was called (e.g. answered from the headline pack): evidence comes from the engine directly. */
function mentionedCampaigns(results, text, q) {
  if (results.some(([n, r]) => n === 'ops_campaigns' && r && Array.isArray(r.campaigns))) return [];
  const all = `${q || ''} ${text || ''}`, tl = all.toLowerCase();
  if (!/\b(STOP|SCALE|CHANGE|MONITOR|INSUFFICIENT DATA)\b/.test(all)) return [];
  const M = RG.ops.compute(S.ws, S.ws.asOf);
  return M.list.filter(x => tl.includes(shortName(x.name).toLowerCase()) || new RegExp(`\\b${x.id.toLowerCase()}\\b`).test(tl)).slice(0, 3).map(x => ({ id: x.id, name: x.name, evidence: x.evidence }));
}
function ruleLine(results, text, q) {
  const t = String(text || ''), tl = t.toLowerCase(), seen = new Set(), out = [];
  const groups = results.filter(([n, r]) => n === 'ops_campaigns' && r && Array.isArray(r.campaigns)).map(([, r]) => r.campaigns);
  const extra = mentionedCampaigns(results, text, q); if (extra.length) groups.push(extra);
  for (const group of groups) {
    let cs = group; if (cs.length > 1 && !extra.includes(cs[0])) cs = cs.filter(c => tl.includes(c.id.toLowerCase()) || tl.includes(shortName(c.name).toLowerCase()));
    for (const c of cs.slice(0, 3)) { const e = c.evidence; if (!e || seen.has(c.id) || t.includes(e.triggered_rule)) continue; seen.add(c.id); out.push(`<div class="ruleline"><b>Engine decision:</b> ${esc(c.name)} is ${chip(e.decision)} because <b>${esc(e.triggered_rule)}</b> (simulated, as of ${esc(e.as_of)}).</div>`); }
  }
  return out.join('');
}
/** Evidence shown under an answer comes from the engine's tool results, not from the model's wording. */
function evidenceCard(results, text, q) {
  const items = []; const t = String(text || '').toLowerCase();
  mentionedCampaigns(results, text, q).forEach(c => items.push(evidenceBlock(c.evidence)));
  for (const [name, out] of results) {
    if (!out || out.error) continue;
    if (name === 'ops_campaigns' && Array.isArray(out.campaigns)) {
      let cs = out.campaigns; if (cs.length > 1) cs = cs.filter(c => t.includes(c.id.toLowerCase()) || t.includes(shortName(c.name).toLowerCase()));
      cs.slice(0, 3).forEach(c => items.push(evidenceBlock(c.evidence)));
    }
    if ((name === 'hist_snapshot') && out.evidence) items.push(`<div class="evidence"><div><span class="ev-k">Observed</span> ${esc(out.evidence.claim)}: <b>${fmt(out.evidence.value)}</b></div><div><span class="ev-k">Rule</span> ${esc(out.evidence.rule)}</div><div><span class="ev-k">Source</span> ${esc(out.evidence.source)} · end of ${esc(out.evidence.as_of)} IST</div></div>`);
    if (name === 'hist_compare_dates' && out.a && out.b) [out.a, out.b].forEach(h => items.push(`<div class="evidence"><div><span class="ev-k">Observed</span> verified attendees <b>${fmt(h.verified_external_attendees)}</b> · net spend <b>${inr(h.net_spend_inr)}</b></div><div><span class="ev-k">Source</span> CampusFest 2025 original dataset · end of ${esc(h.as_of_end_of_day_IST)} IST</div></div>`));
    if ((name === 'preview_transfer' || (name === 'propose_budget_transfer' && (out.preview_only || out.rejected))) && out) { const pv = out.preview || out; items.push(`<div class="evidence"><div><span class="ev-k">Transfer check</span> ${pv.ok ? (pv.can_apply ? `can be applied: forecast ${fmt(pv.forecast_before)} → ${fmt(pv.forecast_after)}, total allocated ${inr(pv.allocated_before)} unchanged` : `preview only: ${esc(pv.apply_block || (pv.ledger_check && pv.ledger_check.reason) || '')}`) : 'rejected: ' + esc(pv.reason || out.reason)}</div><div><span class="ev-k">Source</span> engine transfer validation · selected date ${esc(pv.as_of || S.ws.asOf)} · ledger posted to ${esc(pv.ledger_as_of || RG.ops.ledgerDate(S.ws))}</div></div>`); }
  }
  const uniq = [...new Set(items)];
  return uniq.length ? `<div class="ev-wrap"><div class="ev-title">Evidence from the engine</div>${uniq.slice(0, 4).join('')}</div>` : '';
}
/** Deterministic fallback draft (no AI) built from the engine's evidence. Same Confirm/Dismiss path as Copilot drafts. */
function draftFromRule(campaignId, step) {
  const M = RG.ops.compute(S.ws, S.ws.asOf); const x = M.list.find(y => y.id === campaignId); if (!x) return; S.turnProposals = [];
  const act = x.decision === 'STOP' ? (x.initiative === 'tour' ? `Cancel the ${shortName(x.name)} region` : `Stop ${x.name}`) : `Change ${x.name}`;
  const id = newProposal('task', { title: `${act}`, campaign_id: x.id, owner: x.owner, due: addDays(S.ws.asOf, 3), priority: 'high', description: `${x.decision}: ${x.evidence.triggered_rule}. Transferable balance ${inr(x.balance.transferable)}.`, expected_impact: x.balance.transferable > 0 ? `Frees ${inr(x.balance.transferable)} for a better campaign` : 'Stops further effort on a region below its stop line', supporting_metric: x.evidence.triggered_rule, completion_criteria: `${shortName(x.name)} marked stopped and the decision recorded`, drafted_by: 'engine rule (no AI)' });
  if (step != null) S.ws.proposals[id].tour_step = step;
  openChat(); const host = addMsg('bot', `<b>Draft from the rule (no AI).</b> Built from the engine’s evidence for ${esc(x.name)}.`); actionCard(host, id); WSStore.save(S.ws); S.tourFailed = false; renderTour();
}
function actionCard(host, id) {
  const p = (S.ws.proposals || {})[id]; if (!p) return; const box = document.createElement('div'); box.className = 'action';
  const camp = cid => (S.ws.campaigns.find(c => c.id === cid) || {}).name || cid || '–';
  if (p.kind === 'task') box.innerHTML = `<b>Proposed task</b> <span class="muted">(not created yet${p.drafted_by ? '; ' + esc(p.drafted_by) : ''})</span><br><b>${esc(p.title)}</b><div class="tscroll"><table class="compact"><tbody><tr><td>Campaign</td><td>${esc(camp(p.campaign_id))}</td></tr><tr><td>Owner</td><td>${esc(p.owner || 'unassigned')}</td></tr><tr><td>Due</td><td>${esc(p.due || '–')}</td></tr><tr><td>Priority</td><td>${esc(p.priority || 'medium')}</td></tr><tr><td>Description</td><td>${esc(p.description || '')}</td></tr><tr><td>Expected impact</td><td>${esc(p.expected_impact || '')}</td></tr><tr><td>Supporting metric</td><td>${esc(p.supporting_metric || '')}</td></tr><tr><td>Done when</td><td>${esc(p.completion_criteria || '')}</td></tr></tbody></table></div>`;
  else if (p.kind === 'transfer') box.innerHTML = `<b>Proposed budget transfer</b> <span class="muted">(not applied yet; re-checked on Confirm)</span><br>${inr(p.amount_inr)} from <b>${esc(camp(p.from_id))}</b> to <b>${esc(camp(p.to_id))}</b><div class="muted">Forecast ${fmt(p.preview.forecast_before)} → ${fmt(p.preview.forecast_after)} · total allocated ${inr(p.preview.allocated_before)} unchanged · ${esc(p.reason || '')}</div>`;
  else box.innerHTML = `<b>Proposed change</b> to ${esc(camp(p.campaign_id))} <span class="muted">(not applied yet)</span><br>${Object.entries(p.changes || {}).map(([k, v]) => `${esc(k)} → <b>${esc(v)}</b>`).join(' · ')}<div class="muted">${esc(p.reason || '')}</div>`;
  box.insertAdjacentHTML('beforeend', `<div class="toolbar"><button class="btn sm o" data-confirm="${id}">Confirm</button><button class="btn sm g" data-dismiss="${id}">Dismiss</button></div>`); host.appendChild(box);
}
async function confirmProposal(id, btn) {
  const p = (S.ws.proposals || {})[id]; const box = btn && btn.closest('.action'); if (!p) return; if (btn) btn.disabled = true;
  const say = h => { if (box) box.innerHTML = h; };
  if (p.status === 'dismissed') return say('<span class="muted">This draft was dismissed. Nothing was created.</span>');
  if (p.status === 'confirmed' || S.ws.tasks.some(t => t.proposal_id === id)) return say('<span class="muted">Already done. No duplicate made.</span>');
  if (p.kind !== 'transfer') p.status = 'confirmed';
  if (p.kind === 'task') {
    const row = { id: uid('TK-'), proposal_id: id, title: p.title, owner: p.owner || '', due: p.due || addDays(S.ws.asOf, 7), status: 'todo', priority: p.priority || 'medium', campaign_id: p.campaign_id || null, description: p.description || '', expected_impact: p.expected_impact || '', supporting_metric: p.supporting_metric || '', completion_criteria: p.completion_criteria || '', source: p.drafted_by ? 'rule draft' : 'copilot', created_at: new Date().toISOString() };
    S.ws.tasks.push(row); await commit('task created (confirmed)', row.title); say(`✓ Task created in Tasks: <b>${esc(row.title)}</b> · ${esc(row.owner)} · due ${esc(row.due)}`);
    S.chat.push({ role: 'user', parts: [{ text: `[app note: the user confirmed proposal ${id}; task "${row.title}" now exists]` }] }); S.chat.push({ role: 'model', parts: [{ text: 'Noted.' }] });
  } else if (p.kind === 'transfer') {
    const r = await applyTransferSaved(p.from_id, p.to_id, p.amount_inr, { asOf: p.preview && p.preview.as_of, transfer_id: id });
    if (!r.ok) {
      const q = (S.ws.proposals || {})[id];
      if (r.duplicate) { if (q) q.status = 'confirmed'; await WSStore.save(S.ws); return say('<span class="muted">Already applied. No duplicate transfer.</span>'); }
      if (r.historical) return say(`<span class="bad">Not applied: ${esc(r.reason)}</span><div class="toolbar"><button class="btn sm o" data-confirm="${id}">Confirm</button><button class="btn sm g" data-dismiss="${id}">Dismiss</button></div>`);
      if (q) { q.status = 'rejected'; await WSStore.save(S.ws); } return say(`<span class="bad">Not applied: ${esc(r.reason)}</span>`);
    }
    say(`✓ Transfer applied. Forecast now <b>${fmt(r.forecast)}</b> (preview ${fmt(p.preview.forecast_after)}); total allocated ${inr(r.allocated)}. Funds re-checked against the posted ledger to ${esc(r.ledger_as_of)}.`);
  } else {
    const c = S.ws.campaigns.find(x => x.id === p.campaign_id); if (!c) return; const ch = p.changes || {};
    for (const k of ['status', 'owner']) if (ch[k] != null) c[k] = String(ch[k]); if (ch.plan_regs != null && isFinite(Number(ch.plan_regs))) c.plan_regs = Number(ch.plan_regs);
    await commit('campaign changed (confirmed)', `${c.name}: ${JSON.stringify(ch)}`); say(`✓ Applied to ${esc(c.name)}. Dashboard updated.`);
  }
  renderTour();
}
async function dismissProposal(id, btn) {
  const p = (S.ws.proposals || {})[id]; const box = btn && btn.closest('.action'); if (!p) return;
  if (p.status === 'confirmed') { if (box) box.innerHTML = '<span class="muted">Already confirmed; dismiss does nothing.</span>'; return; }
  p.status = 'dismissed'; await WSStore.save(S.ws); if (box) box.innerHTML = '<span class="muted">Dismissed. Nothing was created or changed.</span>'; renderTour();
}

document.addEventListener('keydown', e => { if (e.key === 'Escape') { closeModal(); } });
init().catch(err => { console.error(err); $('#view').innerHTML = `<div class="card bad">Could not start: ${esc(err.message)}</div>`; });
