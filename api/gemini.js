/**
 * Vercel Serverless Function: /api/gemini
 * Keeps your GEMINI_API_KEY strictly on the server so it is never exposed in browser code.
 * Add GEMINI_API_KEY inside Vercel Project Settings -> Environment Variables.
 */
export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed. Use POST.' });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: 'Missing GEMINI_API_KEY environment variable on server.' });
  }

  try {
    const { prompt, jsonSchema = null, useSearch = false } = req.body || {};
    if (!prompt || typeof prompt !== 'string') {
      return res.status(400).json({ error: 'Request body must include a valid "prompt" string.' });
    }

    const basePayload = {
      contents: [{ parts: [{ text: prompt }] }],
      ...(jsonSchema
        ? {
            generationConfig: {
              responseMimeType: 'application/json',
              responseSchema: jsonSchema
            }
          }
        : {})
    };

    const searchPayload = useSearch
      ? {
          ...basePayload,
          tools: [{ google_search: {} }]
        }
      : basePayload;

    // Try models in order: with search first (if requested), then clean fallback without search
    const attempts = useSearch
      ? [
          { model: 'gemini-2.5-flash', payload: searchPayload, timeoutMs: 22000 },
          { model: 'gemini-2.0-flash', payload: searchPayload, timeoutMs: 18000 },
          { model: 'gemini-2.5-flash', payload: basePayload, timeoutMs: 18000 },
          { model: 'gemini-2.0-flash', payload: basePayload, timeoutMs: 15000 },
          { model: 'gemini-1.5-flash', payload: basePayload, timeoutMs: 15000 }
        ]
      : [
          { model: 'gemini-2.5-flash', payload: basePayload, timeoutMs: 20000 },
          { model: 'gemini-2.0-flash', payload: basePayload, timeoutMs: 15000 },
          { model: 'gemini-1.5-flash', payload: basePayload, timeoutMs: 15000 }
        ];

    const errors = [];
    let lastStatus = 500;

    for (const attempt of attempts) {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), attempt.timeoutMs);
      try {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${attempt.model}:generateContent?key=${apiKey}`;
        const response = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(attempt.payload),
          signal: controller.signal
        });
        const data = await response.json().catch(() => ({}));

        if (response.ok && data?.candidates?.[0]) {
          return res.status(200).json(data);
        }

        lastStatus = response.status || 500;
        const msg = data?.error?.message || `HTTP ${lastStatus}`;
        errors.push(`${attempt.model}${attempt.payload.tools ? ' (search)' : ''}: ${msg}`);
      } catch (err) {
        errors.push(
          `${attempt.model}${attempt.payload.tools ? ' (search)' : ''}: ${err.name === 'AbortError' ? 'Timed out' : err.message}`
        );
      } finally {
        clearTimeout(timeoutId);
      }
    }

    return res.status(lastStatus).json({ error: errors.join(' | ') });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Internal server error.' });
  }
}
