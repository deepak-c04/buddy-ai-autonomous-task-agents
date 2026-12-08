# Buddy AI demo video — 3:42 recorded

The recording must show the real application, actual local Ollama inference, and live Wikipedia/Open-Meteo observations. Label the local providers clearly. Do not stage or insert fake tool responses. Browser session: clean Buddy demo window, `http://127.0.0.1:8789/`.

Recorded file: [narrated demo MP4](https://github.com/deepak-c04/buddy-ai-autonomous-task-agents/releases/latest/download/buddy-ai-demo.mp4). It is 222.2 seconds at 1600×900, captured in an isolated Playwright browser context. The final MP4 was fully decoded and checked at the beginning, middle, and end.

## Before recording

1. Start Ollama and confirm `qwen3.5:9b` is installed.
2. Start the local app with `npm run dev:ollama`; check `/api/health` shows `Ollama (local)` and `Local SQLite`.
3. Use a fresh browser session with an empty Recent tasks list.
4. Enter a goal for an outdoor student meetup in Hyderabad on 2026-12-12, asking for a place, weather, checklist, and short invitation.
5. Create the plan, edit the title or summary, save, then explicitly approve the plan and run it. The demo should show actual Wikipedia/Open-Meteo calls and their saved observations.
6. Expand the real trace details and show the completed task in Recent tasks. Do not request notification permission; reminder persistence is covered by the separate test suite.
7. Record only the Buddy page. This video uses a clean browser page capture, not the host desktop.

## Timed walkthrough

| Time | On screen | Narration / point |
| --- | --- | --- |
| 0:00–0:25 | Buddy home and empty history | “Buddy takes a real goal, turns it into ordered steps, and waits for approval before any tool runs. This demo uses Ollama locally and stores history in local SQLite; the production Worker is configured for server-side Workers AI and D1.” |
| 0:25–0:55 | Enter the student meetup goal and create a plan | “I’m asking for a Hyderabad meetup with a venue lookup, weather, checklist, and invitation. The plan comes from a live local model request; the browser never receives an AI key.” |
| 0:55–1:20 | Inspect the proposed ordered steps and pending statuses | “Every step is editable and ordered. The plan is pending, so the tool calls have not run.” |
| 1:20–1:45 | Edit the title or summary and save the pending revision | “I’m making a small edit. Saving it keeps the plan pending; editing alone never starts a tool.” |
| 1:45–2:05 | Approve explicitly, then start the run | “I’ll approve this exact revision. Buddy stores the approval, then begins the first step.” |
| 2:05–2:55 | Run the plan; show each step's actual input, status, and observation | “The steps run one at a time. Wikipedia and Open-Meteo are real public APIs. Buddy saves the bounded request, provider, result, and observation for each step; checklist and draft run locally.” |
| 2:55–3:25 | Show all done statuses, final summary, and recent task history | “The task is complete with visible results and four saved traces. Recent tasks comes from SQLite in this local demo, not browser memory.” |
| 3:25–3:45 | Hold on the completed task and end card | “Failures are traced and can trigger one replacement plan; replacement actions still wait for approval. Automated checks cover that recovery path. Cloudflare deployment is not claimed because the exact account plan and isolated free D1 are not verified.” |

## Evidence boundary

This is a local demo with real Ollama inference and live public API calls. It does not show Cloudflare Workers AI inference, remote D1, or a hosted deployment. Failure recovery and reminder claim-once behavior are covered by the automated test suite; do not portray those as having occurred in the video unless the UI flow actually does so.

Actual recorded run: plan from `qwen3.5:9b`; four steps completed. `public_search` returned on one attempt; `weather` completed after two attempts; checklist and draft completed locally. The pending title edit was saved before explicit approval. The app finished with four visible saved traces.
