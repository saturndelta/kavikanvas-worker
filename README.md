# KaviKanvas Worker (Cloudflare Worker + Gemini API)

Optional AI backend for **KaviKanvas**. It accepts a poem over `POST` JSON, calls the Google Gemini API using a **Cloudflare Worker secret** (never exposed to browsers), strictly validates the JSON response, and falls back deterministically if anything goes wrong.

The [KaviKanvas app](https://saturndelta.github.io/kavikanvas/) still works offline without this Worker. Users only send poem text (never photos) when they explicitly tap **AI Suggest**.

---

## Response Format

`POST /` or `POST /analyze` with `{ "poem": "...", "signature": "optional" }` returns:

```json
{
  "mood": "melancholy",
  "theme": "Evening Rain & Quiet Longing",
  "language": "hi",
  "fontSuggestion": {
    "family": "Tiro Devanagari Hindi",
    "reason": "Serene Devanagari serif suited for quiet, reflective verse."
  },
  "palette": {
    "text": "#F4F1EA",
    "accent": "#C6A989",
    "background": "#1A1C28",
    "colors": ["#1A1C28", "#464A5E", "#C6A989", "#F4F1EA"]
  },
  "caption": "Some evenings hold everything we left unsaid.",
  "hashtags": ["#HindiPoetry", "#HindiShayari", "#MelancholyPoetry", "#QuietThoughts"],
  "source": "gemini",
  "fallback": false
}
```

- `source`: `"gemini"` when Gemini responded validly, or `"fallback"` when offline/fallback mode handled the request.
- `fallback`: `true` if fallback ran (with a safe `warning` string); `false` otherwise.
- `fontSuggestion.family` is always restricted to the exact font catalog loaded by the editor for that script (`en`, `hi`, `ur`, `gu`).
- Bad client requests (invalid JSON, empty poem, or poem over `MAX_POEM_CHARS`) return HTTP `400`.

---

## Beginner Deploy Steps (Free Tier)

### GitHub Actions deployment

The `Deploy KaviKanvas Worker` workflow tests and deploys changes from `main`. Before enabling deployment, add these repository secrets under **Settings → Secrets and variables → Actions**:

- `CLOUDFLARE_API_TOKEN`: an account-scoped token with **Workers Scripts: Edit** and **Account Settings: Read** permissions.
- `CLOUDFLARE_ACCOUNT_ID`: the Cloudflare account ID.
- `GEMINI_API_KEY`: the Gemini API key. Cloudflare does not allow existing Worker secret values to be retrieved, so re-enter the key or create a new one.

Then add the repository variable `CLOUDFLARE_DEPLOY_ENABLED` with value `true` under **Settings → Secrets and variables → Actions → Variables**. Run the workflow once manually from **Actions** to deploy; subsequent pushes to `main` deploy automatically. Never commit any of these values.

### Retire the old Worker

After the KaviKanvas app no longer uses the old service, add `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` as repository secrets, then manually run **Retire legacy PoemPost Worker** with `confirm_delete` enabled. This permanently deletes only the `poempost-worker` script; the token needs the account-scoped **Workers Scripts: Edit** permission.

### 1. Create free accounts
1. Sign up at [Cloudflare](https://dash.cloudflare.com/sign-up) (free Workers plan includes 100,000 requests/day).
2. Create a Gemini API key in [Google AI Studio](https://aistudio.google.com/apikey). **Keep this key private** — never paste it into frontend code or commit it to git.

### 2. Log in to Cloudflare from your terminal
From the repo root, run Wrangler via `npx` (no global install needed):

```bash
npx wrangler login
```

A browser window will open — click **Allow** to connect your Cloudflare account.

### 3. Store your Gemini API key as a Worker secret
```bash
npx wrangler secret put GEMINI_API_KEY
```

Paste your Gemini API key when prompted and press Enter. Cloudflare encrypts it at rest and injects it only at runtime as `env.GEMINI_API_KEY`.

### 4. Deploy the Worker
```bash
npx wrangler deploy
```

Wrangler prints your live URL, for example:
```
https://kavikanvas-worker.makepost.workers.dev
```

Check `wrangler.toml`:
- `GEMINI_MODEL` defaults to `"gemini-3.8-flash"` (change it here if Google updates model names).
- `ALLOWED_ORIGIN` is restricted to `https://saturndelta.github.io`.

### 5. Connect the KaviKanvas Editor
You can connect the editor in either of two ways:

- **Option A (code config):** Set `AI_WORKER_URL` in the KaviKanvas `js/config.js`:
  ```js
  export const AI_WORKER_URL = 'https://kavikanvas-worker.makepost.workers.dev';
  ```
- **Option B (no code edit / testing on phone):** Open the editor, expand **AI Worker settings (optional)**, paste your Worker URL, and tap **Save URL**. It is saved only in your browser's `localStorage`.

---

## Test with `curl`

### Health check
```bash
curl https://kavikanvas-worker.makepost.workers.dev/health
```

Expected:
```json
{"ok":true,"service":"kavikanvas-worker","configured":true,"endpoints":["POST /analyze","POST /"]}
```

### Analyze a poem
```bash
curl -X POST "https://kavikanvas-worker.makepost.workers.dev/analyze" \
  -H "Content-Type: application/json" \
  -d '{
    "poem": "Between the noise of who we were\nand the quiet of who we are becoming,\nthere is a soft lantern\nwaiting to be lit.",
    "signature": "— Anonymous"
  }'
```

### Test with Hindi, Urdu, or Gujarati
```bash
curl -X POST "https://kavikanvas-worker.makepost.workers.dev/analyze" \
  -H "Content-Type: application/json" \
  -d '{"poem": "خاموش رات اور چاند کی روشنی"}'
```

---

## Local Development (Optional)

1. Copy the example secrets file (git-ignored):
   ```bash
   cp .dev.vars.example .dev.vars
   ```
2. Edit `.dev.vars` and add your `GEMINI_API_KEY`.
3. Start the local Worker:
   ```bash
   npx wrangler dev
   ```
4. Test locally:
   ```bash
   curl -X POST "http://127.0.0.1:8787/analyze" \
     -H "Content-Type: application/json" \
     -d '{"poem": "Soft rain taps on the midnight glass"}'
   ```

---

## Run Unit Tests

Zero dependencies — uses Node's built-in test runner from the repo root:

```bash
node --test tests/worker.test.js
```

---

## Security Checklist

- `GEMINI_API_KEY` is sent to Gemini in the `x-goog-api-key` HTTP header (not the URL query string).
- The key is never returned in API responses, error messages, or logs.
- `.dev.vars` is excluded via `worker/.gitignore`.
- Client photos are never uploaded to the Worker.
