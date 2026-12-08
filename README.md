# Buddy AI — Voice-to-Website Task Agent

Buddy turns a typed goal or browser speech transcript into an editable plan that waits for a person’s approval. For a website goal, it drafts copy, passes it through a typed dependency, and renders a sandboxed preview with downloadable HTML.

**Judge video (4:28, silent H.264):** [Watch/download the real local demo](outputs/buddy-ai-judge-demo.mp4) · [Spoken narration script](DEMO_SCRIPT.md).

**Hackathon track:** Team 1 · Theme 1 — Autonomous Task Agents

**Verified implementation commit:** `6e9bac50911d3604c302cd474580e171878c14ed` (dependency graph, typed contracts, revision-scoped execution, local website preview, press-to-dictate goal input, and request-scoped Vercel OIDC).

**Release state:** The local demo is ready, and the synthetic-only hosted sample is live at [buddy-ai-niat.vercel.app](https://buddy-ai-niat.vercel.app). The first live deployment check reported READY for source commit `fa4b89bc8ae970c0dc923a209467521d83bfad06`; production follows this feature branch through Git integration. Anonymous GETs returned 200 for `/` and `/api/health`; the health response reports AI/database configuration flags only. A user-reported hosted planning attempt returned the generic invalid-plan error; no successful hosted plan or task-history operation has been verified. The separate deployment-specific URL redirects under Standard Protection; use the public production alias above.

**Current judge path:** [Download/watch the 4:28 video](outputs/buddy-ai-judge-demo.mp4) and follow [`DEMO_SCRIPT.md`](DEMO_SCRIPT.md). It combines a successful local Ollama bakery website run with a clearly labeled earlier local failure/replan recording. Both use typed synthetic goals. Microphone capture is unverified. The user-reported hosted planning error has not been independently reproduced, and successful hosted inference remains unverified.

**Previous video:** [`outputs/buddy-ai-demo.mp4`](outputs/buddy-ai-demo.mp4) is a verified 3:25 silent browser-page capture (205.07 seconds, H.264, 1440×800 at 15 fps). It shows real local Ollama planning, a typed checklist-to-draft binding, successful local tools, a deliberate calculator failure, the revision-2 fresh-approval gate, and SQLite history after reload. It predates browser voice input and website creation; it is evidence for the earlier task-agent flow only. It uses fictional data and loopback services; no public tool or hosted AI call completed. FFmpeg decoded the complete MP4 and start, middle, and end frames were inspected.

**Earlier video:** [Watch the narrated 3:42 local walkthrough](https://github.com/deepak-c04/buddy-ai-autonomous-task-agents/releases/latest/download/buddy-ai-demo.mp4). It shows a real Ollama plan and four actual tool traces from the earlier sequential MVP. It predates the dependency-graph upgrade, so use the current judge path above to demonstrate typed dependencies.

## Problem

Students and individuals often know the outcome they want but still need to break it into steps, gather reliable information, and track what happened. Fully autonomous agents can also act before a person has reviewed what they intend to do.

## Solution

Buddy combines AI planning with a small allowlist of tools and an explicit approval gate. People can edit dependencies and typed references, reorder ready steps, add information to replan, and inspect each tool's input, status, retry count, and saved observation. The MVP demonstrates end-to-end planning for student events and everyday tasks.

## What works

- **Real AI plans.** The local demo uses the installed `qwen3.5:9b` model through a loopback-only Ollama endpoint. If its response fails plan validation, Buddy makes one bounded correction request to the same local model and then fails closed; it never switches to Workers AI. The Worker source calls its server-side Cloudflare Workers AI binding; remote inference has not been exercised. No model key or credential is sent to the browser.
- **Voice goal entry.** Press **Speak your goal** to dictate into the goal field. A recognized request to create/build/make/design a website is sent to the planner automatically; the editable plan still requires your approval before any tool runs. Other dictated goals remain in the field for you to review and submit. Browser support varies, and the browser may send audio to its speech service. The hosted synthetic-only preview disables voice.
- **Voice-to-website creation.** Say something like “Create a one-page website for my bakery with a menu, opening hours, and contact details.” When the browser returns a transcript, Buddy starts planning without requiring a separate submit tap. The AI creates a page-copy draft and a dependent website step. After you review and approve, Buddy renders a responsive, single-page HTML preview and offers a download. Website copy is escaped into a fixed template; the output contains no scripts, forms, remote assets, or network calls. Buddy does not publish the page.
- **Dependency-aware plan graph.** Each step declares `dependsOn`, an input contract, and an output contract. A typed `$ref` can copy a validated output field from a direct prerequisite into the next tool input. Cycles, unknown dependencies, undeclared references, mismatched types, malformed inputs, and invalid tool outputs are rejected.
- **Deterministic ready-step scheduler.** The server selects the first pending step whose prerequisites are done; the UI displays IDs, dependencies, tool contracts, and actual input bindings. Replanning scopes traces to the new revision so repeated step IDs cannot reuse stale results.
- **Approval before execution.** No tool runs until the person explicitly approves the current plan revision. An approved plan cannot be edited in place; a replacement plan loses the old approval.
- **Bounded tools.** Public Wikipedia search and Open-Meteo weather lookup provide live external data when chosen. Checklist, draft, website rendering, and safe arithmetic run without network access. Website HTML is capped at 30 KB, shown in a sandboxed frame, and can be downloaded after execution. Each tool has input/output limits; public network calls have timeouts and one retry.
- **Trace and recovery.** Actual bounded inputs and observations are saved with pending/running/done/failed status. A tool failure triggers at most one automatic AI replan; the replacement waits for approval. People can also add information and request a manual replan.
- **Persistent history and reminders.** Local demos use a SQLite file. The optional Cloudflare path uses D1; the hosted synthetic Vercel adapter uses Neon Postgres. Local persistence and reminders are tested; hosted task history has not been exercised. An in-app reminder appears while Buddy is open, with optional browser notifications.
- **Session separation.** Tasks are scoped to a secure, HttpOnly, SameSite browser session cookie. The API checks same-origin writes.

## Judge pack

**30-second pitch:** “Buddy turns a voice or text goal into a plan you can inspect and change. Ask for a website and it drafts the page copy, binds that copy into a website step, then shows a safe preview and downloadable HTML after you approve. Every step has typed inputs and visible traces; if a tool fails, Buddy proposes one replacement plan that needs fresh approval.”

**Three-minute path:** Start the local app and Ollama before judging. For a website, press **Speak your goal** and say: “Create a one-page website for a fictional bakery called Sample Crumb. Include a welcome, menu highlights, opening hours, and contact details.” In a supported browser the recognized website command starts planning automatically. Review the two-step draft-to-website dependency, approve, show the sandboxed preview and download button, and expand the trace. The equivalent local Ollama flow was rehearsed with synthetic text input; physical microphone use remains unverified. For the dependency-graph and failure-recovery path, follow the study-group walkthrough in [`DEMO_SCRIPT.md`](DEMO_SCRIPT.md).

**Three evidence-backed differentiators:**

1. Direct dependency and typed-output checks, deterministic ready-step selection, and output validation; covered by focused workflow tests.
2. Revision-bound approvals and trace references: edits after approval are rejected, replacement plans require fresh approval, and repeated step IDs cannot bind to an older revision's observation.
3. A fixed offline adversarial evaluation: 5/5 valid plan fixtures accepted, 9/9 malformed/adversarial fixtures rejected, 3/3 local workflow steps completed, 1/1 synthetic website fixture generated, and 7/7 unsafe-action attempts rejected. These are counts over the listed synthetic fixtures, not general accuracy or an LLM benchmark.

**Likely judge questions:**

- *Is this deployed, and is hosted AI verified?* The synthetic-only sample is public at [buddy-ai-niat.vercel.app](https://buddy-ai-niat.vercel.app); anonymous GET checks passed for the page and configuration health route. A user-reported hosted plan attempt returned the generic invalid-plan error. No successful hosted plan or database task operation has been verified. Local Ollama + SQLite was exercised.
- *Can Buddy send the invite or do something risky?* No. `draft` only creates text; the allowlist contains no email, calendar, purchase, file, or irreversible-write tool. Execution is approval-gated and the server rejects non-ready steps.

**Limits:** The offline metrics cover fixed fixtures only. Public research depends on Wikipedia/Open-Meteo when those tools are selected. Hosted inference is synthetic-sample-only because its selected free-trial provider logs prompts and outputs. Reminders have no background push service. See [deployment status](#cloudflare-deployment-gate) and [known limits](#known-limits).

### Supported tools

| Tool | What it does | Network access |
| --- | --- | --- |
| `public_search` | Searches the public Wikipedia API and returns bounded results with source links | Wikipedia API |
| `weather` | Geocodes a place and reads a short forecast | Open-Meteo geocoding and forecast APIs |
| `checklist` | Returns a compact preparation checklist | None |
| `draft` | Produces a short invitation or note from the approved inputs | None |
| `calculator` | Evaluates a bounded arithmetic expression without `eval` | None |
| `website` | Renders structured page copy as responsive, script-free HTML for an in-app preview and download | None |

## Architecture

```mermaid
flowchart LR
  U[Browser UI] -->|goal / edits / approval| W[Worker API]
  W -->|server-side plan request| AI[Workers AI]
  W -->|tasks, revisions, traces, reminders| D1[(Cloudflare D1)]
  W -->|approved dependency-ready step| G[Typed preconditions and deterministic scheduler]
  G --> T{Tool allowlist}
  T -->|public_search| Wiki[Wikipedia API]
  T -->|weather| Met[Open-Meteo APIs]
  T -->|checklist / draft / website / calculator| Local[Local bounded functions]
  T -->|observations + status| W
  W -->|saved state and trace| U
  L[Local demo server] -. same API handler .-> W
  L --> Ollama[Ollama on loopback]
  L --> SQLite[(Local SQLite file)]
```

`src/index.js` owns the HTTP API, plan lifecycle, approval gate, session checks, retry/replan limits, and persistence calls. `src/workflow.js` validates the DAG, tool contracts, typed references, and outputs; it also selects the next dependency-ready step and runs allowlisted tools. `src/website.js` turns bounded Markdown copy into escaped, standalone HTML with a restrictive CSP. `src/integrations.js` contains bounded Wikipedia and Open-Meteo adapters. `src/store.js` persists task state, plan revisions, traces, and reminder claims. `public/` is the responsive browser UI, including the press-to-talk control and sandboxed website preview. `src/local-server.js` and `src/local-d1.js` reuse the same API handler with loopback Ollama and Node's SQLite for local demos.

The separate `feat/vercel-neon-sample-hosting` branch adds an optional Vercel Function adapter in `api/[...path].js`. It reuses the same API handler with a Neon Postgres D1-compatible adapter and a server-side Vercel AI Gateway client. That hosted path is locked to one synthetic demo goal; local Ollama remains the free-form demo path.

## Local setup

Requirements: Node.js 22 or newer, npm, and Ollama with the `qwen3.5:9b` model installed. Local setup does not need Cloudflare credentials or a paid AI API.

```sh
npm ci
ollama pull qwen3.5:9b
npm run dev:ollama
```

Open <http://127.0.0.1:8789>. The local server binds to loopback and stores history at `.local/buddy-local.sqlite` (ignored by Git). The Ollama adapter only accepts `http://127.0.0.1:11434/api/chat` or `localhost` on port 11434. The browser calls the local Buddy server; Ollama remains on the same machine.

For an isolated local history file, set `BUDDY_LOCAL_DB_PATH` to a project-relative or absolute SQLite path before starting the server. For example, `BUDDY_LOCAL_DB_PATH=work/demo.sqlite PORT=8797 npm run dev:ollama` keeps demo tasks out of the default history file.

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

### Vercel + Neon hosted sample adapter (deployed, hosted workflow unverified)

The `feat/vercel-neon-sample-hosting` branch adds a second Node runtime for the same API. It does not replace the Cloudflare files or local Ollama/SQLite path. The public production alias is [https://buddy-ai-niat.vercel.app](https://buddy-ai-niat.vercel.app). The initial Git deployment metadata reported `READY` for `deepak-c04/buddy-ai-autonomous-task-agents`, branch `feat/vercel-neon-sample-hosting`, source commit `fa4b89bc8ae970c0dc923a209467521d83bfad06`; Git integration publishes later commits from the same branch. Anonymous GET `/` and `/api/health` returned HTTP 200. The health response reports configuration flags (`aiReady`, `databaseReady`, `hostedDemoOnly`); it does not call the model or verify a database task read/write. The user reported a hosted plan attempt returned the generic invalid-plan error; no successful hosted inference has been verified. The per-deployment URL returned HTTP 302 under Standard Protection, so use the public production alias.

The app accepts only this built-in fictional task in hosted mode: “Plan a student meetup outdoors in Hyderabad, India this Saturday, 2026-12-12. Check the weather, make a prep checklist, and draft a short invite.” The API rejects any other goal, added context, reminder, plan edit, or manual replan. The UI displays the data notice before input and locks the sample goal. This restriction is required because the selected NVIDIA free trial route logs prompts and outputs for product improvement and is labeled trial-only, not for production or business-critical use. Do not send personal, confidential, or sensitive information. Use the local Ollama route for free-form tasks. See NVIDIA's [model terms and data handling](https://vercel.com/ai-gateway/models/nvidia/nemotron-3.5-lightning-free).

The model ID is fixed to `nvidia/nemotron-3.5-lightning-free`; `providerOptions.gateway.only` allows only NVIDIA, retries are disabled, and there is no alternate model/provider fallback. The planner output is capped at 1,100 tokens and 20 KB; prompts are capped at 8,000 characters. A Neon-backed atomic counter allows at most 20 plan generations per UTC hour across that database. If the route, OIDC token, or database is unavailable, hosted planning fails closed. This cap protects planner calls; it does not establish provider availability, free account status, or a live quota guarantee.

#### Current Vercel project settings

| Setting | Value |
| --- | --- |
| Git branch | `feat/vercel-neon-sample-hosting` |
| Root Directory | `.` (repository root) |
| Framework Preset | Other (`framework: null` in `vercel.json`) |
| Build Command | None; the app has no build step |
| Output Directory | `public` |
| Install | Vercel's npm install using `package-lock.json` |
| Node.js | Vercel project `26.x`; package supports `>=22` |
| Function | `api/[...path].js`, Node Web Handler, maximum duration 60 seconds |
| Runtime config | `vercel.json` includes `migrations/neon/0001_tasks.sql` with the API function |
| Required environment | Production `DATABASE_URL` is configured as a sensitive Vercel Secret |
| AI authentication | `@vercel/oidc` reads the request-scoped Vercel OIDC token inside each function call; no `AI_GATEWAY_API_KEY` is configured or committed |
| AI route | `nvidia/nemotron-3.5-lightning-free`, NVIDIA provider only; failure does not fall back |

The Neon adapter applies idempotent `CREATE TABLE/INDEX IF NOT EXISTS` statements on first database use and caches initialization per warm function instance. It maps Buddy's existing parameterized D1-style queries to Neon HTTP queries, so tasks, plan history, traces, and reminder claims use Postgres. The isolated Claimable Neon project `buddy-ai-niat-neon` is in `aws-ap-southeast-1` and remains unclaimed. Its expiry is `2026-12-11T14:40:47.601Z`; Claimable Neon documents 100 MB storage and 1 GB transfer caps. The schema migration was applied twice from fresh adapter instances and the `tasks` table was confirmed. App tests still use fake Neon responses; hosted task-history reads/writes have not been verified. The user-reported plan attempt returned an error; no successful hosted inference is verified. The connection string is only in ignored `.env.neon.local` and Vercel's production Secret.

Vercel's [Hobby plan](https://vercel.com/docs/plans/hobby) is free and pauses most features when included limits are exceeded. Neon Claimable's [official docs](https://neon.com/docs/reference/claimable-neon) describe an unclaimed project that expires after 72 hours with 100 MB storage and 1 GB transfer; this project's reported expiry is `2026-12-11T14:40:47.601Z`. The read-only AI Gateway dashboard check showed no team spend budget, no usage, and no activated free credit. The selected model catalog page labels the route Free, but successful hosted inference has not been verified; the user reported the generic planner error.

The initial Vercel CLI source upload failed with `missing_archive` after the free API reported more than 5,000 uploads in 24 hours (`api-upload-free`); a prebuilt attempt also failed. Those attempts created no deployment. Git integration then deployed the selected feature branch successfully. No direct or prebuilt uploads were used for the successful deployment.

## Checks and evidence

Run the current source checks:

```sh
npm run check
npm run test
npm run eval:offline
npm run deploy:dry
npx --yes vercel@latest build --yes --environment preview
npx --yes vercel@latest build --prod --project buddy-ai-niat --yes
```

Verified on 2026-12-08:

- `npm run check` passed all JavaScript syntax checks and **33 tests, 0 failures**; `npm run test` independently passed **33/33**. Coverage includes malformed website plans and HTML, approval gating, typed draft-to-website binding, HTML escaping/CSP/size limits, hosted website blocking, no-network rendering, malformed dependency graphs, stale references, retry/idempotency, bounded schema correction, persistence, reminders, per-request Vercel OIDC retrieval, and hosted adapter error/quota behavior. Hosted adapter tests use fakes. Separately, a live Neon schema migration was applied and checked; the automated tests made no live Vercel AI request.
- `npm run eval:offline` passed its fixed synthetic fixtures: 5/5 valid plans accepted, 9/9 adversarial plans rejected, 3/3 workflow steps completed, 1/1 website rendered, 7/7 unsafe actions rejected, and 0 network calls. These counts describe only the listed cases, not general accuracy or an LLM benchmark.
- `npm run deploy:dry` passed. Wrangler 4.171.1 bundled 3 public assets and showed the D1, AI, and assets bindings. This local dry run did not create or deploy cloud resources and does not test the separate Vercel function.
- `npx --yes vercel@latest build --yes --environment preview` passed for the linked project and wrote `.vercel/output`; this is a local build only and does not deploy or test live services.
- `npx --yes vercel@latest build --prod --project buddy-ai-niat --yes` passed and produced 343 prebuilt files (4.7 MB); this local build did not deploy.
- The initial Vercel Git deployment was READY for source commit `fa4b89bc8ae970c0dc923a209467521d83bfad06` on `feat/vercel-neon-sample-hosting`. Anonymous GET `/` and `/api/health` on `https://buddy-ai-niat.vercel.app` returned HTTP 200. Health reports configuration flags only. A user-reported hosted planning attempt returned the generic invalid-plan error; successful hosted AI and task-history operations remain unverified. The per-deployment URL returned HTTP 302 under Standard Protection.
- Live local recovery check: `/api/health` returned `ok: true` with Ollama and SQLite ready. A synthetic `/api/plan` request returned HTTP 201 with a pending two-step plan after one local schema correction; the temporary smoke-test task was deleted. The refreshed browser page showed Local SQLite and Ollama (local), with no `Failed to fetch` notice. No hosted model or public tool was called.
- Live local website path: `qwen3.5:9b` produced a two-step draft-to-website plan. After plan approval, both steps completed in order; the HTML trace persisted across a fresh task read. Website rendering made zero outbound requests. In the isolated browser tab the preview rendered in a sandboxed iframe, and the download event produced `morning-crumb.html`. This was a synthetic text-input rehearsal; browser microphone capture was not used.
- The separate current-branch UI showed the bakery website quick prompt and completed in-app preview. The user's pre-existing `127.0.0.1:8788` browser tab and its saved study task were left unchanged.
- The new judge video combines a real local Ollama bakery website run with the earlier verified local failure/replan/history capture. The bakery run uses typed synthetic input and shows draft-to-website typed binding, approval, tool trace, sandbox preview, and HTML download. The separate recovery clip shows a deliberate calculator failure, a replacement plan, fresh approval, and saved history after reload. No hosted model call was made for the video.
- `outputs/buddy-ai-judge-demo.mp4` is 268 seconds (4:28), H.264 at 1440×900 and 15 fps, silent, 2.39 MB. Full FFmpeg decode returned exit code 0. Frames at the opening, typed plan, website preview/trace, prior recovery states, and ending cards were inspected.
- The local browser UI shows the voice control and its audio disclosure. A recognized website command auto-starts planning in the local app; the tested path used typed synthetic text, not live microphone capture. Microphone permission and browser speech recognition service behavior were not exercised.
- A separate earlier local smoke run called Wikipedia and Open-Meteo after approval and completed a four-step event plan. That run is not Cloudflare Workers AI or hosted deployment evidence. The earlier public video shows that sequential MVP and is labeled historical above.

See [`SUBMISSION.md`](SUBMISSION.md) for exact submission metadata and [`DEMO_SCRIPT.md`](DEMO_SCRIPT.md) for the timed walkthrough.

## Attribution and reuse

The application code in this repository is original work for this project. No third-party implementation source was copied. The existing user-owned Buddy AI project was inspected read-only; its working tree had unrelated uncommitted edits and remained untouched. Its Task Planner in `main.py` (`TaskPlannerItem` and `parse_task_planner_model_content`) rejects extra fields before showing a draft, and its local voice flow already routes website commands to its website builder. This MVP independently implements the browser experience: a recognized website command becomes an editable plan, with a bounded static renderer behind the approval gate. No Buddy implementation code, local data, or secrets were copied or reused.

| Repository reviewed for project foundations | License evidence | Code reused |
| --- | --- | --- |
| [langchain-ai/langgraphjs](https://github.com/langchain-ai/langgraphjs/blob/main/LICENSE) | MIT | No |
| [assistant-ui/assistant-ui](https://github.com/assistant-ui/assistant-ui/blob/main/LICENSE) | MIT | No |
| [mastra-ai/mastra](https://github.com/mastra-ai/mastra) | GitHub reported `NOASSERTION`; no reuse | No |

The project has no `LICENSE` file and no project reuse license is granted here. Wikipedia search results link to their source pages; Wikipedia content is under its [CC BY-SA license](https://www.wikipedia.org/). Open-Meteo attribution is shown in the UI; its data use is documented under [CC BY 4.0](https://open-meteo.com/en/licence). The Ollama runtime and `qwen3.5:9b` are used as installed local dependencies; consult the relevant upstream terms before redistributing model weights.

The optional Vercel adapter declares `ai@7.1.1` (Apache-2.0; [upstream license](https://github.com/vercel/ai/blob/main/LICENSE)), `@neondatabase/serverless@1.2.2` (MIT; [upstream project](https://github.com/neondatabase/serverless)), and `@vercel/oidc@5.0.2` (Apache-2.0). These are installed dependencies; their source was not copied into this repository.

## Known limits

- The public synthetic-only app is available at [buddy-ai-niat.vercel.app](https://buddy-ai-niat.vercel.app). Anonymous GET `/` and `/api/health` were checked. The user reported a hosted planning attempt returned the generic invalid-plan error; successful hosted inference and task-history operations remain unverified. Neon remains an unclaimed temporary project and expires at the timestamp above. The Cloudflare Free plan and isolated D1 are unverified and untouched.
- The Vercel/Neon adapter reads Vercel's OIDC token per request through `@vercel/oidc`, pins the trial-only model to NVIDIA with no fallback, and accepts only the built-in synthetic sample. Its public UI and API are deployed, but hosted inference and end-to-end task persistence remain unverified. One later synthetic planning request returned HTTP 502; no usable hosted plan or task-history result was verified, and no retry or fallback was made.
- The demo uses local Ollama and local SQLite. Production Workers AI and remote D1 have not been exercised against Cloudflare.
- Browser voice dictation depends on the browser's limited-availability `SpeechRecognition` API. Default recognition may send audio to the browser's service; Buddy receives the transcript for planning. The physical microphone path was not exercised in this verification, and voice plus website generation are disabled in the hosted sample mode. See [MDN's SpeechRecognition documentation](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition).
- Website generation creates one static HTML page from bounded Markdown text. It does not generate JavaScript, connect to external services, write a file without the user's download click, or publish a site. Multiple pages and hosting require separate work.
- Reminders are claimed while Buddy is open; there is no background push service. Browser notifications require the user's browser permission.
- Public search is Wikipedia only. Weather forecasts depend on Open-Meteo coverage and forecast horizon.
- Tool execution is deliberately limited to read-only lookups and local text/math helpers. Buddy does not email, book, purchase, access files, or change calendars.
- The user-provided hackathon brief is treated as the working event brief; organizer authorship and policies beyond the user's confirmation were not independently verified.
