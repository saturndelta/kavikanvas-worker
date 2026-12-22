/**
 * KaviKanvas Worker — Schema Validation & Deterministic Fallback
 * ------------------------------------------------------------
 * Pure, dependency-free module shared by the Cloudflare Worker and Node tests.
 * Ensures the Worker ALWAYS returns safe, valid JSON matching the editor contract,
 * even if Gemini returns malformed JSON, unexpected enums, or fails completely.
 */

export const ALLOWED_MOODS = [
  'love',
  'melancholy',
  'night',
  'hope',
  'nature',
  'spiritual',
  'strength',
  'calm',
];

export const ALLOWED_LANGUAGES = ['en', 'hi', 'ur', 'gu'];

// Must stay aligned with the KaviKanvas frontend font IDs.
export const FONT_CATALOG = {
  en: ['Playfair Display', 'Cormorant Garamond', 'Lora', 'DM Sans', 'Caveat'],
  hi: ['Tiro Devanagari Hindi', 'Noto Serif Devanagari', 'Rozha One', 'Noto Sans Devanagari'],
  ur: ['Noto Nastaliq Urdu', 'Gulzar', 'Noto Naskh Arabic'],
  gu: ['Noto Serif Gujarati', 'Anek Gujarati', 'Shrikhand', 'Noto Sans Gujarati'],
};

const MOOD_DEFAULTS = {
  love: {
    theme: 'Warm Romance & Tenderness',
    palette: { text: '#FAF4EC', accent: '#E4A988', background: '#2C1B22', colors: ['#2C1B22', '#6E3B46', '#E4A988', '#FAF4EC'] },
    tags: ['#LovePoetry', '#RomanticVerse', '#PoetryCommunity'],
    fontPref: { en: 'Playfair Display', hi: 'Tiro Devanagari Hindi', ur: 'Noto Nastaliq Urdu', gu: 'Noto Serif Gujarati' },
  },
  melancholy: {
    theme: 'Quiet Longing & Reflection',
    palette: { text: '#F4F1EA', accent: '#C6A989', background: '#1A1C28', colors: ['#1A1C28', '#464A5E', '#C6A989', '#F4F1EA'] },
    tags: ['#MelancholyPoetry', '#QuietThoughts', '#Poems'],
    fontPref: { en: 'Cormorant Garamond', hi: 'Tiro Devanagari Hindi', ur: 'Noto Nastaliq Urdu', gu: 'Noto Serif Gujarati' },
  },
  night: {
    theme: 'Midnight Stillness',
    palette: { text: '#F8F4EC', accent: '#E6BC86', background: '#121526', colors: ['#121526', '#2B3150', '#E6BC86', '#F8F4EC'] },
    tags: ['#MidnightPoetry', '#NightThoughts', '#MoonlightVerse'],
    fontPref: { en: 'Playfair Display', hi: 'Noto Serif Devanagari', ur: 'Noto Nastaliq Urdu', gu: 'Noto Serif Gujarati' },
  },
  hope: {
    theme: 'Golden Hope & Renewal',
    palette: { text: '#241D1A', accent: '#C97B4B', background: '#F4E9DA', colors: ['#F4E9DA', '#E2C9AA', '#C97B4B', '#241D1A'] },
    tags: ['#HopefulWords', '#MorningLight', '#PoetryLovers'],
    fontPref: { en: 'Lora', hi: 'Noto Serif Devanagari', ur: 'Noto Naskh Arabic', gu: 'Anek Gujarati' },
  },
  nature: {
    theme: 'Earth, Wind & Rain',
    palette: { text: '#F5F2EA', accent: '#8CC0B8', background: '#132627', colors: ['#132627', '#2A4E4E', '#8CC0B8', '#F5F2EA'] },
    tags: ['#NaturePoetry', '#MonsoonMood', '#WordsInNature'],
    fontPref: { en: 'Lora', hi: 'Noto Sans Devanagari', ur: 'Noto Naskh Arabic', gu: 'Anek Gujarati' },
  },
  spiritual: {
    theme: 'Soulful Stillness & Grace',
    palette: { text: '#FAF6EE', accent: '#E2C18B', background: '#1E1924', colors: ['#1E1924', '#463A52', '#E2C18B', '#FAF6EE'] },
    tags: ['#SoulfulPoetry', '#SpiritualVerse', '#InnerPeace'],
    fontPref: { en: 'Cormorant Garamond', hi: 'Tiro Devanagari Hindi', ur: 'Noto Nastaliq Urdu', gu: 'Noto Serif Gujarati' },
  },
  strength: {
    theme: 'Fierce Courage & Resolve',
    palette: { text: '#FAF5EC', accent: '#DF8A62', background: '#1D1418', colors: ['#1D1418', '#52292E', '#DF8A62', '#FAF5EC'] },
    tags: ['#StrongWords', '#Resilience', '#PoetryThatHeals'],
    fontPref: { en: 'DM Sans', hi: 'Rozha One', ur: 'Gulzar', gu: 'Shrikhand' },
  },
  calm: {
    theme: 'Editorial Calm',
    palette: { text: '#FAF7F1', accent: '#E6BC86', background: '#1B2030', colors: ['#1B2030', '#4A4458', '#E6BC86', '#FAF7F1'] },
    tags: ['#CalmPoetry', '#MinimalVerse', '#PoetryDaily'],
    fontPref: { en: 'Cormorant Garamond', hi: 'Tiro Devanagari Hindi', ur: 'Noto Nastaliq Urdu', gu: 'Noto Serif Gujarati' },
  },
};

const FALLBACK_KEYWORDS = {
  love: ['love', 'heart', 'beloved', 'kiss', 'प्यार', 'इश्क़', 'इश्क', 'दिल', 'मोहब्बत', 'ishq', 'pyar', 'dil', 'محبت', 'عشق', 'دل', 'پیار', 'પ્રેમ', 'દિલ', 'હૃદય'],
  melancholy: ['alone', 'lonely', 'rain', 'tears', 'cry', 'goodbye', 'silent', 'lost', 'तन्हा', 'दर्द', 'आँसू', 'ख़ामोश', 'खामोश', 'tanha', 'dard', 'تنہا', 'اداس', 'آنسو', 'درد', 'એકલતા', 'આંસુ', 'દર્દ', 'મૌન'],
  night: ['night', 'moon', 'stars', 'midnight', 'dark', 'dream', 'sky', 'रात', 'चाँद', 'चांद', 'सितारे', 'raat', 'chaand', 'رات', 'چاند', 'ستارے', 'خواب', 'રાત', 'ચાંદ', 'તારા', 'સ્વપ્ન'],
  hope: ['hope', 'morning', 'dawn', 'sunrise', 'light', 'bloom', 'tomorrow', 'सुबह', 'उम्मीद', 'रोशनी', 'सवेरा', 'subah', 'umeed', 'صبح', 'امید', 'روشنی', 'સવાર', 'આશા', 'પ્રકાશ'],
  nature: ['wind', 'breeze', 'sea', 'ocean', 'river', 'mountain', 'leaf', 'flower', 'garden', 'बारिश', 'हवा', 'फूल', 'नदी', 'मिट्टी', 'barish', 'بارش', 'ہوا', 'پھول', 'વરસાદ', 'પવન', 'ફૂલ'],
  spiritual: ['soul', 'god', 'prayer', 'grace', 'peace', 'divine', 'sacred', 'रूह', 'दुआ', 'ईश्वर', 'सुकून', 'rooh', 'dua', 'روح', 'دعا', 'خدا', 'سکون', 'આત્મા', 'પ્રાર્થના', 'શાંતિ'],
  strength: ['fire', 'storm', 'strong', 'brave', 'fight', 'courage', 'warrior', 'आग', 'तूफ़ान', 'हौसला', 'हिम्मत', 'aag', 'toofan', 'آگ', 'طوفان', 'حوصلہ', 'આગ', 'હિંમત', 'શક્તિ'],
  calm: ['still', 'quiet', 'soft', 'gentle', 'slow', 'rest', 'tea', 'pause', 'शांत', 'धीमे', 'ठहर', 'chai', 'پرسکون', 'آرام', 'શાંત', 'ધીમે'],
};

const LANGUAGE_TAGS = {
  en: ['#Poetry', '#KaviKanvas'],
  hi: ['#HindiPoetry', '#HindiShayari'],
  ur: ['#UrduPoetry', '#Shayari'],
  gu: ['#GujaratiPoetry', '#GujaratiLiterature'],
};

export function clampString(value, maxLen) {
  if (typeof value !== 'string') return '';
  return value.replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

export function normalizeHex(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed.toUpperCase();
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    const [, r, g, b] = trimmed;
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  return null;
}

export function detectLanguageCode(text) {
  const sample = String(text || '');
  const counts = { hi: 0, ur: 0, gu: 0, en: 0 };

  for (const ch of sample) {
    const code = ch.codePointAt(0);
    if (code >= 0x0900 && code <= 0x097F) counts.hi += 1;
    else if (
      (code >= 0x0600 && code <= 0x06FF) ||
      (code >= 0x0750 && code <= 0x077F) ||
      (code >= 0xFB50 && code <= 0xFDFF) ||
      (code >= 0xFE70 && code <= 0xFEFF)
    ) counts.ur += 1;
    else if (code >= 0x0A80 && code <= 0x0AFF) counts.gu += 1;
    else if ((code >= 0x41 && code <= 0x5A) || (code >= 0x61 && code <= 0x7A)) counts.en += 1;
  }

  const total = counts.hi + counts.ur + counts.gu + counts.en;
  if (total === 0) return 'en';

  const nonLatin = [
    ['ur', counts.ur],
    ['hi', counts.hi],
    ['gu', counts.gu],
  ].sort((a, b) => b[1] - a[1]);

  if (nonLatin[0][1] > 0 && nonLatin[0][1] / total >= 0.15) {
    return nonLatin[0][0];
  }
  return 'en';
}

export function estimateMoodFallback(text) {
  const lower = String(text || '').toLowerCase();
  let bestMood = 'calm';
  let bestScore = 0;

  for (const [mood, words] of Object.entries(FALLBACK_KEYWORDS)) {
    let score = 0;
    for (const w of words) {
      const isAscii = /^[a-z]+$/.test(w);
      const hit = isAscii
        ? new RegExp(`\\b${w}\\b`, 'i').test(lower)
        : lower.includes(w.toLowerCase());
      if (hit) score += 2;
    }
    if (score > bestScore) {
      bestScore = score;
      bestMood = mood;
    }
  }
  return bestMood;
}

export function normalizeHashtags(input, fallbackTags = []) {
  const source = Array.isArray(input) ? input : [];
  const seen = new Set();
  const out = [];

  for (const raw of [...source, ...fallbackTags]) {
    if (typeof raw !== 'string') continue;
    // Strip spaces/punctuation except letters, digits, underscores, and Indic/Arabic marks
    const cleaned = raw
      .trim()
      .replace(/^#+/, '')
      .replace(/[^\p{L}\p{N}\p{M}_]/gu, '')
      .slice(0, 32);
    if (!cleaned) continue;
    const tag = `#${cleaned}`;
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(tag);
    if (out.length >= 6) break;
  }

  return out;
}

function buildFallbackCaption(poem, mood) {
  const firstLine = String(poem || '')
    .split('\n')
    .map((l) => l.trim())
    .find(Boolean) || '';
  const snippet = firstLine.length > 90 ? `${firstLine.slice(0, 87).trim()}…` : firstLine;
  const moodLine = MOOD_DEFAULTS[mood]?.theme || 'Editorial Calm';
  return snippet ? `${snippet} — ${moodLine}.` : `${moodLine}.`;
}

/**
 * Generates a schema-valid deterministic fallback when Gemini is unavailable
 * or returns invalid JSON.
 */
export function buildFallbackResult(poem, warning = '') {
  const language = detectLanguageCode(poem);
  const mood = estimateMoodFallback(poem);
  const preset = MOOD_DEFAULTS[mood] || MOOD_DEFAULTS.calm;
  const fontFamily = preset.fontPref[language] || FONT_CATALOG[language][0];
  const hashtags = normalizeHashtags([...LANGUAGE_TAGS[language], ...preset.tags]);

  const result = {
    mood,
    theme: preset.theme,
    language,
    fontSuggestion: {
      family: fontFamily,
      reason: `Curated ${language.toUpperCase()} pairing selected for a ${mood} tone.`,
    },
    palette: {
      text: preset.palette.text,
      accent: preset.palette.accent,
      background: preset.palette.background,
      colors: [...preset.palette.colors],
    },
    caption: buildFallbackCaption(poem, mood),
    hashtags,
    source: 'fallback',
    fallback: true,
  };

  if (warning) result.warning = clampString(warning, 160);
  return result;
}

/**
 * Extracts a JSON object even if the model wraps it in markdown fences.
 */
export function extractJsonObject(rawText) {
  if (typeof rawText !== 'string') return null;
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  // 1) Direct parse
  try {
    const parsed = JSON.parse(trimmed);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
  } catch {
    // Fall through to fence stripping
  }

  // 2) Strip ```json ... ``` fence
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) {
    try {
      const parsed = JSON.parse(fenced[1].trim());
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
    } catch {
      // Fall through to brace extraction
    }
  }

  // 3) Outermost { ... }
  const first = trimmed.indexOf('{');
  const last = trimmed.lastIndexOf('}');
  if (first !== -1 && last > first) {
    try {
      const parsed = JSON.parse(trimmed.slice(first, last + 1));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
    } catch {
      return null;
    }
  }

  return null;
}

/**
 * Validates and normalizes Gemini's raw text response against the KaviKanvas contract.
 * Repairs missing/invalid individual fields from fallback; falls back fully on bad JSON.
 */
export function validateAndNormalizeResponse(rawText, poem) {
  const parsed = extractJsonObject(rawText);
  if (!parsed) {
    return buildFallbackResult(poem, 'AI returned unreadable JSON; used offline fallback.');
  }

  const fb = buildFallbackResult(poem);
  const detectedLang = detectLanguageCode(poem);

  // Respect non-Latin script detection so Indic/Urdu poems always get shaped fonts
  const rawLang = typeof parsed.language === 'string' ? parsed.language.trim().toLowerCase() : '';
  const language = detectedLang !== 'en'
    ? detectedLang
    : (ALLOWED_LANGUAGES.includes(rawLang) ? rawLang : fb.language);

  const rawMood = typeof parsed.mood === 'string' ? parsed.mood.trim().toLowerCase() : '';
  const mood = ALLOWED_MOODS.includes(rawMood) ? rawMood : fb.mood;

  const theme = clampString(parsed.theme, 80) || fb.theme;

  // Font suggestion: must belong to the curated catalog for the active language
  const allowedFonts = FONT_CATALOG[language] || FONT_CATALOG.en;
  const rawFontFamily = typeof parsed.fontSuggestion === 'string'
    ? parsed.fontSuggestion.trim()
    : (typeof parsed.fontSuggestion?.family === 'string' ? parsed.fontSuggestion.family.trim() : '');
  const matchedFont = allowedFonts.find((f) => f.toLowerCase() === rawFontFamily.toLowerCase());
  const fontFamily = matchedFont || (MOOD_DEFAULTS[mood]?.fontPref[language]) || allowedFonts[0];
  const fontReason = clampString(
    typeof parsed.fontSuggestion === 'object' ? parsed.fontSuggestion?.reason : '',
    180,
  ) || `Recommended ${language.toUpperCase()} pairing for a ${mood} mood.`;

  // Palette validation: strict #RRGGBB colors
  const rawPalette = parsed.palette && typeof parsed.palette === 'object' ? parsed.palette : {};
  const textHex = normalizeHex(rawPalette.text) || fb.palette.text;
  const accentHex = normalizeHex(rawPalette.accent) || fb.palette.accent;
  const backgroundHex = normalizeHex(rawPalette.background) || fb.palette.background;
  const rawColors = Array.isArray(rawPalette.colors) ? rawPalette.colors : [];
  const validColors = [...new Set(rawColors.map(normalizeHex).filter(Boolean))];
  const colors = validColors.length >= 2
    ? validColors.slice(0, 5)
    : [...new Set([backgroundHex, accentHex, textHex, ...fb.palette.colors])].slice(0, 4);

  const caption = clampString(parsed.caption, 280) || fb.caption;
  const hashtags = normalizeHashtags(parsed.hashtags, fb.hashtags);

  return {
    mood,
    theme,
    language,
    fontSuggestion: {
      family: fontFamily,
      reason: fontReason,
    },
    palette: {
      text: textHex,
      accent: accentHex,
      background: backgroundHex,
      colors,
    },
    caption,
    hashtags,
    source: 'gemini',
    fallback: false,
  };
}
