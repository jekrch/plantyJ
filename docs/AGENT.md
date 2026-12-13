---
layers: explain
---

# The PlantyJ agent edits the garden only through confirmed commands

Design doc · worker/ · Layers: overview · explanation · reference

## A Telegram chat is the agent's only front door

Two gardeners talk to a Telegram bot. Every message reaches one Cloudflare Worker, which checks that it came from Telegram, from the allowed chat and from an allowed user, acknowledges it at once, and handles it in the background. Plain commands such as `/addtag` edit the garden directly. Commands that need a model (`/ask`, `/resp`, `/identify`, `/reassess`, `/analyze`) go through the agent described below.

<details>
<summary>Explanation</summary>

> <br>
>
> The webhook compares the `X-Telegram-Bot-Api-Secret-Token` header against `WEBHOOK_SECRET` in constant time, then drops anything not from `TELEGRAM_ALLOWED_CHAT_ID` or not from a user in `ALLOWED_USER_IDS`. The allowlist fails closed: an unset list admits no one. Rejected messages get no reply, so a stranger in the chat learns nothing.
>
> The 200 goes back before any work starts, because Telegram retries a webhook that takes too long, and a retried `/ask` would run the model twice. The real handling runs inside `ctx.waitUntil`[^waituntil]. Text goes to an ordered list of regex handlers, where the first match wins; a message with no text is treated as a photo.
>
> <br>

</details>

<details>
<summary>Reference</summary>

> <br>
>
> | Entry point | Trigger | What it runs |
> |---|---|---|
> | `fetch` | Telegram webhook POST | auth, then `handleTextCommand` or `handlePhotoMessage` |
> | `queue` | `plantyj-jobs` Cloudflare Queue | `processJobBatch`: one job per invocation |
> | `scheduled` | cron, every minute | `processAnalyzeTick`, plus a one-time drain of the old KV job list |
>
> Files: `worker/src/index.ts` (auth, routing), `commands/index.ts` (handler table), `commands/session.ts` (the agent commands), `photos.ts` (photo captions, `/identify`, photo `/ask`).
>
> <br>

</details>

## The agent reads the whole garden from a precomputed rollup

When someone asks a question, the agent doesn't query the repo. It sends Gemini one long system prompt holding the bot's command reference and the entire garden as a compact, plant-centric JSON summary called the rollup[^rollup]. The model answers from that. The rollup is rebuilt by CI after each data change, so the agent sees an edit only once that build and deploy have finished, usually a few minutes later.

<details>
<summary>Explanation</summary>

> <br>
>
> `scripts/build-rollup.py` folds `pics.json`, `plants.json`, `zones.json`, `annotations.json` and `relationships.json` into one plant-keyed structure: each plant's names, tags, per-zone notes and removed flags, its pics newest-first, and the relationship graph as compact edge tuples. The `compute-metadata` workflow runs it on every push that touches those files and commits `rollup.min.json`; the site deploy then publishes it.
>
> The worker fetches it from `plantyj.com/data/rollup.min.json` with a 60-second edge cache, so a burst of questions costs one origin fetch. The system prompt also bakes in fixed context: Minneapolis, USDA zone 4b/5a, clay/loam soil, and a preference for natives, edibles and medicinals.
>
> The prompt is kept byte-identical between calls so Gemini's implicit cache[^implicit] can discount it. That is why a user's `/askstyle` preference is prepended to the question rather than the system prompt. An explicit context cache was tried and removed: at a few questions a day its hourly storage fee cost more than it saved.
>
> <br>

</details>

<details>
<summary>Reference</summary>

> <br>
>
> Rollup schema, as the system prompt describes it to the model:
>
> ```text
> zones[]:  { code, name?, hasZonePic?, description? }
> plants[]: { shortCode, fullName?, commonName?, variety?, kind?, tags?, description?,
>             byZone?: { <zoneCode>: { tags?, description?, removed? } },
>             pics[]: { seq, zone?, tags?, description?, at? },
>             picCount, zonesSeen[], lastSeenAt?, firstSeenAt? }
> orphanPics[]: pics whose shortCode no longer maps to a plant
> relationships: { types[]: { id, name, description, directional },
>                  edges[]: [id, typeId, fromCode, toCode, "f"|"b"|"u"|null] }
> ```
>
> Fields marked `?` are omitted when empty; dates are `YYYY-MM-DD`; `kind` is omitted when it is `plant`. The file is about 50 KB. The web app's copy-paste AI helpers (`src/data/relationshipAI.ts`, `analysisAI.ts`) build the same shape client-side, so both surfaces reason over the same data.
>
> <br>

</details>

## Two tools let it look things up and propose changes

The model can call two tools, for up to three rounds per question. `get_species` fetches a plant's taxonomy, native range and Wikipedia text when the rollup isn't enough. `propose_commands` hands back a list of slash commands, each with a one-line reason. The model has no tool that writes anything. Its proposals are filtered against a fixed allowlist of verbs, and whatever survives is shown to the user as a numbered list.

<details>
<summary>Explanation</summary>

> <br>
>
> `answerQuestion` in `ask.ts` calls `generateContent` with both tools declared, so one turn can look something up and propose changes. When the model calls tools, the worker answers each call and loops. `get_species` slugifies the name and reads one entry out of `species.json`. `propose_commands` is answered with "Recorded N proposal(s). Reply with a short plain-text summary", which prompts the model to finish in prose instead of calling more tools.
>
> The loop stops when a response has no tool calls or on the fourth model call, whichever comes first. If the model calls `propose_commands` more than once, the last call wins.
>
> Sanitizing is strict but shallow. A proposal survives if it is a string starting with `/`, its first word is an allowed verb, and it isn't a duplicate. Arguments aren't checked here; that happens when the command runs. The system prompt adds rules the code can't enforce: never invent seq numbers or codes, don't propose no-ops, use `//` as the separator for codes with spaces, create a relationship type with `/reltype` before using it in `/relate`.
>
> Usage from every round, thinking tokens included, is summed into one cost line appended to the reply.
>
> <br>

</details>

<details>
<summary>Reference</summary>

> <br>
>
> Allowed verbs (`ALLOWED_VERBS` in `ask.ts`):
>
> `/addtag` `/removetag` `/update` `/merge` `/accept` `/annotate` `/addzone` `/renamezone` `/deletezonepic` `/delete` `/deleteannotation` `/remove` `/restore` `/relate` `/unrelate` `/reltype`
>
> `/deletezone` is deliberately left out: the model may recommend it in prose, but a person has to type it.
>
> | Model alias | Model | Used by |
> |---|---|---|
> | `/ask1`, `/resp1` | `gemini-3.5-flash-lite` | cheap questions |
> | `/ask2`, `/resp2` | `gemini-3.8-flash` | balanced |
> | `/ask`, `/ask3` | `gemini-4-argon` | default |
> | fixed | `gemini-3.8-flash` | `/identify`, photo `/ask`, `/analyze`, `/reassess` |
>
> <br>

</details>

## Nothing changes until a person types /confirm

Proposals are saved per user for an hour. The user replies `/confirm` to run them all, `/confirm 1 3` to run some, or `/cancel` to drop them, and the next turn that proposes anything replaces the list. This is the agent's one safety property: the model suggests, and a person decides.

<details>
<summary>Explanation</summary>

> <br>
>
> `runJob` saves the sanitized list under `pending:do:{userId}` with a one-hour TTL and appends the numbered list and instructions to the model's reply. It also saves the full conversation under `thread:{userId}` for `/resp`.
>
> `/confirm` is shared by several flows, so it checks for pending work in a fixed order. A pending photo entry from photo `/ask` comes first, since it's the most recent deliberate act. Then the proposal list, then a resolved `/reassess` target. For a proposal list, it resolves the selection to command strings, enqueues one `confirm` job and deletes the pending list straight away, so a second `/confirm` can't run it twice.
>
> The commands the user confirms are exactly the strings they saw. Nothing is regenerated between seeing and running them.
>
> <br>

</details>

<details>
<summary>Reference</summary>

> <br>
>
> | KV key (`ASK_CACHE`) | Holds | TTL |
> |---|---|---|
> | `pending:do:{user}` | proposal list from `/ask` / `/resp` | 1 h |
> | `pending:specimen:{user}` | caption proposed from a photo `/ask` | 1 h |
> | `pending:identify:{user}` | up to 3 `/identify` candidates for `/pick` | 1 h |
> | `pending:reassess:{user}` | resolved `/reassess` target and note | 1 h |
> | `thread:{user}` | `/resp` conversation history and model | none |
> | `style:{user}` | `/askstyle` text | none |
> | `ratelimit:ask:{user}:{day}` | daily LLM call count | 24 h |
> | `cost:day:*`, `cost:month:*` | spend ledger | 95 d / 400 d |
> | `job:*`, `jobdone:*` | oversized jobs, delivery markers | 2 d |
> | `analyze:*` | `/analyze` queue, run state, lock | 7 d / 240 s |
>
> <br>

</details>

## Confirmed commands run in chunks against the GitHub repo

The garden's database is a set of JSON files in the site's GitHub repo. A confirmed batch runs 25 commands at a time: each chunk reads every data file once, applies its commands in memory, writes back only the files that changed, and hands the rest to a fresh invocation. When the last chunk is done, the user gets one summary with a line per command. The commit then sets off CI, which rebuilds the rollup.

<details>
<summary>Explanation</summary>

> <br>
>
> The chunk size comes from Cloudflare's 50-subrequest[^subrequest] limit per invocation. Applying commands one at a time would cost about six GitHub calls each. Loading six files and writing at most six makes a chunk cost about the same however many commands it holds, plus two calls per image it deletes.
>
> `applyCommand` in `batch.ts` parses each command string again, the same text a person could type, and runs it against the shared `BatchState`, marking files dirty. Codes are checked against `^[A-Za-z0-9][A-Za-z0-9 _-]{0,63}$` so a model-written code can't reach a path. A command that fails to parse or validate is reported as FAIL in the summary; the others still run.
>
> `commitBatchState` writes files one after another, not in parallel. Each Contents API PUT is its own commit on `main`, and parallel PUTs race GitHub's branch-ref compare-and-swap and fail with 409. Zones and plants are written before the pics that point at them. If a write fails after an earlier one landed, a `PartialCommitError` stops the job without a retry, because a retry would apply the landed half twice. The user is told which commands may be half-saved.
>
> A commit that touches files the metadata workflow watches gets `[skip-deploy]`, because that workflow commits again and deploys afterwards. A relationships-only commit deploys directly.
>
> <br>

</details>

<details>
<summary>Reference</summary>

> <br>
>
> | File | Written by |
> |---|---|
> | `public/data/pics.json` | photo ingest, `/update`, `/delete`, `/accept`, `/merge`, `/addtag` on a seq |
> | `public/data/plants.json` | photo ingest, `/update`, `/merge` |
> | `public/data/zones.json` | `/addzone`, `/renamezone` |
> | `public/data/zone_pics.json` | zone photos, `/deletezonepic` |
> | `public/data/annotations.json` | `/annotate`, plant- and zone-level `/addtag`, `/remove`, `/restore` |
> | `public/data/relationships.json` | `/relate`, `/unrelate`, `/reltype` |
> | `public/data/ai_analysis.json` | `/analyze`, `/reassess` |
>
> Chunk size: `CONFIRM_CHUNK_SIZE = 25` in `commands/keys.ts`.
>
> <br>

</details>

<details>
<summary><code>code</code></summary>

> <br>
>
> <!-- dd:code worker/src/batch.ts#runBatch -->
> ```ts
> export async function runBatch(
>   env: Env,
>   commands: string[],
>   commitMessage: string,
> ): Promise<BatchRunResult> {
>   const state = await loadBatchState(env);
>   const results: ExecResult[] = [];
>   for (const cmd of commands) {
>     try {
>       results.push(applyCommand(state, cmd));
>     } catch (err) {
>       const msg = err instanceof Error ? err.message : "unknown error";
>       results.push(fail(msg));
>     }
>   }
>   const { jsonWrites, imagesDeleted } = await commitBatchState(env, state, commitMessage);
>   return { results, jsonWrites, imagesDeleted };
> }
> ```
> <!-- /dd:code -->
>
> ```ts
> export async function runBatch(
>   env: Env,
>   commands: string[],
>   commitMessage: string,
> ): Promise<BatchRunResult> {
>   const state = await loadBatchState(env);
>   const results: ExecResult[] = [];
>   for (const cmd of commands) {
>     try {
>       results.push(applyCommand(state, cmd));
>     } catch (err) {
>       const msg = err instanceof Error ? err.message : "unknown error";
>       results.push(fail(msg));
>     }
>   }
>   const { jsonWrites, imagesDeleted } = await commitBatchState(env, state, commitMessage);
>   return { results, jsonWrites, imagesDeleted };
> }
> ```
>
> <br>

</details>

## Slow model calls move from the webhook to a queue

Each model call first runs on the webhook path with a 10-second limit, so a quick answer arrives at once. A slower one is handed to a Cloudflare Queue, the user is told it's queued, and the answer arrives a little later. The queue runs one job at a time, retries a failed job once, and tells the user if it still fails. Batch `/confirm` always goes straight to the queue.

<details>
<summary>Explanation</summary>

> <br>
>
> `runOrEnqueue` races the job against a 10-second timer, sized to leave room inside the roughly 30-second `waitUntil` window to enqueue and reply. A timed-out inline run can't be cancelled, so it carries on and Gemini bills its tokens. It can't act on its result, though. Every job calls `claim()` before its first side effect (a reply, a KV write or a commit), and `claim()` throws once the run has been abandoned. If the timer fires after the claim, the inline run is allowed to finish instead of being queued.
>
> Queue delivery is at-least-once. A job that reaches a final outcome is marked finished in KV, and a redelivery of a finished job is acknowledged without running. Messages cap at 128 KB, so a job over 100 KB (a long `/resp` history) is parked in KV and the message carries only a pointer. If that KV read misses, usually because a write in another region hasn't propagated yet, the pointer is re-sent after 90 seconds, at most twice.
>
> A thrown error is retried once after 30 seconds. `max_retries = 2` in `wrangler.toml` allows one more delivery than that, so a job killed without throwing (CPU limit, eviction) still produces a failure message.
>
> <br>

</details>

<details>
<summary>Reference</summary>

> <br>
>
> | Constant | Value | File |
> |---|---|---|
> | `INLINE_TIMEOUT_MS` | 10 000 | `jobs.ts` |
> | `MAX_ATTEMPTS` | 2 | `jobs.ts` |
> | `RETRY_DELAY_SECONDS` | 30 | `jobs.ts` |
> | `MAX_INLINE_JOB_BYTES` | 100 000 | `jobs.ts` |
> | `REF_MISS_DELAY_SECONDS` / `MAX_REF_MISSES` | 90 / 2 | `jobs.ts` |
> | queue `max_batch_size` / `max_concurrency` / `max_retries` | 1 / 1 / 2 | `wrangler.toml` |
>
> Job kinds: `ask` (covers `/ask` and `/resp`), `confirm`, `identify`, `describe` (photo `/ask`), `reassess`, `reassess-gen`.
>
> <br>

</details>

## Follow-ups continue the most recent conversation

`/resp` continues a conversation. It goes to whichever is the newest and narrowest context the user has open: a photo being described first, then a photo being identified, then the last `/ask` thread. Photo flows use a vision model and propose a ready-to-use caption. Picking one sends the photo through the same upload path as a hand-captioned photo.

<details>
<summary>Explanation</summary>

> <br>
>
> For an `/ask` thread, `/resp` reloads `thread:{userId}` and sends the full history plus the new question, so the model sees everything said so far. A new `/ask` starts a fresh thread. Threads have no TTL, so a thread can outlive its model; if the stored model has been retired, the thread continues on the default. `/resp1` to `/resp3` switch models mid-thread.
>
> A photo with `/identify [hint]` asks for up to three candidate IDs, each turned into a canonical caption. An existing plant keeps its short code; a new one is left blank so the ingest step generates one. `/pick N` downloads the photo again by its Telegram `file_id` and runs it through `ingestPlantPhoto`. A photo with `/ask {description}` works the same way, but the user says what it is and the model normalizes that into one caption for `/confirm`.
>
> A `/resp` aimed at a photo context ignores any model suffix and says so.
>
> <br>

</details>

## Background analysis uses grounded web search

`/analyze` queues every plant-and-zone pair for an ecological write-up. A one-minute cron works through five pairs per tick, asking Gemini with Google Search grounding for a verdict, an analysis and its sources, and saves the results to `ai_analysis.json`. `/reassess` redoes one pair in two steps. First the model works out which plant and zone the user means and drafts a note. Then, after `/confirm`, the grounded analysis runs again with that note.

<details>
<summary>Explanation</summary>

> <br>
>
> The cron takes a KV lock (`analyze:lock`, 240-second TTL), so a slow tick can't overlap the next one. It runs up to five pairs at once, streaming each response, and retries a stream that cuts off. It parses each JSON envelope leniently and prefers the URLs the model lists in `references` over raw grounding metadata.
>
> `/reassess` deliberately runs on the general job queue, not the `/analyze` queue, so it never collides with a bulk run. Phase one is a cheap, ungrounded call that resolves the user's description to one pair. Phase two is the grounded call. The note is saved on the entry but left out of the public frontend type.
>
> <br>

</details>

## Spend is capped per user and metered per call

Each user gets 100 model calls a day across `/ask`, `/resp`, photo `/ask` and `/reassess`. Every reply ends with its estimated cost and token counts, and `/cost` reports today's and this month's estimated spend. Prices are kept per model with effective dates, so a price change announced ahead of time takes effect without a redeploy.

<details>
<summary>Explanation</summary>

> <br>
>
> The estimate uses three rates per model: uncached input, implicit-cache reads and output (thinking tokens included). `recordCost` adds each call to day and month buckets in KV. A failure there is logged and never breaks the reply. The GCP invoice is the real number; these are estimates.
>
> The daily counter is a read-then-write in KV rather than an atomic increment, so two simultaneous calls can both pass at 99. At two users that's harmless.
>
> <br>

</details>

<details>
<summary>Reference</summary>

> <br>
>
> | Model | Input / cached / output, USD per 1M tokens | Scheduled change |
> |---|---|---|
> | `gemini-4-argon` | 2.00 / 0.10 / 10.00 | doubles to 4.00 / 0.20 / 20.00 on 2026-12-01 |
> | `gemini-3.8-flash` | 0.75 / 0.075 / 3.75 | doubles to 1.50 / 0.15 / 7.50 on 2027-01-01 |
> | `gemini-3.5-flash-lite` | 0.30 / 0.03 / 2.50 | none |
>
> Source: `MODEL_PRICING` in `ask.ts`.
>
> <br>

</details>

## A few things drift from the design notes

`docs/WORKER_DESIGN.md` predates the move to a Cloudflare Queue and the split of `commands.ts` and `github.ts` into folders, so some of its file references and flow descriptions are out of date. Two smaller gaps are in the code itself. `/identify` and its follow-ups don't count toward the daily cap. And `execute.ts` is no longer called by anything.

<details>
<summary>Explanation</summary>

> <br>
>
> In `WORKER_DESIGN.md`, sections 1 and 4.5 still describe identify and ask jobs running on the cron tick; only `/analyze` does now. Its links to `commands.ts` and `github.ts` with line numbers point at files that are now `commands/` and `github/` directories.
>
> `handleIdentify` in `photos.ts`, and the identify branch of `handleResp`, call `runOrEnqueue` without `checkAskRateLimit`, unlike every other model-backed entry point. `/analyze` is uncapped too, but it is a deliberate bulk run.
>
> `executeCommand` in `execute.ts` was the per-command executor before batching moved to `applyCommand` in `batch.ts`. Nothing imports it now, so it could be deleted.
>
> <br>

</details>

[^waituntil]: Cloudflare's way to keep a Worker running after it has returned its response, for up to about 30 seconds.
[^rollup]: `public/data/rollup.min.json`, a denormalized, plant-keyed summary of all the garden data files, built by `scripts/build-rollup.py`.
[^implicit]: Gemini's automatic discount on prompt tokens that repeat a recent request's prefix. It needs no setup and has no storage fee.
[^subrequest]: Any outbound fetch a Worker makes (GitHub, Gemini, Telegram, KV calls). The plan allows 50 per invocation.
