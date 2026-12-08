# Buddy AI — 4:28 video narration

This script matches [`outputs/buddy-ai-judge-demo.mp4`](outputs/buddy-ai-judge-demo.mp4), a silent 4:28 edit made from two real local browser captures plus short title and explanation cards. The bakery workflow is the newer successful local Ollama capture. The recovery sequence is a clearly labeled earlier local capture. The video uses typed fictional goals; microphone capture is not verified. No hosted model call was made for this video.

| Time | What appears | Say this |
| --- | --- | --- |
| 0:00–0:12 | Buddy title and problem | “Buddy turns a big goal into a plan you can inspect before anything runs. Then it shows the steps, tool inputs, and results.” |
| 0:12–0:22 | Fictional bakery demo card | “I’m using a typed request for a fictional bakery. This website workflow runs locally with Ollama.” |
| 0:22–1:43 | Real local bakery run: goal, AI plan, approval, website preview, tool trace, and HTML download | “I asked for a one-page website for Sample Crumb Bakery. The local model planned two steps: draft the copy, then build the page. The website step receives the draft through a typed reference. I review the plan and approve this revision before Buddy runs either tool. Both steps finish, and the trace shows the resolved input and result. The preview is sandboxed. I can download the standalone HTML, but Buddy does not publish it.” |
| 1:43–1:53 | Card identifying a prior local recording | “The next safety example is a separate, earlier local capture. It is not part of the bakery run.” |
| 1:53–3:18 | Prior local divide-by-zero failure, replacement plan, approval gate, and saved task history | “This plan deliberately tries to divide by zero. Buddy records the calculator error, then the local model proposes one replacement plan. That new revision is still pending. Its approval box is empty and Run is disabled until a person reviews it. The saved task and its trace remain available after reload.” |
| 3:18–3:36 | Local architecture card | “For these captures, the browser talks to the Buddy API, the planner runs on loopback Ollama, approved tools run in order, and task history uses local SQLite. The trace records each step’s inputs and observations.” |
| 3:36–3:56 | Approval, privacy, and voice limitation card | “Buddy asks for approval before execution and again after a replan. Website output is static HTML in a sandbox. This recording uses fictional text typed into the browser. Microphone capture and live transcription have not been verified.” |
| 3:56–4:16 | Hosted status card | “The public sample page and health route returned 200, but that does not prove hosted inference. A user-reported hosted plan attempt returned an error; I have not confirmed its cause or a successful hosted plan. I made no hosted model call for this video. Hosted input remains synthetic-only because the provider logs prompts.” |
| 4:16–4:28 | Closing card | “Buddy combines AI planning, typed checks, human approval, bounded tools, and visible results. It creates a website draft; a person decides what happens next.” |

## Website prompt shown in the video

> Create a one-page website for a fictional bakery called Sample Crumb. Include a welcome, menu highlights, opening hours, and contact details.

## Live local demo setup

Requirements: Node.js 22 or newer, npm, Ollama, and the `qwen3.5:9b` model.

```sh
npm ci
ollama pull qwen3.5:9b
BUDDY_LOCAL_DB_PATH=/tmp/buddy-judge-demo.sqlite PORT=8789 npm run dev:ollama
```

Open <http://127.0.0.1:8789>. Confirm the status says `Ollama (local)` and `Local SQLite`. Enter the bakery prompt above. Review the two-step draft-to-website plan, approve it, inspect the preview and trace, and download the HTML. The browser’s **Speak your goal** feature is press-to-talk; browser support and microphone capture are unverified, so use typed input for a reproducible demo.

## Video evidence and boundaries

- Final file: [`outputs/buddy-ai-judge-demo.mp4`](outputs/buddy-ai-judge-demo.mp4), 268 seconds (4:28), H.264, 1440×900, 15 fps, silent.
- The bakery segment shows real `qwen3.5:9b` inference through loopback Ollama, an approval-gated `draft` → `website` plan, the sandboxed preview, expanded tool trace, and downloaded HTML.
- The recovery segment is a genuine earlier local recording of a calculator failure, one replacement plan, the empty fresh-approval gate, and persisted history. It is explicitly labeled as a separate capture.
- The video contains no hosted model call. The user-reported hosted planner error has not been independently reproduced; successful hosted inference is unverified. Page and health GET checks do not verify the model or database task flow.
- All goal content is synthetic. No browser microphone or live transcription is shown.
