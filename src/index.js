/**
 * KaviKanvas Cloudflare Worker
 * ------------------------------------
 * Receives poem text via POST JSON, calls the Gemini API using a Worker secret
 * (`env.GEMINI_API_KEY` — NEVER exposed to clients), validates the returned JSON,
 * and falls back gracefully on any failure.
 */

import {
  ALLOWED_MOODS,
  ALLOWED_LANGUAGES,
  FONT_CATALOG,
  buildFallbackResult,
  validateAndNormalizeResponse,
  detectLanguageCode,
} from './schema.js';

const DEFAULT_MODEL = 'gemini-3.8-flash';
const DEFAULT_MAX_CHARS = 4000;
const DEFAULT_TIMEOUT_MS = 12000;

function corsHeaders(env, request) {
  const configured = (env?.ALLOWED_ORIGIN || '*').trim();
  const reqOrigin = request?.headers?.get('Origin') || '';
  let allowOrigin = '*';

  if (configured && configured !== '*') {
    const allowedList = configured.split(',').map((o) => o.trim()).filter(Boolean);
    allowOrigin = allowedList.includes(reqOrigin) ? reqOrigin : allowedList[0];
  }

  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function jsonResponse(body, status, env, request) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...corsHeaders(env, request),
    },
  });
}

function buildGeminiPrompt(poem, signature, detectedLang) {
  const fontOptions = Object.entries(FONT_CATALOG)
    .map(([lang, list]) => `- ${lang}: ${list.join(', ')}`)
    .join('\n');

  const safeSig = signature ? `\nAuthor/Signature: ${signature}` : '';

  return [
    'You are an editorial art director for a multilingual poetry Instagram studio.',
    'Analyze the poem below and respond with ONLY a single valid JSON object (no markdown fences, no extra text).',
    'Required JSON schema:',
    '{',
    `  "mood": one of ${JSON.stringify(ALLOWED_MOODS)},`,
    '  "theme": short evocative 2-5 word theme title in English,',
    `  "language": one of ${JSON.stringify(ALLOWED_LANGUAGES)} (detected script hint: "${detectedLang}"),`,
    '  "fontSuggestion": { "family": exact font ID from the matching language list below, "reason": concise 1-sentence reason },',
    '  "palette": { "text": "#RRGGBB", "accent": "#RRGGBB", "background": "#RRGGBB", "colors": ["#RRGGBB", "#RRGGBB", "#RRGGBB", "#RRGGBB"] },',
    '  "caption": concise poetic Instagram caption (max 220 characters),',
    '  "hashtags": array of 4 to 6 relevant hashtags starting with # (no spaces inside each tag)',
    '}',
    'Ensure "text" has high contrast against "background" (target WCAG AA >= 4.5:1).',
    'Allowed fonts by language:',
    fontOptions,
    '',
    'Poem:',
    poem,
    safeSig,
  ].join('\n');
}

async function callGeminiApi({ poem, signature, env, fetchImpl }) {
  const apiKey = env?.GEMINI_API_KEY;
  if (!apiKey || typeof apiKey !== 'string' || !apiKey.trim()) {
    return buildFallbackResult(poem, 'GEMINI_API_KEY secret is not configured; used offline fallback.');
  }

  const model = (env?.GEMINI_MODEL || DEFAULT_MODEL).trim();
  const timeoutMs = Number(env?.REQUEST_TIMEOUT_MS) || DEFAULT_TIMEOUT_MS;
  const detectedLang = detectLanguageCode(poem);
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetchImpl(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        // Secret goes strictly in header — never in query params or logs.
        'x-goog-api-key': apiKey.trim(),
      },
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [{ text: buildGeminiPrompt(poem, signature, detectedLang) }],
          },
        ],
        generationConfig: {
          temperature: 0.4,
          maxOutputTokens: 512,
          responseMimeType: 'application/json',
        },
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      console.error('Gemini API HTTP error:', response.status);
      return buildFallbackResult(poem, `AI service returned HTTP ${response.status}; used offline fallback.`);
    }

    const payload = await response.json();
    const candidateText = payload?.candidates?.[0]?.content?.parts
      ?.map((part) => (typeof part?.text === 'string' ? part.text : ''))
      .join('')
      .trim();

    if (!candidateText) {
      return buildFallbackResult(poem, 'AI returned an empty response; used offline fallback.');
    }

    return validateAndNormalizeResponse(candidateText, poem);
  } catch (err) {
    const isTimeout = err && err.name === 'AbortError';
    console.error('Gemini request failed:', isTimeout ? 'timeout' : 'network_or_parse_error');
    return buildFallbackResult(
      poem,
      isTimeout
        ? 'AI request timed out; used offline fallback.'
        : 'AI request failed; used offline fallback.',
    );
  } finally {
    clearTimeout(timer);
  }
}

export async function handleRequest(request, env = {}, fetchImpl = globalThis.fetch) {
  const url = new URL(request.url);

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders(env, request) });
  }

  if (request.method === 'GET' && (url.pathname === '/' || url.pathname === '/health')) {
    return jsonResponse(
      {
        ok: true,
        service: 'kavikanvas-worker',
        configured: Boolean(env?.GEMINI_API_KEY && String(env.GEMINI_API_KEY).trim()),
        endpoints: ['POST /analyze', 'POST /'],
      },
      200,
      env,
      request,
    );
  }

  if (request.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed. Use POST with JSON { "poem": "..." }.' }, 405, env, request);
  }

  if (url.pathname !== '/' && url.pathname !== '/analyze') {
    return jsonResponse({ error: 'Not found. Use POST / or POST /analyze.' }, 404, env, request);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body.' }, 400, env, request);
  }

  const poem = typeof body?.poem === 'string' ? body.poem.trim() : '';
  const signature = typeof body?.signature === 'string' ? body.signature.trim().slice(0, 80) : '';
  const maxChars = Number(env?.MAX_POEM_CHARS) || DEFAULT_MAX_CHARS;

  if (!poem) {
    return jsonResponse({ error: 'Please provide a non-empty "poem" string.' }, 400, env, request);
  }

  if (poem.length > maxChars) {
    return jsonResponse({ error: `Poem exceeds maximum length of ${maxChars} characters.` }, 400, env, request);
  }

  const result = await callGeminiApi({ poem, signature, env, fetchImpl });
  return jsonResponse(result, 200, env, request);
}

export default {
  fetch(request, env) {
    return handleRequest(request, env, globalThis.fetch);
  },
};
