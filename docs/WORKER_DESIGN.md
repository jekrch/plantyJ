# PlantyJ Worker — Design

A Cloudflare Worker that turns a Telegram chat into the editing UI for the
[plantyJ](https://plantyj.com) garden site. It accepts photos and slash
commands, persists changes to the `jekrch/plantyJ` GitHub repo (the site's
source of truth), and runs Gemini-backed jobs (`/ask`, `/resp`, `/analyze`)
on a 1-minute cron. Any `/ask` or `/resp` turn — whether the user is
asking a question or describing a change — can return a list of proposed
commands the user runs with `/confirm`.

- **Entry point:** [worker/src/index.ts](src/index.ts)
- **Runtime:** Cloudflare Workers (Free tier, 50 subrequests / invocation)
- **Config:** [worker/wrangler.toml](wrangler.toml)

---

## 1. Triggers

The worker has exactly two entry surfaces:

| Trigger | Source | Handler | Purpose |
|---|---|---|---|
| `fetch` | Telegram webhook (HTTP POST) | [index.ts](src/index.ts) | Synchronous command/photo dispatch |
| `scheduled` | Cron `* * * * *` | [index.ts](src/index.ts) | Drains job queue + analyze queue |

```mermaid
flowchart LR
    TG[Telegram Bot API]

    subgraph webhook[Webhook path · fetch handler]
      direction TB
      W[auth + dispatch<br/>index.ts]
      Sync[sync commands + photo<br/>commands.ts / photos.ts]
      Enq[/ask /resp /confirm /analyze<br/>enqueue JobRecord/]
      W --> Sync
      W --> Enq
    end

    subgraph bg[Background · JOBS queue + 1-min cron]
      direction TB
      Jobs[queue handler<br/>processJobBatch · jobs.ts]
      Tick[scheduled<br/>index.ts]
      Analyze[processAnalyzeTick<br/>analyze.ts]
      Tick --> Analyze
    end

    KV[(KV: ASK_CACHE<br/>job queue +<br/>threads, ledger)]
    GH[GitHub Contents API<br/>5 JSON files + images]
    Gem[Gemini API]

    TG -->|webhook POST| W
    W -->|ack 200 fast| TG
    Sync --> GH
    Sync -->|reply| TG
    Enq --> KV

    Jobs --> KV
    Analyze --> KV
    Jobs --> Gem
    Analyze --> Gem
    Jobs --> GH
    Analyze --> GH
    Jobs -->|reply| TG
    Analyze -->|reply| TG
```

The webhook handler validates a timing-safe `X-Telegram-Bot-Api-Secret-Token`
header, then authorizes by chat ID (`TELEGRAM_ALLOWED_CHAT_ID`) and user ID
(`ALLOWED_USER_IDS`) before dispatching. Everything heavier than a string reply
is wrapped in `ctx.waitUntil` so Telegram gets a 200 within its short timeout.

**LLM calls try inline, then fall back to the JOBS queue.** `runOrEnqueue`
runs a job inside the webhook's `waitUntil` with a 10 s timeout; if it runs
long or fails, the `JobRecord` is written to KV and its id sent to the
`plantyj-jobs` queue. The queue consumer runs one job per invocation (fresh
15-minute wall time and 50-subrequest budget), one invocation at a time.
Batch `/confirm` always goes straight to the queue and re-enqueues itself
per 25-command chunk. `/analyze` keeps its own KV queue, drained by the
1-minute cron.

Synchronous commands that *don't* need an LLM (`/update`, `/addtag`,
`/zone`, photo upload, etc.) skip the queue entirely — they hit GitHub
inside the `ctx.waitUntil` background and reply directly.

---

## 2. Bindings & Storage

From [wrangler.toml](wrangler.toml):

- **KV `ASK_CACHE`** — the only Cloudflare-side state. Holds the job
  queue, retry counters, the `/cost` ledger, per-user pending
  proposal drafts (from `/ask`/`/resp`), the per-user `/resp`
  conversation thread, and rate-limit counters.
- **GitHub repo `jekrch/plantyJ`** — durable source of truth for all gallery
  data. Five JSON manifests under `public/data/` plus image blobs under
  `public/images/`.
- **Secrets** (set via `wrangler secret`): `TELEGRAM_BOT_TOKEN`,
  `TELEGRAM_WEBHOOK_SECRET`, `GITHUB_TOKEN`, `GEMINI_API_KEY`.

There is no D1, no R2, no Durable Object. Background jobs use one Cloudflare
Queue (`JOBS` → `plantyj-jobs`), with job bodies in KV; `/analyze` still uses
a KV-backed queue drained by the cron.

### Data files in the GitHub repo

| File | Shape | Mutated by |
|---|---|---|
| `pics.json` | `PicEntry[]` | photo upload, `/update`, `/delete`, `/accept` |
| `plants.json` | `PlantRecord[]` | `/update`, plant tag commands |
| `zones.json` | `Zone[]` | `/zone`, `/updatezone`, `/deletezone` |
| `zone_pics.json` | `ZonePicEntry[]` | `/zonepic` |
| `annotations.json` | `AnnotationEntry[]` | `/annotate` |
| `ai_analysis.json` | `AiAnalysisEntry[]` | `/analyze`, `/reassess` background jobs |

---

## 3. Module map

```mermaid
flowchart TB
    index[index.ts<br/>fetch + scheduled]

    subgraph Telegram I/O
      tg[telegram.ts<br/>send/download/chunk]
    end

    subgraph Sync command path
      cmd[commands.ts<br/>regex dispatcher]
      photos[photos.ts<br/>photo ingest]
      caption[caption.ts<br/>parse captions]
      help[help.ts]
      val[validation.ts]
    end

    subgraph Async job path
      jobs[jobs.ts<br/>KV queue + tick + runJob]
      ask[ask.ts<br/>/ask + /resp:<br/>answer + propose_commands]
      batch[batch.ts<br/>/confirm chunked]
      execute[execute.ts<br/>per-command executor]
      analyze[analyze.ts<br/>/analyze tick]
    end

    subgraph Persistence
      gh[github.ts<br/>Contents API]
    end

    index --> tg
    index --> cmd
    index --> photos
    index --> jobs
    index --> analyze

    cmd --> gh
    cmd --> tg
    cmd --> val
    cmd --> jobs

    photos --> caption
    photos --> gh
    photos --> tg

    jobs --> ask
    jobs --> batch
    batch --> execute
    ask --> gh
    execute --> gh
    batch --> gh
    analyze --> gh
    analyze --> tg
```

Brief responsibilities:

- [index.ts](src/index.ts) — webhook auth, dispatch, cron fan-out.
- [commands.ts](src/commands.ts) — ~28 regex patterns for slash commands; the
  dispatch loop is at [commands.ts:552-596](src/commands.ts#L552-L596).
- [photos.ts](src/photos.ts) — handles incoming Telegram photos: parse caption,
  download, base64-commit to GitHub, append `PicEntry`.
- [caption.ts](src/caption.ts) — parses structured captions and inherits
  missing fields from the most recent prior entry with the same shortCode.
  Three tag tiers: pic-level, zone-level (`+tag`), plant-level (`++tag`).
- [github.ts](src/github.ts) — Contents API wrapper. Read-modify-write per
  file using SHA for conflict detection. Includes `loadBatchState` /
  `commitBatchState` helpers ([github.ts:882-948](src/github.ts#L882-L948))
  used by `/confirm` to load all five JSONs once and only re-PUT the dirty
  ones.
- [identify.ts](src/identify.ts) — `/identify` vision call. Sends the photo
  (re-downloaded from Telegram by file_id) + a compact rollup context
  (zones + existing plants + region/season) to Gemini, which returns 1–3
  candidate IDs. Each is turned into a ready-to-ingest canonical caption
  (existing plant → reuse its shortCode; new → blank code to auto-generate)
  and surfaced as a numbered list of `/pick N` commands.
- [jobs.ts](src/jobs.ts) — KV-backed job queue. Job kinds: `ask` (any
  Gemini turn — `/ask` or `/resp`), `confirm` (chunked batch apply),
  `identify` (vision ID; stores `pending:identify:{user}` for `/pick`), and
  the two `/reassess` phases — `reassess` (resolve free text → pair + note,
  stores `pending:reassess:{user}` for `/confirm`) and `reassess-gen`
  (grounded regeneration after `/confirm`).
  `runJob` for `ask` jobs sends the model's reply, and if the model
  emitted proposals, stores them at `pending:do:{userId}` in KV and appends
  a numbered list with `/confirm` instructions. `processJobBatch` is the
  JOBS queue consumer: it loads the body from KV, runs it, re-enqueues
  partial `/confirm` jobs, and retries a failure once (30 s delay) before
  notifying the user.
- [ask.ts](src/ask.ts) — single propose-or-answer entry point used by
  `/ask` and `/resp`. Sends the rollup as the system prompt on every call
  (no explicit context cache; Gemini's implicit caching discounts the
  repeated prefix). Exposes two tools: `get_species(fullName)` for on-demand species lookups,
  and `propose_commands(commands[])` for any change suggestion. Returns
  `{ reply, thread, proposals }`; proposals are filtered against an
  `ALLOWED_VERBS` allowlist before being surfaced.
- [batch.ts](src/batch.ts) — applies a `/confirm`'d batch in 25-command
  chunks. Mutations run in-memory against a shared `BatchState`; only dirty
  files are committed at chunk end. Partial state stays in the job queue and
  resumes next tick.
- [execute.ts](src/execute.ts) — per-command executor used by `batch.ts`:
  parses a single mutating slash command and applies it against an
  in-memory batch state, returning a one-line reply. The mutating verbs
  here are exactly the `ALLOWED_VERBS` set in `ask.ts`.
- [analyze.ts](src/analyze.ts) — background ecological-analysis worker.
  Streams Gemini with the `googleSearch` tool, processing up to 5 plant-zone
  pairs per tick. Entry: [analyze.ts:461-584](src/analyze.ts#L461-L584).
  Also backs `/reassess`: `resolveReassessTarget` is a cheap, non-grounded
  call that maps the user's plain-English request to one specimen+zone pair
  plus a concise note; after the user `/confirm`s, `generateReassessment`
  re-runs the grounded single-pair analysis with that note woven in and
  persisted on the entry's internal `note` field (omitted from the public
  frontend type). Both phases run as `reassess` / `reassess-gen` jobs on the
  general [jobs.ts](src/jobs.ts) queue, not the bulk `analyze:queue`, so a
  reassessment never collides with an in-progress `/analyze` run.
- [telegram.ts](src/telegram.ts) — `sendMessage` chunking (4096-char limit),
  photo download via `getFile`, Markdown escaping.
- [validation.ts](src/validation.ts) — `shortCode` / `zoneCode` regex
  (`^[A-Za-z0-9][A-Za-z0-9 _-]{0,63}$`). Blocks path traversal and control
  chars.
- [help.ts](src/help.ts) — full command reference, also embedded into the
  shared `/ask` system prompt (which `/resp` reuses).
- [types.ts](src/types.ts) — `Env` plus all data-model types.

---

## 4. Key flows

### 4.1 Photo upload

```mermaid
sequenceDiagram
    participant U as User
    participant TG as Telegram
    participant W as Worker (fetch)
    participant GH as GitHub

    U->>TG: photo + caption
    TG->>W: webhook POST
    W->>W: auth (secret + chat + user)
    W-->>TG: 200 OK
    Note over W: ctx.waitUntil
    W->>W: parse caption, inherit fields
    W->>TG: getFile / download bytes
    W->>GH: PUT public/images/<file>
    W->>GH: GET pics.json (sha)
    W->>GH: PUT pics.json (sha + new entry)
    W->>TG: sendMessage "saved as #seq"
```

Unidentified plants get a temporary `unid-{seq}` shortCode until BioCLIP runs
on the static-site side and the user runs `/accept`.

### 4.2 `/ask` (or `/resp`) → `/confirm` (the chunked-batch path)

Both `/ask` and `/resp` enqueue a `kind=ask` job. Whenever the model calls
the `propose_commands` tool, the reply is followed by a numbered list the
user can run with `/confirm`. A `/resp` follow-up can produce a fresh
proposal that replaces the pending one.

```mermaid
sequenceDiagram
    participant U as User
    participant W as Worker
    participant KV as KV
    participant GEM as Gemini
    participant GH as GitHub

    U->>W: /ask tag every tomato as edible
    W->>KV: enqueue job(kind=ask)
    W-->>U: "queued"

    Note over W: JOBS queue consumer
    W->>KV: load job body
    W->>GEM: generateContent(propose_commands tool available)
    GEM-->>W: text + propose_commands(["/addtag ...", ...])
    W->>KV: pending:do:{user} = proposals
    W->>KV: thread:{user} = conversation history
    W->>U: model reply + numbered list

    U->>W: /confirm 1-12
    W->>KV: enqueue job(kind=confirm)
    W-->>U: "queued"

    Note over W: JOBS queue consumer (one invocation per chunk)
    W->>KV: load job, next chunk (25 cmds)
    W->>GH: loadBatchState (5 GETs)
    loop in-memory mutations
      W->>W: apply each command
    end
    W->>GH: commitBatchState (only dirty files)
    alt more chunks
      W->>KV: status=partial, nextIndex
    else done
      W->>KV: remove job
      W->>U: final summary
    end
```

The chunked design keeps each tick's GitHub I/O to roughly **6 GETs + ≤5 PUTs**
regardless of batch size, staying well under the 50-subrequest budget. Without
this, a 25-command batch would issue ~150 subrequests and fail.

### 4.3 `/ask` with Gemini context caching

```mermaid
sequenceDiagram
    participant U as User
    participant W as Worker
    participant KV as KV (ASK_CACHE)
    participant GH as GitHub
    participant GEM as Gemini

    U->>W: /ask question
    W->>KV: enqueue
    W-->>U: "thinking…"

    Note over W: JOBS queue consumer
    W->>GH: GET rollup.min.json
    W->>GEM: generateContent(system prompt = rollup, tools)
    opt model calls get_species
      GEM->>W: get_species("Viola sororia")
      W->>GH: GET species.json
      W-->>GEM: entry contents
    end
    opt model calls propose_commands
      GEM->>W: propose_commands([{ command, rationale }, ...])
      W->>W: sanitize against ALLOWED_VERBS
      Note over W: surfaced after the reply<br/>and stored at pending:do:{user}
    end
    GEM-->>W: answer + tokens
    W->>U: answer + cost line + (optional) numbered list
```

Every call declares both `get_species` and `propose_commands`, so a `/ask`
turn can both look something up *and* propose changes in the same response.
There is no explicit context cache: on sporadic use its hourly storage fee
cost more than it saved, and Gemini's implicit caching already discounts the
repeated system-prompt prefix.

### 4.4 Cron tick

```mermaid
flowchart TD
    Cron[scheduled handler] --> Lock{acquire<br/>analyze lock}
    Lock -- yes --> Analyze[processAnalyzeTick<br/>≤5 pairs]
    Lock -- no --> Skip[skip - prev tick still running]
    Analyze --> Done
```

The cron only drains `/analyze`; other jobs run on the JOBS queue.

### 4.5 `/identify` → `/pick`

A photo captioned `/identify [hint]` enqueues a `kind=identify` job (the
Gemini call must stay off the webhook path). The cron tick re-downloads the
image by Telegram `file_id`, asks Gemini for up to 3 IDs, and stores the
candidates + `file_id` at `pending:identify:{user}` (1 h TTL). The reply is
a numbered list, each option ending in a `/pick N` command. `/pick N`
re-downloads the same photo by `file_id` and runs it through the *exact*
normal-upload path (`ingestPlantPhoto`) with the chosen caption, so an
identified pic is committed identically to a hand-captioned one. `/cancel`
drops the options; a failed `/pick` (bad zone, GitHub conflict) leaves the
others pickable.

---

## 5. Failure & retry

- **Job failure:** the queue message is retried once after 30 s
  (`message.attempts`); after the second failure the job is removed and the
  user is notified. Errors are logged via
  `console.error` and surfaced in Telegram replies as a one-line summary.
- **GitHub conflict:** any 409/422 from Contents API surfaces as a job retry —
  the next tick re-reads the SHA. There is no merge logic; last writer wins
  per file.
- **Gemini error:** treated like a job failure (retried twice). Quota errors
  bubble up to the user.
- **Telegram send failure:** logged and dropped; the GitHub mutation is
  authoritative regardless of whether the reply was delivered.

---

## 6. Why this shape

A few design choices worth calling out:

- **GitHub as the database.** The static site reads JSON straight from the
  repo, so writing through GitHub gives us free history, free CDN-cached
  reads, and zero database to operate. The cost is per-file
  read-modify-write; the batch-state helpers absorb that cost for `/confirm`.
- **KV-as-queue + cron.** A real queue would be cleaner, but Free-tier KV +
  `* * * * *` is sufficient for this volume (a handful of jobs per day) and
  keeps us on a single binding.
- **Subrequest budget drives chunk size.** 25 commands per chunk is empirical
  — it leaves headroom under 50 subrequests per invocation even when the
  agent calls `get_species` mid-batch.
- **No explicit context cache.** It was removed in favor of Gemini's
  implicit caching, which needs no storage fee or cache bookkeeping in KV.
