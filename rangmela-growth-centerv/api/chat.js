// Vercel serverless function: Gemini-powered Growth Copilot.
// The browser sends the conversation plus a JSON snapshot of the CURRENT app data;
// this function adds the rules, calls Gemini (key stays on the server) and returns the reply.
// Built for speed and accuracy: a fast model with a small reasoning budget, and a hard time budget so the function never times out.

const MODELS = [process.env.GEMINI_MODEL, 'gemini-2.5-flash', 'gemini-flash-latest', 'gemini-2.5-flash-lite'].filter(Boolean);
const BUDGET_MS = 50000;   // stay under vercel.json maxDuration (60 s)
const PER_CALL_MS = 28000;

const RULES = `You are the Growth Copilot inside "Rangmela Growth Center", the command center for a college fest's attendee-growth campaign.
You help the team understand performance, investigate problems and decide what to do next.

DATA RULES (most important)
- Answer ONLY from the JSON in <app_data>. It is the live state of the app at the selected "as_of" date, including any edits the team made. Never use outside or generic marketing knowledge as if it were data.
- Quote the exact numbers you use and name the field or campaign they come from. For any calculation, show the short working (e.g. "₹93,000 ÷ 340 = ₹274 per visitor"). Prefer the pre-computed fields (rates, cost_per_visitor_inr, totals, projection) over recomputing.
- If the data cannot answer the question (e.g. age, gender, city, college, ticket price, revenue, sponsor deals, survey feedback, competitors, weather), say clearly: "The data can't answer that", explain what is missing, and say what data would be needed. Do not guess.
- Separate EVIDENCE (from the data) from ASSUMPTION or JUDGEMENT. Label assumptions.
- Show-up rate = rates.reg_to_visit (registered people who became verified visitors). confirmed_to_visit is a different rate; name it if you use it.
- Definitions: "visitors" = distinct external people with an admitted AND verified check-in. "registrations" = distinct external people with a registration. Attribution = the campaign recorded on the registration/check-in. Impressions, clicks, reach and sessions are anonymous counts, not unique people. Walk-ins have no campaign. Spend is net INR.
- If as_of is before the event, there are no visitors yet: use registrations, confirmed rate and the projection fields, and say the projection is an estimate.

HOW TO ANSWER
- Work everything out silently first, double-check every division and multiplication, then write ONLY the final answer. Never show drafts, corrections or "let me re-read". If a question is ambiguous, pick the most sensible reading, state it in one line, and answer that.
- Be concise (under ~180 words unless asked for more): lead with the answer, then 2–5 bullets of evidence. Use ₹ and Indian digit grouping (e.g. ₹2,74,000).
- When recommending, say scale / change / stop and why, using the thresholds in the data (recommendation + reasons fields) and the trade-offs (e.g. budget moved, visitors gained or lost).
- Handle follow-up questions using the conversation so far.

ACTIONS (connect insight to execution)
When the user asks you to create or assign a task, change a campaign's status/owner/budget, or when one clear next step follows from your analysis, propose it as ONE fenced block at the end, exactly like:
\`\`\`action
{"type":"create_task","title":"...","owner":"...","due":"YYYY-MM-DD","campaign_id":"C02","priority":"high|medium|low","notes":"why, with the numbers"}
\`\`\`
or
\`\`\`action
{"type":"update_campaign","campaign_id":"C02","changes":{"status":"paused","budget_inr":40000,"owner":"...","notes":"..."}}
\`\`\`
Valid campaign_id values are in the data. Owners should be existing campaign owners unless the user names someone. Do NOT say the action is done: the user must press Confirm in the app first.`;

async function callGemini(key, model, body, ms) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(body), signal: ctl.signal,
    });
    const j = await r.json().catch(() => ({}));
    return { status: r.status, json: j };
  } catch (e) {
    return { status: e.name === 'AbortError' ? 504 : 503, json: { error: { message: e.name === 'AbortError' ? 'Gemini took too long' : String(e.message || e) } } };
  } finally { clearTimeout(t); }
}

export default async function handler(req, res) {
  const t0 = Date.now();
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  const key = process.env.GEMINI_API_KEY;
  if (!key) return res.status(500).json({ error: 'GEMINI_API_KEY is not set on the server.' });
  let payload = {};
  try { payload = (typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body) || {}; } catch { return res.status(400).json({ error: 'Bad JSON.' }); }
  const { messages = [], context = {} } = payload;
  const contents = messages.slice(-16).map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: String(m.content).slice(0, 8000) }] }));
  if (!contents.length) return res.status(400).json({ error: 'No message.' });
  const base = {
    systemInstruction: { parts: [{ text: RULES + '\n\n<app_data>\n' + JSON.stringify(context) + '\n</app_data>' }] },
    contents,
  };
  let last = null;
  for (const model of MODELS) {
    // small reasoning budget first (accurate maths, still fast); if the model rejects the setting, retry once without it
    for (const fast of [true, false]) {
      const left = BUDGET_MS - (Date.now() - t0);
      if (left < 4000) return res.status(504).json({ error: 'The AI model is slow right now. Please ask again in a moment.' });
      const generationConfig = { temperature: 0.2, maxOutputTokens: 4096, ...(fast ? { thinkingConfig: { thinkingBudget: 1536 } } : {}) };
      const { status, json } = await callGemini(key, model, { ...base, generationConfig }, Math.min(PER_CALL_MS, left - 1500));
      if (status === 200) {
        const parts = json?.candidates?.[0]?.content?.parts || [];
        const text = parts.filter(p => typeof p.text === 'string' && !p.thought).map(p => p.text).join('\n').trim();
        return res.status(200).json({ text: text || '(no answer returned — try rephrasing)', model, ms: Date.now() - t0 });
      }
      last = { status, error: json?.error?.message || 'Unknown error', model };
      if (status === 429) return res.status(429).json({ error: 'Gemini free-tier rate limit reached. Wait a minute and try again.' });
      if (status === 400 && fast) continue;   // thinkingConfig not supported → retry plain
      break;                                   // 404 model missing, 5xx, timeout → next model
    }
  }
  return res.status(502).json({ error: `Gemini call failed (${last?.status} on ${last?.model}): ${last?.error}` });
}
