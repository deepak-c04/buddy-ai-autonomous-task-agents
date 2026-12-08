# Buddy AI — Autonomous Task Agents

Buddy turns a plain-language goal into an editable, ordered plan. It waits for your approval, runs bounded tools one at a time, and records what each tool actually observed. If a tool fails, Buddy records the error and asks AI for one replacement plan; that replacement needs approval too.

**Hackathon track:** Team 1 · Theme 1 — Autonomous Task Agents

**Release state:** Source and local demo are ready. No hosted URL is claimed: see the [Cloudflare deployment gate](#cloudflare-deployment-gate) and the [prepared Vercel adapter](#vercel--neon-hosted-sample-adapter-prepared-not-deployed).

**Demo video:** [Watch the narrated 3:42 local walkthrough](https://github.com/deepak-c04/buddy-ai-autonomous-task-agents/releases/latest/download/buddy-ai-demo.mp4). It shows a real Ollama plan, an edited plan awaiting explicit approval, and four actual tool traces. The local providers are labeled in the app; this is not a Cloudflare deployment.

## Problem

Students and individuals often know the outcome they want but still need to break it into steps, gather reliable information, and track what happened. Fully autonomous agents can also act before a person has reviewed what they intend to do.

## Solution

Buddy combines AI planning with a small allowlist of tools and an explicit approval gate. People can edit or reorder the proposed steps, add new information to replan, and inspect each tool's input, status, retry count, and saved observation. The MVP demonstrates end-to-end planning for student events and everyday tasks.

## What works

- **Real AI plans.** The production Worker calls a server-side Cloudflare Workers AI binding. Local development can use a loopback-only Ollama endpoint; no model key or credential is sent to the browser.
- **Editable ordered steps.** Plans use a validated schema and supported tool names. Steps can be changed and reordered before approval.
- **Approval before execution.** No tool runs until the person explicitly approves the current plan revision. Replanned work must be approved again.
- **Sequential, bounded tools.** Public Wikipedia search and Open-Meteo weather lookup provide live external data. Checklist, draft, and safe arithmetic tools run locally. Each tool has input/output limits and public network calls have timeouts and one retry.
- **Trace and recovery.** Actual bounded inputs and observations are saved with pending/running/done/failed status. A tool failure triggers at most one automatic AI replan; the replacement waits for approval. People can also add information and request a manual replan.
- **Persistent history and reminders.** Production uses Cloudflare D1. The local demo uses a SQLite file. Reminders are stored with tasks and claimed once; an in-app reminder appears while Buddy is open, with optional browser notifications.
- **Session separation.** Tasks are scoped to a secure, HttpOnly, SameSite browser session cookie. The API checks same-origin writes.

### Supported tools

| Tool | What it does | Network access |
| --- | --- | --- |
| `public_search` | Searches the public Wikipedia API and returns bounded results with source links | Wikipedia API |
| `weather` | Geocodes a place and reads a short forecast | Open-Meteo geocoding and forecast APIs |
| `checklist` | Returns a compact preparation checklist | None |
| `draft` | Produces a short invitation or note from the approved inputs | None |
| `calculator` | Evaluates a bounded arithmetic expression without `eval` | None |

## Architecture

```mermaid
flowchart LR
  U[Browser UI] -->|goal / edits / approval| W[Worker API]
  W -->|server-side plan request| AI[Workers AI]
  W -->|tasks, revisions, traces, reminders| D1[(Cloudflare D1)]
  W -->|approved step only| T{Tool allowlist}
  T -->|public_search| Wiki[Wikipedia API]
  T -->|weather| Met[Open-Meteo APIs]
  T -->|checklist / draft / calculator| Local[Local bounded functions]
  T -->|observations + status| W
  W -->|saved state and trace| U
  L[Local demo server] -. same API handler .-> W
  L --> Ollama[Ollama on loopback]
  L --> SQLite[(Local SQLite file)]
```

`src/index.js` owns the HTTP API, plan lifecycle, approval gate, session checks, retry/replan limits, and D1 calls. `src/workflow.js` validates model plans and runs allowlisted steps. `src/integrations.js` contains bounded Wikipedia and Open-Meteo adapters. `src/store.js` persists task state, plan revisions, traces, and reminder claims. `public/` is the responsive browser UI. `src/local-server.js` and `src/local-d1.js` reuse the same API handler with loopback Ollama and Node's SQLite for local demos.

The separate `feat/vercel-neon-sample-hosting` branch adds an optional Vercel Function adapter in `api/[...path].js`. It reuses the same API handler with a Neon Postgres D1-compatible adapter and a server-side Vercel AI Gateway client. That hosted path is locked to one synthetic demo goal; local Ollama remains the free-form demo path.

## Local setup

Requirements: Node.js 22 or newer, npm, and Ollama with the `qwen3.5:9b` model installed. Local setup does not need Cloudflare credentials or a paid AI API.

```sh
npm ci
ollama pull qwen3.5:9b
npm run dev:ollama
```

Open <http://127.0.0.1:8789>. The local server binds to loopback and stores history at `.local/buddy-local.sqlite` (ignored by Git). The Ollama adapter only accepts `http://127.0.0.1:11434/api/chat` or `localhost` on port 11434. The browser calls the local Buddy server; Ollama remains on the same machine.

To run the Worker locally, first configure a real isolated D1 database in `wrangler.jsonc` and follow the Cloudflare deployment steps below. `npm run dev` uses Wrangler and the production-style Workers AI binding; it is not the Ollama preview.

## Production setup

Production AI calls are made on the Worker using the `AI` binding and the model configured in `wrangler.jsonc`. The client never receives a Cloudflare AI credential. The current source selects `@cf/meta/llama-3.3-70b-instruct-fp8-fast` and retains a fallback model in the server code.

Before using this configuration:

1. Confirm the Cloudflare account is on Workers Free and that this model is available there. Workers AI includes a 10,000 Neuron/day free allocation; the Workers Paid plan can bill usage beyond that allocation. See [Workers AI pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/) and the [model page](https://developers.cloudflare.com/workers-ai/models/llama-3.3-70b-instruct-fp8-fast/).
2. Create a **new, isolated** D1 database in that verified account. Do not bind an unrelated database.
3. Replace the all-zero `database_id` placeholder in `wrangler.jsonc` with the ID returned by that creation.
4. Apply the migration and inspect the dry run:

   ```sh
   npx wrangler d1 migrations apply buddy-ai-task-history --remote
   npm run check
   npm run deploy:dry
   ```

5. Deploy only after the account plan, model access, and isolated database are verified:

   ```sh
   npm run deploy
   ```

Never commit `.dev.vars`, tokens, or account credentials. Do not switch to a paid plan or add billing to make deployment work.

### Cloudflare deployment gate

Deployment is **not complete**. The connected Cloudflare account reported `default_usage_model: standard`; Cloudflare documents the Standard usage model as a Workers Paid usage model. The available read-only account evidence did not establish that this exact account is Workers Free. A pre-existing D1 database belongs to another project, so Buddy did not use or modify it. No Buddy D1 database was created, no remote migration or Workers AI inference was run, and no Worker was deployed. `wrangler deploy --dry-run` only validates the local bundle and bindings; it is not live deployment evidence.

Cloudflare pricing references: [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/), [Workers AI pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/), [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/). These describe product limits, not this account's plan.

### Vercel + Neon hosted sample adapter (prepared, not deployed)

The `feat/vercel-neon-sample-hosting` branch prepares a second Node runtime for the same API. It does not replace the Cloudflare files or local Ollama/SQLite path. No Vercel project or Neon database has been created, no hosted inference has been sent, and no hosted URL is available.

The app accepts only this built-in fictional task in hosted mode: “Plan a student meetup outdoors in Hyderabad, India this Saturday, 2026-12-12. Check the weather, make a prep checklist, and draft a short invite.” The API rejects any other goal, added context, reminder, plan edit, or manual replan. The UI displays the data notice before input and locks the sample goal. This restriction is required because the selected NVIDIA free trial route logs prompts and outputs for product improvement and is labeled trial-only, not for production or business-critical use. Do not send personal, confidential, or sensitive information. Use the local Ollama route for free-form tasks. See NVIDIA's [model terms and data handling](https://vercel.com/ai-gateway/models/nvidia/nemotron-3.5-lightning-free).

The model ID is fixed to `nvidia/nemotron-3.5-lightning-free`; `providerOptions.gateway.only` allows only NVIDIA, retries are disabled, and there is no alternate model/provider fallback. The planner output is capped at 1,100 tokens and 20 KB; prompts are capped at 8,000 characters. A Neon-backed atomic counter allows at most 20 plan generations per UTC hour across that database. If the route, OIDC token, or database is unavailable, hosted planning fails closed. This cap protects planner calls; it does not establish provider availability, free account status, or a live quota guarantee.

#### Prepared Vercel project settings

| Setting | Value |
| --- | --- |
| Git branch | `feat/vercel-neon-sample-hosting` |
| Root Directory | `.` (repository root) |
| Framework Preset | Other (`framework: null` in `vercel.json`) |
| Build Command | None; the app has no build step |
| Output Directory | `public` |
| Install | Vercel's npm install using `package-lock.json` |
| Node.js | `>=22` (`engines` in `package.json`) |
| Function | `api/[...path].js`, Node Web Handler, maximum duration 60 seconds |
| Runtime config | `vercel.json` includes `migrations/neon/0001_tasks.sql` with the API function |
| Required environment | `DATABASE_URL` set in Vercel project settings to the Neon Postgres connection string |
| AI authentication | Vercel supplies `VERCEL_OIDC_TOKEN` to deployed functions; no `AI_GATEWAY_API_KEY` is configured or committed |
| AI route | `nvidia/nemotron-3.5-lightning-free`, NVIDIA provider only; failure does not fall back |

The Neon adapter applies idempotent `CREATE TABLE/INDEX IF NOT EXISTS` statements on first database use and caches initialization per warm function instance. It maps Buddy's existing parameterized D1-style queries to Neon HTTP queries, so tasks, plan history, traces, and reminder claims use Postgres. The database must be a new, isolated Neon project with the `DATABASE_URL` secret configured in Vercel; no Neon account, project, database, or connection was created or inspected by this branch. The branch tests use fake Neon responses rather than a live database.

Vercel's [Hobby plan](https://vercel.com/docs/plans/hobby) is free and pauses most features when included limits are exceeded. Neon currently lists its Free plan as $0 with no card required, 100 CU-hours, 1 GB storage, and 5 GB egress per project; it suspends a project's compute if monthly CU-hour or network limits are reached ([Neon pricing](https://neon.com/pricing)). These public plan limits do not verify a specific project's active plan or usage. The read-only AI Gateway dashboard check showed no team spend budget, no usage, and no activated free credit. The selected model catalog page labels the route Free, but no terms were accepted and hosted inference was intentionally not called. This source adapter is not deployment evidence and makes no hosted AI or persistence claim.

## Checks and evidence

Run the current source checks:

```sh
npm run check
npm run deploy:dry
```

Verified on 2026-12-08:

- `npm run check` passed JavaScript syntax checks and **21 tests, 0 failures**. This includes 11 Vercel adapter tests for idempotent Neon DDL and retry, D1-to-Postgres placeholder mapping, the atomic 20/hour cap, OIDC/model/provider pinning, no retry or fallback, hosted sample-only rejection, provider 429 handling, no-network local SQLite, and sanitized missing-service failures. The existing suite covers Workers AI response/schema fallback, the no-AI-binding local Ollama route, strict planner schema validation, approval gating, ordered tools and saved history, failure retry/replan exactly once, session/origin boundaries, bounded inputs, and reminder claiming. Adapter tests use fakes; no live Neon or Vercel AI request was made.
- `npm run deploy:dry` passed. Wrangler 4.171.1 bundled 3 public assets; the Worker bundle was 54.58 KiB (13.89 KiB gzip) and showed the D1, AI, and assets bindings. This local Cloudflare dry run did not create or deploy cloud resources and does not test the separate Vercel function.
- After adding strict field validation, a separate local live smoke run used the installed Ollama model to create a plan, then made real Wikipedia and Open-Meteo requests after explicit approval. It completed a four-step event plan; the local SQLite history showed the task as done with four saved traces. The local run is not Cloudflare Workers AI evidence.
- The recorded browser walkthrough is 222.2 seconds (3:42), 1600×900 H.264 with narration. It shows the Ollama-generated plan, saved pending edit, explicit approval, Wikipedia search (one attempt), Open-Meteo weather (two attempts, then success), checklist, invitation draft, and four persisted traces. The MP4 passed a full FFmpeg decode; start, middle, and end frames were inspected.
- A separate live adapter smoke checked Wikipedia results and an Open-Meteo forecast for Hyderabad. Automated tests use controlled network responses; those test results are not counted as live provider calls.

See [`SUBMISSION.md`](SUBMISSION.md) for exact submission metadata and [`DEMO_SCRIPT.md`](DEMO_SCRIPT.md) for the timed walkthrough.

## Attribution and reuse

The application code in this repository is original work for this project. No third-party implementation source was copied. The existing user-owned Buddy AI project was inspected read-only; its working tree had unrelated uncommitted edits and remained untouched. The relevant source is its Task Planner in `main.py` (`TaskPlannerItem` and `parse_task_planner_model_content`) and `tests/test_task_planner_capabilities.py`. That project rejects extra fields in planner schemas before showing a draft. This MVP independently implements the same fail-closed principle in `src/workflow.js`: unexpected keys are rejected at the plan, step, tool-input, and checklist-item levels before a plan can be saved or executed. A valid generated step `id` is the only optional step field because the editor sends it back when saving. No Buddy implementation code, local data, or secrets were copied or reused.

| Repository reviewed for project foundations | License evidence | Code reused |
| --- | --- | --- |
| [langchain-ai/langgraphjs](https://github.com/langchain-ai/langgraphjs/blob/main/LICENSE) | MIT | No |
| [assistant-ui/assistant-ui](https://github.com/assistant-ui/assistant-ui/blob/main/LICENSE) | MIT | No |
| [mastra-ai/mastra](https://github.com/mastra-ai/mastra) | GitHub reported `NOASSERTION`; no reuse | No |

The project has no `LICENSE` file and no project reuse license is granted here. Wikipedia search results link to their source pages; Wikipedia content is under its [CC BY-SA license](https://www.wikipedia.org/). Open-Meteo attribution is shown in the UI; its data use is documented under [CC BY 4.0](https://open-meteo.com/en/licence). The Ollama runtime and `qwen3.5:9b` are used as installed local dependencies; consult the relevant upstream terms before redistributing model weights.

The optional Vercel adapter declares `ai@7.1.1` (Apache-2.0; [upstream license](https://github.com/vercel/ai/blob/main/LICENSE)) and `@neondatabase/serverless@1.2.2` (MIT; [upstream project](https://github.com/neondatabase/serverless)). These are installed dependencies; their source was not copied into this repository.

## Known limits

- No hosted app URL is available: the Cloudflare Free plan and isolated D1 are unverified, and the Vercel/Neon adapter remains source-only pending separately reviewed resource setup.
- The Vercel/Neon adapter is source-only on `feat/vercel-neon-sample-hosting`; no project, database, deployment, or live model call has been made. Its model route is trial-only and limited to the built-in synthetic sample.
- The demo uses local Ollama and local SQLite. Production Workers AI and remote D1 have not been exercised against Cloudflare.
- Reminders are claimed while Buddy is open; there is no background push service. Browser notifications require the user's browser permission.
- Public search is Wikipedia only. Weather forecasts depend on Open-Meteo coverage and forecast horizon.
- Tool execution is deliberately limited to read-only lookups and local text/math helpers. Buddy does not email, book, purchase, access files, or change calendars.
- The user-provided hackathon brief is treated as the working event brief; organizer authorship and policies beyond the user's confirmation were not independently verified.
