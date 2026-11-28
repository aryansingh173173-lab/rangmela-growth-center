import json, os, sys, time, re
# Browser acceptance tests. Run: PORT=3123 node server.js & python3 tests/ui.py
# Env: BASE (default http://localhost:3123/), CHROME (path to Chrome; default: Playwright's bundled Chromium), SHOTS (screenshot folder, optional)
from playwright.sync_api import sync_playwright
BASE = os.environ.get('BASE', 'http://localhost:3123/')
SHOTS = os.environ.get('SHOTS')
CHROME = os.environ.get('CHROME')
log = []; errors = []
def ok(name, cond, extra=''):
    log.append(('PASS' if cond else 'FAIL') + '  ' + name + (' — ' + str(extra) if extra and not cond else ''))

DELAY = 1.2  # seconds per mocked Gemini turn (simulates a real model)
def chat_route(route):
    body = json.loads(route.request.post_data or '{}'); c = body.get('contents', [])
    last = c[-1] if c else {}
    names = [p['functionResponse']['name'] for p in last.get('parts', []) if 'functionResponse' in p]
    q = next((p.get('text', '') for p in last.get('parts', []) if 'text' in p), '')
    texts = [p.get('text', '') for m in c if m.get('role') == 'user' for p in m.get('parts', []) if 'text' in p]
    lastq = texts[-1] if texts else ''
    if names:
        fr = [p for p in last['parts'] if 'functionResponse' in p][0]['functionResponse']['response']['result']
        if names == ['ops_campaigns'] and 'terse' in lastq:
            txt = 'Ranchi should be cancelled; the region is not working.'
        elif names == ['ops_campaigns']:
            e = fr['campaigns'][0]['evidence']; txt = f"{fr['campaigns'][0]['name']} is {e['decision']} because {e['triggered_rule']} (simulated, as of {e['as_of']})."
        elif names == ['hist_snapshot']:
            txt = f"{fr['verified_external_attendees']:,} verified attendees by end of {fr['as_of_end_of_day_IST']} (CampusFest 2025 original dataset)."
        elif names == ['propose_task']:
            txt = 'The task is ready for your confirmation.'
        else:
            txt = 'Done.'
        resp = {'role': 'model', 'parts': [{'text': txt}]}
    elif '(direct)' in q:
        resp = {'role': 'model', 'parts': [{'text': 'Ranchi is at STOP; cancel the region.'}]}
    elif 'Create a task' in q:
        m = re.search(r'due (\d{4}-\d{2}-\d{2})', q); due = m.group(1) if m else '2026-12-17'
        resp = {'role': 'model', 'parts': [{'functionCall': {'name': 'propose_task', 'args': {'title': 'Cancel the Ranchi region', 'campaign_id': 'T-RAN', 'owner': 'Kabir Sen', 'due': due, 'priority': 'high', 'description': 'entries 84 < 100', 'expected_impact': 'stop effort on a failing region', 'supporting_metric': 'entries 84 < 100', 'completion_criteria': 'Ranchi marked stopped'}}}]}
    elif '12 April' in q:
        resp = {'role': 'model', 'parts': [{'functionCall': {'name': 'hist_snapshot', 'args': {'as_of': '2025-04-12'}}}]}
    else:
        resp = {'role': 'model', 'parts': [{'functionCall': {'name': 'ops_campaigns', 'args': {'campaign_id': 'T-RAN'}}}]}
    route.fulfill(status=200, content_type='application/json', body=json.dumps({'content': resp, 'model': 'mock'}))

def fail_route(route):
    route.fulfill(status=429, content_type='application/json', body=json.dumps({'error': 'Gemini free-tier quota reached on every model.'}))

def new_page(b, w=1440, h=950, mock=True):
    ctx = b.new_context(viewport={'width': w, 'height': h}); pg = ctx.new_page()
    pg.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None); pg.on('pageerror', lambda e: errors.append(str(e)))
    if mock: pg.route('**/api/chat', chat_route)
    pg.add_init_script("(() => { const f = window.fetch; window.fetch = async (...a) => { const r = await f(...a); if (String(a[0]).includes('/api/chat')) await new Promise(res => setTimeout(res, %d)); return r; }; })()" % int(DELAY * 1000))
    pg.route('**/fonts.googleapis.com/**', lambda r: r.abort()); pg.route('**/fonts.gstatic.com/**', lambda r: r.abort())
    return ctx, pg

with sync_playwright() as p:
    b = p.chromium.launch(**({'executable_path': CHROME} if CHROME else {}), args=['--no-sandbox'])
    # ---------- A. opening view and as-of truthfulness ----------
    ctx, pg = new_page(b); pg.goto(BASE); pg.wait_for_selector('.targets')
    t = pg.inner_text('.targets')
    ok('opening view: commitment 3,000 / base plan 3,152 / forecast / actual shown separately', all(s in t for s in ['COMMITMENT', '3,000', 'BASE PLAN', '3,152', 'FORECAST AT 2026-12-14', 'ACTUAL VERIFIED ATTENDANCE']), t)
    ok('City Tour funding labelled festival cash / sponsor cash / mall barter, assumed vs signed', all(s in pg.inner_text('#view') for s in ['₹60,000', '₹2,40,000', '₹1,80,000', 'signed in simulation']))
    SHOTS and pg.screenshot(path=os.path.join(SHOTS, 'v3_command.png'), full_page=True)
    pg.click('#quick button:has-text("End Nov")'); pg.wait_for_timeout(300); pg.click('#tabs button[data-tab="campaigns"]'); pg.wait_for_timeout(300)
    rows = {r: pg.inner_text(f'tr[data-open-camp="{r}"]') for r in ['T-PAT', 'T-RAN']}
    ok('End Nov: Patna and Ranchi show INSUFFICIENT DATA', all('INSUFFICIENT DATA' in v for v in rows.values()), rows)
    obs = pg.evaluate("(() => { const M = RG.ops.compute(S.ws, '2026-11-30'); return ['T-PAT','T-RAN'].map(id => M.list.find(x => x.id === id).registrations); })()")
    ok('End Nov: zero observed Patna and Ranchi registrations', obs == [0, 0], obs)
    pg.click('#quick button:has-text("Pilot gate")'); pg.wait_for_timeout(300)
    g = {r: pg.inner_text(f'tr[data-open-camp="{r}"]') for r in ['T-PAT', 'T-RAN', 'T-BBS']}
    ok('Gate: Patna SCALE 231, Ranchi STOP 84, Bhubaneswar SCALE 214', 'SCALE' in g['T-PAT'] and '231' in g['T-PAT'] and 'STOP' in g['T-RAN'] and 'entries 84 < 100' in g['T-RAN'] and 'SCALE' in g['T-BBS'] and '214' in g['T-BBS'], g)
    # ---------- B. transfers ----------
    pg.click('#tabs button[data-tab="simulator"]'); pg.wait_for_timeout(300)
    pg.select_option('#realloc select[name=from]', 'T-RAN'); pg.select_option('#realloc select[name=to]', 'W1'); pg.fill('#realloc input[name=amount]', '5000'); pg.click('#realloc button'); pg.wait_for_timeout(200)
    out = pg.inner_text('#reallocOut')
    ok('Ranchi ₹5,000 transfer rejected with a clear reason and no Apply button', 'Nothing is transferable' in out and pg.locator('#applyRealloc').count() == 0, out)
    pg.select_option('#realloc select[name=from]', 'K2'); pg.select_option('#realloc select[name=to]', 'K2'); pg.fill('#realloc input[name=amount]', '1000'); pg.click('#realloc button'); pg.wait_for_timeout(150)
    ok('same-campaign transfer rejected', 'different campaigns' in pg.inner_text('#reallocOut'))
    pg.select_option('#realloc select[name=to]', 'W1'); pg.fill('#realloc input[name=amount]', '0'); pg.click('#realloc button'); pg.wait_for_timeout(150)
    ok('zero amount rejected', 'above ₹0' in pg.inner_text('#reallocOut'))
    pg.fill('#realloc input[name=amount]', '99999'); pg.click('#realloc button'); pg.wait_for_timeout(150)
    ok('amount above balance rejected', 'Only ₹16,500 is transferable' in pg.inner_text('#reallocOut'), pg.inner_text('#reallocOut'))
    pg.fill('#realloc input[name=amount]', '10000'); pg.click('#realloc button'); pg.wait_for_timeout(150)
    prev = pg.evaluate('S.lastTransfer')
    ok('valid transfer preview preserves total allocated cash', prev['ok'] and prev['allocated_before'] == prev['allocated_after'] == 298000, prev.get('reason'))
    pg.once('dialog', lambda d: d.accept()); pg.click('#applyRealloc'); pg.wait_for_timeout(800)
    pg.reload(); pg.wait_for_selector('.targets')
    after = pg.evaluate("RG.ops.compute(S.ws, S.ws.asOf).forecast.projected_attendees"); alloc = pg.evaluate("RG.ops.compute(S.ws).budget.allocated")
    ok('after Apply + refresh, forecast equals the preview and allocation is preserved', after == prev['forecast_after'] and alloc == 298000, (after, prev['forecast_after'], alloc))
    pg.evaluate("(async () => { S.ws = RG.ops.seed(); await WSStore.save(S.ws); })()"); pg.wait_for_timeout(300); ctx.close()

    # ---------- C. guided review at normal click speed (fresh browser) ----------
    ctx, pg = new_page(b); pg.goto(BASE); pg.wait_for_selector('.targets')
    pg.click('#startReview'); pg.wait_for_selector('#tour:not([hidden])')
    ok('step 1 historical data visible', 'Review 1/6' in pg.inner_text('#tour') and 'MATCH' in pg.inner_text('#view'))
    pg.click('[data-tour-next]'); ok('step 2 growth dashboard', 'Review 2/6' in pg.inner_text('#tour') and pg.locator('.targets').count() == 1)
    pg.click('[data-tour-next]'); pg.wait_for_selector('.detail')
    ok('step 3 opens the STOP campaign with evidence and a Close and continue button', 'Ranchi' in pg.inner_text('.detail h3') and 'entries 84 < 100' in pg.inner_text('.evidence') and pg.locator('[data-close-continue]').first.is_visible())
    pg.locator('[data-close-continue]').first.click(); pg.wait_for_timeout(100)
    ok('Close and continue moves to step 4 (Copilot)', 'Review 4/6' in pg.inner_text('#tour'))
    nxt = pg.locator('[data-tour-next]'); ok('Next is held while the Copilot request is pending', nxt.is_disabled() and 'Waiting for the Copilot' in pg.inner_text('#tour'))
    pg.wait_for_function("!document.querySelector('[data-tour-next]').disabled", timeout=15000)
    a4 = pg.inner_text('#chatBody .msg.bot >> nth=-1')
    ok('step 4 answer cites the stop rule and shows engine evidence', 'entries 84 < 100' in a4 and 'EVIDENCE FROM THE ENGINE' in a4.upper(), a4)
    pg.click('[data-tour-next]'); pg.wait_for_timeout(50)
    ok('step 5: Next held until the draft exists and is reviewed', pg.locator('[data-tour-next]').is_disabled())
    pg.wait_for_selector('button[data-dismiss]', timeout=15000)
    ntasks = pg.evaluate('S.ws.tasks.length')
    pg.locator('button[data-dismiss]').last.click(); pg.wait_for_timeout(300)
    ok('Dismiss creates no task', pg.evaluate('S.ws.tasks.length') == ntasks and 'no task was created' in pg.inner_text('#tour'))
    # draft again via the rule-based button path is not available after dismissal; re-run the step to get a new draft
    pg.click('#tour [data-tour="3"]'); pg.wait_for_function("!document.querySelector('[data-tour-next]').disabled", timeout=15000); pg.click('[data-tour-next]')
    pg.wait_for_function("document.querySelectorAll('button[data-confirm]').length > 0 && !document.querySelector('button[data-confirm]:last-of-type')?.disabled", timeout=15000)
    btn = pg.locator('button[data-confirm]').last; pid = btn.get_attribute('data-confirm'); btn.click(); pg.wait_for_timeout(500)
    created = pg.evaluate(f"S.ws.tasks.filter(t => t.proposal_id === '{pid}')")
    ok('Confirm creates one task with owner and due date', len(created) == 1 and created[0]['owner'] == 'Kabir Sen' and created[0]['due'] == '2026-12-17', created)
    pg.evaluate(f"confirmProposal('{pid}', null)"); pg.wait_for_timeout(300)
    ok('repeated confirmation is safe (still one task)', pg.evaluate(f"S.ws.tasks.filter(t => t.proposal_id === '{pid}').length") == 1)
    ok('step 5 Next unlocks after Confirm', not pg.locator('[data-tour-next]').is_disabled())
    pg.click('[data-tour-next]'); pg.wait_for_selector('.detail')
    ok('step 6 opens the campaign for editing', 'Review 6/6' in pg.inner_text('#tour'))
    pg.fill('#wkTable input[data-f="units"]', '240'); pg.fill('#wkTable input[data-f="registrations"]', '70'); pg.click('#wkTable button[data-save-week]'); pg.wait_for_timeout(500)
    ok('editing performance flips Ranchi to SCALE', 'SCALE' in pg.inner_text('.detail h3'))
    pg.locator('[data-close-continue]').first.click(); pg.wait_for_timeout(200)
    ok('review finishes with visible controls', pg.is_hidden('#tour'))
    pg.reload(); pg.wait_for_selector('.targets')
    ok('confirmed task survives reload (test sandbox)', pg.evaluate(f"S.ws.tasks.some(t => t.proposal_id === '{pid}')"))
    # Copilot question paths
    pg.evaluate("(async () => { S.ws = RG.ops.seed(); await WSStore.save(S.ws); render(); })()"); pg.wait_for_timeout(300)
    pg.click('#openChat'); pg.wait_for_timeout(100)
    chip = pg.locator('.chipq').first; ctext = chip.inner_text(); chip.click()
    pg.wait_for_function("!S.busy", timeout=15000)
    ok('suggested question about Ranchi cites the same stop rule', 'Ranchi' in ctext and 'entries 84 < 100' in pg.inner_text('#chatBody .msg.bot >> nth=-1'), ctext)
    pg.fill('#chatInput', 'How many verified attendees did CampusFest 2025 have by the end of 12 April 2025?'); pg.press('#chatInput', 'Enter')
    pg.wait_for_function("!S.busy", timeout=15000)
    h = pg.inner_text('#chatBody .msg.bot >> nth=-1')
    ok('12 April question returns 1,430 with the historical snapshot as evidence', '1,430' in h and 'hist_snapshot' in h, h)
    # if the model's wording omits the rule, the engine's triggered rule is stated first, verbatim
    pg.evaluate("ask('Why is Ranchi stopped? (terse)')"); pg.wait_for_function("S.pending === 0", timeout=15000)
    rl = pg.inner_text('#chatBody .msg.bot >> nth=-1')
    ok('answer that omits the rule gets the engine rule line first', 'Engine decision' in rl and 'entries 84 < 100' in rl, rl)
    pg.evaluate("ask('Why is City Tour · Ranchi (pilot) at STOP? (direct)')"); pg.wait_for_function("S.pending === 0", timeout=15000)
    dr = pg.inner_text('#chatBody .msg.bot >> nth=-1')
    ok('answer given without a tool call still shows engine evidence and the rule', 'EVIDENCE FROM THE ENGINE' in dr.upper() and 'entries 84 < 100' in dr, dr)
    bad = pg.evaluate("TOOLS.propose_campaign_update({ campaign_id: 'T-RAN', changes: { status: 'Inactive' }, reason: 'x' })")
    ok('campaign update with an invalid status is rejected', 'error' in bad, bad)
    # queueing: two questions back to back
    pg.evaluate("ask('Why is City Tour · Ranchi (pilot) at STOP, and what should we do?'); ask('How many verified attendees did CampusFest 2025 have by the end of 12 April 2025?');")
    pg.wait_for_function("S.pending === 0", timeout=20000)
    ok('a question asked while another is pending is queued, not dropped', '1,430' in pg.inner_text('#chatBody .msg.bot >> nth=-1'))
    ctx.close()

    # ---------- D. failure → retry state and rule-based draft ----------
    ctx, pg = new_page(b, mock=False); pg.route('**/api/chat', fail_route); pg.goto(BASE); pg.wait_for_selector('.targets')
    pg.evaluate("window.setTimeout = ((st) => (fn, ms, ...a) => st(fn, Math.min(ms, 50), ...a))(window.setTimeout)")
    pg.click('#startReview'); pg.click('[data-tour-next]'); pg.click('[data-tour-next]'); pg.wait_for_selector('.detail'); pg.locator('[data-close-continue]').first.click()
    pg.wait_for_selector('[data-tour-retry]', timeout=15000)
    ok('failed Copilot request shows a retry state', 'failed' in pg.inner_text('#tour') and pg.locator('#chatBody button[data-retry]').count() >= 1)
    ok('Next stays held after a failure', pg.locator('[data-tour-next]').is_disabled())
    ctx.close()

    # ---------- F. budget transfers across as-of dates (disposable demo workspaces) ----------
    ctx, pg = new_page(b); pg.goto(BASE); pg.wait_for_selector('.targets'); own = pg.evaluate("localStorage.getItem('rangmela_sandbox')")
    pg.goto(BASE + '?demo'); pg.wait_for_selector('.targets'); demo = pg.evaluate('S.sandbox')
    ok('?demo opens a disposable workspace and leaves the visitor sandbox untouched', demo.startswith('demo-') and 'disposable demo workspace' in pg.inner_text('#mode') and pg.evaluate("localStorage.getItem('rangmela_sandbox')") == own, (demo, own))
    def preview(frm, to, amt):
        pg.select_option('#realloc select[name=from]', frm); pg.select_option('#realloc select[name=to]', to); pg.fill('#realloc input[name=amount]', str(amt)); pg.click('#realloc button'); pg.wait_for_timeout(200)
        return pg.inner_text('#reallocOut')
    # Case 1: End Nov is a historical snapshot: preview only, no Apply action anywhere
    pg.click('#quick button:has-text("End Nov")'); pg.wait_for_timeout(300); pg.click('#tabs button[data-tab="simulator"]'); pg.wait_for_timeout(300)
    ok('End Nov: banner and simulator mark a historical snapshot (preview only)', 'HISTORICAL SNAPSHOT' in pg.inner_text('#mode') and pg.locator('#histNote').count() == 1)
    for frm, amt in (('K2', 1000), ('T-RAN', 5000)):
        out = preview(frm, 'W1', amt)
        ok(f'End Nov: {frm} ₹{amt:,} shows a preview but no Apply action', pg.locator('#applyRealloc').count() == 0 and 'Forecast at 2026-11-30' in out and 'Preview only' in out, out)
    ok('End Nov: Ranchi preview explains the ledger has ₹0', '= ₹0' in pg.inner_text('#previewOnly'), pg.inner_text('#previewOnly'))
    r = pg.evaluate("applyTransferSaved('K2', 'W1', 1000, { asOf: '2026-11-30' })")
    ok('End Nov: the shared write path refuses a historical request', r['ok'] is False and r.get('historical') is True, r)
    cp = pg.evaluate("TOOLS.propose_budget_transfer({ from_id: 'K2', to_id: 'W1', amount_inr: 1000, reason: 'test' })")
    ok('End Nov: Copilot cannot draft a transfer (preview only, no card)', cp.get('preview_only') is True and 'proposal_id' not in cp, cp)
    ok('End Nov: nothing was written', pg.evaluate("[RG.ops.compute(S.ws).budget.allocated, (S.ws.transfers || []).length]") == [298000, 0])
    # Case 2: 14 Dec gate: Ranchi ₹5,000 rejected because ₹0 is transferable
    pg.click('#quick button:has-text("Pilot gate")'); pg.wait_for_timeout(300)
    out = preview('T-RAN', 'W1', 5000)
    ok('14 Dec gate: Ranchi ₹5,000 rejected (₹0 transferable), no Apply, not a historical view', 'Nothing is transferable' in out and '= ₹0' in out and pg.locator('#applyRealloc').count() == 0 and 'HISTORICAL' not in pg.inner_text('#mode'), out)
    r = pg.evaluate("applyTransferSaved('T-RAN', 'W1', 5000, { asOf: '2026-12-14' })")
    ok('14 Dec gate: the shared write path also rejects Ranchi ₹5,000', r['ok'] is False and '= ₹0' in r['reason'], r)
    # Case 3: valid ₹1,000 preserves allocation, matches the preview, survives reload
    preview('K2', 'W1', 1000); prev = pg.evaluate('S.lastTransfer')
    ok('valid ₹1,000 preview can be applied (Apply shown)', prev['can_apply'] is True and pg.locator('#applyRealloc').count() == 1, prev.get('apply_block'))
    pg.once('dialog', lambda d: d.accept()); pg.click('#applyRealloc'); pg.wait_for_timeout(800)
    got = pg.evaluate("(() => { const M = RG.ops.compute(S.ws, S.ws.asOf); return [M.budget.allocated, M.forecast.projected_attendees, S.ws.transfers.length]; })()")
    ok('valid ₹1,000: total allocated cash preserved and forecast equals the preview', got == [298000, prev['forecast_after'], 1] and prev['allocated_before'] == prev['allocated_after'] == 298000, (got, prev['forecast_after']))
    pg.reload(); pg.wait_for_selector('.targets')
    rel = pg.evaluate("(() => { const M = RG.ops.compute(S.ws, S.ws.asOf); const t = S.ws.transfers[0]; return [S.sandbox, M.budget.allocated, M.forecast.projected_attendees, S.ws.transfers.length, t.from, t.to, t.amount_inr, t.checked_against_ledger]; })()")
    ok('valid ₹1,000 survives reload in the same disposable workspace', rel == [demo, 298000, prev['forecast_after'], 1, 'K2', 'W1', 1000, '2026-12-14'], rel)
    ctx.close()
    # Copilot Confirm uses the same guard across dates
    ctx, pg = new_page(b); pg.goto(BASE + '?demo'); pg.wait_for_selector('.targets')
    pid = pg.evaluate("(async () => { const r = TOOLS.propose_budget_transfer({ from_id: 'K2', to_id: 'W1', amount_inr: 1000, reason: 'test' }); S.ws.asOf = '2026-11-30'; await WSStore.save(S.ws); render(); return r.proposal_id; })()")
    r2 = pg.evaluate(f"(async () => {{ await confirmProposal('{pid}', null); return [(S.ws.transfers || []).length, S.ws.proposals['{pid}'].status]; }})()")
    ok('Copilot Confirm pressed while viewing End Nov is refused; the draft stays open', r2 == [0, 'pending'], r2)
    r3 = pg.evaluate(f"(async () => {{ S.ws.asOf = '2026-12-14'; await WSStore.save(S.ws); await confirmProposal('{pid}', null); await confirmProposal('{pid}', null); return [S.ws.transfers.length, S.ws.proposals['{pid}'].status, RG.ops.compute(S.ws).budget.allocated]; }})()")
    ok('back on 14 Dec, Confirm applies once; a repeat adds nothing; allocation preserved', r3 == [1, 'confirmed', 298000], r3)
    ctx.close()

    # ---------- E. 393 px layout ----------
    ctx, pg = new_page(b, 393, 852); pg.goto(BASE); pg.wait_for_selector('.targets')
    for tab in ['command', 'campaigns', 'simulator', 'plan', 'tasks']:
        pg.click(f'#tabs button[data-tab="{tab}"]'); pg.wait_for_timeout(250)
        sw = pg.evaluate('document.documentElement.scrollWidth'); SHOTS and pg.screenshot(path=os.path.join(SHOTS, f'm_{tab}.png'), full_page=True)
        ok(f'393 px: {tab} fits the viewport (scrollWidth {sw})', sw <= 393, sw)
    ok('393 px: wide tables scroll inside their own area', pg.evaluate("[...document.querySelectorAll('#view table')].every(t => t.parentElement.classList.contains('tscroll'))"))
    ctx.close()
    b.close()
bad = [e for e in errors if 'fonts' not in e and 'ERR_FAILED' not in e and '429' not in e and 'Gemini' not in e]
ok('no console errors', not bad, bad[:5])
print('\n'.join(log)); print(f"\n{sum(1 for l in log if l.startswith('PASS'))} passed, {sum(1 for l in log if l.startswith('FAIL'))} failed")
