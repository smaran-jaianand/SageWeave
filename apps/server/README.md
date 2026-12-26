# SageWeave local API

The server is a localhost-only Fastify service for project indexing, graph
storage, ranked retrieval, generated-knowledge vector storage, grounded chat,
persisted analyses, read-only Git inspection, activity history, and the
standalone Self Learning workspace. Retrieval-only mode and Ollama stay local.
When the frontend supplies a configured cloud provider, the server sends only
the retrieved context for that request to the selected provider.

## Run

```bash
pnpm install
pnpm dev:server
```

The API listens at `http://127.0.0.1:8765`.

Useful commands:

```bash
pnpm start:server            # Run without watch mode
pnpm --filter server test    # Run backend tests
pnpm --filter server build   # Syntax-check server modules
```

The service accepts `CODELEARN_HOST`, `CODELEARN_PORT`, and `LOG_LEVEL`. Set
`SAGEWEAVE_DATA_DIR` to change where standalone Self Learning data is stored.
Without that setting, the server writes it under `SageWeave/self-learning` in
the platform application-data directory (normally `%LOCALAPPDATA%` on Windows).

## Current API

- `GET /health`
- `POST /api/project/index` — `{ "rootPath": "E:/path/to/project" }`
- `GET /api/project/status?rootPath=...`
- `GET /api/files?rootPath=...`
- `GET /api/files/content?rootPath=...&path=...`
- `GET /api/graph?rootPath=...&layer=file|symbol`
- `POST /api/context/retrieve` — `{ "rootPath", "question", "targetPath?", "budget?" }`
- `POST /api/chat` — `{ "rootPath", "question", "history?", "provider?", "selection?" }`
- `GET|POST /api/analyses` — list or generate persisted analyses
- `PATCH /api/analyses/:id/feedback` — save analysis feedback
- `GET /api/analyses/:id/export` — export Markdown
- `DELETE /api/analyses/:id` — soft-delete an analysis
- `GET /api/history` — list per-project generation and graph activity
- `POST /api/history` — record tracking events (Explorer changes, stops, and AFK wall time)
- `DELETE /api/history/:id` — remove a history entry
- `GET /api/providers/ollama/models`
- `GET /api/rag/status?rootPath=...`
- `GET /api/git/overview?rootPath=...`
- `GET /api/git/commits?rootPath=...`
- `GET /api/git/commits/:revision?rootPath=...`
- `GET /api/git/refs?rootPath=...`
- `GET /api/git/diff?rootPath=...&path=...&mode=...`
- `GET /api/git/file-history?rootPath=...&path=...`
- `GET /api/git/blame?rootPath=...&path=...&start=...&end=...`
- `GET|POST|PATCH|DELETE /api/self-learning/topics...`
- `POST /api/self-learning/topics/:topicId/sources/upload`
- `POST /api/self-learning/topics/:topicId/{retrieve,chat,notes,bookmarks,annotations,strokes,kanban,flashcards}`
- `PUT /api/self-learning/topics/:topicId/layout`
- `GET /api/self-learning/topics/:topicId/flashcards/export.csv`

Each indexed project owns its data under `.cache/rag/rag.sqlite`. Generated
Markdown is written under `.cache/rag/generations/`, analysis copies under
`.cache/analyses/`, the audit stream under `.cache/rag/audit.jsonl`, and graph
views under `.cache/graph/`. These locations are ignored by `.gitignore`.

Self Learning is independent of an indexed project. It stores topic metadata,
extracted source text, a local retrieval index, notes, annotations, drawings,
Kanban cards, flashcards, and study chat in `self-learning.sqlite`; uploaded
assets are saved beside it in `assets/`. The upload endpoint accepts PDF, DOCX,
TXT, Markdown, SRT, and VTT files up to 50 MB. YouTube URLs are stored as study
references; add a transcript to make video content searchable.

All Git routes are inspection-only: they never stage, commit, fetch, reset, or
push. The server binds to localhost and rejects non-localhost browser origins.
