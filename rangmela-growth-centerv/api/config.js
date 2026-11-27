// Gives the browser the PUBLIC Supabase settings (URL + anon key are designed to be public).
// The Gemini key is never sent to the browser.
export default function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({
    supabaseUrl: process.env.SUPABASE_URL || '',
    supabaseAnonKey: process.env.SUPABASE_ANON_KEY || '',
    copilot: Boolean(process.env.GEMINI_API_KEY),
  });
}
