# cobbie-demo

Local demo web app for asking questions about an IFC building model.
The user uploads an IFC file, sees it in a 3D viewer, and chats with an LLM agent.
The agent answers by writing and running Python (ifcopenshell) in a persistent Jupyter kernel.
Each answer carries groups of element GlobalIds, which the UI shows as clickable chips that highlight those elements in the viewer.

The agent is a trimmed port of the cobbie research harness (agentic arm, Python interpreter as the only tool).

## Setup

Requires `uv`, `pnpm` and Node 22 or newer; runs on macOS and Linux.

```sh
cp .env.example .env   # fill in COBBIE_API_KEY
uv sync
cd frontend && pnpm install
```

### Provider

Any OpenAI-compatible API works; Z.AI pay-as-you-go is the default.

| Setting | Default | Purpose |
|---|---|---|
| `COBBIE_API_KEY` | on Z.AI only: `ZAI_API_KEY`, then `zai-api` in `~/.pi/agent/auth.json` | Key for the provider |
| `COBBIE_BASE_URL` | `https://api.z.ai/api/paas/v4` | Chat endpoint |
| `COBBIE_MODEL` | `glm-5.3-flash` | Chat model; it must support tool calls |
| `COBBIE_REASONING_EFFORT` | `low` on Z.AI, not sent elsewhere | `none` or empty sends nothing |
| `COBBIE_STT_BASE_URL` | `COBBIE_BASE_URL` | Speech-to-text endpoint for voice input |
| `COBBIE_STT_MODEL` | `glm-asr-2512` on Z.AI, else `whisper-1` | Speech model |
| `COBBIE_STT_API_KEY` | `COBBIE_API_KEY` | Key for the speech endpoint |

For OpenAI, for example, set `COBBIE_BASE_URL=https://api.openai.com/v1`, `COBBIE_MODEL` to a chat model and `COBBIE_API_KEY` to the OpenAI key; voice input then uses `whisper-1` on the same endpoint.
Voice input posts a multipart upload to `/audio/transcriptions`, as OpenAI does; a provider without that endpoint, or with a different body (OpenRouter takes base64 JSON), needs the three `COBBIE_STT_*` settings to point at one that has it, with that provider's key.
The system prompt was tuned on `glm-5.3-flash`; other models answer, but have not been evaluated (see Prompt evaluation below).

`COBBIE_PROMPT` selects a system-prompt variant from `backend/prompts.py` (default `strict_nudge`).

## Run

Two terminals, both from the repo root.

Backend on port 8000:

```sh
uv sync
uv run uvicorn backend.app:app --port 8000
```

Frontend on port 5173, which proxies `/api` to the backend:

```sh
cd frontend && pnpm install && pnpm dev
```

Then open http://localhost:5173.
If the backend runs elsewhere, start the frontend with `COBBIE_BACKEND_URL=http://127.0.0.1:8010 pnpm dev`.

`pnpm dev` and `pnpm build` first run `frontend/scripts/copy-wasm.mjs`, which copies the web-ifc wasm into `frontend/public/wasm/` (gitignored).
web-ifc is pinned to 0.0.77, the version That Open 3.4 is built against; 0.0.78's browser wasm rejects the extra `StreamMeshes` argument That Open passes.
The fragments worker is bundled by Vite, so the app needs no CDN at runtime.

## Using the app

1. Load a model with Upload IFC or one of the sample buttons.
   The browser converts the IFC into That Open fragments for the viewer while the same file is uploaded to the backend for the agent; the top bar shows both states, the schema and the product count.
   Loading another model resets the viewer and the chat.
2. Navigate the viewer with the mouse (orbit, pan, zoom); the camera fits the model on load.
   Clicking an element selects it and opens a property panel with GlobalId, IFC class, name, attributes, spatial container, property sets and quantity sets (collapsible); clicking empty space clears the selection.
3. Ask a question in the chat (Enter sends, Shift+Enter adds a line) or click one of the example questions.
   While the agent works, each code step streams in as a timeline row with an elapsed timer: a spinner while it runs, a check when its output is fine, a red cross plus the last exception line when the output holds a traceback or an `Error:` line.
   The row's summary is the first `#` comment of the code, else its first line; clicking a row shows its code and full output.
   Once the answer arrives the timeline folds into one line, e.g. "Worked through 6 steps · 23 s · 2 errors recovered", which expands again on click.
   New chat clears the conversation and restarts the agent's kernel.
   The microphone button inside the input card records a spoken question (up to 30 s, the browser asks for microphone access the first time); clicking it again stops the recording, and the transcript lands in the input for review before sending.
4. Each answer lists its element groups as chips, e.g. "All walls (57)".
   Clicking a chip shows that group in the viewer and fits the camera to it; clicking it again restores the view.
   The control above the viewer picks how: Highlight (colour only), Ghost others (default, other elements at low opacity) or Isolate (others hidden).
   The small arrow on a chip lists its elements; clicking one selects it and opens its properties.
   Reset view clears groups and selection.

## Tests

Unit tests of the step timeline helpers (summary line, error detection, step pairing), with Node's built-in test runner (Node 22.18 or newer strips the TypeScript types):

```sh
cd frontend && pnpm test
```

Smoke test of the backend, in-process, against the live LLM:

```sh
uv run python scripts/smoke_backend.py
```

It asserts the API contract hard (event types and order, one answer, `done` last, non-empty text, every element id resolving in the model to an expected class) and checks group content on the union of all groups (the 5 doors of fzk_house, all 57 walls of duplex), since the agent may split elements differently from run to run.
A follow-up answer without groups, or walls not passed through `answer_elements`, prints a warning instead of failing.

Session lifecycle check, in-process and without LLM calls (closing old sessions on a new upload, clean failure when the key or kernel setup fails, chip fallback):

```sh
uv run python scripts/check_sessions.py
```

Voice input check, in-process: empty and non-WAV uploads and a failing speech model return clean errors, and the fixture `scripts/fixtures/question.wav` (a synthetic voice asking for the doors on the ground floor) is transcribed by the live model; `--offline` skips the live call:

```sh
uv run python scripts/check_transcribe.py
```

Error-hint check, in-process and without the LLM: a failed attribute access in the agent's kernel prints a short traceback of the agent's own lines, close matches and, for IFC entities, the schema's attributes and inverse attributes, instead of IPython's long listing of ifcopenshell source:

```sh
uv run python scripts/check_error_hints.py
```

Prompt evaluation, in-process against the live LLM, over 14 fixed questions on both samples (element, aggregate, non-element and a three-turn follow-up conversation), scored against ground truth computed with ifcopenshell:

```sh
uv run python scripts/eval_prompt.py --variant strict_nudge --reps 2 --workers 3
uv run python scripts/eval_prompt.py --variant demo,strict --only fzk_doors   # a subset; a conversation runs whole
uv run python scripts/eval_prompt.py --summarize .agents/research/eval-runs/*.jsonl
```

It reports per variant whether element answers show chips covering the target elements, whether non-element answers show none, text correctness, labels that resolved to no element, nudges, latency, code rounds, LLM calls and tokens.
Per-turn records go to `.agents/research/eval-runs/` (gitignored).

End-to-end check in headless Chrome, driven over the DevTools protocol with Node's built-in WebSocket (no extra packages):

```sh
node scripts/e2e_screenshots.mjs
```

The script starts its own backend and Vite dev server, launches Chrome, loads the fzk_house sample, clicks an element, asks "Show me all the doors", clicks the answer chip, switches to Isolate and opens one element from the chip list, then tests New chat, a file upload and the voice input, with Chrome's fake microphone playing `scripts/fixtures/question.wav`.
After the answer it checks that the steps folded into the "Worked through N steps" line, then expands it and one step (a failed one if any).
It writes screenshots `cobbie-demo-1-loaded.png`, `-2-properties.png`, `-running.png`, `-3-chat-chip.png`, `-3-steps.png`, `-4-isolate-element.png`, `-5-uploaded.png`, `-6-recording.png` and `-7-voice.png` to `~/Documents/tmp/`, prints browser console errors, exits non-zero on any error, and kills everything it started.
The ports must be free; override them and other settings with environment variables, e.g. `BACKEND_PORT=8010 VITE_PORT=5180 OUT_DIR=/tmp/shots node scripts/e2e_screenshots.mjs`.
Other variables: `CHROME` (browser binary; defaults to Google Chrome on macOS and Playwright's Chromium on Linux), `CDP_PORT`, `SAMPLE`, `QUESTION`.

## API

- `GET /api/health`
- `GET /api/samples` lists the models in `samples/`; `GET /api/samples/{name}` returns one of them.
- `POST /api/models` with multipart field `file` (`.ifc`) returns `{model_id, filename, schema, n_products}`.
- `POST /api/chat` with JSON `{model_id, message}` returns a `text/event-stream` of `data: {json}` events: `status`, `code`, `output`, `answer`, `error`, `done`.
- The `answer` event is `{type, text, element_groups, sufficient_info}`, where each group is `{label, elements: [{global_id, ifc_class, name}]}` and the label ends with the element count, e.g. `All walls (57)`.
- `POST /api/models/{model_id}/reset` clears the conversation and restarts the kernel.
- `POST /api/transcribe` with multipart field `file` (WAV) returns `{text}`; 400 for an empty or non-WAV upload, 502 when the speech model fails.

## Architecture

1. `backend/app.py` (FastAPI) keeps one session per uploaded model: the file in `data/uploads/`, an in-process ifcopenshell model, a Jupyter kernel and an agent.
2. `backend/interpreter.py` runs the kernel, which opens the model as `model` at startup and keeps state across questions.
3. `backend/agent.py` builds a deepagents agent whose only tool is `python_exec`, capped at 15 code rounds per question before it must answer.
4. The agent hands elements to the answer through the kernel dict `answer_elements` (label to GlobalIds or entities), which the server clears at the start of each question, so large groups never pass through the LLM.
5. The agent ends each turn with a structured `Answer` (text, the labels of the groups to show, sufficient_info); hand-listed `global_ids` per group still work as a fallback, and an in-memory LangGraph checkpointer gives follow-up questions the earlier turns.
   If the Answer lists a label that resolves to no element (typically a follow-up answered from memory without storing the group), the server sends one corrective message and the agent stores the group and answers again; this happens at most once per question.
6. After the turn the server reads `answer_elements` from the kernel, resolves each GlobalId against the in-process model (IFC class, name), drops unknown ids, caps each group at 5000 elements, and streams code, outputs and the answer to the UI as they happen.
7. `backend/stt.py` sends voice input to the `/audio/transcriptions` endpoint (Z.AI's `glm-asr-2512` by default, with IFC terms as hotwords; other models get them as a prompt).

Frontend (`frontend/src/`, Vite, React, TypeScript, plain CSS):

1. `viewer/engine.ts` sets up That Open Components (one world, `SimpleCamera`, `SimpleRenderer`, `FragmentsManager`, `IfcLoader`), handles click picking, and applies group display and selection through fragments highlight, opacity and visibility.
2. `viewer/properties.ts` turns fragments item data (attributes, `IsDefinedBy`, `ContainedInStructure`) into the property panel's groups; `viewer/ViewerPanel.tsx` and `viewer/PropertyPanel.tsx` render the viewer overlays.
3. `chat/sse.ts` posts to `/api/chat` and parses the event stream from `fetch`; `chat/ChatPanel.tsx`, `chat/AgentTurn.tsx` and `chat/ElementChip.tsx` render the conversation, the agent steps and the chips.
   `chat/steps.ts` pairs code with output into timeline rows and finds failed steps; `chat/icons.tsx` holds the inline SVG icons.
4. `chat/AnswerMarkdown.tsx` renders answers with react-markdown and remark-gfm (tables in a scrolling wrapper).
5. `App.tsx` holds the app state: model load and upload, chat turns, active chip and display mode.
6. `chat/voice.ts` records the microphone with `MediaRecorder` and re-encodes the clip as 16 kHz mono WAV in the browser (Web Audio decode and resample, no extra packages), cut at 30 s; `ChatPanel.tsx` posts it to `/api/transcribe` and appends the text to the input.
