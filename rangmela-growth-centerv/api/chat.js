// Vercel serverless function: Gemini-powered Growth Copilot.
// The browser sends the conversation plus a JSON snapshot of the CURRENT app data;
// this function adds the rules, calls Gemini (key stays on the server) and returns the reply.

const MODELS = [process.env.GEMINI_MODEL, 'gemini-flash-latest', 'gemini-2.5-flash', 'gemini-2.0-flash'].filter(Boolean);

const RULES = `You are the Growth Copilot inside "Rangmela Growth Center", the command center for a college fest's attendee-growth campaign.
You help the team understand performance, investigate problems and decide what to do next.

DATA RULES (most important)
- Answer ONLY from the JSON in <app_data>. It is the live state of the app at the selected "as_of" date, including any edits the team made. Never use outside or generic marketing knowledge as if it were data.
- Quote the exact numbers you use and name the field or campaign they come from. For any calculation, show the short working (e.g. "₹93,000 ÷ 340 = ₹274 per visitor"). Use the code tool for anything beyond simple arithmetic.
- If the data cannot answer the question (e.g. age, gender, city, college, ticket price, revenue, sponsor deals, survey feedback, competitors, weather), say clearly: "The data can't answer that", explain what is missing, and say what data would be needed. Do not guess.
- Separate EVIDENCE (from the data) from ASSUMPTION or JUDGEMENT. Label assumptions.
- Definitions: "visitors" = distinct external people with an admitted AND verified check-in. "registrations" = distinct external people with a registration. Attribution = the campaign recorded on the registration/check-in. Impressions, clicks, reach and sessions are anonymous counts, not unique people. Walk-ins have no campaign. Spend is net INR.
- If as_of is before the event, there are no visitors yet: use registrations, confirmed rate and the projection fields, and say the projection is an estimate.

HOW TO ANSWER
- Be concise: lead with the answer, then 2–5 bullets of evidence. Use ₹ and Indian digit grouping (e.g. ₹2,74,000).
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

async function callGemini(key, model, body) {
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(body),
  });
  const j = await r.json().catch(() => ({}));
  return { status: r.status, json: j };
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  const key = process.env.GEMINI_API_KEY;
  if (!key) return res.status(500).json({ error: 'GEMINI_API_KEY is not set on the server.' });
  const { messages = [], context = {} } = (typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body) || {};
  const contents = messages.slice(-16).map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: String(m.content).slice(0, 8000) }] }));
  if (!contents.length) return res.status(400).json({ error: 'No message.' });
  const base = {
    systemInstruction: { parts: [{ text: RULES + '\n\n<app_data>\n' + JSON.stringify(context) + '\n</app_data>' }] },
    contents,
    generationConfig: { temperature: 0.2, maxOutputTokens: 2048 },
  };
  let last = null;
  for (const model of MODELS) {
    for (const withTools of [true, false]) {
      const body = withTools ? { ...base, tools: [{ codeExecution: {} }] } : base;
      const { status, json } = await callGemini(key, model, body);
      if (status === 200) {
        const parts = json?.candidates?.[0]?.content?.parts || [];
        const text = parts.filter(p => typeof p.text === 'string').map(p => p.text).join('\n').trim();
        const calc = parts.filter(p => p.codeExecutionResult).map(p => p.codeExecutionResult.output).join('\n').trim();
        return res.status(200).json({ text: text || '(no answer returned)', calc, model, tools: withTools });
      }
      last = { status, error: json?.error?.message || 'Unknown error', model };
      if (status === 429) return res.status(429).json({ error: 'Gemini rate limit reached on the free tier. Wait a minute and try again.' });
      if (status === 404) break;          // model name not available → try next model
      if (status !== 400) break;          // 400 may mean tools unsupported → retry without tools
    }
  }
  return res.status(502).json({ error: `Gemini call failed (${last?.status} on ${last?.model}): ${last?.error}` });
}
