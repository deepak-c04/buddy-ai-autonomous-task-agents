# Buddy AI — under-five-minute video script

This narration is paced for the existing 4:28 video. It highlights the voice-command-to-website flow while staying accurate about the footage: the recorded goal is typed, and live microphone recognition has not been verified. Speak naturally and pause during the on-screen steps; the narration plus pauses should stay under five minutes.

| Video time | What is on screen | Say this |
| --- | --- | --- |
| 0:00–0:12 | Title and problem | “People know what they want, but turning a goal into safe, trackable steps takes work. Buddy gives you an AI plan you can review before anything runs.” |
| 0:12–0:22 | Goal entry | “You can ask by voice, for example: ‘Build a one-page website for Sample Crumb Bakery.’ This recording uses typed input; live microphone capture is not verified.” |
| 0:22–1:43 | Local AI plan, approval, website result, trace, and download | “For this run, I asked Buddy to make a bakery website with a welcome, menu, hours, and contact details. Local Ollama turns that request into two dependent steps: draft the page copy, then build the website. The website step receives the draft through a typed reference, so Buddy passes the actual output forward instead of guessing. I can review the titles, tools, and dependencies before approving this plan. After approval, Buddy runs both steps in order. The trace shows each step’s input and result. Here is the finished page in a sandboxed preview. I can download the HTML, but Buddy does not publish the site.” |
| 1:43–1:53 | Transition to the earlier recovery capture | “The next example is a separate, earlier local recording. It shows what happens when a tool fails.” |
| 1:53–3:18 | Calculator failure, replacement plan, fresh approval, and history | “This calculator step deliberately divides by zero. Buddy records the failure instead of hiding it, then the local model proposes one replacement plan. Notice that the new revision is not approved automatically: the checkbox is empty and Run is disabled. A person must review and approve it. The saved task and trace are still available after reload. This is recovery with a clear approval gate.” |
| 3:18–3:36 | Local architecture | “In this demo, the browser talks to Buddy’s local API. The planner uses qwen3.5:9b through Ollama, and SQLite keeps the task history. Approved tools run on the server and return visible observations.” |
| 3:36–3:56 | Safety and voice note | “Buddy waits for approval before execution, and a replacement plan needs fresh approval too. The voice control is available in the app, but this video uses typed synthetic text; it does not prove microphone recognition.” |
| 3:56–4:16 | Hosted status | “The public hosted preview is separate from this local demo. Its synthetic plan request currently reaches AI Gateway, which returns HTTP 403; Buddy shows an error and creates no plan. Hosted inference is not verified. Local Ollama is the tested path.” |
| 4:16–4:28 | Closing | “Buddy combines AI planning, voice or text goal entry, human approval, bounded tools, and visible results. For websites, it creates a safe preview and a file you can download.” |

## The website command

Say this as the example voice request, or type it for the verified repeatable path:

> Create a one-page website for a fictional bakery called Sample Crumb. Include a welcome, menu highlights, opening hours, and contact details.

## Reproducible local demo

Use typed input for a dependable recording. The microphone path is unverified.

```sh
npm ci
ollama pull qwen3.5:9b
BUDDY_LOCAL_DB_PATH=/tmp/buddy-judge-demo.sqlite PORT=8789 npm run dev:ollama
```

Open <http://127.0.0.1:8789>, confirm the status says `Ollama (local)` and `Local SQLite`, enter the bakery command, review the draft-to-website plan, approve it, then show the sandbox preview, trace, and HTML download.

## What the existing video verifies

- The file is [`outputs/buddy-ai-judge-demo.mp4`](outputs/buddy-ai-judge-demo.mp4), 268 seconds (4:28), H.264, 1440×900 at 15 fps, silent.
- The bakery footage shows real local `qwen3.5:9b` planning, approval-gated `draft` → `website` execution, the sandboxed preview, trace, and downloaded HTML.
- The recovery footage is a clearly labeled earlier local capture of a calculator failure, one replacement plan, a fresh-approval gate, and saved history.
- Both recorded prompts are typed and synthetic. No hosted model call or live microphone capture appears in the video.
- Current hosted status is not inferred from the older video: the latest bounded synthetic check returned 502 after AI Gateway returned 403.
