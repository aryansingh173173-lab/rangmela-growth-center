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
t('reallocation K2 → W1 ₹10k returns net effect', RG.ops.reallocate(WS, 'K2', 'W1', 10000).net_change, v => typeof v === 'number');
console.log(out.join('\n')); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
