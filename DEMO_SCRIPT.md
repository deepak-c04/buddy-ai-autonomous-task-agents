# Buddy AI demo script — prior verified recording

Recorded file: [`outputs/buddy-ai-demo.mp4`](outputs/buddy-ai-demo.mp4). Duration **205.07 seconds (3:25)**, H.264, 1440×800, 15 fps, silent, 1.22 MB. FFmpeg decoded the complete MP4 with exit code 0. Start, plan, typed-binding, completed-tool, deliberate-failure, revision-2 approval-gate, reload, and ending frames were inspected.

This is a real browser-page capture of the Buddy app using the installed `qwen3.5:9b` model through loopback Ollama and a dedicated local SQLite file. The goals and tool data are fictional. The video makes no public tool or hosted AI call; two browser HTTPS attempts were blocked and zero external browser requests completed. The visible failure, replacement plan, disabled Run button, and saved history are actual states produced by Buddy.

## Setup for a live three-minute judge demo

Requirements: Node.js 22 or newer, npm, Ollama, and the `qwen3.5:9b` model. No API key or cloud account is needed.

```sh
npm ci
ollama pull qwen3.5:9b
BUDDY_LOCAL_DB_PATH=/tmp/buddy-judge-demo.sqlite PORT=8789 npm run dev:ollama
```

Open <http://127.0.0.1:8789>. Confirm the status shows `Ollama (local)` and `Local SQLite`. Use a fresh browser session if you want empty task history. The prerecorded video is self-contained and needs no server running.

### Three-minute live path

1. Enter: “Plan a fictional indoor study group for six classmates. Prepare a checklist and a short invitation using only local tools. Do not search the web or check weather.” Optionally press **Speak your goal**, dictate that goal, and review the transcript before submitting. Generate the plan with local Ollama. The verified MP4 predates voice input and does not show microphone use.
2. In the editor, set step one to `checklist` with an `items` list. Set step two to `draft`; set its body to a typed reference to step one’s `items[0].text`, type `string`, and add step one as its dependency.
3. Save edits and confirm the plan remains pending. Check the approval box and run. Show the checklist and draft results, then expand the draft trace to show the resolved input binding.
4. Reload the page. Show the completed task in Recent tasks from SQLite.

The separate 3:25 video adds a real divide-by-zero failure and automatic replacement plan so the revision-2 approval gate can be reviewed without rushing the live path.

## Recorded video timeline

| Time | Visible state | Presenter point (no narration is embedded) |
| --- | --- | --- |
| 0:00–0:15 | Buddy goal form; local provider status | This is the real responsive app, using Ollama and SQLite on this machine. |
| 0:15–0:40 | Local model plan appears; editable steps | Buddy generated this plan from the fictional study-group goal. The person can inspect it before tools run. |
| 0:40–0:55 | Checklist and draft steps with dependency and typed `$ref` | The second step consumes a string output from its dependency. |
| 0:55–1:25 | Approved local checklist and draft results; expanded trace | Both bounded tools completed. The trace records the resolved `items[0].text` value passed into the draft. |
| 1:25–1:55 | Fictional safety-test plan, calculator input `1200 / 0`, saved failure | Buddy shows the actual calculator error and the exact failed input. |
| 1:55–2:20 | AI replacement plan, revision 2, previous failed revision, approval controls | The replacement is pending; the approval checkbox is empty and Run is disabled. The person must review the new plan. |
| 2:20–2:45 | Browser reload; revision 2 remains pending | SQLite restores the task and its fresh-approval requirement across reload. |
| 2:45–3:25 | Two-task history: one done, one pending | The finished task and unapproved replacement remain visible in saved history. |

## Evidence boundary

The video verifies local Ollama planning, local checklist/draft/calculator execution, typed binding, one failure-triggered replan, fresh approval, and SQLite reload. It predates the browser voice and website features and does not demonstrate them. It also does not demonstrate live Wikipedia/Open-Meteo calls, Cloudflare Workers AI, a remote database, Vercel inference, or a hosted app. The older narrated 3:42 sequential-MVP video remains available from the [historical GitHub release](https://github.com/deepak-c04/buddy-ai-autonomous-task-agents/releases/latest/download/buddy-ai-demo.mp4); it predates the dependency-graph upgrade.

## Website-by-voice path (about 90 seconds)

Start the local app and Ollama using the setup above. In a supported browser, press **Speak your goal** and say:

> Create a one-page website for a fictional bakery called Sample Crumb. Include a welcome, menu highlights, opening hours, and contact details.

The browser may ask for microphone permission. Its speech service may receive audio; read the on-screen disclosure before use. After recognition, Buddy automatically sends the transcript to the local planner and shows an editable two-step plan: draft the page copy, then render the website from the draft's typed `body` output. Review the title, copy, tool, and dependency. Check **I reviewed and approve this plan**, then run it. Confirm both steps complete, inspect the responsive preview inside the sandboxed frame, and click **Download website HTML**. The download is a standalone static page; Buddy does not publish it.

Live planning, approval, preview rendering, and download were rehearsed with the same fictional prompt entered as text. Physical microphone capture and speech-recognition behavior remain unverified. If the browser lacks `SpeechRecognition`, use the **Bakery website** example chip to inspect the rest of the website flow.
