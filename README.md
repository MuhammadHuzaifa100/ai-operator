# AI Operator

AI Operator is a small work app: a user signs in, hands in work, and an AI does it. One shared engine behind four job types: **Ask my documents** (answers that cite the exact file and page, or say “I don't know”), **Extract data** (strict JSON per schema, validated, editable table, CSV export), **Multi-step jobs** (a goal becomes a plan of up to 5 steps, runs with tools, and streams every step live into a saved document), and a **Quality** page that scores the app on a fixed 20-sample test set. It is built for one person who works with documents — analysts, recruiters, operations staff, students — and for anyone who wants to check the engineering in 5 minutes: every model call is logged with its prompt version, tokens, cost and latency, every prompt lives in a versioned file, and the score is measured rather than claimed.

## Links

- **Live link:** not deployed yet. The app is built for Vercel + Neon; the steps are in [Run it](#run-it) below, and `vercel` picks up the same environment variables.
- **90-second video:** not recorded yet.
- **Screenshots:** not captured yet. The six screens are `/home`, `/ask`, `/extract`, `/workflow`, `/runs`, `/quality`, plus `/system` and `/models`.

## Screens

| Route | What it does |
| --- | --- |
| `/home` | Dashboard: jobs run, answer accuracy (from the latest test run), average cost per job, p95 latency, recent jobs, cost per day. |
| `/ask` | File list + upload, chat thread. Each answer shows source chips (file + page/section). A chip opens the exact chunk in the side panel. |
| `/extract` | Drop zone, schema picker (invoice, resume, report), editable table, CSV export, thumbs up/down. |
| `/workflow` | Goal box, file picker, live step list (running / done / failed) with tool names, tool calls and streamed text, final document panel. |
| `/runs` | Every model call (and embedding call and refusal): job, step, model, prompt version, tokens, cost, latency, status, error, thumbs. Filter by job; total cost at the top. |
| `/quality` | Run the 20-sample test set, score card (correct count, average latency, average cost per job), named failures, history. |
| `/system` | Pipeline diagram: Upload → Parse → Chunk → Embed → Retrieve → Model → Validate → Answer, with the file that owns each stage, live counts from the database, and the last 3 runs per stage. |
| `/models` | Model cards (role, price per 1M tokens, context, calls today, cost today, latency bars for the last 50 calls) and a table of which job uses which model and why. |

## Run it

Requirements: Node 20+ (or Bun), a Neon Postgres database (pgvector enabled by the migration), and any OpenAI-compatible model endpoint.

```bash
# 1. Install
npm install            # or: bun install

# 2. Configure: copy the names only, then fill in your values
cp .env.example .env.local

# 3. Create the tables (also enables the pgvector extension)
npm run db:migrate

# 4. Optional: demo user + the 3 sample PDFs in /samples (parse → chunk → embed)
npm run seed           # demo@ai-operator.dev / demo1234

# 5. Start
npm run dev            # http://127.0.0.1:3000
```

Environment variables (`.env.example`):

| Name | What it is |
| --- | --- |
| `DATABASE_URL` | Neon Postgres connection string. |
| `AUTH_SECRET` | Random string used to sign the session cookie (8+ characters). |
| `AI_API_KEY` | Key for the model provider (any non-empty value for a local server). |
| `AI_BASE_URL` | Optional. Empty = OpenAI. For the free Gemini API tier: `https://generativelanguage.googleapis.com/v1beta/openai/`. Any OpenAI-compatible endpoint works. |
| `AI_MODEL` | Main model (default `gpt-4.1-mini`; Gemini free tier: `gemini-3.5-flash`). |
| `AI_FALLBACK_MODEL` | Fallback model used on a provider error (default `gpt-4.1-nano`; Gemini free tier: `gemini-3.5-flash-lite`). |
| `AI_EMBED_MODEL` | Embedding model (default `text-embedding-3-small`; Gemini free tier: `gemini-embedding-001`). Every model must return 1536 numbers — the app asks for 1536 dimensions. |
| `AI_REASONING_EFFORT` | Optional. `minimal` or `low` for Gemini 3.x models, so thinking does not eat the reply tokens. |
| `DAILY_COST_CAP_USD` | Daily spend cap (default `2`). |

No keys are in the repo. `.env.local` is git-ignored.

### Free model provider (Gemini API free tier)

1. Open https://aistudio.google.com/apikey with a Google account. No card is needed. Create an API key.
2. Set the six values above: `AI_API_KEY=<key>`, `AI_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai/`, `AI_MODEL=gemini-3.5-flash`, `AI_FALLBACK_MODEL=gemini-3.5-flash-lite`, `AI_EMBED_MODEL=gemini-embedding-001`, `AI_REASONING_EFFORT=minimal`.
3. The free tier has daily request limits per project. Google uses free-tier prompts and replies to improve its products, and reviewers may read them — do not use it for private documents. The paid tier removes this.

On Vercel, add the same names under Settings → Environment Variables (Production), then redeploy.

## Accounts and guest mode

- The landing page at `/` shows the features with **Log in** and **Sign up** in the top-right corner. A visitor can use Ask, Extract and Workflow without an account.
- Each guest gets an httpOnly cookie (`ao_guest`) with a UUID. The `users` row (`guest-<uuid>@guest.local`, unusable password) is created only on the first upload or AI job — page views never add rows. Data is scoped by `user_id` exactly like a signed-in account.
- A guest cookie is accepted only when the row is that guest's own row (`guest-<id>@guest.local`); it can never resolve to a real account, and claiming guest data on login/signup follows the same rule. Signup and login reject the `@guest.local` domain.
- A guest gets `GUEST_TRIAL_LIMIT` tries (default 30). One try = one completed upload or one completed AI job; failed uploads and failed jobs do not use a try. At the limit the API returns `401 LOGIN_REQUIRED` and the UI shows **Log in** / **Create free account** buttons.
- Signing up or logging in moves the guest's files, jobs, runs and feedback to the account, then deletes the guest row. The 20-sample Quality test set needs a signed-in account.
- Where the data lives (Neon Postgres): `users` (email + scrypt password hash, never plain text), `documents` (text + raw bytes), `jobs`, `steps`, `runs` (every model call with cost and latency), `feedback`, `evals`. The session cookie is HMAC-signed with `AUTH_SECRET`.

### Other scripts

```bash
npm run test           # 102 unit tests (bun test)
npm run typecheck      # tsc --noEmit
npm run build          # production build
npm run evals          # run the 20-sample test set from the CLI and print the score
npm run samples        # regenerate the 3 sample PDFs in /samples
```

## Architecture

```
Browser (Next.js App Router pages, one dark theme in src/app/globals.css)
   │  fetch / server components
   ▼
Route handlers (src/app/api/*)            Auth cookie (src/lib/auth.ts, HMAC + scrypt)
   │
   ├─ Ask        src/ai/answer.ts  →  retrieve.ts → embed.ts → client.ts
   ├─ Extract    src/ai/extract.ts →  client.ts (Zod schema + one retry)
   ├─ Workflow   src/ai/run.ts     →  plan.ts → tools/* → client.ts
   ├─ Upload     src/app/api/documents → ingest/parse.ts → ingest/chunk.ts → ingest/pipeline.ts
   ├─ Run log    src/app/api/feedback, /runs page
   └─ Quality    src/app/api/evals → evals/run.ts

One model client: src/ai/client.ts  →  prompts/<version>.md  →  runs table
Database: Neon Postgres + pgvector (Drizzle schema in src/db/schema.ts, SQL in /drizzle)
```

Stack: Next.js (App Router) + TypeScript, Tailwind CSS, Drizzle ORM, Postgres + pgvector (Neon), one OpenAI-compatible SDK (`openai`), `unpdf` for PDF text, Zod for schemas, `bun test` for unit tests. No animation library, no chart library, one dark theme.

## How the AI works

**One client for every feature — `src/ai/client.ts`.**
`callModel({ promptVersion, messages, tools?, schema?, stream? })` does 5 things every time: loads `prompts/<promptVersion>.md`, calls the model, validates the output against the Zod schema when one is given, retries **once** with the validation error text on a bad reply, and writes a `runs` row (`model`, `prompt_version`, `tokens_in`, `tokens_out`, `cost_usd`, `latency_ms`, `status`, `error`, raw reply). On a provider error it tries the fallback model instead. Different job types are just different callers: `answer.v1`, `extract.v2`, `plan.v1`, `summarise.v1`, `write.v2`.

**Ask (retrieval) — `src/ai/retrieve.ts`, `src/ai/answer.ts`, `src/ingest/chunk.ts`.**
Documents are split into ~800 token chunks with ~120 tokens of overlap (`chunkText`), embedded (`src/ai/embed.ts`, logged as `prompt_version = "embed"`), and stored in pgvector. A question is embedded and searched for the top 6 chunks by cosine distance. If the best similarity is below `minScore` (default 0.35), the app returns “I don't know” **without a model call**, and records it as a refused run. Otherwise only those chunks are sent, numbered `[1]`..`[6]`, and `prompts/answer.v1.md` requires the model to answer only from them and end with `SOURCES: [n], [n]`. The ids are parsed, kept only if they exist, and shown as source chips (file + page for PDFs, section heading for markdown). If the model says “I don't know”, no citation chips are shown.

**Extract (strict output) — `src/ai/extract.ts`, `prompts/extract.v2.md`.**
Three schemas (invoice, resume, report) are defined in Zod with the field list. The reply must parse as JSON and pass the Zod schema; on failure the error text goes back to the model for one retry. If it fails twice the step is marked failed and the UI says “Could not read this file” — no partial or guessed values are shown. Missing fields become `null` (or `[]` for lists) instead of causing a failure. Images are sent to the model as images (vision); PDFs and text are sent as text. The raw reply is saved on the run row for inspection. `prompts/extract.v1.md` is kept as the earlier version.

**Workflow (plan, then run) — `src/ai/plan.ts`, `src/ai/run.ts`, `src/tools/*`, `prompts/plan.v1.md`.**
One call returns `{ steps: [{ title, tool, input }] }`. `sanitizePlan` (pure, unit tested) checks every step against the fixed tool list — `read_document`, `summarise`, `write_document` — drops anything else, drops unknown document ids, keeps only the last `write_document` and moves it to the end, adds a `read_document` step if the plan never reads the selected files, and caps the plan at 5 steps. `run.ts` then loops the steps: writes a `steps` row per step (idle → running → done/failed), passes each step's output to the next, streams deltas and tool calls to the browser over NDJSON, and saves the final markdown as a new document so Ask can search it. `summarise` has `read_document` available as a native tool; every step goes through `callModel`, so every step is logged.

**Guardrails live in code, not in the prompt — `src/ai/guard.ts`.** Each rule has a test in `tests/guard.test.ts`:
- file size ≤ 10 MB (`FILE_TOO_LARGE`) and allowed types PDF / text / markdown / PNG / JPEG / WebP (`UNSUPPORTED_TYPE`), empty files rejected;
- max 5 steps per job (`MAX_STEPS`);
- daily cost cap (`DAILY_CAP`), checked before every paid call, resets at midnight UTC;
- retry once (`canRetry`), then fail — never loop;
- fallback model only on a provider error (`fallbackModels`), not on a schema miss;
- weak match → “I don't know” without a model call (`isWeakMatch`).

**Cost — `src/ai/cost.ts`.** `computeCost(model, tokensIn, tokensOut)` uses the price table (USD per 1M tokens). Dated model names match by prefix. Unknown/local models cost $0. The Runs page shows the cost of every call, a per-job filter, today's total against the cap, and the Home dashboard shows cost per day.

**Prompts — `/prompts/*.md`.** No prompt text lives in code. `callModel` loads the file named by `promptVersion`; the version string (`answer.v1`, `extract.v2`, `plan.v1`, `summarise.v1`, `write.v2`) is saved on every run.

## Quality: the fixed test set

- `src/evals/questions.jsonl` — 10 questions with known answers from the 3 sample PDFs (`samples/resume.pdf`, `samples/q3-ops-report.pdf`, `samples/invoice-2048.pdf`) plus the expected source file and page.
- `src/evals/extractions.jsonl` — 10 extraction files in `samples/extract/` (4 invoices including 1 PNG image, 3 resumes, 3 reports) with the correct fields written by hand.
- `src/evals/run.ts` — runs all 20 through the same `answerQuestion` / `runExtraction` functions as the app, scores them (answer must contain the expected phrase and cite the right file and page; every extracted field must match the hand-written value), and writes one row to `evals` with the named failures.

Run it from the Quality page or with `npm run evals`. Each sample is a real job, flagged `is_eval`, so it shows in the Runs page but not in the Home job list.

## What I measured

| Check | Result |
| --- | --- |
| `tsc --noEmit` | passes |
| `bun test` | 102 tests pass, 0 fail (parsing real PDFs, chunking, cost maths, schema validation, plan filtering, guard rules, CSV, eval matching, password hashing, rate limiting, guest trial and guest-row checks, export filename safety) |
| `next build` | passes |
| Database migration on Neon Postgres 17 + pgvector | applied |
| Quality score (20 samples) | **not measured yet** — no model key was configured in this environment. The number appears on the Quality page and in `npm run evals` output once `AI_API_KEY` (or a local Ollama endpoint) is set. |
| Live AI flows (Ask, Extract, Workflow) | not run end-to-end yet for the same reason; unit tests cover the logic around the model call. |

I have not put numbers here that I did not measure. After `npm run evals`, paste the printed score, average latency and average cost per job into this table and into the README.

## What I cut and why

- **`search_web` tool.** Cut. It adds a second provider, prompt-injection risk and a per-run cost with no way to verify results in the 20-sample test set. The fixed list is `read_document`, `summarise`, `write_document`.
- **Scanned PDFs / OCR.** A PDF with no text layer is refused with a clear error instead of being guessed at. Real invoices are often scans; OCR is the first thing I would add.
- **Magic-link sign-in.** Email + password only, to avoid an email provider and keep the app self-contained.
- **Persisting table edits.** Edits in the Extract table stay in the page until CSV export; the job stores the original model output.
- **In-browser model inference.** The client stays on the OpenAI-compatible protocol, so a hosted key or a local Ollama server works through `AI_BASE_URL` without changing code. Bundling a WebGPU model would have broken the “every call is logged server-side” property that the Runs page depends on.
- **Deploy, video, screenshots, payments, teams, admin, analytics, i18n.** Not in this cut.

## What I would do next

1. Run the test set with a real key, record the score, and look at the named failures first — fix prompts, not vibes.
2. Add OCR for scanned PDFs (and send PDF pages as images as a fallback when there is no text layer).
3. Deploy to Vercel + Neon, record the 90-second video, add screenshots.
4. Cache embeddings for repeated questions and add a reranker step before the answer call if the eval shows citation misses.
5. Add a “needs review” flag for extraction when fields come back null but the schema expects them, and let the user re-run a single failed sample from the Quality page.

## Repo map

```
prompts/                    answer.v1 · extract.v1 · extract.v2 · plan.v1 · summarise.v1 · write.v1 · write.v2
samples/                    resume.pdf · q3-ops-report.pdf · invoice-2048.pdf · extract/ (10 eval files)
drizzle/                    SQL migration (enables pgvector)
scripts/                    migrate · make-samples · seed · run-evals · make-invoice-png.py
src/ai/                     client · retrieve · embed · answer · extract · plan · run · cost · guard
src/tools/                  read_document · summarise · write_document
src/ingest/                 parse · chunk · pipeline
src/evals/                  questions.jsonl · extractions.jsonl · run.ts
src/db/                     schema.ts (Drizzle) · index.ts
src/app/(app)/              home · ask · extract · workflow · runs · quality · system · models
src/app/api/                auth · documents · ask · extract · workflow · feedback · evals
src/components/             UI (client components for the interactive screens)
tests/                      90 unit tests
```
