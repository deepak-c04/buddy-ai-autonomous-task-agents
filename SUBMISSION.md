# BUDDY AI — Submission

## Submission metadata

| Item | Details |
| --- | --- |
| Track | Team 1 · Theme 1 — Autonomous Task Agents |
| Problem | People know the outcome they want but need help planning, carrying out safe steps, and tracking what actually happened. |
| Solution | Buddy accepts typed or spoken goals, creates an editable dependency-aware plan, checks tool inputs and preconditions, waits for approval, executes bounded steps in order, and records traces. A spoken website request can start planning automatically; after approval Buddy renders a safe in-app preview and downloadable HTML. One tool failure can trigger one replacement plan, which requires fresh approval. |
| Public source repository | [github.com/deepak-c04/buddy-ai-autonomous-task-agents](https://github.com/deepak-c04/buddy-ai-autonomous-task-agents) |
| Implementation branch | [feat/vercel-neon-sample-hosting](https://github.com/deepak-c04/buddy-ai-autonomous-task-agents/tree/feat/vercel-neon-sample-hosting) |
| Tested implementation commit | `6e9bac50911d3604c302cd474580e171878c14ed` |
| Public deployed app | [https://buddy-ai-niat.vercel.app](https://buddy-ai-niat.vercel.app) — the first Git deployment was READY for source commit `fa4b89bc8ae970c0dc923a209467521d83bfad06` from `feat/vercel-neon-sample-hosting`; production follows that branch. Anonymous GET `/` and `/api/health` returned 200. Health confirms configuration flags only. A user-reported hosted planning attempt returned the generic invalid-plan error; successful hosted inference and task-history reads/writes are unverified. Standard Protection redirects the deployment-specific URL. |
| Current demo video | [outputs/buddy-ai-judge-demo.mp4](outputs/buddy-ai-judge-demo.mp4) — 268 seconds (4:28), H.264, 1440×900, 15 fps, silent, 2.39 MB. Full FFmpeg decode passed (exit 0); it combines a real local Ollama bakery website workflow and a clearly labeled prior local failure/replan/history capture. |
| Prior demo video | [outputs/buddy-ai-demo.mp4](outputs/buddy-ai-demo.mp4) — 205.07 seconds (3:25), H.264, 1440×800, 15 fps, silent, 1.22 MB. Full FFmpeg decode passed (exit 0); it covers typed binding, failure, approval gating, and history, but predates browser voice and website creation. |
| Demo guide | [`DEMO_SCRIPT.md`](DEMO_SCRIPT.md) — timed narration for the current 4:28 video and reproducible local setup. |
| Source license | None assigned; the repository has no `LICENSE` file. |

## 30-second pitch

Buddy turns a vague voice or typed goal into an editable plan you can inspect before anything runs. For a website command, it drafts page copy, binds that copy into a website step, and renders a sandboxed preview with downloadable HTML after approval. Other steps form a typed dependency graph with visible inputs and observations. If a step fails, Buddy asks AI for one replacement plan and requires fresh approval again.

## Problem and solution

### Voice goal input

In a supported browser, the **Speak your goal** button starts one press-to-talk speech-recognition session and inserts its transcript into the editable goal field. A recognized create/build/make/design website command auto-submits the transcript for planning; the user still reviews and approves the plan before website generation. Other dictated goals remain in the field for manual submission. This is not a background wake-word listener or direct tool execution. Browser speech recognition has limited support and may send audio to the browser's recognition service, so the interface discloses this before use. Hosted synthetic-only mode disables voice and website generation. Microphone capture was not exercised in this verification.

Students and individuals often need help turning a desired outcome into practical steps, but ordinary planners do not execute tools and fully autonomous agents can act on an unreviewed plan. Buddy combines server-side AI planning, deterministic checks, a human approval gate, bounded tools, visible execution traces, persistent task history, and one bounded recovery attempt. Website output is a single static page using escaped text and fixed CSS; it contains no JavaScript, forms, or remote resources and is never published by Buddy.

## Architecture

```mermaid
flowchart LR
  Browser[Responsive browser UI] --> API[Buddy HTTP API]
  API --> Planner[Server-side planner]
  Planner -->|Local demo| Ollama[Ollama loopback]
  Planner -. configured, not live-verified .-> WorkersAI[Cloudflare Workers AI]
  API --> Validator[Plan schema, DAG, typed inputs, preconditions]
  Validator --> Approval[Current-revision approval gate]
  Approval --> Scheduler[Deterministic ready-step scheduler]
  Scheduler --> Tools[Bounded tool allowlist]
  Tools --> Public[Wikipedia / Open-Meteo]
  Tools --> Local[Checklist / draft / website / calculator]
  API -->|local demo| SQLite[(Local SQLite)]
  API -. configured .-> D1[(Cloudflare D1)]
  API --> Trace[Statuses, inputs, outputs, observations]
  Trace --> Browser
  Vercel[Public Vercel sample] -. synthetic goal only .-> API
  Vercel --> Neon[(Neon adapter)]
```

`src/index.js` manages the API, session checks, approval lifecycle, persistence, retry limits, and replan flow. `src/workflow.js` validates the dependency graph and tool contracts, resolves revision-scoped typed references, selects the next ready step, and runs the allowlisted tool. `src/website.js` safely renders bounded Markdown into standalone HTML with a restrictive CSP. `src/integrations.js` contains bounded Wikipedia and Open-Meteo adapters. `src/store.js` persists tasks, revisions, traces, and reminder claims. `public/` is the responsive UI, including browser speech recognition and a sandboxed website preview. `src/local-server.js` and `src/local-d1.js` run the same handler with loopback Ollama and Node SQLite.

## Agents, tools, and AI behavior

The planner receives the goal and optional context on the server and returns a bounded, schema-validated plan. The person can edit steps, dependencies, tool inputs, and order before approving that exact revision. A deterministic scheduler runs only a pending step whose dependencies are done. `$ref` inputs name a direct dependency, output path, and type; the server checks types and output schemas before binding. References are scoped to the current revision, so a replan cannot reuse old results even when step IDs repeat.

The current video combines two genuine local captures. The bakery segment shows real local `qwen3.5:9b` planning through loopback Ollama, approval, a typed draft-to-website plan, the sandboxed preview, visible trace, and HTML download. A clearly labeled earlier capture shows a calculator failure, a model-created replacement plan, the fresh-approval gate, and saved task history. The local route requires no API key and is not sent to the browser. Cloudflare Workers AI is configured in source but has not been live-tested. The Vercel/Neon app is deployed; a user-reported hosted planning attempt returned the generic invalid-plan error, and successful hosted inference or end-to-end database task operations remain unverified.

| Tool | Behavior | Network |
| --- | --- | --- |
| `public_search` | Bounded Wikipedia search with source links | Wikipedia API |
| `weather` | Geocodes a place and reads a short forecast | Open-Meteo APIs |
| `checklist` | Returns a preparation checklist | None |
| `draft` | Creates a short text draft from approved inputs | None |
| `calculator` | Performs bounded arithmetic without `eval` | None |
| `website` | Converts bounded Markdown copy into a responsive static page, sandbox preview, and downloadable HTML | None |

Public API calls have timeouts, bounded response sizes, and a single retry. The video deliberately uses local-only tools and blocks outbound browser requests. After the deliberate division-by-zero failure, the local model proposes a replacement; revision 2 remains pending, its approval checkbox is empty, and Run is disabled until approval.

## Safety, privacy, and limitations

- All model calls are server-side. Local Ollama accepts only the loopback endpoint on port 11434.
- The current recording uses synthetic goal content, a separate SQLite file, and no real personal data. It made zero completed external browser requests.
- Plan inputs, outputs, model responses, and API bodies have size limits. Unknown tools, invalid dependencies, wrong reference types, malformed outputs, and non-ready steps are rejected.
- Each task uses a secure, HttpOnly, SameSite session cookie. Writes require same-origin requests.
- Edits invalidate prior approval. A replan requires approval of its new revision. Automatic recovery is limited to one attempt per task.
- The tool list has no email, calendar, file, purchase, booking, or other irreversible-write action.
- For a website goal, validation requires exactly one `website` step bound to the `body` output of a directly dependent `draft`. The renderer escapes text, uses fixed responsive CSS, caps the HTML at 30 KB, applies a restrictive CSP, and the UI uses an iframe sandbox with scripts disabled. Website generation makes no outbound requests; publication and hosting are not part of the feature.
- The Vercel sample adapter accepts only one built-in fictional goal because the selected NVIDIA free-trial route logs prompts and outputs, and is labeled trial-only. Never send real, private, confidential, or sensitive data to that route. The user reported a hosted planning attempt returned a generic error; no successful hosted inference is verified. No hosted model call was made for the current video.
- Voice dictation is press-to-talk through browser `SpeechRecognition`; browsers control whether recognition runs on-device or sends audio to their service. Recognized website requests auto-start plan generation; execution still requires plan approval. The browser UI and disclosure were checked, but microphone capture and live transcription were not exercised. Hosted sample mode disables voice and website generation. This is not a background wake-word listener. The original Buddy project was inspected read-only; its existing voice website-builder behavior informed the requested flow, but no implementation code was copied.
- Reminders persist with tasks and can appear while Buddy is open; there is no background push service.
- The Vercel synthetic-only sample is deployed; hosted inference and task persistence remain unverified. One later synthetic planning request returned HTTP 502, with no usable plan; no retry or fallback was made. The Cloudflare deployment path is also unverified; see [deployment status](#deployment-status).

## Local setup and judge path

Requirements: Node.js 22 or newer, npm, Ollama, and the `qwen3.5:9b` model. No paid API or cloud credentials are required for the local demo.

```sh
npm ci
ollama pull qwen3.5:9b
BUDDY_LOCAL_DB_PATH=/tmp/buddy-judge-demo.sqlite PORT=8789 npm run dev:ollama
```

Open <http://127.0.0.1:8789> and verify `/api/health` reports `Ollama (local)` and `Local SQLite`. [`DEMO_SCRIPT.md`](DEMO_SCRIPT.md) includes the 4:28 narration and a local judge path using the fictional bakery prompt. The current video shows website planning and rendering alongside a clearly labeled prior recovery capture. It uses typed input; microphone capture remains unverified.

## Verification evidence

Run:

```sh
npm run check
npm run test
npm run eval:offline
npm run deploy:dry
npx --yes vercel@latest build --yes --environment preview
```

Verified locally on 2026-12-08:

- `npm run check`: **33 tests passed, 0 failed**; syntax checks passed. `npm run test` independently passed **33/33**. Coverage includes malformed website plans and HTML, the hosted website guard, approval bypass/invalidation, typed website bindings, HTML sanitization and size limits, ordered tools, retry/idempotency, bounded local Ollama schema correction, failure recovery, persistence, reminders, request-scoped OIDC retrieval, and hosted adapter quota/error paths. Hosted adapter tests use fakes; a separate live Neon schema migration was applied and checked. The automated tests made no live Vercel AI request.
- `npm run eval:offline`: **5/5** valid-plan fixtures accepted, **9/9** adversarial fixtures rejected, **3/3** workflow steps completed, **1/1** synthetic website generated, **7/7** unsafe-action attempts rejected, and **0** network calls. These counts apply only to the fixed synthetic fixtures; they are not general accuracy or an LLM benchmark.
- `npm run deploy:dry`: passed with Wrangler 4.171.1; it bundled three public assets and displayed the D1, AI, and asset bindings. It creates no cloud resources and is not deployment evidence.
- `npx --yes vercel@latest build --yes --environment preview`: passed for the linked `buddy-ai-niat` project. This created a local `.vercel/output` build only; it did not deploy or exercise hosted inference or persistence.
- `npx --yes vercel@latest build --prod --project buddy-ai-niat --yes`: passed and produced 343 prebuilt files (4.7 MB) under `.vercel/output`.
- Neon Claimable migration: the idempotent schema was applied twice from fresh adapter instances; a real `information_schema` query confirmed the `tasks` table exists. No user/task records or model prompts were sent.
- Vercel deployment: the initial Git integration deployment was `READY` from `fa4b89bc8ae970c0dc923a209467521d83bfad06` on `feat/vercel-neon-sample-hosting`. Anonymous GET `https://buddy-ai-niat.vercel.app/` and `/api/health` both returned HTTP 200. Health confirms configuration flags only. A user-reported hosted plan attempt returned the generic invalid-plan error; successful hosted inference and task-history operations remain unverified. The per-deployment URL returned HTTP 302 under Standard Protection. Earlier direct source and prebuilt uploads failed at Vercel's free upload quota; Git integration succeeded without further direct uploads.
- Current Vercel settings: existing Hobby project `buddy-ai-niat`; Git repository `deepak-c04/buddy-ai-autonomous-task-agents`; production branch `feat/vercel-neon-sample-hosting`; root `.`; framework `Other`; output `public`; Node.js `26.x`; Standard Protection enabled. Production `DATABASE_URL` is stored as a sensitive Secret.
- Neon Claimable project `buddy-ai-niat-neon`, region `aws-ap-southeast-1`, remains unclaimed and expires at `2026-12-11T14:40:47.601Z` (Dec 11, 20:10:47 IST). Public documentation caps it at 100 MB storage and 1 GB transfer. The connection string remains in ignored `.env.neon.local` and Vercel's production Secret.
- Live local recovery check: `/api/health` returned ready for Ollama and Local SQLite. A synthetic `/api/plan` request returned HTTP 201 with a pending two-step plan after one local schema correction; its temporary task was deleted. Reloading the browser confirmed Local SQLite and Ollama (local) status with no `Failed to fetch` notice. No hosted inference or public tool call was made.
- Live website check: a fictional bakery goal produced a two-step plan from `qwen3.5:9b`; the page copy passed through the approved `draft` step into `website`, and the HTML trace persisted on a fresh API read. In the isolated browser, Buddy showed the actual preview inside a sandboxed frame and the download event produced `morning-crumb.html`. The website tool made zero network calls. Input was typed synthetic text; microphone capture was not used.
- Browser UI check confirmed the **Speak your goal** control and its disclosure render in the local app. Live microphone use was not part of this check; permission and browser support are required.
- Current video: `outputs/buddy-ai-judge-demo.mp4`, 268.000 seconds (4:28), H.264, 1440×900, 15 fps, silent, 2,394,351 bytes. Full decode command `/opt/homebrew/bin/ffmpeg -hide_banner -v error -i outputs/buddy-ai-judge-demo.mp4 -f null -` returned exit code 0. Sampled frames show the title, local AI plan and typed reference, website preview and trace, the prior failure/replan/fresh-approval states, and the ending status cards.
- The video combines actual local browser captures using loopback Ollama and an isolated SQLite file. It uses synthetic typed goals. The user-reported hosted error is noted in the hosted-status card; no hosted model call was made for the video. Microphone capture is not shown.

## Attribution and reuse

This application is original project code; no third-party implementation source was copied. The user-owned Buddy AI project at `/Users/laxmideepakc/Documents/ChatGPT/buddy ai` was inspected read-only. Its Task Planner rejects unexpected schema fields; this repository independently applies the same fail-closed principle in `src/workflow.js`. No source code, local data, or secrets were copied, and the original working tree was left untouched.

The requested foundation repositories were reviewed before implementation. `langchain-ai/langgraphjs` and `assistant-ui/assistant-ui` expose MIT licenses; GitHub reported `NOASSERTION` for `mastra-ai/mastra`. No code was reused from any of them. Wikipedia result links preserve attribution; Wikipedia content is CC BY-SA. Open-Meteo attribution and CC BY 4.0 appear in the app. The repository has no project license assigned. The local model weights are not included; `qwen3.5:9b` is accessed through the installed Ollama runtime.

The optional Vercel adapter uses `ai@7.1.1` (Apache-2.0), `@neondatabase/serverless@1.2.2` (MIT), and `@vercel/oidc@5.0.2` (Apache-2.0), installed through the lockfile. No dependency source was copied.

## Deployment status

**Public Vercel sample:** [https://buddy-ai-niat.vercel.app](https://buddy-ai-niat.vercel.app). The initial Git deployment was READY from source commit `fa4b89bc8ae970c0dc923a209467521d83bfad06` on `feat/vercel-neon-sample-hosting`; production follows that branch. Anonymous GET `/` and `/api/health` returned 200. Health reports configuration readiness only. The user reported a hosted planning attempt returned the generic invalid-plan error; successful hosted inference or task-history operations have not been verified. The deployment-specific URL redirects under Standard Protection. **Cloudflare is not deployed:** the connected API reported `default_usage_model: standard`, which did not establish Workers Free. A pre-existing D1 belongs to another project and remains untouched; Buddy's D1 ID is a placeholder. No Cloudflare database, migration, Worker, or inference was created/run.

The Vercel Hobby project `buddy-ai-niat` is connected to `deepak-c04/buddy-ai-autonomous-task-agents`; its production branch is `feat/vercel-neon-sample-hosting`, root directory `.`, framework `Other`, output `public`, and Node.js setting `26.x`. Standard Protection is enabled. Direct source upload hit Vercel's `api-upload-free` limit (>5,000 requests/24 hours), and one prebuilt attempt failed; Git integration then deployed the branch successfully. The separate Claimable Neon project `buddy-ai-niat-neon` is unclaimed in `aws-ap-southeast-1`, expires at `2026-12-11T14:40:47.601Z` (Dec 11, 20:10:47 IST), and is documented with 100 MB storage / 1 GB transfer caps. The schema was applied twice and the `tasks` table verified. Its connection string is stored only in ignored `.env.neon.local` and the Vercel production Secret named `DATABASE_URL`; no value is included here. The Vercel AI Gateway dashboard showed no activated free credit or spend budget. The NVIDIA model is listed as Free but is trial-only and logs prompts/outputs; the user reported the generic planner error and successful hosted inference remains unverified. The adapter pins that model to NVIDIA only, obtains a fresh request-scoped OIDC token inside each function invocation, accepts one built-in synthetic goal, disables fallback, and caps planning at 20 requests per UTC hour.

Current Vercel project settings:

| Setting | Prepared value |
| --- | --- |
| Project / Git / production branch / Root Directory | `buddy-ai-niat` / `deepak-c04/buddy-ai-autonomous-task-agents` / `feat/vercel-neon-sample-hosting` / `.` |
| Framework / Build / Output | Other / none / `public` |
| Runtime / Function | Node.js `26.x`; `api/[...path].js`; 60-second maximum |
| Database | Unclaimed Neon Claimable project `buddy-ai-niat-neon`, `aws-ap-southeast-1`; schema applied and verified; `DATABASE_URL` stored as a production Secret; expiry `2026-12-11T14:40:47.601Z` |
| AI route | Request-scoped Vercel OIDC via `@vercel/oidc`, `nvidia/nemotron-3.5-lightning-free`, NVIDIA provider only; no key, alternate provider, retry, or fallback. |
| Hosted input / quota | One built-in fictional sample goal only; 20 plan requests per UTC hour in the Neon database; public requests remain unverified. |

## Likely judge questions

**Does the demo use real AI?** Yes. The bakery and recovery footage show real local `qwen3.5:9b` inference through Ollama. The hosted route is separate: a user-reported attempt returned the generic invalid-plan error, so successful hosted planning is not verified.

**Can Buddy perform risky actions?** The current tool allowlist cannot send messages, book events, make purchases, or change files or calendars. It exposes read-only public lookup plus local checklist, draft, and calculator tools. Even a replacement plan remains blocked until a person approves that exact revision.

The user-provided “AI Agents Hackathon: Themes” document is treated as the working brief. The user confirmed no competition rules apply; organizer authorship and code-reuse/cross-team policy were not independently verified.
