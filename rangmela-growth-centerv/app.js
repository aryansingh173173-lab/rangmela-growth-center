'use strict';
/* Rangmela Growth Center: attendee-growth command center.
   Data: Supabase when configured (via /api/config), otherwise the browser (localStorage) with the same 2025 seed.
   Metrics follow the dataset's rules: as-of end of day IST, latest status version per registration,
   visitors = distinct external people with an admitted + verified check-in, duplicates removed. */

const S = { cfg: {}, mode: 'local', db: null, data: null, seed: null, asOf: null, charts: {}, chat: [], busy: false, sel: null };
let EVENT = null;
const TABLES = { campaigns: 'campaigns', targets: 'targets', daily: 'daily_marketing', people: 'people', registrations: 'registrations', reg_history: 'reg_history', checkins: 'checkins', engagement: 'engagement_daily', tasks: 'tasks', activity: 'activity_log' };
const PACE = { 11: 0.005, 10: 0.034, 9: 0.1, 8: 0.19, 7: 0.295, 6: 0.392, 5: 0.463, 4: 0.54, 3: 0.657, 2: 0.785, 1: 0.902, 0: 1 }; // 2025 share of final registrations already in, by weeks before the event
const REG_TO_VISIT_2025 = 0.72; // 2,050 visitors ÷ 2,840 registrations in the 2025 data
const STAGES = { ctr: 'Impression → click', click_to_session: 'Click → landing visit', session_to_start: 'Landing → form start', identified_to_reg: 'Lead → registration', reg_to_confirmed: 'Registration → confirmed', confirmed_to_visit: 'Confirmed → showed up' };

// ---------- utils ----------
const $ = s => document.querySelector(s);
const fmt = n => (n == null || !isFinite(n)) ? '–' : Math.round(n).toLocaleString('en-IN');
const inr = n => (n == null || !isFinite(n)) ? '–' : (n < 0 ? '−₹' : '₹') + Math.abs(Math.round(n)).toLocaleString('en-IN');
const div = (a, b) => (b ? a / b : null);
const pc = x => (x == null || !isFinite(x)) ? '–' : (x * 100).toFixed(x < 0.1 ? 1 : 0) + '%';
const r3 = x => (x == null || !isFinite(x)) ? null : Math.round(x * 1000) / 1000;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const ts = v => (v ? Date.parse(v) : NaN);
const eod = d => Date.parse(d + 'T23:59:59.999+05:30');
const istDay = v => new Date(Date.parse(v) + 5.5 * 3600e3).toISOString().slice(0, 10);
const addDays = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const weekStart = d => { const t = new Date(d + 'T12:00:00Z'); const w = (t.getUTCDay() + 6) % 7; return addDays(d, -w); };
function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('show'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), 2600); }

function expandSeed(seed) {
  const ex = b => b.rows.map(r => Object.fromEntries(b.cols.map((c, i) => [c, r[i]])));
  const out = { campaigns: seed.campaigns.map(c => ({ ...c })), targets: seed.targets.map(t => ({ ...t })), daily: ex(seed.daily), people: ex(seed.people), registrations: ex(seed.registrations),
    reg_history: ex(seed.reg_history), checkins: ex(seed.checkins), engagement: ex(seed.engagement), tasks: [], activity: [] };
  const d = (n) => addDays(seed.event.history_end, n);
  out.tasks = [
    { id: 'TK-seed-1', title: 'Cut Paid Social to a ₹30k retargeting-only budget', owner: 'Arjun Verma', due: d(7), status: 'todo', priority: 'high', campaign_id: 'C02', notes: '₹274 per verified visitor and 50% show-up in 2025.', source: 'seed' },
    { id: 'TK-seed-2', title: 'Brief Student Referrals on a bring-a-friend code', owner: 'Dev Malhotra', due: d(10), status: 'doing', priority: 'medium', campaign_id: 'C05', notes: 'Cheapest channel at ₹69 per visitor.', source: 'seed' },
    { id: 'TK-seed-3', title: 'Write the post-fest report for the sponsor team', owner: 'Meera Iyer', due: d(-2), status: 'done', priority: 'low', campaign_id: null, notes: '', source: 'seed' },
  ];
  return out;
}
function normalise(D) {
  const nums = { daily: ['impressions', 'clicks', 'reach', 'sessions', 'reg_starts', 'spend_inr'], engagement: ['events', 'people'], targets: ['identified_goal', 'registration_goal', 'visitors_goal', 'budget_inr'], campaigns: ['budget_inr'] };
  for (const [k, cols] of Object.entries(nums)) for (const r of D[k]) for (const c of cols) if (r[c] != null && r[c] !== '') r[c] = Number(r[c]);
  for (const r of D.daily) r.date = String(r.date).slice(0, 10);
  for (const r of D.engagement) r.date = String(r.date).slice(0, 10);
  for (const r of D.tasks) if (r.due) r.due = String(r.due).slice(0, 10);
  return D;
}

// ---------- data layers ----------
const Local = {
  key: 'rangmela_gc_v1',
  async load() {
    const base = expandSeed(S.seed);
    try { const saved = JSON.parse(localStorage.getItem(this.key) || 'null'); if (saved) for (const k of ['campaigns', 'targets', 'daily', 'tasks', 'activity']) if (saved[k]) base[k] = saved[k]; } catch (e) { /* ignore */ }
    return base;
  },
  save() { try { localStorage.setItem(this.key, JSON.stringify({ campaigns: S.data.campaigns, targets: S.data.targets, daily: S.data.daily, tasks: S.data.tasks, activity: S.data.activity.slice(-200) })); } catch (e) { toast('Could not save in this browser'); } },
  async upsert(k, row) { const a = S.data[k]; const i = a.findIndex(r => r.id === row.id); if (i >= 0) a[i] = { ...a[i], ...row }; else a.push(row); this.save(); },
  async remove(k, id) { S.data[k] = S.data[k].filter(r => r.id !== id); if (k === 'campaigns') S.data.daily = S.data.daily.filter(d => d.campaign_id !== id); this.save(); },
  async reset() { localStorage.removeItem(this.key); },
};
const Remote = {
  async all(t) { let rows = [], from = 0; for (;;) { const { data, error } = await S.db.from(t).select('*').range(from, from + 999); if (error) throw error; rows = rows.concat(data); if (data.length < 1000) break; from += 1000; } return rows; },
  async load() { const out = {}; for (const [k, t] of Object.entries(TABLES)) out[k] = await this.all(t); return out; },
  async upsert(k, row) { const { error } = await S.db.from(TABLES[k]).upsert(row); if (error) throw error; const a = S.data[k]; const i = a.findIndex(r => r.id === row.id); if (i >= 0) a[i] = { ...a[i], ...row }; else a.push(row); },
  async remove(k, id) { const { error } = await S.db.from(TABLES[k]).delete().eq('id', id); if (error) throw error; S.data[k] = S.data[k].filter(r => r.id !== id); if (k === 'campaigns') S.data.daily = S.data.daily.filter(d => d.campaign_id !== id); },
  async reset(progress) {
    const seed = expandSeed(S.seed);
    for (const k of ['tasks', 'activity', 'engagement', 'checkins', 'reg_history', 'registrations', 'people', 'daily', 'targets', 'campaigns']) {
      const { error } = await S.db.from(TABLES[k]).delete().not(k === 'engagement' ? 'campaign_id' : 'id', 'is', null); if (error) throw error;
    }
    for (const k of ['campaigns', 'targets', 'daily', 'people', 'registrations', 'reg_history', 'checkins', 'engagement', 'tasks']) {
      const rows = seed[k];
      for (let i = 0; i < rows.length; i += 500) { const { error } = await S.db.from(TABLES[k]).insert(rows.slice(i, i + 500)); if (error) throw error; progress && progress(k, Math.min(i + 500, rows.length), rows.length); }
    }
  },
};
let Data = Local;
async function log(kind, detail) { const row = { id: uid('L'), at: new Date().toISOString(), kind, detail }; try { await Data.upsert('activity', row); } catch (e) { S.data.activity.push(row); } }

// ---------- metrics engine ----------
function compute(D, asOf) {
  const T = eod(asOf), evStart = ts(EVENT.starts_at), evEnd = ts(EVENT.ends_at);
  const phase = T < evStart ? 'pre' : (T <= evEnd ? 'during' : 'post');
  const camps = D.campaigns.slice().sort((a, b) => String(a.id).localeCompare(String(b.id), undefined, { numeric: true }));
  const C = {};
  const blank = c => ({ c, spend: 0, impressions: 0, clicks: 0, reach: 0, sessions: 0, reg_starts: 0, identified: 0, registrations: 0, confirmed: 0, cancelled: 0, waitlisted: 0, interested: 0, visitors: 0, eng: {}, last7: { regs: 0, spend: 0 }, prev7: { regs: 0, spend: 0 } });
  camps.forEach(c => { C[c.id] = blank(c); });
  const d7 = addDays(asOf, -6), d14 = addDays(asOf, -13);
  for (const d of D.daily) { if (d.date > asOf) continue; const x = C[d.campaign_id]; if (!x) continue;
    x.spend += +d.spend_inr || 0; x.impressions += +d.impressions || 0; x.clicks += +d.clicks || 0; x.reach += +d.reach || 0; x.sessions += +d.sessions || 0; x.reg_starts += +d.reg_starts || 0;
    if (d.date >= d7) x.last7.spend += +d.spend_inr || 0; else if (d.date >= d14) x.prev7.spend += +d.spend_inr || 0; }
  const ext = new Set(); let identified = 0;
  for (const p of D.people) if (p.person_type === 'external') { ext.add(p.id); if (ts(p.first_seen_at) <= T) { identified++; if (p.campaign_id && C[p.campaign_id]) C[p.campaign_id].identified++; } }
  const regCamp = {}, regPeople = new Set(), byCamp = {}, regDates = [];
  for (const r of D.registrations) { if (!ext.has(r.person_id)) continue; const t = ts(r.registered_at); if (t > T) continue;
    regCamp[r.id] = r.campaign_id; regPeople.add(r.person_id); (byCamp[r.campaign_id || '_'] ||= new Set()).add(r.person_id); const day = istDay(r.registered_at); regDates.push(day);
    const x = C[r.campaign_id]; if (x) { if (day >= d7) x.last7.regs++; else if (day >= d14) x.prev7.regs++; } }
  for (const [k, s] of Object.entries(byCamp)) if (C[k]) C[k].registrations = s.size;
  const latest = {};
  for (const h of D.reg_history) { if (!(h.registration_id in regCamp)) continue; const t = ts(h.effective_at); if (t > T) continue; const L = latest[h.registration_id]; if (!L || t > L.t || (t === L.t && h.id > L.id)) latest[h.registration_id] = { t, s: h.status, id: h.id }; }
  const st = { confirmed: 0, cancelled: 0, waitlisted: 0, interested: 0 };
  for (const [rid, L] of Object.entries(latest)) { st[L.s] = (st[L.s] || 0) + 1; const x = C[regCamp[rid]]; if (x) x[L.s] = (x[L.s] || 0) + 1; }
  const vis = new Set(), walk = new Set(), vByCamp = {}, visDates = {};
  for (const k of D.checkins) { if (k.result !== 'admitted' || k.verification !== 'verified' || !ext.has(k.person_id)) continue; if (ts(k.occurred_at) > T) continue;
    if (!vis.has(k.person_id)) visDates[k.person_id] = istDay(k.occurred_at); vis.add(k.person_id);
    if (k.campaign_id) (vByCamp[k.campaign_id] ||= new Set()).add(k.person_id); else walk.add(k.person_id); }
  for (const [k, s] of Object.entries(vByCamp)) if (C[k]) C[k].visitors = s.size;
  for (const e of D.engagement) if (e.date <= asOf && C[e.campaign_id]) { const x = C[e.campaign_id].eng; x[e.event_type] = (x[e.event_type] || 0) + (+e.events || 0); }
  const list = camps.map(c => C[c.id]);
  const sum = k => list.reduce((a, x) => a + (x[k] || 0), 0);
  const tot = { spend: sum('spend'), impressions: sum('impressions'), clicks: sum('clicks'), reach_reported: sum('reach'), sessions: sum('sessions'), reg_starts: sum('reg_starts'),
    identified, registrations: regPeople.size, ...st, visitors: vis.size, walk_in_visitors: walk.size, campaign_visitors: sum('visitors'), campaign_identified: sum('identified') };
  const rates = x => ({ ctr: div(x.clicks, x.impressions), click_to_session: div(x.sessions, x.clicks), session_to_start: div(x.reg_starts, x.sessions), identified_to_reg: div(x.registrations, x.identified ?? x.campaign_identified),
    reg_to_confirmed: div(x.confirmed, x.registrations), confirmed_to_visit: phase === 'pre' ? null : div(x.visitors, x.confirmed), reg_to_visit: phase === 'pre' ? null : div(x.visitors, x.registrations) });
  tot.rates = rates(tot);
  const portfolio = rates({ ...tot, identified: tot.campaign_identified, visitors: tot.campaign_visitors });
  for (const x of list) {
    x.rates = rates(x); x.cpr = div(x.spend, x.registrations); x.cpv = div(x.spend, x.visitors); x.share = div(x.spend, tot.spend) || 0;
    let worst = null;
    for (const s of Object.keys(STAGES)) { const a = x.rates[s], b = portfolio[s]; if (a == null || b == null || !b) continue; const ratio = a / b; if (!worst || ratio < worst.ratio) worst = { stage: s, label: STAGES[s], rate: a, portfolio: b, ratio }; }
    x.bottleneck = worst && worst.ratio < 0.85 ? worst : null;
  }
  const tgs = D.targets.slice().sort((a, b) => ts(a.effective_at) - ts(b.effective_at)); let target = tgs[0] || {}; for (const t of tgs) if (ts(t.effective_at) <= T) target = t;
  let proj;
  if (phase === 'pre') { const days = (evStart - T) / 864e5, wk = Math.floor(days / 7); const P = w => (w > 11 ? 0.005 : PACE[w]);
    const share = Math.max(0.005, P(wk + 1) + ((7 * (wk + 1) - days) / 7) * (P(wk) - P(wk + 1))); const pr = tot.registrations / share;
    proj = { weeks_before_event: Math.round(days / 7 * 10) / 10, share_of_final_registrations_usually_in_by_now: r3(share), projected_registrations: Math.round(pr), projected_visitors: Math.round(pr * REG_TO_VISIT_2025), confidence: share < 0.2 ? 'low' : share < 0.5 ? 'medium' : 'high', method: '2025 registration curve × 72% registration→visitor (2025)' };
  } else proj = { projected_visitors: tot.visitors, method: phase === 'during' ? 'event in progress: actual so far' : 'final actual' };
  const blendedV = div(tot.spend, tot.campaign_visitors), blendedR = div(tot.spend, tot.registrations);
  for (const x of list) x.rec = recommend(x, phase, blendedV, blendedR, tot);
  // reallocation suggestion
  const stops = list.filter(x => x.rec.call === 'stop' && x.spend > 0), scales = list.filter(x => x.rec.call === 'scale');
  let realloc = null;
  if (stops.length && scales.length) {
    const key = phase === 'pre' ? 'cpr' : 'cpv';
    const moved = stops.reduce((a, x) => a + x.spend * 0.5, 0);
    const lost = stops.reduce((a, x) => a + (x[key] ? x.spend * 0.5 / x[key] : 0), 0);
    const scaleSpend = scales.reduce((a, x) => a + x.spend, 0), scaleOut = scales.reduce((a, x) => a + (phase === 'pre' ? x.registrations : x.visitors), 0);
    const eff = scaleOut ? scaleSpend / scaleOut : null; const gained = eff ? moved / eff : 0;
    realloc = { move_inr: Math.round(moved), from: stops.map(x => x.c.name), to: scales.map(x => x.c.name), unit: phase === 'pre' ? 'registrations' : 'visitors', lost: Math.round(lost), gained: Math.round(gained), net: Math.round(gained - lost),
      assumption: 'Moves 50% of the stop campaigns’ spend; assumes the scale campaigns keep their average cost per result (no diminishing returns), so treat as an upper bound.' };
  }
  return { asOf, T, phase, list, tot, target, proj, realloc, portfolio, regDates, visDates: Object.values(visDates) };
}
function recommend(x, phase, bV, bR, tot) {
  const s = x.c.status;
  if (s === 'paused' || s === 'stopped') return { call: 'watch', reasons: ['Campaign is ' + s + ' (set in Campaigns)'] };
  if (!x.spend && !x.registrations) return { call: 'watch', reasons: ['No activity recorded yet'] };
  if (phase !== 'pre' && tot.campaign_visitors) {
    const r = x.rates.reg_to_visit; const reasons = [`${inr(x.cpv)}/visitor vs ${inr(bV)} blended`, `${pc(r)} show-up`];
    if (x.cpv != null && x.cpv <= 0.8 * bV && r >= 0.7) return { call: 'scale', reasons };
    if (x.cpv == null || x.cpv >= 1.8 * bV || r < 0.55) return { call: 'stop', reasons };
    return { call: 'change', reasons: reasons.concat(x.bottleneck ? ['Fix: ' + x.bottleneck.label] : []) };
  }
  const c = x.rates.reg_to_confirmed, cb = tot.rates.reg_to_confirmed; const reasons = [`${inr(x.cpr)}/registration vs ${inr(bR)} blended`, `${pc(c)} confirmed`];
  if (x.cpr != null && x.cpr <= 0.8 * bR && c >= (cb || 0)) return { call: 'scale', reasons };
  if (x.cpr == null || x.cpr >= 1.8 * bR) return { call: 'stop', reasons };
  return { call: 'change', reasons: reasons.concat(x.bottleneck ? ['Fix: ' + x.bottleneck.label] : []) };
}

// ---------- rendering ----------
function chart(id, cfg) { if (S.charts[id]) S.charts[id].destroy(); const el = document.getElementById(id); if (!el || !window.Chart) return; S.charts[id] = new Chart(el, cfg); }
if (window.Chart) { Chart.defaults.font.family = 'Poppins, system-ui, sans-serif'; Chart.defaults.color = '#5f5f5f'; }
const chip = c => `<span class="chip ${c}">${{ scale: 'SCALE', change: 'CHANGE', stop: 'STOP', watch: 'WATCH' }[c]}</span>`;
function kpi(label, val, goal, sub, opts = {}) {
  const r = goal ? val / goal : null; const cls = r == null ? '' : r >= 1 ? 'good' : r >= 0.9 ? 'warn' : 'bad';
  return `<div class="card kpi"><div class="label">${label}</div><div class="big">${opts.money ? inr(val) : fmt(val)}</div>
    ${goal ? `<div class="bar"><i style="width:${Math.min(100, (r || 0) * 100)}%;background:${cls === 'good' ? '#1F9E89' : cls === 'warn' ? '#D88B00' : '#C8323B'}"></i></div>` : ''}
    <div class="sub">${goal ? `<b class="${cls}">${pc(r)}</b> of ${opts.money ? inr(goal) : fmt(goal)} ${opts.goalWord || 'goal'}` : ''}${sub ? ` · ${sub}` : ''}</div></div>`;
}
function render() {
  const M = S.M = compute(S.data, S.asOf);
  $('#mode').innerHTML = `<b>${S.mode === 'supabase' ? 'Live database (Supabase)' : 'Browser storage mode'}</b> · ${EVENT.name}, ${istDay(EVENT.starts_at)} to ${istDay(EVENT.ends_at)} · as of end of ${S.asOf} (IST) · phase: <b>${{ pre: 'before the fest', during: 'fest days', post: 'after the fest' }[M.phase]}</b> · target version: <b>${esc(M.target.version || '–')}</b>`;
  renderOverview(M); renderDiagnose(M); renderCampaigns(M); renderTasks(M); renderSettings(M);
}
function renderOverview(M) {
  const t = M.target, T = M.tot;
  const visTile = M.phase === 'pre'
    ? kpi('Projected verified visitors', M.proj.projected_visitors, t.visitors_goal, `projection, ${M.proj.confidence} confidence`, { goalWord: 'visitor goal' })
    : kpi('Verified outside visitors', T.visitors, t.visitors_goal, `${fmt(T.walk_in_visitors)} walk-ins`, { goalWord: 'visitor goal' });
  const cpvTxt = T.campaign_visitors ? `${inr(div(T.spend, T.campaign_visitors))} per campaign-traced visitor` : `${inr(div(T.spend, T.registrations))} per registration`;
  const dec = [];
  if (M.realloc) dec.push(`<div class="decision"><b>Reallocate ${inr(M.realloc.move_inr)}</b> from ${M.realloc.from.join(', ')} to ${M.realloc.to.join(', ')}: about <b>${M.realloc.net >= 0 ? '+' : ''}${fmt(M.realloc.net)} net ${M.realloc.unit}</b> (+${fmt(M.realloc.gained)} gained, −${fmt(M.realloc.lost)} lost).<div class="reason">${M.realloc.assumption}</div>
    <button class="btn sm o" data-mk-task="${esc(`Move ${inr(M.realloc.move_inr)} from ${M.realloc.from.join(' + ')} to ${M.realloc.to.join(' + ')}`)}" data-mk-notes="${esc(`Net ${M.realloc.net} ${M.realloc.unit} expected (dashboard estimate, ${S.asOf}).`)}">Create task</button></div>`);
  const bn = M.list.filter(x => x.bottleneck).sort((a, b) => a.bottleneck.ratio - b.bottleneck.ratio).slice(0, 3);
  bn.forEach(x => dec.push(`<div class="decision"><b>${esc(x.c.name)}: ${x.bottleneck.label}</b> converts at ${pc(x.bottleneck.rate)} vs ${pc(x.bottleneck.portfolio)} portfolio average. ${chip(x.rec.call)}
    <button class="btn sm g" data-mk-task="${esc(`Fix ${x.bottleneck.label.toLowerCase()} for ${x.c.name}`)}" data-mk-camp="${x.c.id}" data-mk-owner="${esc(x.c.owner || '')}" data-mk-notes="${esc(`${x.bottleneck.label}: ${pc(x.bottleneck.rate)} vs ${pc(x.bottleneck.portfolio)} portfolio (as of ${S.asOf}).`)}">Create task</button></div>`));
  if (!dec.length) dec.push('<div class="muted">No clear reallocation or bottleneck at this date.</div>');
  const rows = M.list.map(x => `<tr><td><b>${esc(x.c.name)}</b><div class="muted">${esc(x.c.channel || '')} · ${esc(x.c.owner || '')}${x.c.status && x.c.status !== 'active' ? ' · ' + esc(x.c.status) : ''}</div></td>
    <td class="n">${inr(x.spend)}</td><td class="n">${fmt(x.identified)}</td><td class="n">${fmt(x.registrations)}</td><td class="n">${fmt(x.confirmed)}</td><td class="n">${M.phase === 'pre' ? '–' : fmt(x.visitors)}</td>
    <td class="n">${inr(x.cpr)}</td><td class="n">${M.phase === 'pre' ? '–' : inr(x.cpv)}</td><td class="n">${M.phase === 'pre' ? pc(x.rates.reg_to_confirmed) : pc(x.rates.reg_to_visit)}</td>
    <td class="call">${chip(x.rec.call)}<div class="reason">${x.rec.reasons.map(esc).join(' · ')}</div></td></tr>`).join('');
  $('#tab-overview').innerHTML = `
  <div class="row r4">${visTile}${kpi('Registrations (distinct people)', T.registrations, t.registration_goal, `${fmt(T.confirmed)} confirmed`)}
    ${kpi('Identified outside people', T.identified, t.identified_goal)}${kpi('Marketing spend', T.spend, t.budget_inr, cpvTxt, { money: true, goalWord: 'approved budget' })}</div>
  <div class="row r2"><div class="card"><h3>Growth funnel <small>distinct outside people, as of ${S.asOf}</small></h3><div class="chart-box"><canvas id="cFunnel"></canvas></div>
      <div class="note">Top of funnel (anonymous counts): ${fmt(T.impressions)} impressions → ${fmt(T.clicks)} clicks (${pc(T.rates.ctr)}) → ${fmt(T.sessions)} landing sessions → ${fmt(T.reg_starts)} form starts. Registration status now: ${fmt(T.confirmed)} confirmed, ${fmt(T.cancelled)} cancelled, ${fmt(T.waitlisted)} waitlisted, ${fmt(T.interested)} interested.</div></div>
    <div class="card"><h3>Registrations vs goal <small>cumulative, by day</small></h3><div class="chart-box"><canvas id="cPace"></canvas></div>
      <div class="note">${M.phase === 'pre' ? `Projection: ${fmt(M.proj.projected_registrations)} registrations → ${fmt(M.proj.projected_visitors)} visitors (${M.proj.method}; ${M.proj.weeks_before_event} weeks out, ${pc(M.proj.share_of_final_registrations_usually_in_by_now)} of registrations are usually in by now).` : `Final: ${fmt(T.visitors)} verified outside visitors (${fmt(T.campaign_visitors)} traced to campaigns, ${fmt(T.walk_in_visitors)} walk-ins).`}</div></div></div>
  <div class="row r2"><div class="card"><h3>Campaign performance <small>scale / change / stop rules: cost ≤0.8× blended and ≥70% show-up = scale; ≥1.8× blended or &lt;55% show-up = stop</small></h3>
      <div style="overflow-x:auto"><table><thead><tr><th>Campaign</th><th class="n">Spend</th><th class="n">Leads</th><th class="n">Regs</th><th class="n">Confirmed</th><th class="n">Visitors</th><th class="n">₹/reg</th><th class="n">₹/visitor</th><th class="n">${M.phase === 'pre' ? 'Confirmed %' : 'Show-up %'}</th><th>Call</th></tr></thead><tbody>${rows}</tbody></table></div></div>
    <div class="card"><h3>Decisions to make</h3>${dec.join('')}<h3 style="margin-top:14px">${M.phase === 'pre' ? 'Cost per registration' : 'Cost per verified visitor'} <small>by campaign</small></h3><div class="chart-box" style="height:220px"><canvas id="cCost"></canvas></div></div></div>`;
  const F = [T.identified, T.registrations, T.confirmed, M.phase === 'pre' ? M.proj.projected_visitors : T.visitors];
  chart('cFunnel', { type: 'bar', data: { labels: ['Identified people', 'Registered', 'Confirmed (now)', M.phase === 'pre' ? 'Projected visitors' : 'Verified visitors'], datasets: [{ data: F, backgroundColor: ['#0D3B66', '#1E5288', '#E2602B', '#F4A81D'] }] },
    options: { indexAxis: 'y', maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => fmt(c.raw) + (c.dataIndex ? ` (${pc(c.raw / F[c.dataIndex - 1])} of previous)` : '') } } }, scales: { x: { grid: { color: '#eee' } }, y: { grid: { display: false } } } } });
  const days = []; for (let d = EVENT.history_start; d <= S.asOf && d <= EVENT.history_end; d = addDays(d, 1)) days.push(d);
  const cnt = {}; for (const d of M.regDates) cnt[d] = (cnt[d] || 0) + 1; let c = 0; const cum = days.map(d => (c += cnt[d] || 0));
  chart('cPace', { type: 'line', data: { labels: days, datasets: [{ label: 'Registrations', data: cum, borderColor: '#0D3B66', pointRadius: 0, borderWidth: 2.5, fill: false },
    { label: 'Goal', data: days.map(() => M.target.registration_goal), borderColor: '#E2602B', borderDash: [6, 4], pointRadius: 0, borderWidth: 1.5 }] },
    options: { maintainAspectRatio: false, plugins: { legend: { position: 'bottom' } }, scales: { x: { ticks: { maxTicksLimit: 8 }, grid: { display: false } }, y: { beginAtZero: true, grid: { color: '#eee' } } } } });
  const key = M.phase === 'pre' ? 'cpr' : 'cpv';
  chart('cCost', { type: 'bar', data: { labels: M.list.map(x => x.c.name), datasets: [{ data: M.list.map(x => Math.round(x[key] || 0)), backgroundColor: M.list.map(x => ({ scale: '#1F9E89', change: '#D88B00', stop: '#C8323B', watch: '#8c8a99' }[x.rec.call])) }] },
    options: { indexAxis: 'y', maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => inr(c.raw) } } }, scales: { x: { grid: { color: '#eee' } }, y: { grid: { display: false } } } } });
}
function renderDiagnose(M) {
  const st = Object.keys(STAGES);
  const head = st.map(s => `<th class="n">${STAGES[s]}</th>`).join('');
  const rows = M.list.map(x => `<tr><td><b>${esc(x.c.name)}</b></td>${st.map(s => { const a = x.rates[s], b = M.portfolio[s]; const cls = a == null || b == null ? '' : a / b < 0.85 ? 'stage-low' : a / b > 1.15 ? 'stage-high' : ''; return `<td class="n ${cls}">${pc(a)}</td>`; }).join('')}<td>${x.bottleneck ? esc(x.bottleneck.label) : '<span class="muted">none</span>'}</td></tr>`).join('');
  const port = `<tr><td><b>Portfolio</b></td>${st.map(s => `<td class="n"><b>${pc(M.portfolio[s])}</b></td>`).join('')}<td></td></tr>`;
  const ch = M.list.map(x => { const d = x.last7.regs - x.prev7.regs; return `<tr><td>${esc(x.c.name)}</td><td class="n">${fmt(x.prev7.regs)}</td><td class="n">${fmt(x.last7.regs)}</td><td class="n ${d > 0 ? 'good' : d < 0 ? 'bad' : ''}">${d > 0 ? '+' : ''}${fmt(d)}</td><td class="n">${inr(x.prev7.spend)}</td><td class="n">${inr(x.last7.spend)}</td></tr>`; }).join('');
  const ev = ['page_visit', 'brochure_download', 'registration_start', 'nurture_email_opened', 'nurture_email_clicked', 'event_question_submitted', 'opted_out'];
  const eng = M.list.map(x => `<tr><td>${esc(x.c.name)}</td>${ev.map(e => `<td class="n">${fmt(x.eng[e] || 0)}</td>`).join('')}<td class="n">${pc(div(x.eng.opted_out || 0, x.identified))}</td></tr>`).join('');
  $('#tab-diagnose').innerHTML = `
  <div class="card" style="margin-bottom:14px"><h3>Where each campaign leaks <small>stage conversion vs portfolio; red = 15%+ below, green = 15%+ above</small></h3><div style="overflow-x:auto"><table><thead><tr><th>Campaign</th>${head}<th>Bottleneck</th></tr></thead><tbody>${rows}${port}</tbody></table></div>
    <div class="note">Impression, click, session and form-start counts are anonymous platform counts (not unique people), so the first three stages show direction, not exact conversion of individuals.</div></div>
  <div class="row r2e"><div class="card"><h3>Weekly registrations by campaign</h3><div class="chart-box"><canvas id="cWeekly"></canvas></div></div>
    <div class="card"><h3>What changed: last 7 days vs previous 7 <small>to ${S.asOf}</small></h3><table><thead><tr><th>Campaign</th><th class="n">Regs prev</th><th class="n">Regs last</th><th class="n">Change</th><th class="n">Spend prev</th><th class="n">Spend last</th></tr></thead><tbody>${ch}</tbody></table></div></div>
  <div class="card"><h3>Engagement by campaign <small>identified actions, to ${S.asOf}</small></h3><div style="overflow-x:auto"><table><thead><tr><th>Campaign</th>${ev.map(e => `<th class="n">${e.replace(/_/g, ' ')}</th>`).join('')}<th class="n">opt-out rate</th></tr></thead><tbody>${eng}</tbody></table></div></div>`;
  const wk = {}; const T = M.T;
  const regMap = {}; for (const r of S.data.registrations) regMap[r.id] = r;
  const ext = new Set(S.data.people.filter(p => p.person_type === 'external').map(p => p.id));
  for (const r of S.data.registrations) { if (!ext.has(r.person_id) || ts(r.registered_at) > T) continue; const w = weekStart(istDay(r.registered_at)); (wk[w] ||= {})[r.campaign_id] = ((wk[w] || {})[r.campaign_id] || 0) + 1; }
  const weeks = Object.keys(wk).sort(); const pal = ['#0D3B66', '#E2602B', '#F4A81D', '#1F9E89', '#5E86B5', '#C8323B', '#8A6FB0', '#6b6b6b', '#B06F00'];
  chart('cWeekly', { type: 'bar', data: { labels: weeks, datasets: M.list.map((x, i) => ({ label: x.c.name, data: weeks.map(w => wk[w][x.c.id] || 0), backgroundColor: pal[i % pal.length] })) },
    options: { maintainAspectRatio: false, plugins: { legend: { position: 'bottom', labels: { boxWidth: 10, font: { size: 10 } } } }, scales: { x: { stacked: true, grid: { display: false } }, y: { stacked: true, grid: { color: '#eee' } } } } });
}
function renderCampaigns(M) {
  const rows = S.data.campaigns.slice().sort((a, b) => String(a.id).localeCompare(String(b.id), undefined, { numeric: true })).map(c => { const x = M.list.find(y => y.c.id === c.id);
    return `<tr data-id="${esc(c.id)}"><td><b>${esc(c.id)}</b></td><td><input class="cell" data-f="name" value="${esc(c.name)}"></td><td><input class="cell" data-f="channel" value="${esc(c.channel || '')}"></td><td><input class="cell" data-f="owner" value="${esc(c.owner || '')}"></td>
    <td><select class="cell" data-f="status">${['active', 'paused', 'stopped', 'planned'].map(s => `<option ${c.status === s ? 'selected' : ''}>${s}</option>`).join('')}</select></td>
    <td><input class="cell num" data-f="budget_inr" type="number" value="${c.budget_inr ?? ''}" placeholder="–"></td><td class="n">${inr(x ? x.spend : 0)}</td><td><input class="cell" data-f="notes" value="${esc(c.notes || '')}"></td>
    <td style="white-space:nowrap"><button class="btn sm" data-save-camp>Save</button> <button class="btn sm g" data-open-daily>Daily data</button> <button class="btn sm r" data-del-camp>Delete</button></td></tr>`; }).join('');
  const sel = S.sel && S.data.campaigns.find(c => c.id === S.sel);
  let daily = '';
  if (sel) {
    const ds = S.data.daily.filter(d => d.campaign_id === sel.id).sort((a, b) => b.date.localeCompare(a.date));
    daily = `<div class="card" style="margin-top:14px"><h3>Daily data: ${esc(sel.name)} <small>${ds.length} days · edits update every chart and the copilot</small></h3>
      <div class="toolbar"><input type="date" id="newDay" class="cell" style="width:160px" value="${S.asOf}"><button class="btn sm o" id="addDay">Add day</button><span class="muted">Spend is net INR for that day.</span></div>
      <div style="max-height:420px;overflow:auto"><table><thead><tr><th>Date</th><th class="n">Impressions</th><th class="n">Clicks</th><th class="n">Reach</th><th class="n">Sessions</th><th class="n">Form starts</th><th class="n">Spend ₹</th><th></th></tr></thead><tbody>
      ${ds.map(d => `<tr data-did="${esc(d.id)}"><td style="white-space:nowrap">${d.date}</td>${['impressions', 'clicks', 'reach', 'sessions', 'reg_starts', 'spend_inr'].map(f => `<td><input class="cell num" type="number" data-f="${f}" value="${d[f] ?? 0}"></td>`).join('')}<td style="white-space:nowrap"><button class="btn sm" data-save-day>Save</button> <button class="btn sm r" data-del-day>×</button></td></tr>`).join('')}</tbody></table></div></div>`;
  }
  $('#tab-campaigns').innerHTML = `<div class="card"><h3>Campaigns <small>edit owner, status, budget or notes, then Save; status “paused/stopped” changes the call</small></h3>
    <div class="toolbar"><button class="btn o" id="addCamp">+ New campaign</button><span class="muted">Budget is the planned allocation; spend comes from daily data.</span></div>
    <div style="overflow-x:auto"><table><thead><tr><th>ID</th><th>Name</th><th>Channel</th><th>Owner</th><th>Status</th><th class="n">Budget ₹</th><th class="n">Spend to date</th><th>Notes</th><th></th></tr></thead><tbody>${rows}</tbody></table></div></div>${daily}`;
}
function renderTasks(M) {
  const camps = Object.fromEntries(S.data.campaigns.map(c => [c.id, c.name]));
  const col = (k, title) => { const items = S.data.tasks.filter(t => (t.status || 'todo') === k).sort((a, b) => String(a.due || '9').localeCompare(String(b.due || '9')));
    return `<div class="col"><h4>${title} <span class="pill">${items.length}</span></h4>${items.map(t => `<div class="task" data-tid="${esc(t.id)}"><div class="t">${esc(t.title)} ${t.source === 'copilot' ? '<span class="ai">· from Copilot</span>' : ''}</div>
      <div class="meta">${esc(t.owner || 'unassigned')} · due <span class="${t.due && t.due < S.asOf && k !== 'done' ? 'overdue' : ''}">${esc(t.due || '–')}</span> · ${esc(t.priority || 'medium')}${t.campaign_id ? ' · ' + esc(camps[t.campaign_id] || t.campaign_id) : ''}</div>
      ${t.notes ? `<div class="muted">${esc(t.notes)}</div>` : ''}<div style="margin-top:6px">${k !== 'todo' ? '<button class="btn sm g" data-move="-1">◀</button> ' : ''}${k !== 'done' ? '<button class="btn sm g" data-move="1">▶</button> ' : ''}<button class="btn sm g" data-edit-task>Edit</button> <button class="btn sm r" data-del-task>Delete</button></div></div>`).join('') || '<div class="muted">Nothing here.</div>'}</div>`; };
  const open = S.data.tasks.filter(t => t.status !== 'done'); const overdue = open.filter(t => t.due && t.due < S.asOf).length;
  $('#tab-tasks').innerHTML = `<div class="toolbar"><button class="btn o" id="addTask">+ New task</button><span class="muted">${open.length} open · ${overdue} overdue as of ${S.asOf}. Tasks created by the Copilot are tagged.</span></div>
    <div class="board">${col('todo', 'To do')}${col('doing', 'In progress')}${col('done', 'Done')}</div>`;
}
function renderSettings(M) {
  const tg = S.data.targets.slice().sort((a, b) => ts(a.effective_at) - ts(b.effective_at));
  const act = S.data.activity.slice().sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 15);
  $('#tab-settings').innerHTML = `<div class="row r2e"><div class="card"><h3>Targets and approved budget <small>the version in force on the as-of date is used</small></h3>
    <table><thead><tr><th>Version</th><th>Effective (IST)</th><th class="n">Identified</th><th class="n">Registrations</th><th class="n">Visitors</th><th class="n">Budget ₹</th><th></th></tr></thead><tbody>
    ${tg.map(t => `<tr data-tgid="${esc(t.id)}"><td><input class="cell" data-f="version" value="${esc(t.version || '')}"></td><td><input class="cell" type="date" data-f="effective_at" value="${istDay(t.effective_at)}"></td>
      ${['identified_goal', 'registration_goal', 'visitors_goal', 'budget_inr'].map(f => `<td><input class="cell num" type="number" data-f="${f}" value="${t[f] ?? ''}"></td>`).join('')}<td><button class="btn sm" data-save-tg>Save</button></td></tr>`).join('')}</tbody></table>
    <div class="toolbar" style="margin-top:10px"><button class="btn g sm" id="addTarget">+ New target version</button></div></div>
    <div class="card"><h3>Data</h3><p class="muted">Mode: <b>${S.mode === 'supabase' ? 'Supabase (shared, persistent for everyone)' : 'this browser only (localStorage)'}</b>. Source: CampusFest 2025 attendee dataset, duplicates removed by stable ID, all times IST.</p>
    <p class="muted">Counts loaded: ${fmt(S.data.people.length)} people · ${fmt(S.data.registrations.length)} registrations · ${fmt(S.data.reg_history.length)} status versions · ${fmt(S.data.checkins.length)} check-in events · ${fmt(S.data.daily.length)} campaign-days.</p>
    <button class="btn r" id="resetData">Reset to the original 2025 dataset</button><div class="note">Restores campaigns, targets, daily data and the sample tasks; removes your edits.</div>
    <h3 style="margin-top:16px">Recent changes</h3>${act.length ? act.map(a => `<div class="muted">${esc(String(a.at).slice(0, 16).replace('T', ' '))} · <b>${esc(a.kind)}</b> · ${esc(a.detail)}</div>`).join('') : '<div class="muted">No edits yet.</div>'}</div></div>`;
}

// ---------- modal & events ----------
function modal(html) { $('#modalCard').innerHTML = html; $('#modal').hidden = false; }
function closeModal() { $('#modal').hidden = true; }
$('#modal').addEventListener('click', e => { if (e.target.id === 'modal' || e.target.dataset.close != null) closeModal(); });
function taskForm(t = {}) {
  const camps = S.data.campaigns.map(c => `<option value="${esc(c.id)}" ${t.campaign_id === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('');
  modal(`<h3>${t.id ? 'Edit task' : 'New task'}</h3><form id="taskForm"><label>Title</label><input class="cell" name="title" required value="${esc(t.title || '')}">
    <label>Owner</label><input class="cell" name="owner" value="${esc(t.owner || '')}" list="owners"><datalist id="owners">${[...new Set(S.data.campaigns.map(c => c.owner).filter(Boolean))].map(o => `<option value="${esc(o)}">`).join('')}</datalist>
    <label>Due date</label><input class="cell" type="date" name="due" value="${esc(t.due || addDays(S.asOf, 7))}">
    <label>Priority</label><select class="cell" name="priority">${['high', 'medium', 'low'].map(p => `<option ${(t.priority || 'medium') === p ? 'selected' : ''}>${p}</option>`).join('')}</select>
    <label>Status</label><select class="cell" name="status">${[['todo', 'To do'], ['doing', 'In progress'], ['done', 'Done']].map(([v, l]) => `<option value="${v}" ${(t.status || 'todo') === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
    <label>Campaign</label><select class="cell" name="campaign_id"><option value="">(none)</option>${camps}</select>
    <label>Notes</label><textarea class="cell" name="notes" rows="3">${esc(t.notes || '')}</textarea>
    <div class="toolbar" style="margin-top:12px"><button class="btn o" type="submit">Save task</button><button class="btn g" type="button" data-close>Cancel</button></div></form>`);
  $('#taskForm').onsubmit = async e => { e.preventDefault(); const f = Object.fromEntries(new FormData(e.target)); const row = { ...t, ...f, id: t.id || uid('TK-'), campaign_id: f.campaign_id || null, source: t.source || 'manual', updated_at: new Date().toISOString() };
    if (!t.id) row.created_at = new Date().toISOString();
    await safe(() => Data.upsert('tasks', row)); await log(t.id ? 'task updated' : 'task created', row.title); closeModal(); render(); toast('Task saved'); };
}
async function safe(fn) { try { await fn(); return true; } catch (e) { console.error(e); toast('Save failed: ' + (e.message || e)); return false; } }

document.addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.tab) { document.querySelectorAll('#tabs button').forEach(x => x.classList.toggle('on', x === b)); document.querySelectorAll('.tab').forEach(s => s.classList.toggle('on', s.id === 'tab-' + b.dataset.tab)); render(); return; }
  if (b.dataset.date) { S.asOf = b.dataset.date; $('#asof').value = S.asOf; render(); return; }
  if (b.dataset.mkTask != null) { taskForm({ title: b.dataset.mkTask, notes: b.dataset.mkNotes || '', campaign_id: b.dataset.mkCamp || null, owner: b.dataset.mkOwner || '', priority: 'high' }); return; }
  const tr = b.closest('tr');
  if (b.dataset.saveCamp != null) { const id = tr.dataset.id; const c = S.data.campaigns.find(x => x.id === id); const row = { ...c, updated_at: new Date().toISOString() };
    tr.querySelectorAll('[data-f]').forEach(i => { row[i.dataset.f] = i.dataset.f === 'budget_inr' ? (i.value === '' ? null : Number(i.value)) : i.value; });
    if (await safe(() => Data.upsert('campaigns', row))) { await log('campaign updated', `${row.name}: status ${row.status}, owner ${row.owner}, budget ${row.budget_inr ?? '–'}`); render(); toast('Campaign saved'); } return; }
  if (b.dataset.openDaily != null) { S.sel = tr.dataset.id; renderCampaigns(S.M); return; }
  if (b.dataset.delCamp != null) { const id = tr.dataset.id; if (!confirm('Delete this campaign and its daily data? Registrations and check-ins stay.')) return; if (await safe(() => Data.remove('campaigns', id))) { await log('campaign deleted', id); if (S.sel === id) S.sel = null; render(); } return; }
  if (b.dataset.saveDay != null) { const d = S.data.daily.find(x => x.id === tr.dataset.did); const row = { ...d }; tr.querySelectorAll('[data-f]').forEach(i => { row[i.dataset.f] = Number(i.value) || 0; });
    if (await safe(() => Data.upsert('daily', row))) { await log('daily data edited', `${row.campaign_id} ${row.date}: spend ₹${row.spend_inr}, sessions ${row.sessions}`); render(); toast('Day saved; analytics updated'); } return; }
  if (b.dataset.delDay != null) { const id = tr.dataset.did; if (await safe(() => Data.remove('daily', id))) { await log('daily row deleted', id); render(); } return; }
  if (b.id === 'addDay') { const date = $('#newDay').value; if (!date) return; const id = `AD-${S.sel}-${date.replace(/-/g, '')}`; if (S.data.daily.some(d => d.id === id)) return toast('That day already exists');
    const row = { id, campaign_id: S.sel, date, impressions: 0, clicks: 0, reach: 0, sessions: 0, reg_starts: 0, spend_inr: 0, platform: 'manual entry' }; if (await safe(() => Data.upsert('daily', row))) { await log('daily row added', id); render(); } return; }
  if (b.id === 'addCamp') { modal(`<h3>New campaign</h3><form id="campForm"><label>Name</label><input class="cell" name="name" required><label>Channel</label><input class="cell" name="channel" placeholder="e.g. city_tour, creators, ambassadors">
      <label>Owner</label><input class="cell" name="owner"><label>Planned budget ₹</label><input class="cell" type="number" name="budget_inr"><label>Status</label><select class="cell" name="status"><option>planned</option><option>active</option></select>
      <label>Objective / notes</label><textarea class="cell" name="notes" rows="2"></textarea><div class="toolbar" style="margin-top:12px"><button class="btn o">Create</button><button class="btn g" type="button" data-close>Cancel</button></div></form>`);
    $('#campForm').onsubmit = async ev => { ev.preventDefault(); const f = Object.fromEntries(new FormData(ev.target)); const n = 1 + Math.max(0, ...S.data.campaigns.map(c => +(String(c.id).match(/\d+/) || [0])[0]));
      const row = { id: 'C' + String(n).padStart(2, '0'), name: f.name, channel: f.channel, owner: f.owner, budget_inr: f.budget_inr ? Number(f.budget_inr) : null, status: f.status, notes: f.notes, objective: f.notes, audience: '', source: 'added in app', updated_at: new Date().toISOString() };
      if (await safe(() => Data.upsert('campaigns', row))) { await log('campaign created', row.name); closeModal(); S.sel = row.id; render(); } }; return; }
  if (b.id === 'addTask') return taskForm();
  const card = b.closest('.task');
  if (card) { const t = S.data.tasks.find(x => x.id === card.dataset.tid); if (!t) return;
    if (b.dataset.move) { const order = ['todo', 'doing', 'done']; const s = order[Math.max(0, Math.min(2, order.indexOf(t.status || 'todo') + Number(b.dataset.move)))]; if (await safe(() => Data.upsert('tasks', { ...t, status: s, updated_at: new Date().toISOString() }))) { await log('task moved', `${t.title} → ${s}`); render(); } return; }
    if (b.dataset.editTask != null) return taskForm(t);
    if (b.dataset.delTask != null) { if (!confirm('Delete this task?')) return; if (await safe(() => Data.remove('tasks', t.id))) { await log('task deleted', t.title); render(); } return; } }
  if (b.dataset.saveTg != null) { const t = S.data.targets.find(x => x.id === tr.dataset.tgid); const row = { ...t }; tr.querySelectorAll('[data-f]').forEach(i => { const f = i.dataset.f; row[f] = f === 'version' ? i.value : f === 'effective_at' ? i.value + 'T09:00:00+05:30' : Number(i.value); });
    if (await safe(() => Data.upsert('targets', row))) { await log('targets updated', `${row.version}: visitors ${row.visitors_goal}, registrations ${row.registration_goal}, budget ₹${row.budget_inr}`); render(); toast('Targets saved'); } return; }
  if (b.id === 'addTarget') { const last = S.data.targets.slice().sort((a, b2) => ts(a.effective_at) - ts(b2.effective_at)).pop() || {}; const row = { ...last, id: uid('T'), version: 'New target version', effective_at: S.asOf + 'T09:00:00+05:30' }; if (await safe(() => Data.upsert('targets', row))) { await log('target version added', row.version); render(); } return; }
  if (b.id === 'resetData') { if (!confirm('Reset everything to the original 2025 dataset? Your edits and tasks will be removed.')) return; b.disabled = true; b.textContent = 'Resetting…';
    try { await Data.reset((k, n, t) => { b.textContent = `Loading ${k}: ${n}/${t}`; }); await loadData(); render(); toast('Original dataset restored'); } catch (err) { toast('Reset failed: ' + err.message); } b.disabled = false; return; }
});
$('#asof').addEventListener('change', e => { if (e.target.value) { S.asOf = e.target.value; render(); } });

// ---------- copilot ----------
function context() {
  const M = S.M || compute(S.data, S.asOf);
  const camp = x => ({ id: x.c.id, name: x.c.name, channel: x.c.channel, owner: x.c.owner, status: x.c.status, planned_budget_inr: x.c.budget_inr ?? null, notes: x.c.notes || '',
    spend_inr: x.spend, impressions: x.impressions, clicks: x.clicks, landing_sessions: x.sessions, form_starts: x.reg_starts, identified_people: x.identified, registrations: x.registrations,
    status_now: { confirmed: x.confirmed, cancelled: x.cancelled, waitlisted: x.waitlisted, interested: x.interested }, verified_visitors: M.phase === 'pre' ? 'not yet (event not started)' : x.visitors,
    rates: Object.fromEntries(Object.entries(x.rates).map(([k, v]) => [k, r3(v)])), cost_per_registration_inr: x.cpr && Math.round(x.cpr), cost_per_visitor_inr: x.cpv && Math.round(x.cpv), share_of_spend: r3(x.share),
    bottleneck: x.bottleneck ? { stage: x.bottleneck.label, rate: r3(x.bottleneck.rate), portfolio_rate: r3(x.bottleneck.portfolio) } : null, recommendation: x.rec, last_7_days: x.last7, previous_7_days: x.prev7, engagement_events: x.eng });
  const wk = {}; for (const d of M.regDates) { const w = weekStart(d); wk[w] = (wk[w] || 0) + 1; }
  const sp = {}; for (const d of S.data.daily) if (d.date <= S.asOf) { const w = weekStart(d.date); sp[w] = (sp[w] || 0) + (+d.spend_inr || 0); }
  const weeks = [...new Set([...Object.keys(wk), ...Object.keys(sp)])].sort();
  return { app: 'Rangmela Growth Center (attendee growth)', dataset: 'CampusFest 2025 attendee data (fictional, provided by the brief) plus any edits made in the app', event: EVENT, as_of_end_of_day_IST: S.asOf, phase: M.phase,
    targets_in_force: M.target, all_target_versions: S.data.targets, totals: { ...M.tot, rates: Object.fromEntries(Object.entries(M.tot.rates).map(([k, v]) => [k, r3(v)])), blended_cost_per_campaign_visitor_inr: M.tot.campaign_visitors ? Math.round(M.tot.spend / M.tot.campaign_visitors) : null },
    projection: M.proj, campaigns: M.list.map(camp), weekly: weeks.map(w => ({ week_starting: w, registrations: wk[w] || 0, spend_inr: sp[w] || 0 })), reallocation_suggestion: M.realloc,
    decision_rules: 'scale if cost per result ≤ 0.8× blended and show-up ≥ 70% (or confirmed rate ≥ portfolio before the event); stop if ≥ 1.8× blended or show-up < 55%; otherwise change, fixing the bottleneck stage. Bottleneck = stage 15%+ below portfolio rate.',
    open_tasks: S.data.tasks.filter(t => t.status !== 'done').map(t => ({ title: t.title, owner: t.owner, due: t.due, status: t.status, campaign_id: t.campaign_id, priority: t.priority })),
    campaign_owners: [...new Set(S.data.campaigns.map(c => c.owner).filter(Boolean))], recent_changes: S.data.activity.slice(-10),
    not_in_data: ['age, gender, college, city or any demographics', 'ticket price, revenue, sponsor deals', 'survey or satisfaction feedback', 'competitor fests', 'unique reach across days (reach is per-day platform-reported)', 'cost of anything except marketing spend', 'reasons why a person cancelled'] };
}
function md(s) {
  return esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/^#{1,4}\s*(.+)$/gm, '<b>$1</b>').replace(/^\s*[-*]\s+/gm, '• ').replace(/`([^`]+)`/g, '<code>$1</code>');
}
function addMsg(role, html, cls = '') { const d = document.createElement('div'); d.className = 'msg ' + (role === 'user' ? 'user' : 'bot') + ' ' + cls; d.innerHTML = html; $('#chatBody').appendChild(d); $('#chatBody').scrollTop = 1e9; return d; }
async function ask(q) {
  if (S.busy || !q.trim()) return; S.busy = true; $('#chatInput').value = '';
  S.chat.push({ role: 'user', content: q }); addMsg('user', esc(q)); const wait = addMsg('bot', '<span class="muted">Checking the data…</span>');
  try {
    const r = await fetch('/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages: S.chat, context: context() }) });
    const j = await r.json().catch(() => ({ error: 'The copilot service did not answer (is /api/chat deployed?)' }));
    if (!r.ok || j.error) throw new Error(j.error || ('HTTP ' + r.status));
    S.chat.push({ role: 'assistant', content: j.text }); if (j.model) $('#chatModel').textContent = j.model;
    const acts = []; const text = j.text.replace(/```action\s*([\s\S]*?)```/g, (_, body) => { try { acts.push(JSON.parse(body.trim())); } catch (e) { /* ignore bad block */ } return ''; }).trim();
    wait.innerHTML = md(text) + (j.calc ? `<div class="calc">calculation: ${esc(j.calc).slice(0, 600)}</div>` : '');
    acts.forEach(a => actionCard(wait, a));
  } catch (err) { wait.className = 'msg bot err'; wait.textContent = 'Copilot error: ' + err.message; S.chat.pop(); }
  S.busy = false;
}
function actionCard(host, a) {
  const box = document.createElement('div'); box.className = 'action';
  const camp = id => (S.data.campaigns.find(c => c.id === id) || {}).name || id || '—';
  if (a.type === 'create_task') box.innerHTML = `<b>Proposed task</b><br>${esc(a.title)}<br><span class="muted">Owner: ${esc(a.owner || 'unassigned')} · due ${esc(a.due || '–')} · ${esc(a.priority || 'medium')} · ${esc(camp(a.campaign_id))}</span>${a.notes ? `<br><span class="muted">${esc(a.notes)}</span>` : ''}`;
  else if (a.type === 'update_campaign') box.innerHTML = `<b>Proposed change to ${esc(camp(a.campaign_id))}</b><br>${esc(Object.entries(a.changes || {}).map(([k, v]) => `${k} → ${v}`).join(', '))}`;
  else return;
  const ok = document.createElement('button'); ok.className = 'btn sm o'; ok.textContent = 'Confirm';
  const no = document.createElement('button'); no.className = 'btn sm g'; no.textContent = 'Dismiss';
  ok.onclick = async () => { ok.disabled = no.disabled = true;
    if (a.type === 'create_task') { const row = { id: uid('TK-'), title: a.title, owner: a.owner || '', due: a.due || addDays(S.asOf, 7), status: 'todo', priority: a.priority || 'medium', campaign_id: S.data.campaigns.some(c => c.id === a.campaign_id) ? a.campaign_id : null, notes: a.notes || '', source: 'copilot', created_at: new Date().toISOString(), updated_at: new Date().toISOString() };
      if (await safe(() => Data.upsert('tasks', row))) { await log('task created by copilot', row.title); box.innerHTML = `✓ Task created in Tasks: <b>${esc(row.title)}</b>`; S.chat.push({ role: 'user', content: `(I confirmed. The task "${row.title}" now exists in the Tasks board.)` }); render(); } }
    else { const c = S.data.campaigns.find(x => x.id === a.campaign_id); if (!c) { box.textContent = 'That campaign no longer exists.'; return; }
      const allowed = ['status', 'owner', 'budget_inr', 'notes', 'name', 'channel']; const ch = Object.fromEntries(Object.entries(a.changes || {}).filter(([k]) => allowed.includes(k)));
      if (await safe(() => Data.upsert('campaigns', { ...c, ...ch, updated_at: new Date().toISOString() }))) { await log('campaign updated by copilot', `${c.name}: ${JSON.stringify(ch)}`); box.innerHTML = `✓ ${esc(c.name)} updated`; S.chat.push({ role: 'user', content: `(I confirmed. ${c.name} was updated: ${JSON.stringify(ch)}.)` }); render(); } } };
  no.onclick = () => { box.innerHTML = '<span class="muted">Dismissed.</span>'; };
  box.appendChild(document.createElement('br')); box.appendChild(ok); box.appendChild(no); host.appendChild(box);
}
const CHIPS = ['Which campaigns should we scale, change or stop, and why?', 'Why did we miss the visitor goal?', 'What is the biggest bottleneck for Paid Social?', 'If we move half of Creator Partners’ spend to Student Referrals, what happens?', 'Create a task for the weakest campaign', 'How many visitors came from Kolkata colleges?'];
$('#chips').innerHTML = CHIPS.map(c => `<button type="button">${esc(c)}</button>`).join('');
$('#chips').addEventListener('click', e => { const b = e.target.closest('button'); if (b) ask(b.textContent); });
$('#chatForm').addEventListener('submit', e => { e.preventDefault(); ask($('#chatInput').value); });
$('#chatInput').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask($('#chatInput').value); } });
$('#openChat').onclick = () => $('#chat').classList.add('open');
$('#closeChat').onclick = () => $('#chat').classList.remove('open');

// ---------- boot ----------
async function loadData() { S.data = normalise(await Data.load()); }
async function init() {
  $('#tab-overview').innerHTML = '<div class="loading">Loading data…</div>';
  try { const r = await fetch('/api/config'); if (r.ok) S.cfg = await r.json(); } catch (e) { S.cfg = {}; }
  S.seed = await (await fetch('data/seed.json')).json(); EVENT = S.seed.event;
  if (S.cfg.supabaseUrl && S.cfg.supabaseAnonKey && window.supabase) { S.db = window.supabase.createClient(S.cfg.supabaseUrl, S.cfg.supabaseAnonKey); S.mode = 'supabase'; Data = Remote; }
  try { await loadData(); }
  catch (e) { console.error(e); toast('Database not reachable; using browser storage'); S.mode = 'local'; Data = Local; await loadData(); }
  if (S.mode === 'supabase' && !S.data.campaigns.length) {
    $('#tab-overview').innerHTML = `<div class="card" style="max-width:560px;margin:40px auto"><h3>The database is empty</h3><p>Load the original CampusFest 2025 dataset into Supabase (about 20,000 rows, under a minute).</p><button class="btn o" id="seedNow">Load the 2025 dataset</button><div class="note" id="seedMsg"></div></div>`;
    $('#seedNow').onclick = async () => { $('#seedNow').disabled = true; try { await Remote.reset((k, n, t) => { $('#seedMsg').textContent = `Loading ${k}: ${n}/${t}`; }); await loadData(); start(); } catch (err) { $('#seedMsg').textContent = 'Failed: ' + err.message + ' (did you run schema.sql?)'; } };
    return;
  }
  start();
}
function start() {
  S.asOf = EVENT.history_end; $('#asof').value = S.asOf; $('#asof').min = EVENT.history_start; $('#asof').max = EVENT.history_end;
  $('#quick').innerHTML = [['Launch', '2025-01-20'], ['Targets revised', '2025-03-15'], ['Fest eve', '2025-04-11'], ['Final', EVENT.history_end]].map(([l, d]) => `<button data-date="${d}">${l}</button>`).join('');
  if (!S.cfg.copilot) $('#chatModel').textContent = 'needs GEMINI_API_KEY on the server';
  addMsg('bot', md('Hi! I answer from the live data on this page (as of the date at the top), show my working, and can draft tasks or campaign changes for you to **confirm**. Try a suggestion below.'));
  render();
}
init();
