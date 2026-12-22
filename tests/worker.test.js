/**
 * KaviKanvas Worker Unit Tests
 * Run with: node --test tests/worker.test.js
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ALLOWED_MOODS,
  FONT_CATALOG,
  buildFallbackResult,
  validateAndNormalizeResponse,
  normalizeHex,
  normalizeHashtags,
} from '../src/schema.js';
import { handleRequest } from '../src/index.js';

function makeJsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function assertValidSchema(body) {
  assert.ok(ALLOWED_MOODS.includes(body.mood), `Invalid mood: ${body.mood}`);
  assert.equal(typeof body.theme, 'string');
  assert.ok(body.theme.length > 0);
  assert.ok(['en', 'hi', 'ur', 'gu'].includes(body.language), `Invalid language: ${body.language}`);
  assert.ok(FONT_CATALOG[body.language].includes(body.fontSuggestion.family), `Invalid font: ${body.fontSuggestion.family}`);
  assert.equal(typeof body.fontSuggestion.reason, 'string');
  assert.match(body.palette.text, /^#[0-9A-F]{6}$/);
  assert.match(body.palette.accent, /^#[0-9A-F]{6}$/);
  assert.match(body.palette.background, /^#[0-9A-F]{6}$/);
  assert.ok(Array.isArray(body.palette.colors) && body.palette.colors.length >= 2);
  for (const hex of body.palette.colors) {
    assert.match(hex, /^#[0-9A-F]{6}$/);
  }
  assert.equal(typeof body.caption, 'string');
  assert.ok(body.caption.length > 0);
  assert.ok(Array.isArray(body.hashtags) && body.hashtags.length >= 1 && body.hashtags.length <= 6);
  for (const tag of body.hashtags) {
    assert.ok(tag.startsWith('#') && !/\s/.test(tag), `Invalid hashtag: ${tag}`);
  }
  assert.ok(['gemini', 'fallback'].includes(body.source));
  assert.equal(typeof body.fallback, 'boolean');
}

test('normalizeHex and normalizeHashtags sanitize values cleanly', () => {
  assert.equal(normalizeHex('#abc'), '#AABBCC');
  assert.equal(normalizeHex('#1f2a3c'), '#1F2A3C');
  assert.equal(normalizeHex('not-a-color'), null);

  const tags = normalizeHashtags(['poetry', '#Poetry', 'Midnight Vibes!', '  #UrduPoetry  ']);
  assert.deepEqual(tags, ['#poetry', '#MidnightVibes', '#UrduPoetry']);
});

test('OPTIONS preflight returns CORS headers and GET /health never exposes secret', async () => {
  const preflight = await handleRequest(
    new Request('https://worker.example/analyze', {
      method: 'OPTIONS',
      headers: { Origin: 'https://kavikanvas.example' },
    }),
    { ALLOWED_ORIGIN: 'https://kavikanvas.example', GEMINI_API_KEY: 'super-secret-value' },
  );
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), 'https://kavikanvas.example');

  const health = await handleRequest(
    new Request('https://worker.example/health', { method: 'GET' }),
    { GEMINI_API_KEY: 'super-secret-value' },
  );
  assert.equal(health.status, 200);
  const text = await health.text();
  assert.equal(text.includes('super-secret-value'), false);
  const json = JSON.parse(text);
  assert.equal(json.ok, true);
  assert.equal(json.service, 'kavikanvas-worker');
  assert.equal(json.configured, true);
});

test('rejects invalid method, bad JSON, empty poem, and oversized poem', async () => {
  const methodRes = await handleRequest(new Request('https://worker.example/analyze', { method: 'DELETE' }), {});
  assert.equal(methodRes.status, 405);

  const badJsonRes = await handleRequest(
    new Request('https://worker.example/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{not-json',
    }),
    {},
  );
  assert.equal(badJsonRes.status, 400);

  const emptyRes = await handleRequest(
    new Request('https://worker.example/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ poem: '   ' }),
    }),
    {},
  );
  assert.equal(emptyRes.status, 400);

  const longRes = await handleRequest(
    new Request('https://worker.example/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ poem: 'a'.repeat(500) }),
    }),
    { MAX_POEM_CHARS: '100' },
  );
  assert.equal(longRes.status, 400);
});

test('calls Gemini with x-goog-api-key header and returns validated JSON', async () => {
  let capturedUrl = '';
  let capturedHeaders = null;

  const mockFetch = async (url, init) => {
    capturedUrl = String(url);
    capturedHeaders = init.headers;
    return makeJsonResponse({
      candidates: [{
        content: {
          parts: [{
            text: JSON.stringify({
              mood: 'night',
              theme: 'Lantern Under Midnight Sky',
              language: 'en',
              fontSuggestion: {
                family: 'Playfair Display',
                reason: 'Classic serif pairs warmly with nocturnal stillness.',
              },
              palette: {
                text: '#FAF6EE',
                accent: '#E6BC86',
                background: '#141729',
                colors: ['#141729', '#2E3454', '#E6BC86', '#FAF6EE'],
              },
              caption: 'A soft lantern waiting for the quiet hour.',
              hashtags: ['#MidnightPoetry', '#LanternLight', '#KaviKanvas', '#QuietVerse'],
            }),
          }],
        },
      }],
    });
  };

  const res = await handleRequest(
    new Request('https://worker.example/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ poem: 'A soft lantern beneath the stars.' }),
    }),
    { GEMINI_API_KEY: 'test-key-123', GEMINI_MODEL: 'gemini-3.8-flash' },
    mockFetch,
  );

  assert.equal(res.status, 200);
  assert.equal(capturedUrl.includes('test-key-123'), false, 'API key must not be in URL query string');
  assert.equal(capturedHeaders['x-goog-api-key'], 'test-key-123');

  const body = await res.json();
  assertValidSchema(body);
  assert.equal(body.source, 'gemini');
  assert.equal(body.fallback, false);
  assert.equal(body.mood, 'night');
  assert.equal(body.fontSuggestion.family, 'Playfair Display');
});

test('validateAndNormalizeResponse strips markdown fences and repairs bad fields', () => {
  const fenced = [
    '```json',
    JSON.stringify({
      mood: 'totally-made-up-mood',
      theme: 'Evening Reflections',
      language: 'en',
      fontSuggestion: { family: 'Comic Sans MS', reason: 'Bad font should be replaced' },
      palette: { text: 'bad', accent: '#e6b', background: '#112233', colors: ['#abc', 'nope'] },
      caption: 'Gentle thoughts at dusk.',
      hashtags: ['dusk vibes', '#UrduPoetry'],
    }),
    '```',
  ].join('\n');

  const out = validateAndNormalizeResponse(fenced, 'خاموش شام اور چاند کی یاد');
  assertValidSchema(out);
  assert.equal(out.source, 'gemini');
  assert.equal(out.language, 'ur'); // script detection protects RTL Urdu
  assert.ok(FONT_CATALOG.ur.includes(out.fontSuggestion.family));
  assert.equal(out.palette.accent, '#EE66BB');
  assert.equal(out.palette.background, '#112233');
});

test('falls back safely when secret missing, Gemini errors, or returns invalid JSON', async () => {
  // Missing secret
  const noKeyRes = await handleRequest(
    new Request('https://worker.example/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ poem: 'ख़ामोश शाम और बारिश की बूँदें' }),
    }),
    {},
    async () => { throw new Error('Should not fetch without key'); },
  );
  assert.equal(noKeyRes.status, 200);
  const noKeyBody = await noKeyRes.json();
  assertValidSchema(noKeyBody);
  assert.equal(noKeyBody.source, 'fallback');
  assert.equal(noKeyBody.fallback, true);
  assert.equal(noKeyBody.language, 'hi');

  // Upstream HTTP 500
  const errRes = await handleRequest(
    new Request('https://worker.example/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ poem: 'તારી એક મીઠી યાદ પ્રકાશ' }),
    }),
    { GEMINI_API_KEY: 'secret-xyz' },
    async () => makeJsonResponse({ error: 'internal error' }, 500),
  );
  assert.equal(errRes.status, 200);
  const errBody = await errRes.json();
  assertValidSchema(errBody);
  assert.equal(errBody.fallback, true);
  assert.equal(errBody.language, 'gu');
  assert.equal(JSON.stringify(errBody).includes('secret-xyz'), false);

  // Invalid JSON from Gemini
  const badRes = await handleRequest(
    new Request('https://worker.example/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ poem: 'Moonlight on quiet water' }),
    }),
    { GEMINI_API_KEY: 'secret-xyz' },
    async () => makeJsonResponse({
      candidates: [{ content: { parts: [{ text: 'Sorry I cannot help with that' }] } }],
    }),
  );
  assert.equal(badRes.status, 200);
  const badBody = await badRes.json();
  assertValidSchema(badBody);
  assert.equal(badBody.source, 'fallback');
  assert.equal(badBody.fallback, true);
});

test('buildFallbackResult works for all 4 supported scripts', () => {
  const samples = [
    ['Soft morning hope blooms', 'en'],
    ['रात और चाँद के सितारे', 'hi'],
    ['محبت اور دل کی یاد', 'ur'],
    ['વરસાદ અને પવનની વાત', 'gu'],
  ];
  for (const [poem, lang] of samples) {
    const out = buildFallbackResult(poem, 'offline test');
    assertValidSchema(out);
    assert.equal(out.language, lang);
    assert.equal(out.fallback, true);
  }
});
