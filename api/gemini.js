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
          { model: 'gemini-2.5-flash', payload: searchPayload },
          { model: 'gemini-2.0-flash', payload: searchPayload },
          { model: 'gemini-2.5-flash', payload: basePayload },
          { model: 'gemini-2.0-flash', payload: basePayload }
        ]
      : [
          { model: 'gemini-2.5-flash', payload: basePayload },
          { model: 'gemini-2.0-flash', payload: basePayload }
        ];

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 55000);

    let lastError = 'Upstream AI service is temporarily busy. Please try again.';
    let lastStatus = 500;

    try {
      for (const attempt of attempts) {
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
        lastError = data?.error?.message || `HTTP ${lastStatus} from ${attempt.model}`;
      }
    } finally {
      clearTimeout(timeoutId);
    }

    return res.status(lastStatus).json({ error: lastError });
  } catch (err) {
    if (err.name === 'AbortError') {
      return res.status(504).json({ error: 'The request took too long. Please try again.' });
    }
    return res.status(500).json({ error: err.message || 'Internal server error.' });
  }
}
