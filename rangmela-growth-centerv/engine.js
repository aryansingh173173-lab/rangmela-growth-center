'use strict';
/* Rangmela Growth Center: shared deterministic analytics engine.
   One engine feeds the dashboard, the simulator, the Copilot tools and the regression tests.
   - RG.hist : CampusFest 2025 historical metrics from the supplied Attendee Dataset (read-only source).
   - RG.plan : the Rangmela '27 quantitative model (base / downside / stretch), budget and capacity.
   - RG.ops  : 2027 campaign tracking on clearly labelled SIMULATED operational data, forecasts and decision states.
   The language model never does arithmetic: it calls RG.tools, which return computed numbers. */
(function (root) {
  const div = (a, b) => (b ? a / b : null);
  const r1 = x => (x == null || !isFinite(x)) ? null : Math.round(x * 10) / 10;
  const r3 = x => (x == null || !isFinite(x)) ? null : Math.round(x * 1000) / 1000;
  const rnd = x => (x == null || !isFinite(x)) ? null : Math.round(x);
  const ts = v => (v ? Date.parse(v) : NaN);
  const eod = d => Date.parse(d + 'T23:59:59.999+05:30');
  const istDay = v => new Date(Date.parse(v) + 5.5 * 3600e3).toISOString().slice(0, 10);
  const addDays = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
  const daysBetween = (a, b) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 864e5);
  const weekStart = d => { const t = new Date(d + 'T12:00:00Z'); const w = (t.getUTCDay() + 6) % 7; return addDays(d, -w); };
  const inr = n => (n == null || !isFinite(n)) ? '–' : (n < 0 ? '−₹' : '₹') + Math.abs(Math.round(n)).toLocaleString('en-IN');
  const pc = x => (x == null || !isFinite(x)) ? '–' : (x * 100).toFixed(1).replace(/\.0$/, '') + '%';
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

  // =====================================================================================
  // HISTORICAL — CampusFest 2025 (source: RISA Labs Attendee Dataset, deduplicated by stable IDs)
  // =====================================================================================
  const PACE = { 11: 0.005, 10: 0.034, 9: 0.1, 8: 0.19, 7: 0.295, 6: 0.392, 5: 0.463, 4: 0.54, 3: 0.657, 2: 0.785, 1: 0.902, 0: 1 };
  const STAGES = { ctr: 'Impression → click', click_to_session: 'Click → landing visit', session_to_start: 'Landing → form start', identified_to_reg: 'Lead → registration', reg_to_confirmed: 'Registration → confirmed', confirmed_to_visit: 'Confirmed → attended' };

  function expandSeed(seed) {
    const ex = b => b.rows.map(r => Object.fromEntries(b.cols.map((c, i) => [c, r[i]])));
    return { event: seed.event, campaigns: seed.campaigns.map(c => ({ ...c })), targets: seed.targets.map(t => ({ ...t })), daily: ex(seed.daily), people: ex(seed.people),
      registrations: ex(seed.registrations), reg_history: ex(seed.reg_history), checkins: ex(seed.checkins), engagement: ex(seed.engagement), source_stats: seed.source_stats || null };
  }
  function normalise(D) {
    const nums = { daily: ['impressions', 'clicks', 'reach', 'sessions', 'reg_starts', 'spend_inr'], engagement: ['events', 'people'], targets: ['identified_goal', 'registration_goal', 'visitors_goal', 'budget_inr'] };
    for (const [k, cols] of Object.entries(nums)) for (const r of (D[k] || [])) for (const c of cols) if (r[c] != null && r[c] !== '') r[c] = Number(r[c]);
    for (const r of D.daily) r.date = String(r.date).slice(0, 10);
    for (const r of (D.engagement || [])) r.date = String(r.date).slice(0, 10);
    // Defensive: deduplicate identical stable IDs again (import retries), keep first copy.
    for (const k of ['daily', 'people', 'registrations', 'reg_history', 'checkins']) { const seen = new Set(); D[k] = D[k].filter(r => (seen.has(r.id) ? false : (seen.add(r.id), true))); }
    return D;
  }

  /** Full historical snapshot at end of `asOf` (IST). No record after the snapshot can leak in. */
  function histCompute(D, asOf) {
    const EVENT = D.event;
    const T = eod(asOf), evStart = ts(EVENT.starts_at), evEnd = ts(EVENT.ends_at);
    const phase = T < evStart ? 'pre' : (T <= evEnd ? 'during' : 'post');
    const camps = D.campaigns.slice().sort((a, b) => String(a.id).localeCompare(String(b.id), undefined, { numeric: true }));
    const C = {};
    camps.forEach(c => { C[c.id] = { c, spend: 0, debits: 0, credits: 0, impressions: 0, clicks: 0, reach: 0, sessions: 0, reg_starts: 0, identified: 0, registrations: 0, reg_records: 0, confirmed: 0, cancelled: 0, waitlisted: 0, interested: 0, visitors: 0, visitors_by_reg_campaign: 0, eng: {}, last7: { regs: 0, spend: 0 }, prev7: { regs: 0, spend: 0 } }; });
    const d7 = addDays(asOf, -6), d14 = addDays(asOf, -13);
    let debits = 0, credits = 0;
    for (const d of D.daily) { if (d.date > asOf) continue; const x = C[d.campaign_id]; if (!x) continue; const s = +d.spend_inr || 0;
      x.spend += s; if (s >= 0) { x.debits += s; debits += s; } else { x.credits += -s; credits += -s; }
      x.impressions += +d.impressions || 0; x.clicks += +d.clicks || 0; x.reach += +d.reach || 0; x.sessions += +d.sessions || 0; x.reg_starts += +d.reg_starts || 0;
      if (d.date >= d7) x.last7.spend += s; else if (d.date >= d14) x.prev7.spend += s; }
    const ext = new Set(), typeCount = {}; let identified = 0;
    for (const p of D.people) { typeCount[p.person_type] = (typeCount[p.person_type] || 0) + 1; if (p.person_type !== 'external') continue; ext.add(p.id);
      if (ts(p.first_seen_at) <= T) { identified++; if (p.campaign_id && C[p.campaign_id]) C[p.campaign_id].identified++; } }
    const regCamp = {}, regPerson = {}, regPeople = new Set(), byCamp = {}, regDates = [];
    let regRecords = 0;
    for (const r of D.registrations) { if (!ext.has(r.person_id)) continue; const t = ts(r.registered_at); if (!(t <= T)) continue;
      regRecords++; regCamp[r.id] = r.campaign_id; regPerson[r.id] = r.person_id; regPeople.add(r.person_id); (byCamp[r.campaign_id || '_'] ||= new Set()).add(r.person_id);
      const day = istDay(r.registered_at); regDates.push(day); const x = C[r.campaign_id]; if (x) { x.reg_records++; if (day >= d7) x.last7.regs++; else if (day >= d14) x.prev7.regs++; } }
    for (const [k, s] of Object.entries(byCamp)) if (C[k]) C[k].registrations = s.size;
    // latest eligible status version per registration
    const latest = {};
    for (const h of D.reg_history) { if (!(h.registration_id in regCamp)) continue; const t = ts(h.effective_at); if (!(t <= T)) continue; const L = latest[h.registration_id];
      if (!L || t > L.t || (t === L.t && h.id > L.id)) latest[h.registration_id] = { t, s: h.status, id: h.id }; }
    const st = { confirmed: 0, cancelled: 0, waitlisted: 0, interested: 0 }; const confirmedPeople = new Set();
    for (const [rid, L] of Object.entries(latest)) { st[L.s] = (st[L.s] || 0) + 1; if (L.s === 'confirmed') confirmedPeople.add(regPerson[rid]); const x = C[regCamp[rid]]; if (x) x[L.s] = (x[L.s] || 0) + 1; }
    // verified external attendance: admitted + verified, each person once
    const vis = new Set(), walk = new Set(), vByCamp = {}, firstDay = {}; let attempts = 0, nonVerified = 0;
    for (const k of D.checkins) { if (ts(k.occurred_at) > T) continue; attempts++;
      if (k.result !== 'admitted' || k.verification !== 'verified' || !ext.has(k.person_id)) { nonVerified++; continue; }
      const day = istDay(k.occurred_at); if (!firstDay[k.person_id] || day < firstDay[k.person_id]) firstDay[k.person_id] = day; vis.add(k.person_id);
      if (k.campaign_id) (vByCamp[k.campaign_id] ||= new Set()).add(k.person_id); }
    const attributed = new Set(); for (const s of Object.values(vByCamp)) for (const p of s) attributed.add(p);
    for (const p of vis) if (!attributed.has(p)) walk.add(p);
    for (const [k, s] of Object.entries(vByCamp)) if (C[k]) C[k].visitors = s.size;
    // alternative attribution: campaign on the person's registration
    const regCampOfPerson = {}; for (const r of D.registrations) if (ext.has(r.person_id) && ts(r.registered_at) <= T && r.campaign_id && !regCampOfPerson[r.person_id]) regCampOfPerson[r.person_id] = r.campaign_id;
    for (const p of vis) { const c = regCampOfPerson[p]; if (c && C[c]) C[c].visitors_by_reg_campaign++; }
    const confirmedAttended = [...confirmedPeople].filter(p => vis.has(p)).length;
    for (const e of (D.engagement || [])) if (e.date <= asOf && C[e.campaign_id]) { const x = C[e.campaign_id].eng; x[e.event_type] = (x[e.event_type] || 0) + (+e.events || 0); }
    const list = camps.map(c => C[c.id]);
    const sum = k => list.reduce((a, x) => a + (x[k] || 0), 0);
    const tot = { spend: debits - credits, debits, credits, impressions: sum('impressions'), clicks: sum('clicks'), reach_reported_sum: sum('reach'), sessions: sum('sessions'), reg_starts: sum('reg_starts'),
      identified, registrations: regPeople.size, registration_records: regRecords, ...st, confirmed_registrations: st.confirmed, confirmed_people: confirmedPeople.size,
      visitors: vis.size, unattributed_visitors: walk.size, walk_in_visitors: walk.size, campaign_visitors: attributed.size, confirmed_attended: confirmedAttended,
      admission_records: attempts, non_verified_or_internal_admissions: nonVerified, campaign_identified: sum('identified'), person_types: typeCount };
    const rates = x => ({ ctr: div(x.clicks, x.impressions), click_to_session: div(x.sessions, x.clicks), session_to_start: div(x.reg_starts, x.sessions), identified_to_reg: div(x.registrations, x.identified ?? x.campaign_identified),
      reg_to_confirmed: div(x.confirmed, x.registrations), confirmed_to_visit: phase === 'pre' ? null : div(x.visitors, x.confirmed), reg_to_visit: phase === 'pre' ? null : div(x.visitors, x.registrations) });
    tot.rates = rates(tot);
    tot.rates.confirmed_showup = phase === 'pre' ? null : div(confirmedAttended, confirmedPeople.size);
    const portfolio = rates({ ...tot, identified: tot.campaign_identified, visitors: tot.campaign_visitors });
    for (const x of list) {
      x.rates = rates(x); x.cpr = div(x.spend, x.registrations); x.cpv = div(x.spend, x.visitors); x.share = div(x.spend, tot.spend) || 0;
      let worst = null;
      for (const s of Object.keys(STAGES)) { const a = x.rates[s], b = portfolio[s]; if (a == null || b == null || !b) continue; const ratio = a / b; if (!worst || ratio < worst.ratio) worst = { stage: s, label: STAGES[s], rate: a, portfolio: b, ratio }; }
      x.bottleneck = worst && worst.ratio < 0.85 ? worst : null;
    }
    const tgs = D.targets.slice().sort((a, b) => ts(a.effective_at) - ts(b.effective_at)); let target = null; for (const t of tgs) if (ts(t.effective_at) <= T) target = t;
    // daily cumulative verified attendees (for "how many by 12 April")
    const byDay = {}; for (const d of Object.values(firstDay)) byDay[d] = (byDay[d] || 0) + 1;
    let proj;
    if (phase === 'pre') { const days = (evStart - T) / 864e5, wk = Math.floor(days / 7); const P = w => (w > 11 ? 0.005 : PACE[w]);
      const share = Math.max(0.005, P(wk + 1) + ((7 * (wk + 1) - days) / 7) * (P(wk) - P(wk + 1))); const pr = tot.registrations / share;
      proj = { weeks_before_event: r1(days / 7), share_of_final_registrations_usually_in_by_now: r3(share), projected_registrations: rnd(pr), projected_visitors: rnd(pr * (2050 / 2800)),
        confidence: share < 0.2 ? 'low' : share < 0.5 ? 'medium' : 'high', method: 'ESTIMATE: registrations ÷ share usually in by this week (2025 curve) × 73.2% registered→attended (2,050 ÷ 2,800, includes walk-ins)', is_estimate: true };
    } else proj = { projected_visitors: tot.visitors, method: phase === 'during' ? 'ACTUAL so far (event in progress)' : 'ACTUAL final', is_estimate: false };
    const blendedV = div(tot.spend, tot.campaign_visitors), blendedR = div(tot.spend, tot.registrations);
    for (const x of list) x.rec = histRecommend(x, phase, blendedV, blendedR, tot);
    return { env: 'hist2025', asOf, T, phase, list, tot, target, proj, portfolio, regDates, visitorsByFirstDay: byDay,
      cost_per_verified_attendee: div(tot.spend, tot.visitors), cost_per_attributed_attendee: div(tot.spend, tot.campaign_visitors),
      target_achievement: target ? div(tot.visitors, target.visitors_goal) : null };
  }
  function histRecommend(x, phase, bV, bR, tot) {
    if (phase !== 'pre' && tot.campaign_visitors) {
      const r = x.rates.reg_to_visit; const reasons = [`${inr(x.cpv)} per attributed attendee vs ${inr(bV)} blended`, `${pc(r)} of registered people attended`];
      if (x.cpv != null && x.cpv <= 0.8 * bV && r >= 0.7) return { call: 'SCALE', reasons };
      if (x.cpv == null || x.cpv >= 1.8 * bV || r < 0.55) return { call: 'STOP', reasons };
      return { call: 'CHANGE', reasons: reasons.concat(x.bottleneck ? ['Fix: ' + x.bottleneck.label] : []) };
    }
    if (x.registrations < 30) return { call: 'INSUFFICIENT DATA', reasons: [`only ${x.registrations} registrations so far (minimum 30)`] };
    const c = x.rates.reg_to_confirmed, cb = tot.rates.reg_to_confirmed; const reasons = [`${inr(x.cpr)} per registration vs ${inr(bR)} blended`, `${pc(c)} confirmed`];
    if (x.cpr != null && x.cpr <= 0.8 * bR && c >= (cb || 0)) return { call: 'SCALE', reasons };
    if (x.cpr == null || x.cpr >= 1.8 * bR) return { call: 'STOP', reasons };
    return { call: 'CHANGE', reasons: reasons.concat(x.bottleneck ? ['Fix: ' + x.bottleneck.label] : []) };
  }

  // =====================================================================================
  // PLAN — Rangmela '27 quantitative model. Every headline number is a function of these assumptions.
  // (D) = from the 2025 dataset, (W) = web source, (A) = assumption.
  // =====================================================================================
  const H25 = { visitors: 2050, spend: 274000, campaign_visitors: 1925, walkins: 125, keep_att: 1410, keep_regs: 1810, keep_spend: 122000, paid_att: 515, paid_spend: 152000,
    reg_to_confirmed: 2500 / 2800, confirmed_showup: 1925 / 2500,
    showup: { referrals: 275 / 350, college: 385 / 450, ambassadors: 390 / 520, community: 165 / 200, organic: 195 / 250, paid: 340 / 680, creators: 175 / 350 } };
  const PRESETS = {
    base: { label: 'Base', budget_limit: 300000, core_haircut: 0.85, retarget_share: 0.20, retarget_inr: 30000,
      past_visitors: 7000, past_reg_rate: 0.09, past_inr: 25000, past_show: 0.76,
      colleges: 400, college_confirm: 0.25, group_size: 8, gsec_inr: 40000, gsec_show: 0.86,
      ambassadors: 42, regs_per_amb: 12, amb_inr: 21000, amb_show: 0.75,
      tour_cities: 12, entries_per_city: 200, tour_reg_rate: 0.25, tour_show: 0.80, tour_gross_per_city: 40000, tour_festival_cash: 60000, tour_sponsor_secured: 1, tour_fallback_entries: 80,
      creators: 15, regs_per_reel: 23.3, reel_show: 0.50, reels_inr: 0,
      overlap: 0.20, outstation_share: 0.80, beds_per_night: 1200, bed_use: 1.0, stay_two_nights: 0.5, stay_fri_only: 0.2, stay_sat_only: 0.3, peak_day_share: 0.6, venue_capacity: 4000, commit_buffer: 0.05 },
  };
  PRESETS.stretch = { ...PRESETS.base, label: 'Stretch', past_reg_rate: 0.12, colleges: 600, college_confirm: 0.30, group_size: 10, ambassadors: 48, regs_per_amb: 16, entries_per_city: 300, tour_reg_rate: 0.30, tour_show: 0.83, creators: 25 };
  PRESETS.downside = { ...PRESETS.base, label: 'Downside', core_haircut: 0.75, past_reg_rate: 0.05, college_confirm: 0.18, group_size: 6, regs_per_amb: 8, tour_sponsor_secured: 0, creators: 8, regs_per_reel: 12 };
  const ASSUMPTION_META = {
    budget_limit: ['Approved marketing budget (₹)', 'Same ₹3L as the 2025 revised plan (D)'], core_haircut: ['Core channels: 2025 result kept', 'New city and year: keep 85% of what the five kept channels delivered in 2025 (A)'],
    retarget_share: ['Paid social retargeting: share of 2025 paid attendees kept', '₹30k retargets people who already visited (A)'], retarget_inr: ['Retargeting budget (₹)', '(A)'],
    past_visitors: ['Past visitors reachable (5 years)', '≈1,400 a year × 5 years, 2025 had 2,050 (A)'], past_reg_rate: ['Win-back: registration rate of contacts', '9% base, slide-3 scale line is 10% (A)'], past_inr: ['Win-back budget (₹)', 'SMS/WhatsApp waves + codes (A)'], past_show: ['Win-back show-up (registered→attended)', 'Referrals/past-visitor proxy, 2025 (D)'],
    colleges: ['GSec colleges contacted', 'Hostel colleges in WB + 5 states out of 6,150 (AISHE 2022-23, W), filtered (A)'], college_confirm: ['Share of colleges that send a group', '(A)'], group_size: ['Students per college group', 'slide-3 scale line ≥8 (A)'], gsec_inr: ['GSec budget (₹)', '3 callers, letters, visits (A)'], gsec_show: ['GSec show-up', 'College Partnerships 2025: 385 ÷ 450 registered (D)'],
    ambassadors: ['Ambassadors in tour cities', '3–4 per target college across 12 cities (A)'], regs_per_amb: ['Registrations per ambassador (season)', '≈1 a week for 12 weeks; slide-3 scale line is 3 a week (A)'], amb_inr: ['Ambassador budget (₹)', 'kits + travel; plus 1 free pass each (A)'], amb_show: ['Ambassador show-up', 'Campus Ambassadors 2025: 390 ÷ 520 (D)'],
    tour_cities: ['City Tour cities', 'user decision'], entries_per_city: ['Entries per City Tour round', '(A)'], tour_reg_rate: ['Entrants who register for the fest', 'slide-3 line ≥25% (A)'], tour_show: ['City Tour show-up', 'committed contestants (A)'],
    tour_gross_per_city: ['City Tour gross cost per city (₹)', '₹5k festival cash + ₹20k sponsor cash + ₹15k mall barter (A)'], tour_festival_cash: ['City Tour festival cash (₹)', 'counted in the ₹3L (A)'], tour_sponsor_secured: ['Share of City Tour sponsor funding secured', '0 = no sponsor: fallback campus rounds (A)'], tour_fallback_entries: ['Entries per fallback campus round', 'no mall footfall (A)'],
    creators: ['Creators (one reel each)', '(A)'], regs_per_reel: ['Registrations per reel', '2025 creators: 350 regs ÷ 15 creators (D/A)'], reel_show: ['Reel show-up', 'Creator Partners 2025: 175 ÷ 350 (D)'],
    overlap: ['Overlap among new initiatives', 'same person reached twice, removed from registrations AND attendance (A)'], outstation_share: ['Outstation share of GSec + Tour + Ambassador attendees', '(A)'],
    beds_per_night: ['Free beds per night (hall common rooms)', '(A)'], bed_use: ['Outstation guests who take a free bed', 'complimentary, so assume all (A)'], stay_two_nights: ['Guests staying Fri+Sat nights', '(A)'], stay_fri_only: ['Guests staying Fri night only', '(A)'], stay_sat_only: ['Guests staying Sat night only', '(A)'],
    peak_day_share: ['Share of unique visitors on the busiest day', '(A)'], venue_capacity: ['Venue capacity, busiest day', 'to confirm with campus estates (A)'], commit_buffer: ['Buffer between model and commitment', '(A)'],
  };

  function planModel(input) {
    const A = { ...PRESETS.base, ...(input || {}) };
    const keepR2A = H25.keep_att / H25.keep_regs;
    const coreGross = H25.keep_att + H25.walkins + Math.round(H25.paid_att * A.retarget_share);
    const coreAtt = Math.round(coreGross * A.core_haircut);
    const walkinsKept = Math.round(H25.walkins * A.core_haircut);
    const retargetAtt = Math.round(H25.paid_att * A.retarget_share * A.core_haircut);
    const keptAtt = coreAtt - walkinsKept - retargetAtt;
    const keptRegs = Math.round(keptAtt / keepR2A), retargetRegs = Math.round(retargetAtt / H25.showup.paid);
    const coreRegs = keptRegs + retargetRegs; // walk-ins have no registration, retargeting converts at paid social's 50%
    // City Tour: sponsor-funded cities run full rounds; unfunded cities fall back to campus rounds on festival cash
    const fullCities = Math.round(A.tour_cities * clamp(A.tour_sponsor_secured, 0, 1)), fbCities = A.tour_cities - fullCities;
    const tourEntries = fullCities * A.entries_per_city + fbCities * A.tour_fallback_entries;
    const I = {
      past: { name: 'Past-visitor win-back', regs: Math.round(A.past_visitors * A.past_reg_rate), show: A.past_show, cash: A.past_inr, reach: A.past_visitors, reach_label: 'past visitors contacted' },
      gsec: { name: 'GSec college contingents', regs: Math.round(A.colleges * A.college_confirm * A.group_size), show: A.gsec_show, cash: A.gsec_inr, reach: A.colleges, reach_label: 'colleges contacted' },
      amb: { name: 'Campus ambassadors', regs: Math.round(A.ambassadors * A.regs_per_amb), show: A.amb_show, cash: A.amb_inr, reach: A.ambassadors, reach_label: 'ambassadors' },
      tour: { name: 'Rangmela City Tour', regs: Math.round(tourEntries * A.tour_reg_rate), show: A.tour_show, cash: A.tour_festival_cash, reach: tourEntries, reach_label: 'round entries', full_cities: fullCities, fallback_cities: fbCities },
      reels: { name: 'Sponsor-funded creator reels', regs: Math.round(A.creators * A.regs_per_reel), show: A.reel_show, cash: A.reels_inr, reach: A.creators, reach_label: 'reels' },
    };
    for (const x of Object.values(I)) x.att = Math.round(x.regs * x.show);
    const ideaRegs = Object.values(I).reduce((a, x) => a + x.regs, 0), ideaAtt = Object.values(I).reduce((a, x) => a + x.att, 0);
    const dupRegs = Math.round(ideaRegs * A.overlap), dupAtt = Math.round(ideaAtt * A.overlap);
    const grossRegs = coreRegs + ideaRegs, uniqueRegs = grossRegs - dupRegs;
    const confirmed = Math.round(uniqueRegs * H25.reg_to_confirmed);
    const demand = coreAtt + ideaAtt - dupAtt;
    // accommodation, night by night (Fri 26 and Sat 27 Mar)
    const outstation = Math.round((I.gsec.att + I.tour.att + I.amb.att) * (1 - A.overlap) * A.outstation_share);
    const friShare = A.stay_two_nights + A.stay_fri_only, satShare = A.stay_two_nights + A.stay_sat_only, peakShare = Math.max(friShare, satShare);
    const guestsMax = Math.floor(A.beds_per_night / (A.bed_use * peakShare));
    const capCut = Math.max(0, outstation - guestsMax);
    const finalAtt = demand - capCut;
    const nights = { fri: Math.round(Math.min(outstation, guestsMax) * A.bed_use * friShare), sat: Math.round(Math.min(outstation, guestsMax) * A.bed_use * satShare) };
    const peakDay = Math.round(finalAtt * A.peak_day_share);
    // budget (festival cash only; sponsor money and barter tracked separately and never counted as secured here)
    const lines = [
      { line: 'Kept 2025 channels (referrals, college partners, organic, community, ambassadors)', inr: H25.keep_spend, type: 'retained' },
      { line: 'Paid social, retargeting only', inr: A.retarget_inr, type: 'retained' },
      { line: I.past.name + ' (SMS / WhatsApp waves + friend codes)', inr: A.past_inr, type: 'initiative' }, { line: I.gsec.name + ' (calls, letters, campus visits; GSecs not paid)', inr: A.gsec_inr, type: 'initiative' }, { line: I.amb.name + ' (kits + local travel; no cash to ambassadors)', inr: A.amb_inr, type: 'initiative' },
      { line: I.tour.name + ' (festival cash)', inr: A.tour_festival_cash, type: 'initiative' }, { line: I.reels.name, inr: A.reels_inr, type: 'initiative' },
    ];
    const cash = lines.reduce((a, l) => a + l.inr, 0);
    const tourGross = fullCities * A.tour_gross_per_city + fbCities * (A.tour_festival_cash / Math.max(1, A.tour_cities));
    const sponsorCash = fullCities * 20000, barter = fullCities * 15000;
    const budget = { lines, festival_cash: cash, limit: A.budget_limit, contingency: A.budget_limit - cash,
      third_party: { city_tour_gross: Math.round(tourGross), sponsor_cash_needed: sponsorCash, mall_barter_needed: barter, reel_sponsor_income_expected: Math.round(A.creators * 10000), secured: 'none counted as secured in the plan' },
      in_kind_free_passes: A.ambassadors + A.creators + fullCities * 3, cost_per_attendee: div(cash, finalAtt), cost_per_registration: div(cash, uniqueRegs) };
    // prioritisation: score = base attendees × confidence ÷ effort (effort 1 = days of work, 5 = 12-city tour)
    const conf = { past: 0.8, gsec: 0.8, amb: 0.6, tour: 0.5, reels: 0.25 }, effort = { past: 1, gsec: 2, amb: 2, tour: 5, reels: 1 };
    const scores = Object.fromEntries(Object.keys(I).map(k => [k, { attendees: I[k].att, confidence: conf[k], effort: effort[k], score: Math.round(I[k].att * conf[k] / effort[k]), cash_per_attendee: I[k].cash ? Math.round(I[k].cash / I[k].att) : 0 }]));
    const commit = Math.round(finalAtt * (1 - A.commit_buffer) / 100) * 100;
    return { assumptions: A, core: { attendees: coreAtt, registrations: coreRegs, gross_before_haircut: coreGross, walkins: walkinsKept, kept_attendees: keptAtt, kept_registrations: keptRegs, retarget_attendees: retargetAtt, retarget_registrations: retargetRegs, reg_to_attend: r3(keepR2A) }, ideas: I,
      funnel: { gross_registrations: grossRegs, duplicate_registrations: dupRegs, unique_registrations: uniqueRegs, confirmed_registrations: confirmed,
        projected_attendees_before_overlap: coreAtt + ideaAtt, overlap_attendees: dupAtt, unconstrained_attendees: demand, capacity_cut: capCut, projected_attendees: finalAtt,
        registered_to_attended_excl_walkins: r3(div(finalAtt - walkinsKept, uniqueRegs)), implied_showup_unique_regs: r3(div(finalAtt, uniqueRegs)), identified_leads_needed: Math.round(uniqueRegs / 0.773) },
      capacity: { outstation_guests: outstation, max_guests_by_peak_night: guestsMax, beds_per_night: A.beds_per_night, night_fri: nights.fri, night_sat: nights.sat, peak_share: peakShare, peak_day_visitors: peakDay, venue_capacity: A.venue_capacity, venue_ok: peakDay <= A.venue_capacity,
        note: 'Every 2-night stay uses the same busiest night, so 1,200 beds × 3 nights ÷ 2 overstates capacity; the binding constraint is the busiest night.' },
      budget, scores, commit_target: commit, pace_gate_26feb: Math.round(uniqueRegs * PACE[4]) };
  }
  function planScenarios(overrides) {
    const out = {}; for (const k of ['downside', 'base', 'stretch']) out[k] = planModel({ ...PRESETS[k], ...(overrides || {}) }); return out;
  }

  // =====================================================================================
  // OPS — 2027 campaign tracking (SIMULATED operational data, labelled everywhere) and decisions
  // =====================================================================================
  const EVENT27 = { name: "Rangmela '27", city: 'Kolkata', starts: '2027-03-26', ends: '2027-03-28', campaign_start: '2026-11-01' };
  const KPI = {
    cpr: { label: 'cost per registration vs plan', unit: '₹/registration' },
    reg_rate: { label: 'registration rate of a closed 14-day contact cohort', unit: '%' },
    gsec: { label: 'GSec reply rate and group size', unit: '%' },
    per_amb: { label: 'registrations per active ambassador per week', unit: '/week' },
    tour_city: { label: 'round entries and % who register within 7 days', unit: 'entries' },
    per_reel: { label: 'tracked registrations per reel after 7 days', unit: '/reel' },
  };
  const THRESHOLDS = {
    reg_rate: { scale: 'registration rate ≥ 10%', change: 'registration rate 5% to < 10%', stop: 'registration rate < 5%', min_sample: '≥ 500 contacts in cohorts whose 14-day window has closed', window: '14 days after each wave; numerator and denominator from the same closed cohorts' },
    gsec: { scale: 'reply rate ≥ 30% AND average group ≥ 8', change: 'reply 15% to < 30%, or group < 8', stop: 'reply < 15% at week 4 or later', min_sample: '≥ 50 colleges contacted, ≥ 3 weeks since first contact', window: 'weekly, after the week closes' },
    per_amb: { scale: '≥ 3 per active ambassador per week (last 3 closed weeks)', change: '1 to < 3', stop: '< 1 in each of the last 3 closed weeks → replace', min_sample: '≥ 2 closed weeks', window: 'rolling 3 closed weeks' },
    tour_city: { scale: 'entries ≥ 200 AND ≥ 25% register within 7 days', change: 'entries 100 to 199, or entries ≥ 200 with < 25% registering', stop: 'entries < 100 → cancel that region', min_sample: 'round held and its 7-day window closed', window: '7 days after the round' },
    per_reel: { scale: '≥ 25 per reel', change: '10 to < 25', stop: '< 10 per reel', min_sample: '≥ 2 reels whose 7-day window has closed', window: '7 days after each reel' },
    cpr: { scale: 'cost per registration ≤ 0.8× plan AND pace ≥ 100% of plan', change: 'pace < 80% of plan', stop: 'cost per registration ≥ 1.8× plan', min_sample: '≥ 30 registrations and ≥ 4 weeks live', window: 'closed weeks, cumulative' },
  };
  /** Last day of the simulated posted ledger. Money can only be moved against the latest posted ledger; earlier dates are historical snapshots (preview only). */
  const SIM_LEDGER_AS_OF = '2026-12-14';
  const OBS_RULE = 'A simulated record counts only after it is observable at the end of the selected day (IST): weekly records when the week closes (Sunday); City Tour entries on the round day and its registrations when the 7-day window closes; win-back contacts when sent and their registrations when the 14-day cohort closes.';

  function opsSeed() {
    // Deterministic simulated operations from 1 Nov to 14 Dec 2026. Clearly labelled: SIMULATED, not observed data.
    const B = planModel(PRESETS.base);
    const camp = (o) => ({ status: 'active', budget_inr: 0, obligations_inr: 0, ...o });
    const city = (id, nm, rd, sponsorStatus, barterStatus) => camp({ id, name: `City Tour · ${nm} (pilot)`, initiative: 'tour', kpi: 'tour_city', owner: 'Kabir Sen', objective: 'Qualifier round in a mall; winners go to finals', audience: `${nm} college students`, budget_inr: 5000, start: rd, end: addDays(rd, 1), round_date: rd, plan_regs: 50, show: 0.8,
      sponsor: { name: `${nm} city sponsor`, status: sponsorStatus, cash: 20000 }, barter: { name: `${nm} mall (venue + stage)`, status: barterStatus, value: 15000 }, risks: 'Empty venue', dependencies: 'Mall barter', experiment: 'Pilot city' });
    const campaigns = [
      camp({ id: 'K1', name: 'Kolkata core channels (kept from 2025)', initiative: 'core', kpi: 'cpr', owner: 'Meera Iyer', objective: 'Repeat the five cheapest 2025 channels in Kolkata', audience: 'Kolkata college students', budget_inr: 122000, obligations_inr: 8000, start: '2026-11-01', end: '2027-03-25', plan_regs: B.core.kept_registrations, show: 0.779,
        schedule: [['2026-11-01', 0], ['2026-12-31', 0.12], ['2027-02-14', 0.40], ['2027-03-25', 1]], risks: 'New city: 2025 rates may not transfer', dependencies: 'College partner MoUs', experiment: 'Bring-a-friend code vs none' }),
      camp({ id: 'K2', name: 'Paid social, retargeting only', initiative: 'core', kpi: 'cpr', owner: 'Arjun Verma', objective: 'Retarget site visitors; no cold ads', audience: 'People who visited the site', budget_inr: 30000, start: '2026-11-15', end: '2027-03-25', plan_regs: B.core.retarget_registrations, show: 0.5,
        schedule: [['2026-11-15', 0], ['2027-01-15', 0.2], ['2027-03-25', 1]], risks: '2025: ₹274 per attendee, 50% show-up', dependencies: 'Pixel on registration page', experiment: 'Retarget 7-day vs 30-day visitors' }),
      camp({ id: 'W1', name: 'Past-visitor win-back', initiative: 'past', kpi: 'reg_rate', owner: 'Rahul Ranwa', objective: 'Re-invite past visitors with a friend code', audience: '7,000 past visitors (5 years)', budget_inr: 25000, start: '2026-11-15', end: '2027-03-10', plan_regs: B.ideas.past.regs, show: 0.76, plan_kpi: 0.09,
        schedule: [['2026-11-15', 0], ['2026-12-01', 0.33], ['2027-01-20', 0.66], ['2027-03-10', 1]], risks: 'Older years have graduated', dependencies: 'Clean contact list by 10 Nov', experiment: 'A/B message on first 1,000 contacts' }),
      camp({ id: 'G1', name: 'GSec college contingents', initiative: 'gsec', kpi: 'gsec', owner: 'Dev Malhotra', objective: 'Official invites; each college sends a group of 8+', audience: '400 hostel colleges, 6 states', budget_inr: 40000, obligations_inr: 3000, start: '2026-11-15', end: '2027-02-28', plan_regs: B.ideas.gsec.regs, show: 0.86, plan_kpi: 0.25,
        schedule: [['2026-11-15', 0], ['2026-12-31', 0.2], ['2027-02-28', 1]], risks: 'GSec agrees, students do not travel', dependencies: 'Free beds confirmed', experiment: 'Letter vs letter + call, first 50 colleges' }),
      camp({ id: 'A1', name: 'Campus ambassadors (tour cities)', initiative: 'amb', kpi: 'per_amb', owner: 'Meera Iyer', objective: 'Peer push + pass sales in every target college', audience: '42 ambassadors in 12 cities', budget_inr: 21000, obligations_inr: 6000, start: '2026-11-23', end: '2027-03-20', plan_regs: B.ideas.amb.regs, show: 0.75, plan_kpi: 1,
        schedule: [['2026-11-23', 0], ['2027-03-20', 1]], risks: 'Most go quiet after week 2', dependencies: 'Recruited by 30 Nov', experiment: 'Weekly leaderboard, one code each' }),
      city('T-PAT', 'Patna', '2026-12-05', 'signed', 'signed'),
      city('T-RAN', 'Ranchi', '2026-12-06', 'verbal only', 'verbal only'),
      city('T-BBS', 'Bhubaneswar', '2026-12-07', 'signed', 'signed'),
      camp({ id: 'T-REST', name: 'City Tour · other 9 cities', initiative: 'tour', kpi: 'tour_city', owner: 'Kabir Sen', objective: 'Run only if the pilot clears its gate', audience: '9 more cities', budget_inr: 45000, start: '2026-12-19', end: '2027-01-10', plan_regs: 450, show: 0.8, status: 'planned', risks: 'Sponsors not yet signed', dependencies: 'Pilot gate 14 Dec', experiment: 'Scale decision' }),
      camp({ id: 'R1', name: 'Sponsor-funded creator reels', initiative: 'reels', kpi: 'per_reel', owner: 'Ananya Ghosh', objective: 'Local creators feature the fest + a sponsor', audience: '15 local creators', budget_inr: 0, start: '2027-02-20', end: '2027-03-25', plan_regs: B.ideas.reels.regs, show: 0.5, plan_kpi: 23.3, status: 'planned', risks: 'Views without visits', dependencies: 'Sponsor per reel (~₹10k)', experiment: 'One tracked link per reel' }),
    ];
    // weekly rows: { week (Monday), spend, regs, dups (already registered via another campaign), confirmed, units, units2 }
    const W = [];
    const add = (cid, week, spend, regs, dups, confirmed, units, units2, extra) => W.push({ id: `${cid}-${week}`, campaign_id: cid, week, spend_inr: spend, registrations: regs, duplicates: dups, confirmed, units, units2: units2 ?? null, ...(extra || {}) });
    const weeks = ['2026-11-02', '2026-11-09', '2026-11-16', '2026-11-23', '2026-11-30', '2026-12-07'];
    // K1 core: steady, slightly ahead of plan
    [[1500, 12, 0], [1800, 18, 1], [2000, 24, 2], [2200, 30, 2], [2500, 34, 3], [2800, 41, 3]].forEach(([s, r, d], i) => add('K1', weeks[i], s, r, d, Math.round(r * 0.89), null));
    // K2 retargeting: expensive
    [[0, 0, 0], [0, 0, 0], [3000, 5, 1], [3500, 6, 1], [3500, 5, 1], [3500, 6, 2]].forEach(([s, r, d], i) => add('K2', weeks[i], s, r, d, Math.round(r * 0.8), null));
    // W1 win-back cohorts: units = contacts sent on sent_on; registrations = that cohort's registrations within 14 days
    add('W1', '2026-11-16', 10500, 191, 16, 173, 2400, null, { sent_on: '2026-11-16' });
    add('W1', '2026-12-07', 2500, 52, 4, 47, 600, null, { sent_on: '2026-12-07' });
    // G1 GSec: units = colleges contacted, units2 = colleges replied, extra.students = students committed
    add('G1', '2026-11-16', 6000, 0, 0, 0, 60, 6, { students: 40 }); add('G1', '2026-11-23', 5000, 22, 2, 20, 50, 13, { students: 96 }); add('G1', '2026-11-30', 4000, 41, 3, 38, 40, 12, { students: 90 }); add('G1', '2026-12-07', 4000, 38, 3, 35, 30, 9, { students: 70 });
    // A1 ambassadors: units = active ambassadors that week
    add('A1', '2026-11-23', 4000, 30, 3, 26, 38, null); add('A1', '2026-11-30', 2000, 48, 4, 43, 40, null); add('A1', '2026-12-07', 2000, 40, 4, 36, 33, null);
    // City Tour pilots: units = entries on the round day, registrations = registered within 7 days of the round
    add('T-PAT', '2026-11-30', 5000, 62, 4, 55, 231, null, { round_date: '2026-12-05' });
    add('T-RAN', '2026-11-30', 5000, 15, 1, 13, 84, null, { round_date: '2026-12-06' });
    add('T-BBS', '2026-12-07', 5000, 57, 5, 50, 214, null, { round_date: '2026-12-07' });
    const tasks = [
      { id: 'TK-1', title: 'Clean and segment the past-visitor list for wave 2', owner: 'Rahul Ranwa', due: '2026-12-20', status: 'in_progress', priority: 'high', campaign_id: 'W1', description: 'Split 2021–22 graduates out; send wave 2 to 2023–25 only.', expected_impact: '+1–2 pts registration rate', supporting_metric: 'W1 registration rate', completion_criteria: 'Wave 2 list uploaded', source: 'seed' },
      { id: 'TK-2', title: 'Confirm free-bed allocation with hall wardens', owner: 'Dev Malhotra', due: '2026-12-10', status: 'blocked', priority: 'high', campaign_id: 'G1', description: 'GSec groups need written bed confirmation.', expected_impact: 'Unblocks group commitments', supporting_metric: 'Peak-night beds', completion_criteria: 'Signed allocation for 1,200 beds/night', source: 'seed' },
      { id: 'TK-3', title: 'Recruit 6 replacement ambassadors', owner: 'Meera Iyer', due: '2026-12-18', status: 'todo', priority: 'medium', campaign_id: 'A1', description: 'Active ambassadors fell from 40 to 33.', expected_impact: 'Back to 40 active', supporting_metric: 'Active ambassadors', completion_criteria: '40 active in the leaderboard', source: 'seed' },
      { id: 'TK-4', title: 'Sign reel sponsors for February', owner: 'Ananya Ghosh', due: '2027-01-31', status: 'todo', priority: 'medium', campaign_id: 'R1', description: 'Need ~₹10k per reel from sponsors.', expected_impact: 'Funds 15 reels at ₹0 cash', supporting_metric: 'Sponsors signed', completion_criteria: '15 reels funded', source: 'seed' },
    ];
    return { version: 3, simulated: true, label: 'SIMULATED operational data (1 Nov – 14 Dec 2026) for demonstration. Not observed results.', asOf: '2026-12-14', ledger_as_of: SIM_LEDGER_AS_OF, updated_at: new Date().toISOString(),
      assumptions: { ...PRESETS.base }, campaigns, weekly: W, tasks, activity: [{ id: 'L0', at: new Date().toISOString(), kind: 'workspace created', detail: 'Simulated 2027 scenario loaded' }], proposals: {}, transfers: [] };
  }

  function interp(points, date) {
    if (!points || !points.length) return null; if (date <= points[0][0]) return points[0][1]; if (date >= points[points.length - 1][0]) return points[points.length - 1][1];
    for (let i = 1; i < points.length; i++) if (date <= points[i][0]) { const [d0, v0] = points[i - 1], [d1, v1] = points[i]; return v0 + (v1 - v0) * daysBetween(d0, date) / Math.max(1, daysBetween(d0, d1)); }
    return null;
  }

  /** The single observability rule. Activity (spend, contacts, entries) and results (registrations) can become visible on different dates. */
  function observability(row, c) {
    if (c && c.kpi === 'tour_city') { const rd = row.round_date || c.round_date || row.week; return { activity_on: rd, result_on: addDays(rd, 7) }; }
    if (c && c.kpi === 'reg_rate') { const sent = row.sent_on || row.week; return { activity_on: sent, result_on: addDays(sent, 14) }; }
    const end = addDays(row.week, 6); return { activity_on: end, result_on: end };
  }
  /** Rows as they were observable at end of `asOf`; result fields are zeroed (and flagged) while their window is still open. */
  function observedRows(WS, asOf) {
    const byId = Object.fromEntries(WS.campaigns.map(c => [c.id, c])); const out = [];
    for (const w of WS.weekly) {
      const c = byId[w.campaign_id]; const o = observability(w, c);
      if (o.activity_on > asOf) continue;
      const pending = o.result_on > asOf;
      out.push({ ...w, activity_on: o.activity_on, result_on: o.result_on, results_pending: pending, registrations: pending ? 0 : +w.registrations || 0, duplicates: pending ? 0 : +w.duplicates || 0, confirmed: pending ? 0 : +w.confirmed || 0, pending_registrations: pending ? +w.registrations || 0 : 0 });
    }
    return out;
  }
  function balanceOf(c, rows) {
    const posted = rows.filter(r => r.campaign_id === c.id).reduce((a, r) => a + (+r.spend_inr || 0), 0);
    const alloc = +c.budget_inr || 0, oblig = +c.obligations_inr || 0;
    return { allocation: alloc, posted_spend: posted, obligations: oblig, transferable: Math.max(0, alloc - posted - oblig) };
  }
  /** Latest posted ledger date: the simulation's ledger close, or the latest posting if someone recorded a later one. */
  function ledgerDate(WS) {
    let d = WS.ledger_as_of || SIM_LEDGER_AS_OF; const byId = Object.fromEntries(WS.campaigns.map(c => [c.id, c]));
    for (const w of WS.weekly) { const a = observability(w, byId[w.campaign_id]).activity_on; if (a > d) d = a; }
    return d;
  }
  const isHistorical = (WS, asOf) => !!asOf && asOf < ledgerDate(WS);

  function opsCompute(WS, asOfIn) {
    const asOf = asOfIn || WS.asOf; const P = planModel(WS.assumptions);
    const rows = observedRows(WS, asOf);
    const ledger = ledgerDate(WS), historical = asOf < ledger, rowsL = historical ? observedRows(WS, ledger) : rows;
    const out = [];
    for (const c of WS.campaigns) {
      const R = rows.filter(r => r.campaign_id === c.id).sort((a, b) => a.week.localeCompare(b.week));
      const s = k => R.reduce((a, r) => a + (+r[k] || 0), 0);
      const x = { c, id: c.id, name: c.name, initiative: c.initiative, owner: c.owner, status: c.status, budget_inr: +c.budget_inr || 0, spend: s('spend_inr'), registrations: s('registrations'), duplicates: s('duplicates'), confirmed: s('confirmed'), pending_registrations: s('pending_registrations'), weeks: R };
      x.balance = balanceOf(c, rows); x.ledger_balance = historical ? balanceOf(c, rowsL) : x.balance;
      x.unique_registrations = x.registrations - x.duplicates; x.cpr = div(x.spend, x.registrations); x.confirm_rate = div(x.confirmed, x.registrations);
      x.plan_regs = +c.plan_regs || 0; x.plan_att = Math.round(x.plan_regs * c.show); x.plan_cpr = div(x.budget_inr, x.plan_regs);
      const closedR = R.filter(r => !r.results_pending);
      x.last_week = closedR[closedR.length - 1] || null; x.prev_week = closedR[closedR.length - 2] || null;
      const started = c.start <= asOf && c.status !== 'planned';
      const d = decide(c, x, R, asOf, started);
      x.decision = d.call; x.kpi = d.kpi; x.kpi_label = KPI[c.kpi]?.label; x.thresholds = THRESHOLDS[c.kpi]; x.index = d.index;
      x.reasons = [d.rule].concat(d.context || []);
      x.evidence = { campaign_id: c.id, campaign: c.name, decision: d.call, observed: d.observed || {}, triggered_rule: d.rule, rule_definition: d.call === 'INSUFFICIENT DATA' ? THRESHOLDS[c.kpi]?.min_sample : (THRESHOLDS[c.kpi] || {})[{ SCALE: 'scale', CHANGE: 'change', STOP: 'stop' }[d.call]] || 'no rule triggered',
        context: d.context || [], source: `SIMULATED 2027 campaign records for ${c.id}${d.source ? ': ' + d.source : ''}`, as_of: asOf, observability: OBS_RULE };
      // forecast: plan × performance index when there is enough data, else plan (labelled)
      // shrink early signals toward plan: weight = share of the campaign already run ÷ 30% (min 0.25, max 1)
      const share = c.initiative === 'tour' ? 1 : (expectedShare(c, asOf) || 0); x.signal_weight = r3(clamp(share / 0.3, 0.25, 1));
      if (d.index != null) { const idx = 1 + (clamp(d.index, 0.2, 1.6) - 1) * x.signal_weight; x.forecast_regs = Math.round(x.plan_regs * idx); x.forecast_basis = `plan ${x.plan_regs} × (1 + (index ${r3(d.index)} − 1) × weight ${x.signal_weight})`; }
      else { x.forecast_regs = x.plan_regs; x.forecast_basis = 'plan value (not enough observable data yet)'; }
      if (d.call === 'STOP' && c.initiative === 'tour') { x.forecast_regs = x.registrations; x.forecast_basis = 'region stopped: observed registrations only'; }
      x.forecast_att = Math.round(x.forecast_regs * c.show);
      out.push(x);
    }
    // the 9 later City Tour cities inherit the pilot's average index (learning from the pilot)
    const pilots = out.filter(x => x.initiative === 'tour' && x.id !== 'T-REST' && x.index != null);
    const rest = out.find(x => x.id === 'T-REST');
    if (rest && pilots.length) { const idx = pilots.reduce((a, x) => a + clamp(x.index, 0, 1.6), 0) / pilots.length; rest.index = idx; rest.forecast_regs = Math.round(rest.plan_regs * idx); rest.forecast_att = Math.round(rest.forecast_regs * rest.c.show); rest.forecast_basis = `plan ${rest.plan_regs} × pilot average index ${r3(idx)}`; }
    const core = out.filter(x => x.initiative === 'core'), ideas = out.filter(x => x.initiative !== 'core');
    const sum = (a, k) => a.reduce((t, x) => t + (x[k] || 0), 0);
    const A = WS.assumptions;
    const walkins = P.core.walkins;
    const coreAtt = sum(core, 'forecast_att') + walkins;
    const ideaAtt = sum(ideas, 'forecast_att'), overlapAtt = Math.round(ideaAtt * A.overlap);
    const tourAtt = sum(ideas.filter(x => x.initiative === 'tour'), 'forecast_att');
    const outst = Math.round((tourAtt + sum(ideas.filter(x => ['gsec', 'amb'].includes(x.initiative)), 'forecast_att')) * (1 - A.overlap) * A.outstation_share);
    const capCut = Math.max(0, outst - P.capacity.max_guests_by_peak_night);
    const forecast = coreAtt + ideaAtt - overlapAtt - capCut;
    const regsToDate = sum(out, 'registrations'), dupsToDate = sum(out, 'duplicates'), uniqueToDate = regsToDate - dupsToDate, confirmedToDate = sum(out, 'confirmed');
    const expectedToDate = Math.round(out.reduce((a, x) => a + (x.c.status === 'planned' ? 0 : x.plan_regs * (expectedShare(x.c, asOf) ?? 0)), 0));
    const spend = sum(out, 'spend'), committed = P.budget.festival_cash, allocated = sum(out, 'budget_inr');
    const alerts = out.filter(x => ['STOP', 'CHANGE'].includes(x.decision)).map(x => ({ campaign_id: x.id, campaign: x.name, decision: x.decision, triggered_rule: x.evidence.triggered_rule, owner: x.owner, transferable_inr: x.balance.transferable }));
    const overdue = (WS.tasks || []).filter(t => t.status !== 'done' && t.due && t.due < asOf);
    const stretch = planModel({ ...PRESETS.stretch, ...pick(A, ['beds_per_night', 'stay_two_nights', 'stay_fri_only', 'stay_sat_only', 'bed_use', 'outstation_share']) }).funnel.projected_attendees;
    // City Tour funding: what the plan assumes vs what is signed in the simulation (only signed counts as secured)
    const fullCities = Math.round(A.tour_cities * clamp(A.tour_sponsor_secured, 0, 1));
    const tourCamps = WS.campaigns.filter(c => c.sponsor || c.barter);
    const funding = { festival_cash: A.tour_festival_cash, sponsor_cash_assumed: fullCities * 20000, mall_barter_assumed: fullCities * 15000, cities_assumed: fullCities,
      sponsor_cash_signed: tourCamps.filter(c => c.sponsor && c.sponsor.status === 'signed').reduce((a, c) => a + (+c.sponsor.cash || 0), 0),
      mall_barter_signed: tourCamps.filter(c => c.barter && c.barter.status === 'signed').reduce((a, c) => a + (+c.barter.value || 0), 0),
      cities_signed: tourCamps.filter(c => c.sponsor && c.sponsor.status === 'signed').map(c => c.name.replace('City Tour · ', '').replace(' (pilot)', '')),
      not_signed: tourCamps.filter(c => (c.sponsor && c.sponsor.status !== 'signed') || (c.barter && c.barter.status !== 'signed')).map(c => `${c.name.replace('City Tour · ', '').replace(' (pilot)', '')}: sponsor ${c.sponsor ? c.sponsor.status : '–'}, barter ${c.barter ? c.barter.status : '–'}`) };
    // Sources are what can actually move: balances on the latest posted ledger (the selected-date balance is shown alongside)
    const transfer_sources = out.filter(x => x.ledger_balance.transferable > 0).map(x => ({ id: x.id, name: x.name, decision: x.decision, transferable_inr: x.ledger_balance.transferable, transferable_on_selected_date: x.balance.transferable })).sort((a, b) => b.transferable_inr - a.transferable_inr);
    const transfer_targets = out.filter(x => x.plan_cpr && x.c.status !== 'stopped' && !(x.c.end && x.c.end < asOf) && ['SCALE', 'MONITOR'].includes(x.decision)).map(x => ({ id: x.id, name: x.name, decision: x.decision, plan_cost_per_registration: rnd(x.plan_cpr), show_up: x.c.show })).sort((a, b) => a.plan_cost_per_registration / a.show_up - b.plan_cost_per_registration / b.show_up);
    return { env: 'ops2027', simulated: true, asOf, plan: P, list: out, observability_rule: OBS_RULE,
      ledger: { as_of: ledger, historical, transfers: historical ? `Historical snapshot (end of ${asOf}): transfers can be previewed but not applied. Writes are checked against the latest posted ledger (${ledger}).` : `Transfers are checked against the latest posted ledger (${ledger}).` },
      headline: { commitment: 3000, base_plan: P.funnel.projected_attendees, forecast_at_date: forecast, forecast_date: asOf, actual_attendees: null, actual_note: 'No attendance exists before the fest (26–28 Mar 2027).', stretch, downside: planModel({ ...PRESETS.downside, ...pick(A, ['beds_per_night', 'stay_two_nights', 'stay_fri_only', 'stay_sat_only', 'bed_use', 'outstation_share']) }).funnel.projected_attendees },
      totals: { registrations_gross: regsToDate, duplicate_registrations: dupsToDate, unique_registrations: uniqueToDate, confirmed: confirmedToDate, pending_registrations_window_open: sum(out, 'pending_registrations'), expected_gross_by_now: expectedToDate, pace_vs_plan: div(regsToDate, expectedToDate),
        spend_to_date: spend, cost_per_registration: div(spend, uniqueToDate), actual_attendees: null, actual_note: 'Fest is 26–28 Mar 2027: no attendance exists yet.' },
      forecast: { core_attendees: coreAtt, idea_attendees: ideaAtt, overlap: -overlapAtt, outstation: outst, capacity_cut: -capCut, projected_attendees: forecast,
        committed_target: 3000, base_plan: P.funnel.projected_attendees, stretch_target: stretch,
        gap_to_commit: forecast - 3000, cash_per_projected_attendee: div(committed, forecast), method: 'Σ campaign forecasts (plan × performance index from observable data, or plan if not enough data) + kept walk-ins − overlap − bed cap' },
      budget: { festival_cash_planned: committed, allocated, limit: A.budget_limit, spent: spend, obligations: sum(out.map(x => x.balance), 'obligations'), transferable: sum(out.map(x => x.balance), 'transferable'), transferable_on_ledger: sum(out.map(x => x.ledger_balance), 'transferable'), remaining_vs_limit: A.budget_limit - spend, committed_not_spent: committed - spend, contingency: A.budget_limit - committed,
        sponsor: WS.campaigns.filter(c => c.sponsor).map(c => ({ campaign: c.name, status: c.sponsor.status, cash: c.sponsor.cash, counted_as_secured: c.sponsor.status === 'signed' })) },
      funding, transfer_sources, transfer_targets, alerts, overdue_tasks: overdue.map(t => ({ id: t.id, title: t.title, owner: t.owner, due: t.due, status: t.status })) };
  }
  /** Weekly cumulative observed registrations vs plan pace, using the same observability rule. */
  function opsSeries(WS, asOf) {
    const pts = []; for (let d = '2026-11-08'; d < asOf; d = addDays(d, 7)) pts.push(d); pts.push(asOf);
    return pts.map(d => { const rows = observedRows(WS, d); return { date: d, observed: rows.reduce((a, r) => a + r.registrations, 0),
      plan: Math.round(WS.campaigns.reduce((a, c) => a + (c.status === 'planned' ? 0 : (+c.plan_regs || 0) * (expectedShare(c, d) || 0)), 0)) }; });
  }
  const pick = (o, ks) => Object.fromEntries(ks.filter(k => k in o).map(k => [k, o[k]]));
  function expectedShare(c, asOf) {
    if (c.initiative === 'tour') return c.round_date && addDays(c.round_date, 7) <= asOf ? 1 : 0;
    if (c.schedule) return interp(c.schedule, asOf);
    return interp([[c.start, 0], [c.end, 1]], asOf);
  }
  const ins = (rule, context, observed) => ({ call: 'INSUFFICIENT DATA', rule, context: context || [], observed: observed || {}, kpi: null, index: null });
  function decide(c, x, R, asOf, started) {
    if (!started) return ins(`not started: starts ${c.start}${c.status === 'planned' ? ' (planned)' : ''}`);
    if (c.status === 'paused' || c.status === 'stopped') return { call: 'MONITOR', rule: `campaign is ${c.status}`, context: [], observed: {}, kpi: null, index: 0 };
    if (c.kpi === 'reg_rate') {
      const closed = R.filter(r => !r.results_pending), open = R.filter(r => r.results_pending);
      const contacts = closed.reduce((a, r) => a + (+r.units || 0), 0), regs = closed.reduce((a, r) => a + r.registrations, 0);
      const ctx = open.map(r => `cohort sent ${r.activity_on} (${(+r.units || 0).toLocaleString('en-IN')} contacts) closes ${r.result_on}: not counted yet`);
      if (contacts < 500) return ins(`${contacts.toLocaleString('en-IN')} contacts in closed 14-day cohorts (need 500)`, ctx, { closed_cohort_contacts: contacts });
      const k = regs / contacts, rate = `${pc(k)} registration rate (${regs} ÷ ${contacts.toLocaleString('en-IN')} contacts in closed cohorts)`;
      const call = k >= 0.10 ? 'SCALE' : k >= 0.05 ? 'CHANGE' : 'STOP';
      return { call, rule: call === 'SCALE' ? `${rate} ≥ 10%` : call === 'CHANGE' ? `${rate} is between 5% and 10%` : `${rate} < 5%`, context: ctx, observed: { registration_rate: r3(k), registrations: regs, contacts }, source: `${closed.length} closed cohort(s)`, kpi: r3(k), index: k / (c.plan_kpi || 0.09) };
    }
    if (c.kpi === 'gsec') {
      const contacted = R.reduce((a, r) => a + (+r.units || 0), 0), replied = R.reduce((a, r) => a + (+r.units2 || 0), 0), students = R.reduce((a, r) => a + (+r.students || 0), 0);
      const weeksLive = Math.floor(daysBetween(c.start, asOf) / 7);
      if (contacted < 50 || weeksLive < 3) return ins(`${contacted} colleges contacted, ${weeksLive} weeks live (need 50 and 3)`, [], { colleges_contacted: contacted });
      const reply = replied / contacted, group = div(students, replied) || 0, rp = `reply rate ${pc(reply)} (${replied} ÷ ${contacted})`, gp = `average group ${r1(group)}`;
      let call, rule;
      if (reply >= 0.30 && group >= 8) { call = 'SCALE'; rule = `${rp} ≥ 30% AND ${gp} ≥ 8`; }
      else if (reply < 0.15 && weeksLive >= 4) { call = 'STOP'; rule = `${rp} < 15% at week ${weeksLive}`; }
      else { call = 'CHANGE'; rule = reply < 0.15 ? `${rp} < 15% but only week ${weeksLive} (stop applies from week 4)` : reply < 0.30 ? `${rp} is between 15% and 30%` : `${gp} < 8 students`; }
      return { call, rule, context: [call === 'CHANGE' && reply < 0.30 ? gp : ''].filter(Boolean), observed: { reply_rate: r3(reply), average_group: r1(group), colleges_contacted: contacted }, source: `${R.length} closed week(s)`, kpi: r3(reply), index: (reply * Math.min(group, 12)) / (0.25 * 8) * 0.5 + 0.5 * (x.registrations / Math.max(1, x.plan_regs * (expectedShare(c, asOf) || 0.01))) };
    }
    if (c.kpi === 'per_amb') {
      const done = R.filter(r => !r.results_pending); const last3 = done.slice(-3).map(r => div(r.registrations, r.units) || 0);
      if (done.length < 2) return ins(`${done.length} closed week(s) (need 2)`);
      const avg = last3.reduce((a, v) => a + v, 0) / last3.length, ap = `${r1(avg)} registrations per active ambassador per week (last ${last3.length} closed weeks: ${last3.map(r1).join(', ')})`;
      let call, rule;
      if (avg >= 3) { call = 'SCALE'; rule = `${ap} ≥ 3`; }
      else if (last3.length >= 3 && last3.every(v => v < 1)) { call = 'STOP'; rule = `below 1 in each of the last 3 closed weeks (${last3.map(r1).join(', ')})`; }
      else if (avg >= 1) { call = 'CHANGE'; rule = `${ap} is between 1 and 3`; }
      else { call = 'MONITOR'; rule = `${ap} < 1, but not for 3 consecutive weeks`; }
      return { call, rule, context: [`active now: ${done[done.length - 1].units}`], observed: { per_ambassador_per_week: r1(avg), active: done[done.length - 1].units }, source: `${done.length} closed week(s)`, kpi: r1(avg), index: avg / (c.plan_kpi || 1) * 0.5 + 0.5 };
    }
    if (c.kpi === 'tour_city') {
      const r = R[0];
      if (!r) return ins(c.round_date ? `round on ${c.round_date} not held yet` : 'round not scheduled');
      if (r.results_pending) return ins(`round held ${r.activity_on} with ${r.units} entries; 7-day registration window closes ${r.result_on}`, [], { entries: +r.units || 0 });
      const entries = +r.units || 0, conv = div(r.registrations, entries) || 0, cv = `${pc(conv)} registered within 7 days (${r.registrations} ÷ ${entries})`;
      let call, rule, context = [];
      if (entries < 100) { call = 'STOP'; rule = `entries ${entries} < 100`; context = [`${cv}; SCALE would need ≥ 200 entries AND ≥ 25%`]; }
      else if (entries >= 200 && conv >= 0.25) { call = 'SCALE'; rule = `entries ${entries} ≥ 200 AND ${cv} ≥ 25%`; }
      else if (entries >= 200) { call = 'CHANGE'; rule = `entries ${entries} ≥ 200 but ${cv} < 25%`; }
      else { call = 'CHANGE'; rule = `entries ${entries} are between 100 and 199`; context = [cv]; }
      return { call, rule, context, observed: { entries, registered_7d: r.registrations, conversion_7d: r3(conv) }, source: `round ${r.activity_on}, 7-day window closed ${r.result_on}`, kpi: entries, index: (entries * conv) / (200 * 0.25) };
    }
    if (c.kpi === 'per_reel') {
      const live = R.filter(r => !r.results_pending); const reels = live.reduce((a, r) => a + (+r.units || 0), 0), regs = live.reduce((a, r) => a + r.registrations, 0);
      if (reels < 2) return ins(`${reels} reel(s) with a closed 7-day window (need 2)`);
      const per = regs / reels, pp = `${r1(per)} registrations per reel (${regs} ÷ ${reels})`; const call = per >= 25 ? 'SCALE' : per >= 10 ? 'CHANGE' : 'STOP';
      return { call, rule: call === 'SCALE' ? `${pp} ≥ 25` : call === 'CHANGE' ? `${pp} is between 10 and 25` : `${pp} < 10`, context: [], observed: { per_reel: r1(per) }, kpi: r1(per), index: per / (c.plan_kpi || 23.3) };
    }
    // cpr: core channels
    const weeksLive = Math.floor(daysBetween(c.start, asOf) / 7);
    if (x.registrations < 30 || weeksLive < 4) return ins(`${x.registrations} observed registrations, ${weeksLive} weeks live (need 30 and 4)`, [], { registrations: x.registrations });
    const exp = x.plan_regs * (expectedShare(c, asOf) || 0); const pace = div(x.registrations, exp); const ratio = div(x.cpr, x.plan_cpr);
    const cp = `${inr(x.cpr)} per registration = ${ratio == null ? '–' : ratio.toFixed(2)}× plan (${inr(x.plan_cpr)})`, pp = `pace ${pc(pace)} of plan (${x.registrations} vs ${Math.round(exp)} expected)`;
    let call, rule;
    if (ratio >= 1.8) { call = 'STOP'; rule = `${cp} ≥ 1.8×`; }
    else if (ratio <= 0.8 && pace >= 1) { call = 'SCALE'; rule = `${cp} ≤ 0.8× AND ${pp} ≥ 100%`; }
    else if (pace < 0.8) { call = 'CHANGE'; rule = `${pp} < 80%`; }
    else { call = 'MONITOR'; rule = `no rule triggered: ${cp}, ${pp}`; }
    return { call, rule, context: [], observed: { cost_per_registration: rnd(x.cpr), cost_vs_plan: r1(ratio), pace_vs_plan: r3(pace) }, source: `${R.length} closed week(s)`, kpi: rnd(x.cpr), index: pace == null ? null : clamp(pace, 0.3, 1.5) };
  }

  /** Budget transfers. Transferable = allocation − posted spend (as of the date) − separately tracked obligations. */
  function validateTransfer(WS, fromId, toId, amount, asOfIn) {
    const asOf = asOfIn || WS.asOf; const rows = observedRows(WS, asOf);
    const f = WS.campaigns.find(c => c.id === fromId), t = WS.campaigns.find(c => c.id === toId);
    const amt = Number(amount);
    if (!f || !t) return { ok: false, reason: 'Unknown campaign.', valid_ids: WS.campaigns.map(c => c.id) };
    const bal = balanceOf(f, rows);
    if (!isFinite(amt) || amt <= 0) return { ok: false, reason: 'Enter an amount above ₹0.', from_balance: bal };
    if (Math.round(amt) !== amt) return { ok: false, reason: 'Use whole rupees.', from_balance: bal };
    if (fromId === toId) return { ok: false, reason: 'Choose two different campaigns.', from_balance: bal };
    if (!(+t.budget_inr > 0) || !(+t.plan_regs > 0)) return { ok: false, reason: `${t.name} has no cash cost model (it is sponsor-funded or has no plan), so cash there would not buy registrations.`, from_balance: bal };
    if (t.status === 'stopped') return { ok: false, reason: `${t.name} is stopped.`, from_balance: bal };
    if (t.end && t.end < asOf) return { ok: false, reason: `${t.name} already finished on ${t.end}; new cash cannot be used there.`, from_balance: bal };
    if (amt > bal.transferable) return { ok: false, reason: bal.transferable === 0 ? `Nothing is transferable from ${f.name}: allocation ${inr(bal.allocation)} − posted spend ${inr(bal.posted_spend)} − obligations ${inr(bal.obligations)} = ₹0.` : `Only ${inr(bal.transferable)} is transferable from ${f.name} (allocation ${inr(bal.allocation)} − posted spend ${inr(bal.posted_spend)} − obligations ${inr(bal.obligations)}).`, from_balance: bal };
    return { ok: true, from_balance: bal, amount: amt };
  }
  /** Pure: returns a new workspace with the transfer applied. Registrations move at each campaign's plan cost per registration (new money at 70%: diminishing returns). */
  function applyTransfer(WS, fromId, toId, amount) {
    const W = JSON.parse(JSON.stringify(WS)); const f = W.campaigns.find(c => c.id === fromId), t = W.campaigns.find(c => c.id === toId);
    const cprF = div(+f.budget_inr, +f.plan_regs), cprT = div(+t.budget_inr, +t.plan_regs);
    const lost = cprF ? amount / cprF : 0, gained = cprT ? (amount / cprT) * 0.7 : 0;
    f.budget_inr = +f.budget_inr - amount; t.budget_inr = +t.budget_inr + amount;
    f.plan_regs = Math.max(0, Math.round(+f.plan_regs - lost)); t.plan_regs = Math.round(+t.plan_regs + gained);
    W.transfers = (W.transfers || []).concat({ from: fromId, to: toId, amount_inr: amount, registrations_lost: Math.round(lost), registrations_gained: Math.round(gained) });
    return W;
  }
  /** What-if on any selected date. Only a preview on the latest posted ledger date (or later) can be applied; earlier dates are historical snapshots. */
  function previewTransfer(WS, fromId, toId, amount, asOfIn) {
    const asOf = asOfIn || WS.asOf; const ledger = ledgerDate(WS), historical = asOf < ledger;
    const v = validateTransfer(WS, fromId, toId, amount, asOf);
    const lv = historical ? validateTransfer(WS, fromId, toId, amount, ledger) : v;
    const ledger_check = { as_of: ledger, ok: lv.ok, reason: lv.ok ? null : lv.reason, transferable_inr: lv.from_balance ? lv.from_balance.transferable : null };
    if (!v.ok) return { ok: false, can_apply: false, historical, reason: v.reason, from_balance: v.from_balance, as_of: asOf, ledger_as_of: ledger, ledger_check };
    const before = opsCompute(WS, asOf), W2 = applyTransfer(WS, fromId, toId, v.amount), after = opsCompute(W2, asOf);
    const f0 = before.list.find(x => x.id === fromId), t0 = before.list.find(x => x.id === toId), f1 = after.list.find(x => x.id === fromId), t1 = after.list.find(x => x.id === toId);
    const apply_block = historical ? `Preview only: end of ${asOf} is a historical snapshot. Transfers are saved against the latest posted ledger (${ledger}), where ${lv.ok ? `${inr(lv.from_balance.transferable)} is transferable from ${f0.name}` : (lv.reason.charAt(0).toLowerCase() + lv.reason.slice(1)).replace(/\.$/, '')}. Switch to ${ledger} to apply.` : null;
    return { ok: true, can_apply: !historical && lv.ok, historical, apply_block, ledger_as_of: ledger, ledger_check, amount_inr: v.amount, from: { id: fromId, name: f0.name, budget_before: f0.budget_inr, budget_after: f1.budget_inr, transferable_before: v.from_balance.transferable, forecast_attendees_before: f0.forecast_att, forecast_attendees_after: f1.forecast_att },
      to: { id: toId, name: t0.name, budget_before: t0.budget_inr, budget_after: t1.budget_inr, forecast_attendees_before: t0.forecast_att, forecast_attendees_after: t1.forecast_att },
      allocated_before: before.budget.allocated, allocated_after: after.budget.allocated, forecast_before: before.forecast.projected_attendees, forecast_after: after.forecast.projected_attendees, net_change: after.forecast.projected_attendees - before.forecast.projected_attendees, as_of: asOf,
      method: 'Computed by applying the transfer to a copy of the workspace and re-running the same engine used after saving. Registrations move at plan cost per registration; new money buys at 70% (diminishing returns). Estimate only.' };
  }
  /** The one write path for transfers (Simulator Apply and Copilot Confirm). Pure: takes the freshly loaded saved workspace and returns a new one.
   *  Refuses historical views, re-checks funds against the latest posted ledger, and ignores a repeated transfer_id. */
  function commitTransfer(saved, fromId, toId, amount, opts) {
    const o = opts || {}; const ledger = ledgerDate(saved);
    if (o.transfer_id && (saved.transfers || []).some(t => t.transfer_id === o.transfer_id)) return { ok: false, duplicate: true, ledger_as_of: ledger, reason: 'This transfer was already applied. Nothing changed.' };
    const view = [o.asOf, saved.asOf].filter(Boolean).find(d => d < ledger);
    if (view) return { ok: false, historical: true, ledger_as_of: ledger, reason: `End of ${view} is a historical snapshot: preview only. Switch to ${ledger} (latest posted ledger) to apply a transfer.` };
    const v = validateTransfer(saved, fromId, toId, amount, ledger);
    if (!v.ok) return { ok: false, reason: v.reason, from_balance: v.from_balance, ledger_as_of: ledger };
    const ws = applyTransfer(saved, fromId, toId, v.amount); const rec = ws.transfers[ws.transfers.length - 1];
    Object.assign(rec, { transfer_id: o.transfer_id || null, checked_against_ledger: ledger, from_transferable_before: v.from_balance.transferable });
    const M = opsCompute(ws, ws.asOf);
    return { ok: true, ws, amount: v.amount, ledger_as_of: ledger, from_balance: v.from_balance, forecast: M.forecast.projected_attendees, allocated: M.budget.allocated };
  }

  /** Strict arithmetic evaluator for the Copilot: numbers, + - * / ( ) and %. */
  function calculate(expr) {
    const s = String(expr).replace(/,/g, '').replace(/₹/g, ''); if (!/^[\d\s.+\-*/()%]+$/.test(s)) return { error: 'only numbers and + - * / ( ) % allowed' };
    let i = 0; const peek = () => s[i], skip = () => { while (s[i] === ' ') i++; };
    function num() { skip(); let j = i; while (/[\d.]/.test(s[i] || '')) i++; if (j === i) throw new Error('number expected at ' + i); let v = parseFloat(s.slice(j, i)); skip(); if (peek() === '%') { i++; v /= 100; } return v; }
    function fac() { skip(); if (peek() === '(') { i++; const v = add(); skip(); if (s[i++] !== ')') throw new Error(') expected'); return v; } if (peek() === '-') { i++; return -fac(); } return num(); }
    function mul() { let v = fac(); for (;;) { skip(); const o = peek(); if (o === '*' || o === '/') { i++; const w = fac(); v = o === '*' ? v * w : (w === 0 ? NaN : v / w); } else return v; } }
    function add() { let v = mul(); for (;;) { skip(); const o = peek(); if (o === '+' || o === '-') { i++; const w = mul(); v = o === '+' ? v + w : v - w; } else return v; } }
    try { const v = add(); skip(); if (i < s.length) throw new Error('unexpected ' + s[i]); return isFinite(v) ? { expression: expr, result: Math.round(v * 10000) / 10000 } : { expression: expr, error: 'division by zero' }; } catch (e) { return { expression: expr, error: e.message }; }
  }

  root.RG = { util: { div, r1, r3, rnd, inr, pc, addDays, istDay, weekStart, daysBetween, eod, clamp }, PACE, STAGES, H25, PRESETS, ASSUMPTION_META, EVENT27, KPI, THRESHOLDS,
    hist: { expandSeed, normalise, compute: histCompute }, plan: { model: planModel, scenarios: planScenarios }, ops: { seed: opsSeed, compute: opsCompute, series: opsSeries, observability, observedRows, balanceOf, validateTransfer, applyTransfer, previewTransfer, commitTransfer, ledgerDate, isHistorical, expectedShare, OBS_RULE }, calculate };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.RG;
})(typeof globalThis !== 'undefined' ? globalThis : this);
