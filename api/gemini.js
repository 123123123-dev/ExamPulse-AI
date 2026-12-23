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

    const baseUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${apiKey}`;

    const payload = {
      contents: [{ parts: [{ text: prompt }] }],
      ...(useSearch ? { tools: [{ google_search: {} }] } : {}),
      ...(jsonSchema
        ? {
            generationConfig: {
              responseMimeType: 'application/json',
              responseSchema: jsonSchema
            }
          }
        : {})
    };

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 25000);

    let response;
    let data;

    try {
      response = await fetch(baseUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: controller.signal
      });
      data = await response.json();

      // Automatic free-tier fallback: if Google Search grounding hits a 429 quota limit or 503 overload, retry without search
      if ((response.status === 429 || response.status === 503) && useSearch) {
        if (response.status === 503) {
          await new Promise((resolve) => setTimeout(resolve, 1200));
        }
        const fallbackPayload = {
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
        response = await fetch(baseUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(fallbackPayload),
          signal: controller.signal
        });
        data = await response.json();
      } else if (response.status === 503) {
        // Automatic single retry on temporary server overload
        await new Promise((resolve) => setTimeout(resolve, 1200));
        response = await fetch(baseUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          signal: controller.signal
        });
        data = await response.json();
      }
    } finally {
      clearTimeout(timeoutId);
    }

    if (!response.ok) {
      return res.status(response.status).json({
        error: data?.error?.message || 'Upstream AI service is temporarily busy. Please try again.'
      });
    }

    return res.status(200).json(data);
  } catch (err) {
    if (err.name === 'AbortError') {
      return res.status(504).json({ error: 'The request took too long. Please try again.' });
    }
    return res.status(500).json({ error: err.message || 'Internal server error.' });
  }
}
