# BUDDY AI — Submission

## Submission metadata

| Field | Value |
| --- | --- |
| Project | Buddy AI — Autonomous Task Agents |
| Track | Team 1 · Theme 1 — Autonomous Task Agents |
| Problem statement | Turning a plain-language personal or student-event goal into an actionable sequence requires planning, research, and follow-through. Agents must also show their work and wait for approval before taking action. |
| Solution | Buddy generates an editable ordered plan with real server-side AI, waits for explicit approval, executes bounded tools sequentially, records actual observations, and replans once after a failure or when the user provides new information. |
| Public source repository | https://github.com/deepak-c04/buddy-ai-autonomous-task-agents |
| Public deployed app | **Not deployed.** The connected Cloudflare account's `default_usage_model` is `standard`; available account evidence did not prove the account is Workers Free. No new isolated D1 was created, and the existing database belongs to a different project. The Vercel/Neon adapter is source-only on `feat/vercel-neon-sample-hosting`; no Vercel project, Neon database, deployment, or hosted inference was created. See [deployment gate](#deployment-gate) and [Vercel adapter status](#vercel--neon-adapter-status). |
| Demo video | [Download the narrated 3:42 genuine local application walkthrough](https://github.com/deepak-c04/buddy-ai-autonomous-task-agents/releases/latest/download/buddy-ai-demo.mp4). It shows real Ollama inference, explicit approval, and successful Wikipedia/Open-Meteo tool traces. |
| Demo walkthrough | [`DEMO_SCRIPT.md`](DEMO_SCRIPT.md) |
| Source license | None assigned. The repository has no `LICENSE` file. |

## Problem and solution

People can state the outcome they want but still need to decide the next steps, research practical facts, and know what has actually been completed. Unreviewed automation can turn a planning mistake into an action. Buddy keeps a person in the loop: AI proposes an editable plan, the person approves a revision, and each allowed tool runs in order with visible status and a saved trace.

## Agents, tools, and AI behavior

The server-side planner turns a goal and optional context into a schema-validated plan. The plan can use only `public_search`, `weather`, `checklist`, `draft`, or `calculator`. The server validates tool inputs before execution. The UI records pending, running, done, and failed states, plus bounded tool inputs, outputs, observations, provider, and retry counts.

Wikipedia search and Open-Meteo geocoding/forecast are real external tools. Checklist, draft, and arithmetic helpers are local tools. Public requests are bounded and timed, with one retry. A failed approved step is saved; AI is asked for one replacement plan. The replacement is pending and cannot run without fresh approval. A person can also add information and request a manual replan.

The Cloudflare Worker path is designed to call Cloudflare Workers AI via its server-side binding. The local demonstration uses Ollama (`qwen3.5:9b`) through a loopback-only adapter and local SQLite. The video identifies this provider clearly. An additional Vercel adapter is prepared on `feat/vercel-neon-sample-hosting`: it pins the hosted model to NVIDIA's free-trial model and restricts inference to one built-in fictional sample. No AI key or OIDC token is present in the browser or repository.

## Architecture

```mermaid
flowchart LR
  Browser[Responsive UI] -->|goal, edits, approval| API[Worker API]
  API -->|structured plan request| WorkersAI[Cloudflare Workers AI]
  API --> D1[(Cloudflare D1 task history)]
  API --> Gate{Explicit approval}
  Gate -->|approved step in order| Tools{Allowlisted tools}
  Tools --> Wikipedia[Wikipedia API]
  Tools --> OpenMeteo[Open-Meteo API]
  Tools --> LocalTools[Checklist / draft / calculator]
  Tools -->|trace and observation| API
  API --> Browser
  LocalDemo[Local demo server] -. same request handler .-> API
  LocalDemo --> Ollama[Ollama loopback]
  LocalDemo --> SQLite[(Local SQLite)]
  Browser -->|fixed synthetic sample only| Vercel[Optional Vercel Function adapter]
  Vercel -->|same API and approval gate| API
  Vercel --> NeonAdapter[Neon D1-compatible adapter]
  NeonAdapter --> Neon[(Neon Postgres)]
  Vercel -->|OIDC, NVIDIA only| Gateway[Vercel AI Gateway]
  Gateway --> NVIDIA[Nemotron free trial route]
```

The Vercel path is prepared but not deployed or live-tested. It keeps planner calls server-side and uses Vercel OIDC. The hosted request is locked to the constant in `src/vercel-runtime.js`; custom goals, added context, reminders, plan edits, and manual replans are rejected in hosted mode.

## Safety, privacy, and bounded execution

- The model is called on the server. Production does not accept a browser-supplied model endpoint.
- Local Ollama is restricted to `localhost` / `127.0.0.1`, port `11434`, and `/api/chat`.
- Goal, context, model response, API payloads, and external response bodies have explicit size limits.
- Planner output is parsed and validated against known tools and per-tool input schemas.
- Same-origin writes and a secure, HttpOnly, SameSite session cookie scope browser history.
- Only approved steps execute. Each plan runs sequentially; each step must match the expected next index and revision.
- Public data requests have timeouts, bounded result counts, and a single retry. Automatic AI recovery is limited to one replan per task.
- No email, calendar, file, purchase, or irreversible write tool is exposed.
- Hosted Vercel mode shows a pre-input warning and accepts only the built-in fictional meetup goal. The selected NVIDIA model page says the provider logs prompts and outputs for improvement, is trial-only, and should not be used for production or business-critical systems. Never use it with personal, confidential, or sensitive input; use local Ollama for free-form tasks.

## Tests and actual test evidence

The current command is:

```text
npm run check
```

Result on 2026-12-08: exit code `0`; JavaScript syntax checks passed; Node test runner reported `tests 21`, `pass 21`, `fail 0`. This includes the original application tests plus 11 Vercel adapter tests covering idempotent Neon DDL and initialization retry, parameterized Postgres query conversion, missing database configuration, exact model and NVIDIA-only routing with OIDC, prompt/output bounds, a global atomic 20-per-hour plan cap, hosted synthetic-only input, provider 429 with no fallback, local SQLite with no secret/network dependency, and sanitized database/configuration errors. The adapter tests use controlled fake providers and an in-memory SQLite database; they do not make a live Neon, Vercel, or AI request.

Deployment bundle check:

```text
npm run deploy:dry
```

Result on 2026-12-08 after the Vercel adapter changes: exit code `0`; Wrangler `4.171.1` read three public assets and produced a 54.58 KiB Worker bundle (13.89 KiB gzip), with the existing D1, AI, and assets bindings. This confirms the Cloudflare bundle still parses; it is a local dry run only and does not build or verify the separate Vercel Function.

After adding strict planner-field validation, the installed Ollama model generated a four-step event plan through Buddy's local API. After approval, the app called Wikipedia and Open-Meteo and completed a local checklist and invitation draft; SQLite history retained the completed task and four traces. Wikipedia returned three results on one attempt; weather completed one forecast day after two attempts. A separate adapter run returned Wikipedia results and a Hyderabad weather forecast. These live local/public API calls do not verify a Cloudflare deployment or Cloudflare Workers AI inference.

The recorded walkthrough is 222.2 seconds (3:42) at 1600×900 with locally synthesized narration. The capture uses an isolated Playwright browser context and a fresh Buddy session. Start, middle, and end frames show the Buddy application; FFmpeg decoded the complete final MP4 successfully. The recording shows four actual traces: Wikipedia search succeeded on its first attempt, weather succeeded after one retry, and the local checklist and draft completed in order. It does not stage recovery or reminder behavior.

## Deployment gate

No public app URL is supplied because no deployment was made. The connected Cloudflare API returned `default_usage_model: standard`; Cloudflare's documentation describes the Standard usage model as Workers Paid. The account evidence available to this project did not establish the exact plan as Workers Free. A D1 database already existed for a different project and was left unchanged. Buddy's configured D1 ID remains an all-zero placeholder; no Buddy D1 was created, no remote migration was applied, and no Worker was deployed. This avoids using a potentially billable plan or another project's database.

Cloudflare's current plan terms are documented at [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/), [Workers AI pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/), and [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/). The account-specific free-plan requirement remains unverified.

## Vercel + Neon adapter status

This branch prepares a source-only hosted adapter; it makes no claim that the application is deployed or that hosted AI inference works in the connected account. The public Vercel catalog currently lists `nvidia/nemotron-3.5-lightning-free` as Free, but the NVIDIA route is explicitly trial-only and logs prompts and outputs. The read-only account check showed no AI Gateway team spend budget or usage, and free credit was not activated. We did not accept provider terms, activate credits, create an AI key, or send a request. The adapter disables retries and provider/model fallback and fails closed if the NVIDIA-only route is unavailable. Its only permitted hosted prompt is the built-in synthetic sample.

| Vercel setting | Prepared value |
| --- | --- |
| Git branch | `feat/vercel-neon-sample-hosting` |
| Root Directory | `.` |
| Framework Preset | Other (`framework: null`) |
| Build Command | None |
| Output Directory | `public` |
| Install Command | Vercel npm default using `package-lock.json` |
| Node runtime | `>=22` |
| API Function | `api/[...path].js`, Node.js Web Handler, 60-second configured maximum |
| Function files | `vercel.json` includes `migrations/neon/0001_tasks.sql` |
| Database environment | Set `DATABASE_URL` in Vercel settings to an isolated Neon Postgres connection string |
| AI auth | Vercel supplies `VERCEL_OIDC_TOKEN`; no API key is configured |
| Allowed model/provider | `nvidia/nemotron-3.5-lightning-free`, NVIDIA only |
| Planner budget | 20 requests per UTC hour, atomically enforced in that Neon database |

If resource setup is authorized later, create a new isolated Neon project, configure its pooled `DATABASE_URL` as a Vercel server-side environment secret, connect only this repository/branch with the root settings above, and deploy only after reviewing the current account and provider conditions. No resource-creation step was taken for this branch. Neon currently lists the Free plan at $0 with no card required, 100 CU-hours, 1 GB storage, and 5 GB egress per project; compute is suspended until the next billing period if CU-hour or egress limits are reached ([Neon pricing](https://neon.com/pricing)). Vercel Hobby is free and pauses most features when included limits are exceeded ([Vercel Hobby plan](https://vercel.com/docs/plans/hobby)). Public pricing pages do not establish a particular account's plan, usage, AI Gateway route availability, or future quota status.

## Repository, license, and reuse evidence

Public repository: https://github.com/deepak-c04/buddy-ai-autonomous-task-agents

No third-party code was copied into this project. The canonical user-owned Buddy AI project was reviewed read-only; its working tree had unrelated uncommitted edits and was left untouched. Its Task Planner in `main.py` (`TaskPlannerItem` and `parse_task_planner_model_content`) uses strict extra-field validation, with regression coverage in `tests/test_task_planner_capabilities.py`. This MVP independently adapts that behavior in `src/workflow.js` by rejecting unexpected keys on the plan, step, tool input, and checklist item before saving or execution; a valid step `id` is optional because the editor sends normalized plans back to the server. No Buddy source code, local data, or secrets were copied or reused. Three named foundation repositories were reviewed before implementation:

| Repository | License evidence | Reused source |
| --- | --- | --- |
| [langchain-ai/langgraphjs](https://github.com/langchain-ai/langgraphjs/blob/main/LICENSE) | MIT | None |
| [assistant-ui/assistant-ui](https://github.com/assistant-ui/assistant-ui/blob/main/LICENSE) | MIT | None |
| [mastra-ai/mastra](https://github.com/mastra-ai/mastra) | GitHub reported `NOASSERTION`; no source taken | None |

The project is published without an assigned reuse license (`LICENSE` file absent). Wikipedia result pages are linked and attribution is preserved; Wikipedia content is under CC BY-SA. Open-Meteo attribution and its CC BY 4.0 license are shown in the app. Model weights are not included; use of `qwen3.5:9b` in the local demo is through the installed Ollama runtime.

The optional Vercel adapter uses installed dependencies `ai@7.1.1` (Apache-2.0; [Vercel AI SDK license](https://github.com/vercel/ai/blob/main/LICENSE)) and `@neondatabase/serverless@1.2.2` (MIT; [Neon serverless driver](https://github.com/neondatabase/serverless)). No dependency source was copied into the repository.

## Known limitations

- Hosted deployment and remote Cloudflare inference are unverified and blocked on confirming a Workers Free account plus a new, isolated D1 database. The Vercel/Neon path is only source-prepared; live deployment and inference remain unverified and require separate resource setup.
- The hosted Vercel route is a synthetic demonstration only. NVIDIA logs its prompts and outputs and labels the model trial-only; it must not receive real user tasks or sensitive data.
- The local adapter uses Node's built-in SQLite and is for development/demo; production uses D1.
- Reminders are shown while Buddy is open. Optional browser notifications require permission; there is no background scheduler or push service.
- Tool behavior and data coverage depend on Wikipedia and Open-Meteo availability.
- Tool execution is intentionally narrow: no messages, purchases, bookings, file access, or calendar changes.

## Competition brief note

The user-provided “AI Agents Hackathon: Themes” document is treated as the working brief. The user confirmed there are no competition rules to apply and approved proceeding with the five briefs as written. Document authorship and code-reuse/cross-team policy were not independently verified.
