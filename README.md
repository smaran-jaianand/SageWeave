# SageWeave — AI Code Learner

SageWeave is a local-first workspace for understanding unfamiliar codebases and organizing self-directed study. It scans local projects into a searchable file/symbol graph, retrieves evidence for questions, and presents that context through a React interface with Explorer, Graph, Analyses, chat, Git inspection, project metrics, a study workspace, and a local terminal.

The project and study workflows are usable end to end on a local machine. It is still an active work in progress: the code parser is deliberately lightweight, provider responses are request/response rather than token-streamed, and device/autonomy telemetry pages currently use clearly labelled demo data rather than live hardware adapters.

## What is implemented

- **Project indexing** — recursively scans a local folder, respects `.gitignore` and `.aillocalignore`, skips common generated/dependency directories, binary files, secrets, and files larger than 5 MB.
- **Code model** — extracts language, imports, functions/classes/interfaces/types/constants, file-import edges, and uniquely-resolvable call edges with a resilient regex parser.
- **Local RAG** — stores source chunks in SQLite FTS5 and ranks them with full-text, path, symbol, active-file, and one-hop graph-neighbor signals.
- **Generated knowledge** — persists chat answers, code explanations, and analyses as Markdown; exact requests can be reused from cache, and related generations are retrieved as secondary context using local 384-dimensional hashed feature vectors.
- **Grounded chat and explanations** — retrieval-only answers work without a model; configured providers can synthesize answers from retrieved project context and return file/line citations.
- **Analyses** — architecture, performance, security, quality, dependency, documentation, and onboarding reports with search, filtering, feedback, Markdown export, soft deletion, and cache-aware regeneration.
- **Context Graph** — file and symbol graph data rendered as a progressive, folder-scoped React Flow view with search, filters, relationship layers, and blast-radius highlighting.
- **Explorer** — indexed file tree, syntax-highlighted source, selection-aware explanations, editor preferences, and an optional xterm.js terminal panel.
- **Project Metrics** — dedicated project-health workspace for index progress, storage, RAG, graph and vector layers, tech-stack detection, language distribution, API boundaries, and local PDF reporting. Use Re-index project to refresh the local metrics.
- **Git Tracking** — local, read-only repository inspection with working-tree filters, staged/working/HEAD diffs, commits, file history, blame, branches, remotes, tags, and stashes. It never stages, commits, fetches, resets, or pushes.
- **History** — per-project activity log for chats, explanations, analyses, graph views, Explorer actions, stopped/error requests, and inactive-time tracking.
- **Self Learning** — standalone study topics with local PDF/DOCX/text/transcript indexing, YouTube references, retrieved study chat, notes and folders, annotations, drawings, Kanban boards, flashcards, review tracking, CSV export, and layout persistence.
- **Demo mode** — clearly marked sample data for the project workspace, Sensor Data, and AutoNav. It is browser-local and never sends commands to hardware.
- **Provider settings** — Anthropic, OpenAI, Google Gemini, Mistral, Groq, Cohere, Azure OpenAI, Ollama, and custom OpenAI-compatible endpoints.

The backend binds to `127.0.0.1` and only accepts localhost browser origins. Indexed source, graphs, generated artifacts, project history, and study material remain on the machine unless retrieved context is sent to a selected cloud model.

## Architecture

```text
┌──────────────────────────┐       HTTP        ┌────────────────────────────┐
│ apps/web                 │ ────────────────▶ │ apps/server                 │
│ React + Vite + TypeScript│                  │ Fastify + SQLite + FTS5     │
│ Explorer, Graph, Chat    │ ◀──────────────── │ scanner, graph, RAG, APIs   │
│ Study workspace          │                  │ study index + local storage  │
└────────────┬─────────────┘                  └──────────────┬─────────────┘
             │ WebSocket                                      │ upstream model HTTP
             ▼                                                 ▼
┌──────────────────────────┐                  ┌────────────────────────────┐
│ apps/terminal-server     │                  │ Anthropic / OpenAI / ...   │
│ ws://127.0.0.1:8766      │                  │ Ollama or custom endpoint  │
│ local shell bridge        │                  └────────────────────────────┘
└──────────────────────────┘
```

The browser talks to the backend through `apps/web/src/services/rag/backendClient.ts`. `ProjectContext` uses the backend for an absolute-path folder project; blank projects and browser-only file selections use the in-browser starter/indexer fallback.

## Repository layout

```text
apps/
  web/
    src/components/       Shared layout, autonomy, chat, graph, launch, tracking, and UI components
    src/context/           Active project and chat-session state
    src/hooks/             Chat, explanation, voice, resize, and preference hooks
    src/pages/             Overview, Project Metrics, Explorer, Graph, Analyses, Git Tracking,
                           Self Learning, AutoNav, History, Settings, Docs,
                           Help, Profile, and Sensor Data
    src/services/          Backend client, browser fallback RAG, provider settings,
                           scoped graph, theme, and preferences
  server/
    src/core/              Project scanner, grounded chat, provider adapters, study-document
                           extraction, Git inspection, and Windows native folder picker
    src/storage/           Project and self-learning SQLite stores, retrieval, generation cache,
                           vectors, graphs, and activity history
    test/                  Indexing, provider, grounding, and cache tests
  terminal-server/         WebSocket shell bridge for xterm.js
plans/                     Product and implementation notes
design/                    Design assets and references
```

## Application setup and startup

### 1. Prerequisites

Install the following before cloning or starting the application:

- [Node.js](https://nodejs.org/) 24 is the reference runtime for local and CI checks. Node 20.19 and 22.13 or later in those release lines also satisfy the toolchain requirements.
- pnpm 10.34.5, pinned in `package.json`. Install it with Corepack or pnpm’s installer.
- Windows for the native **Open Folder** dialog. On macOS and Linux, the application still works when you paste an absolute project path manually.
- Optional: [Ollama](https://ollama.com/) for fully local model-backed answers. It must be available at `http://127.0.0.1:11434`.

Confirm the toolchain from PowerShell:

```powershell
node --version
corepack enable
corepack prepare pnpm@9 --activate
pnpm --version
```

If Corepack is unavailable, install pnpm globally instead:

```powershell
npm install --global pnpm@9
pnpm --version
```

`apps/server` uses `better-sqlite3`, which includes a native component. On a typical supported Node.js installation, pnpm downloads a compatible binary automatically. If installation fails while compiling `better-sqlite3`, install the current Node.js LTS release and the [Visual Studio C++ Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/), then run `pnpm install` again.

### 2. Install dependencies

Open PowerShell at the repository root and install all workspace dependencies once:

```powershell
cd path/to/SageWeave
pnpm install
```

The repository is a pnpm workspace. Do not run separate `npm install` commands inside `apps/web`, `apps/server`, or `apps/terminal-server`; the root command installs and links all three applications.

### 3. Start the application

Run one command from the repository root:

```powershell
pnpm start
```

The startup script launches the local API (`127.0.0.1:8765`), Explorer terminal bridge (`127.0.0.1:8766`), and web app (`localhost:5173`) in the same terminal. Vite opens the browser automatically. Press `Ctrl+C` to stop all three services. If a required port is already occupied, the script exits with a clear message rather than launching a second copy.

The individual `pnpm dev`, `pnpm dev:server`, and `pnpm --filter terminal-server start` commands are still available when developing a single service.

### 4. Verify the startup

After starting the API, verify that it is healthy:

```powershell
Invoke-RestMethod http://127.0.0.1:8765/health
```

Expected result:

```text
status  : ok
service : codelearn-rag-server
version : 0.1.0
```

Then open [http://localhost:5173](http://localhost:5173). Choose **Open Folder**, select a project, and wait for indexing to finish. If the Windows folder picker is unavailable, paste an absolute path such as `E:\projects\my-app` and select **Index & Open**. The selected project's local index is created in its `.cache/` directory.

For a quick end-to-end check, open **Overview** and ask a question about an indexed file. SageWeave returns local retrieved evidence even without an AI provider configured.

### 5. Configure an optional AI provider

To receive model-generated, grounded answers, open **Settings → AI & Models**, select a provider, enter its API key and model, then save. Provider settings and keys are stored in the browser's `localStorage`; the local API receives them only for the active request and does not persist them. Retrieved project context is sent to a cloud provider only when that provider is selected.

For a fully local option, install Ollama, pull a model, and select **Ollama** in Settings:

```powershell
ollama pull deepseek-coder:latest
```

Make sure the Ollama service is running before using it. The app discovers models from its default local API at `http://127.0.0.1:11434`.

### 6. Start a Self Learning topic

Self Learning is available at `/self-learning` and does not require an indexed code project. With the local API running:

1. Open [http://localhost:5173/self-learning](http://localhost:5173/self-learning) and create a topic.
2. Add a source: upload a PDF, DOCX, TXT, Markdown, SRT, or VTT file (up to 50 MB); paste a transcript; or save a YouTube URL as a study reference.
3. Use the source view, notes, drawing canvas, Kanban board, and flashcards to organize the topic.
4. Ask the study assistant questions. Without a provider, it returns local retrieved evidence; with a configured provider, the answer is generated only from the retrieved study context.

YouTube links are stored as references. Add or paste a transcript when you want their spoken content to become searchable study material.

### 7. Stop, restart, and troubleshoot

Press `Ctrl+C` in each service terminal to stop it. The Vite server and API run in watch mode, so normal source edits restart or refresh them automatically. Restart the terminal bridge manually after changing `apps/terminal-server/index.mjs`.

Common first-run issues:

| Symptom | Resolution |
| --- | --- |
| `pnpm` is not recognized | Run the Corepack commands in the prerequisites section, or install pnpm globally. Close and reopen PowerShell afterward. |
| `better-sqlite3` fails to install | Use a supported Node.js LTS version; if it needs to compile, install Visual Studio C++ Build Tools and rerun `pnpm install`. |
| The page says the local server is unavailable | Start `pnpm dev:server`, then confirm `Invoke-RestMethod http://127.0.0.1:8765/health` succeeds. |
| A port is already in use | Stop the process using port `5173`, `8765`, or `8766`, then restart the affected service. Use `Get-NetTCPConnection -LocalPort <port>` to identify it. |
| The Explorer terminal cannot connect | Start `pnpm --filter terminal-server start`; it must listen on `ws://localhost:8766`. |
| Open Folder does not appear | Paste an absolute folder path in the launch screen. Native picker support is Windows-specific. |
| Ollama shows no models | Start Ollama and run `ollama pull <model-name>`, then refresh the provider panel. |

### Configuration and production commands

The API accepts these environment variables. The frontend currently targets the default API address, so keep `CODELEARN_HOST=127.0.0.1` and `CODELEARN_PORT=8765` unless you also update `apps/web/src/services/rag/backendClient.ts`.

| Variable | Default | Purpose |
| --- | --- | --- |
| `CODELEARN_HOST` | `127.0.0.1` | API bind address |
| `CODELEARN_PORT` | `8765` | API port |
| `LOG_LEVEL` | `info` | Fastify log level |
| `SAGEWEAVE_DATA_DIR` | `%LOCALAPPDATA%` (or `%APPDATA%`) | Base directory for Self Learning SQLite data and uploaded source assets |

Useful root scripts:

```powershell
pnpm build          # Production-build web and syntax-check server files
pnpm preview        # Serve the built web app for a local production preview
pnpm start:server   # Start the API without watch mode
pnpm --filter server test  # Run backend tests
```

## Open and index a project

1. Start `pnpm dev` and `pnpm dev:server`.
2. On the launch screen, choose **Open Folder**.
3. On Windows, the backend opens the native folder browser and returns the absolute path. If it is unavailable, paste an absolute path such as `E:\projects\my-app` and choose **Index & Open**.
4. Wait for the indexing progress bar to complete.

The backend stores the resulting index under the selected project’s `.cache/` directory. Re-index from Overview or Explorer after source changes.

### Launch modes

- **Open Folder** is the complete backend flow when an absolute path is available.
- **Open File** reads a single UTF-8 text file up to 5 MB into the browser index. It supports Explorer and local retrieval without a native folder path.
- **New Blank Project** starts with an empty browser workspace. **Demo Mode** supplies sample files and simulated hardware data.

## Ask questions and configure providers

Open **Overview** and ask a question about the active project. With no provider selected, SageWeave returns ranked local evidence and citations. With a provider configured, the backend builds a grounded prompt from the retrieved source context and sends that request to the selected model.

Supported provider IDs are `anthropic`, `openai`, `google`, `mistral`, `groq`, `cohere`, `azure`, `ollama`, and `custom`. The UI stores provider settings and API keys in browser `localStorage`; the local server uses them for the current request and does not persist them. Cloud requests receive the grounded context needed for that answer, not the entire project database.

Provider answers arrive as a complete response. Stop cancels the browser request and closes the upstream request when a provider is still responding.

In **Explorer**, select a source range and use **Explain**. Folder projects use the same grounded backend chat path with the selection as the primary context; blank/demo projects use a browser rule-based explanation fallback.

## Backend API

All project endpoints require an absolute `rootPath` either in the JSON body or query string. The API is localhost-only and has no authentication layer.

| Endpoint | Purpose |
| --- | --- |
| `GET /health` | Service health and version |
| `POST /api/project/choose-folder` | Open the native Windows folder picker |
| `POST /api/project/index` | Scan and replace the project index; body: `{ rootPath }` |
| `GET /api/project/status?rootPath=...` | Index counts, timestamp, and database path |
| `GET /api/files?rootPath=...&includeContent=true` | Indexed file metadata, imports, and optional contents |
| `GET /api/files/content?rootPath=...&path=...` | Contents for one indexed relative path |
| `GET /api/graph?rootPath=...&layer=file or symbol` | File-import or symbol/call graph |
| `POST /api/context/retrieve` | Ranked context; body: `{ rootPath, question, targetPath?, budget? }` |
| `POST /api/chat` | Grounded chat/explanation; accepts provider, history, audience, selection, and intent |
| `GET /api/analyses?rootPath=...` | List persisted analyses |
| `POST /api/analyses` | Generate or reuse an analysis |
| `PATCH /api/analyses/:id/feedback` | Set `up`, `down`, or `null` feedback |
| `DELETE /api/analyses/:id?rootPath=...` | Soft-delete an analysis |
| `GET /api/analyses/:id/export?rootPath=...` | Download an analysis as Markdown |
| `GET /api/history?rootPath=...` | Read the per-project activity log |
| `POST /api/history` | Record a tracking event |
| `DELETE /api/history/:id?rootPath=...` | Soft-delete a history entry |
| `GET /api/providers/ollama/models` | List installed Ollama models |
| `GET /api/rag/status?rootPath=...` | RAG, graph, generation, and database metrics |
| `GET /api/git/overview?rootPath=...` | Read-only repository status and working-tree summary |
| `GET /api/git/commits`, `/refs`, `/diff`, `/file-history`, `/blame` | Read-only commit, ref, diff, file-history, and blame inspection; each requires `rootPath` |
| `GET|POST|PATCH|DELETE /api/self-learning/topics...` | Manage standalone study topics and their local state |
| `POST /api/self-learning/topics/:topicId/sources/upload` | Upload and index a PDF, DOCX, TXT, Markdown, SRT, or VTT study source (50 MB maximum) |
| `/api/self-learning/topics/:topicId/{retrieve,chat,notes,bookmarks,annotations,strokes,layout,kanban,flashcards}` | Retrieve study evidence; manage topic artifacts; generate, review, and export flashcards |

See [apps/server/README.md](apps/server/README.md) for the shorter backend-specific reference.

## Indexing and retrieval details

The server scanner:

- reads `.gitignore` and `.aillocalignore` patterns;
- skips `.git`, `node_modules`, virtual environments, build outputs, IDE folders, caches, and similar generated directories;
- excludes `.env*`, `.pem`, and `.key` files;
- excludes known binary extensions, NUL-containing files, and files over 5 MB;
- detects common languages from file extensions;
- extracts imports and a small set of declaration forms with regular expressions;
- creates overlapping source chunks and resolves relative imports where possible;
- adds `defines` and uniquely-resolvable `calls` symbol edges.

Retrieval is currently lexical and graph-assisted: SQLite FTS5 candidates are combined with file-path and symbol matches, active-file priority, and one-hop import-neighbor expansion. It is not a tree-sitter AST or external embedding pipeline yet. Generated answers are indexed separately with FTS5 plus local hashed feature vectors so previous explanations can be used as secondary context.

## Local data and privacy

For a backend-indexed project, artifacts are written below that project’s `.cache/` directory:

```text
.cache/
  rag/rag.sqlite                 SQLite index, FTS tables, vectors, generations metadata
  rag/generations/<id>.md        Chat and explanation Markdown artifacts
  rag/audit.jsonl                Append-only activity audit stream
  analyses/<id>.md               Copies of generated analysis reports
  graph/files.json               Exported file graph
  graph/symbols.json             Exported symbol graph
```

`.cache/` is ignored by the repository `.gitignore`. The browser separately stores the active project, chat sessions, settings, and scoped UI preferences in `localStorage`. No telemetry connector or remote analytics service is implemented in this repository; the History page is backed by the local activity log.

Self Learning data is independent of the selected project. By default, it is stored under `%LOCALAPPDATA%\SageWeave\self-learning` on Windows (or the equivalent application-data directory on other platforms):

```text
SageWeave/self-learning/
  self-learning.sqlite           Topics, extracted study text, retrieval index, notes, boards, cards, and chat
  assets/<source-id>-<name>      Original uploaded study files
```

Set `SAGEWEAVE_DATA_DIR` before starting the API to place this directory elsewhere. The Sensor Data and AutoNav pages have no live telemetry adapters yet; their optional Demo Mode values are generated locally and clearly labelled.

Turning off **Save Chat History** in Settings keeps new project chats in the current browser session and skips storing their questions, answers, and Explorer explanations in the project cache. Switching the setting back on restores access to saved chats. Older chats saved under a project name can be recovered from **Restore earlier chats** in the correct workspace. Explicit analysis exports and standalone Study history have separate storage.

Study retrieval uses the current source and notebook content. Existing study databases rebuild note, bookmark, and annotation entries once so old edits are no longer searchable. Earlier chat messages remain in the study transcript.

## Pages and current boundaries

- **Overview** — project chat, quick actions, provider status, and Ollama discovery.
- **Project Metrics** — a full index, system, stack, API, and storage health view with a browser-local PDF export.
- **Explorer** — file tree, source editing and Find in file, selection explanations, and a terminal panel. Save keeps a browser draft. The disk index and Git see the real project files.
- **Graph** — progressive project-core → folder → file navigation. **View All** is intentionally disabled; use scoped navigation and portals for cross-folder links.
- **Analyses** — seven report types with persisted Markdown and feedback.
- **Git Tracking** — read-only working-tree, diff, history, blame, branch, remote, tag, and stash inspection.
- **Self Learning** — a separate study library and topic workbench for locally indexed documents, notes, drawings, task boards, flashcards, and grounded study chat.
- **AutoNav** — a demo-only fleet, mission, sensor, health, and alert inspector. It does not connect to or control vehicles.
- **Electronics** — discovers real Wokwi circuit files, maps components and wires, suggests firmware links, runs a user-started local Wokwi CLI simulation, captures serial output and VCD, and displays externally ingested readings. Demo values appear only in Demo Mode.
- **History** — local activity/tracking log with filtering and deletion.
- **Sensor Data** — demo-only sensor inspector. Arduino, ESP32, Raspberry Pi, MAVLink, ROS 2, MQTT, serial, REST, and WebSocket adapters are not implemented.
- **Settings / Docs / Help / Profile** — preferences and product guidance; some profile content is presentation/demo data.

The terminal bridge starts a local shell in the open folder when available. Windows uses PowerShell 7 or falls back to Windows PowerShell. The bridge uses standard input and output, so full-screen shell programs and PTY resizing are outside its current scope.

Voice input uses the browser Web Speech API when available. Voice output, Whisper transcription, and server-side speech services are not implemented.

### Electronics integration

Place `wokwi.toml` and `diagram.json` in a folder inside the active local project. The Electronics page detects them on Refresh. To run the circuit, install `wokwi-cli`, build the firmware specified by `wokwi.toml`, and set `WOKWI_CLI_TOKEN` in the local API server environment. Start and stop are explicit controls; the browser does not receive the token or send commands to physical hardware. The current CLI adapter does not expose pause/resume or individual pin reads.

Local software can submit a reading to `POST http://127.0.0.1:8765/api/electronics/telemetry` with JSON such as `{"rootPath":"C:/project","projectPath":"device","reading":{"sourceId":"bme280","signal":"temperature","value":24.8,"unit":"°C"}}`. This is labelled **External ingest** because the endpoint cannot verify whether the sender is physical hardware. When no source reports, the monitor displays `NULL`. Readings are held in server memory for this prototype.

## Validation

Run these commands from the repository root. GitHub Actions runs the same checks on Windows and Linux.

```powershell
pnpm install --frozen-lockfile
pnpm lint
pnpm test
pnpm build
pnpm exec playwright install chromium
pnpm test:browser
```

The browser tests start their own local services and use disposable project folders and study data. Set `SAGEWEAVE_E2E_CHROMIUM` to use a compatible installed Chromium browser. The PowerShell and folder-picker checks use normal app paths, with simulated picker output when an OS dialog is outside the browser test.

See the [maintenance audit](docs/maintenance-audit.md) for the GitHub baseline, fixes, and boundaries checked during the cleanup.

## Roadmap

The next implementation milestones are:

1. Replace regex parsing with tree-sitter and improve inheritance/reference resolution.
2. Add incremental provider response streaming.
3. Connect Explorer drafts to deliberate disk-backed editing.
4. Add live sensor and autonomy adapters with explicit read-only/control boundaries and local telemetry storage.
5. Improve graph layout and safely re-enable an intentional all-project view for large repositories.
6. Add higher-quality embedding, voice, and study-material pipelines where local privacy/performance justify them.

This is a personal work-in-progress. Expect refactors and incomplete integrations.
