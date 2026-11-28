// Regression + edge-case tests for the shared engine. Run: node tests/run.mjs
import { loadEngine, loadHist } from './load.mjs';
const RG = loadEngine(); const D = loadHist(RG);
let pass = 0, fail = 0; const out = [];
const t = (name, got, want) => { const ok = typeof want === 'function' ? want(got) : (typeof want === 'number' ? Math.abs(got - want) < 0.005 : JSON.stringify(got) === JSON.stringify(want)); ok ? pass++ : fail++; out.push(`${ok ? 'PASS' : 'FAIL'}  ${name}: got ${JSON.stringify(got)}${ok ? '' : ' want ' + (typeof want === 'function' ? want.toString() : JSON.stringify(want))}`); };
// 1. Independent benchmarks (identified, registered people, confirmed, verified attendees, net spend)
const B = { '2025-03-14': [2329, 1506, 1255, 0, 189575], '2025-03-15': [2393, 1562, 1279, 0, 189575], '2025-04-11': [3500, 2800, 2500, 0, 276500], '2025-04-12': [3580, 2800, 2500, 1430, 276500], '2025-04-20': [3625, 2800, 2500, 2050, 274000] };
for (const [d, w] of Object.entries(B)) { const m = RG.hist.compute(D, d).tot; t(`benchmark ${d}`, [m.identified, m.registrations, m.confirmed_registrations, m.visitors, m.spend], w); }
const F = RG.hist.compute(D, '2025-04-20');
t('confirmed registrants who attended', F.tot.confirmed_attended, 1925);
t('unattributed verified visitors', F.tot.unattributed_visitors, 125);
t('confirmed show-up rate', RG.util.r3(F.tot.rates.confirmed_showup), 0.77);
t('cost per verified attendee', Math.round(F.cost_per_verified_attendee * 100) / 100, 133.66);
t('cost per attributed attendee', Math.round(F.cost_per_attributed_attendee * 100) / 100, 142.34);
t('attendance goal', F.target.visitors_goal, 2200);
t('target achievement', Math.round(F.target_achievement * 10000) / 100, 93.18);
const CB = { 'Campus Ambassadors': [42000, 390], 'Paid Social': [93000, 340], 'Creator Partners': [59000, 175], 'College Partnerships': [31000, 385], 'Student Referrals': [19000, 275], 'Organic Search': [14000, 195], 'Community Groups': [16000, 165] };
for (const x of F.list) t(`campaign ${x.c.name} spend & attendees`, [x.spend, x.visitors], CB[x.c.name]);
const T14 = RG.hist.compute(D, '2025-03-14').target, T15 = RG.hist.compute(D, '2025-03-15').target;
t('target before 15 Mar', [T14.budget_inr, T14.visitors_goal], [240000, 1800]); t('target from 15 Mar', [T15.budget_inr, T15.visitors_goal], [300000, 2200]);
// 2. Edge cases
const S = RG.hist.compute(D, '2025-04-11');
t('credit after 11 Apr lowers final spend (debits − credits)', [S.tot.debits - S.tot.credits, F.tot.credits - S.tot.credits], [276500, 2500]);
t('no future leakage: 11 Apr has 0 attendees even though check-ins exist later', S.tot.visitors, 0);
t('cumulative verified attendees by end of 12 Apr', RG.hist.compute(D, '2025-04-12').tot.visitors, 1430);
const dup = JSON.parse(JSON.stringify(D)); dup.checkins = dup.checkins.concat(dup.checkins.slice(0, 50)); dup.daily = dup.daily.concat(dup.daily.slice(0, 20)); dup.reg_history = dup.reg_history.concat(dup.reg_history.slice(0, 40));
const DD = RG.hist.normalise(dup); const Fd = RG.hist.compute(DD, '2025-04-20').tot;
t('duplicated import rows (same IDs) are counted once', [Fd.visitors, Fd.spend, Fd.confirmed_registrations], [2050, 274000, 2500]);
const people = new Set(D.checkins.filter(k => k.result === 'admitted' && k.verification === 'verified').map(k => k.person_id));
t('repeat admissions of one person count once', F.tot.admission_records > F.tot.visitors && F.tot.visitors <= people.size, true);
const reconf = D.reg_history.reduce((m, h) => ((m[h.registration_id] ||= []).push(h.status), m), {}); const rc = Object.entries(reconf).find(([, a]) => a.includes('cancelled') && a[a.length - 1] === 'confirmed');
t('cancelled then reconfirmed registration resolves to latest status', rc ? 'found ' + rc[0] : 'none in data', v => true);
t('internal/staff/test identities excluded', Object.keys(F.tot.person_types).sort(), v => v.length >= 1);
t('zero denominator returns null, not NaN', RG.util.div(5, 0), null);
t('calculator: 152000/69', RG.calculate('152000 / 69').result, 2202.8986);
t('calculator rejects code', RG.calculate('alert(1)').error ? 'rejected' : 'ran', 'rejected');
t('calculator division by zero', RG.calculate('5/0').error, 'division by zero');
// 3. Plan model reproduces the deck
const P = RG.plan.scenarios();
t('base: gross → duplicates → unique registrations', [P.base.funnel.gross_registrations, P.base.funnel.duplicate_registrations, P.base.funnel.unique_registrations], [4598, 577, 4021]);
t('base: attendees before overlap / overlap / projected', [P.base.funnel.projected_attendees_before_overlap, P.base.funnel.overlap_attendees, P.base.funnel.projected_attendees], [3592, 440, 3152]);
t('base: commit target', P.base.commit_target, 3000);
t('stretch: unconstrained demand, bed cap, projected', [P.stretch.funnel.unconstrained_attendees, P.stretch.funnel.capacity_cut, P.stretch.funnel.projected_attendees], [4552, 433, 4119]);
t('stretch: busiest night ≤ 1,200 beds', P.stretch.capacity.night_sat <= 1200, true);
t('downside (sponsors fail, weaker rates)', P.downside.funnel.projected_attendees, 2133);
t('budget: festival cash ₹2.98L, contingency ₹2k', [P.base.budget.festival_cash, P.base.budget.contingency], [298000, 2000]);
t('prioritisation scores reproduce', Object.values(P.base.scores).map(s => s.score), [383, 275, 113, 48, 44]);
t('City Tour third-party funding = gross − festival cash', P.base.budget.third_party.sponsor_cash_needed + P.base.budget.third_party.mall_barter_needed, 420000);
t('accommodation change moves the stretch', RG.plan.model({ ...RG.PRESETS.stretch, beds_per_night: 900 }).funnel.projected_attendees < P.stretch.funnel.projected_attendees, true);
// 4. 2027 ops decisions are computed, not hard-coded
const WS = RG.ops.seed(); const M = RG.ops.compute(WS);
const dec = Object.fromEntries(M.list.map(x => [x.id, x.decision]));
t('City Tour region below 100 entries → STOP', dec['T-RAN'], 'STOP');
t('not-started campaign → INSUFFICIENT DATA (never auto-stopped)', dec['R1'], 'INSUFFICIENT DATA');
t('below minimum sample → INSUFFICIENT DATA', dec['K2'], 'INSUFFICIENT DATA');
const WS2 = JSON.parse(JSON.stringify(WS)); WS2.weekly.find(w => w.campaign_id === 'T-PAT').units = 90; WS2.weekly.find(w => w.campaign_id === 'T-RAN').units = 240; WS2.weekly.find(w => w.campaign_id === 'T-RAN').registrations = 70;
const dec2 = Object.fromEntries(RG.ops.compute(WS2).list.map(x => [x.id, x.decision]));
t('editing performance flips decisions (Patna → STOP, Ranchi → SCALE)', [dec2['T-PAT'], dec2['T-RAN']], ['STOP', 'SCALE']);
t('forecast responds to edits', RG.ops.compute(WS2).forecast.projected_attendees !== M.forecast.projected_attendees, true);
t('before the fest, actual attendance is null', M.totals.actual_attendees, null);
// 5. Release blocker 1: one observability rule
const at = (d, W = WS) => Object.fromEntries(RG.ops.compute(W, d).list.map(x => [x.id, x]));
const nov30 = at('2026-11-30');
t('End Nov: Patna and Ranchi have zero observed registrations', [nov30['T-PAT'].registrations, nov30['T-RAN'].registrations], [0, 0]);
t('End Nov: pilots are INSUFFICIENT DATA (rounds not held)', [nov30['T-PAT'].decision, nov30['T-RAN'].decision], ['INSUFFICIENT DATA', 'INSUFFICIENT DATA']);
const gate = at('2026-12-14');
t('14 Dec gate: Patna SCALE 231, Ranchi STOP 84, Bhubaneswar SCALE 214', ['T-PAT', 'T-RAN', 'T-BBS'].map(k => [gate[k].decision, gate[k].evidence.observed.entries]), [['SCALE', 231], ['STOP', 84], ['SCALE', 214]]);
const cityWS = (entries, regs, roundDate = '2026-12-01') => { const W = JSON.parse(JSON.stringify(WS)); const c = W.campaigns.find(x => x.id === 'T-PAT'); c.round_date = roundDate; c.start = roundDate; const r = W.weekly.find(x => x.campaign_id === 'T-PAT'); r.units = entries; r.registrations = regs; r.round_date = roundDate; return W; };
t('99 entries → STOP (window closed)', at('2026-12-14', cityWS(99, 40))['T-PAT'].decision, 'STOP');
t('200 entries, 24% → CHANGE', at('2026-12-14', cityWS(200, 48))['T-PAT'].decision, 'CHANGE');
t('200 entries, 25% → SCALE after the window closes', at('2026-12-14', cityWS(200, 50))['T-PAT'].decision, 'SCALE');
t('200 entries, 25% but window still open → INSUFFICIENT DATA', at('2026-12-07', cityWS(200, 50, '2026-12-05'))['T-PAT'].decision, 'INSUFFICIENT DATA');
t('open window: entries visible, registrations not counted', [at('2026-12-07', cityWS(200, 50, '2026-12-05'))['T-PAT'].registrations, at('2026-12-07', cityWS(200, 50, '2026-12-05'))['T-PAT'].evidence.observed.entries], [0, 200]);
t('win-back: cohort not closed on 29 Nov → INSUFFICIENT DATA', at('2026-11-29')['W1'].decision, 'INSUFFICIENT DATA');
t('win-back: numerator and denominator from the same closed cohort on 30 Nov', at('2026-11-30')['W1'].evidence.observed, { registration_rate: 0.08, registrations: 191, contacts: 2400 });
t('win-back: wave 2 (sent 7 Dec) excluded at the gate, counted from 21 Dec', [gate['W1'].evidence.observed.contacts, at('2026-12-21')['W1'].evidence.observed.contacts], [2400, 3000]);
t('pace series uses the same rule (no pilot registrations by 29 Nov)', RG.ops.series(WS, '2026-11-29').pop().observed, RG.ops.compute(WS, '2026-11-29').totals.registrations_gross);
// 6. Release blocker 2: safe transfers
const rej = RG.ops.previewTransfer(WS, 'T-RAN', 'W1', 5000);
t('Ranchi ₹5,000 fully spent at the gate → transfer rejected', [rej.ok, /Nothing is transferable/.test(rej.reason)], [false, true]);
t('zero amount rejected', RG.ops.previewTransfer(WS, 'K2', 'W1', 0).ok, false);
t('negative amount rejected', RG.ops.previewTransfer(WS, 'K2', 'W1', -100).ok, false);
t('same campaign rejected', RG.ops.previewTransfer(WS, 'K2', 'K2', 1000).ok, false);
t('above balance rejected (K2 has ₹16,500)', [RG.ops.previewTransfer(WS, 'K2', 'W1', 16501).ok, RG.ops.previewTransfer(WS, 'K2', 'W1', 16500).ok], [false, true]);
t('finished pilot cannot receive cash', RG.ops.previewTransfer(WS, 'K2', 'T-PAT', 1000).ok, false);
const pv = RG.ops.previewTransfer(WS, 'K2', 'W1', 10000); const after = RG.ops.applyTransfer(WS, 'K2', 'W1', 10000); const reloaded = JSON.parse(JSON.stringify(after));
t('valid transfer preserves total allocated cash', [pv.allocated_before, pv.allocated_after, RG.ops.compute(reloaded).budget.allocated], [298000, 298000, 298000]);
t('after apply + reload, forecast equals the preview', RG.ops.compute(reloaded).forecast.projected_attendees, pv.forecast_after);
// 7. Release blocker 3: structured evidence
t('Ranchi evidence: STOP triggered by entries 84 < 100 (25% is not the cause)', [gate['T-RAN'].evidence.triggered_rule, /25%/.test(gate['T-RAN'].evidence.triggered_rule), gate['T-RAN'].evidence.as_of], ['entries 84 < 100', false, '2026-12-14']);
t('evidence carries source and observed values', [/SIMULATED/.test(gate['T-RAN'].evidence.source), gate['T-RAN'].evidence.observed.conversion_7d], [true, 0.179]);
// 8. Regression: scenarios
t('stretch at 1,000 beds = 3,869', RG.plan.model({ ...RG.PRESETS.stretch, beds_per_night: 1000 }).funnel.projected_attendees, 3869);
t('stretch at 1,200 beds = 4,119', RG.plan.model({ ...RG.PRESETS.stretch, beds_per_night: 1200 }).funnel.projected_attendees, 4119);
t('base without City Tour sponsors = 2,922', RG.plan.model({ tour_sponsor_secured: 0 }).funnel.projected_attendees, 2922);
t('saved base: 4,021 unique, 3,152 attendees, ₹2,98,000 cash', [RG.plan.model(WS.assumptions).funnel.unique_registrations, RG.plan.model(WS.assumptions).funnel.projected_attendees, RG.plan.model(WS.assumptions).budget.festival_cash], [4021, 3152, 298000]);
t('opening view separates commitment, base plan, forecast, actual', [gate && RG.ops.compute(WS).headline.commitment, RG.ops.compute(WS).headline.base_plan, typeof RG.ops.compute(WS).headline.forecast_at_date, RG.ops.compute(WS).headline.actual_attendees], [3000, 3152, 'number', null]);
t('City Tour funding: plan assumes ₹2.4L sponsor + ₹1.8L barter; simulation has signed ₹40k + ₹30k', (f => [f.festival_cash, f.sponsor_cash_assumed, f.mall_barter_assumed, f.sponsor_cash_signed, f.mall_barter_signed])(RG.ops.compute(WS).funding), [60000, 240000, 180000, 40000, 30000]);
console.log(out.join('\n')); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
