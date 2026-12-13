# Telegram bot guide

The journal is edited entirely through a Telegram bot. Photos with a caption become
entries on the site, and slash commands edit, query, identify and analyze the
collection.

For deployment, environment variables and the full command list, see
[worker/README.md](../worker/README.md). For how the agent is built, see
[AGENT.md](AGENT.md) and [WORKER_DESIGN.md](WORKER_DESIGN.md).

## Captions

Captions are `//` delimited. Only `shortCode` is required:

```text
shortCode // fullName // commonName // Zone Name (zoneCode) // tags // description
```

The first time you register a plant and zone:

```text
tmt-c // Solanum lycopersicum 'Cherokee Purple' // Cherokee Purple Tomato // Front Bed 1 (fb1) // edible,heirloom // first ripe fruit
```

Once the plant and zone are known, blank fields are inherited from the most recent
entry for that plant:

```text
tmt-c // // // fb1 // // sizing up nicely
```

If the plant hasn't moved zones, the bare code is enough:

```text
tmt-c
```

To declare a new zone, put its code in parentheses after the display name:
`Front Bed 1 (fb1)`. To reuse an existing zone, write only the code: `fb1`.

## Editing entries

Each entry gets a numeric `seq` ID when it is created.

| Command | Effect |
|---|---|
| `/delete {seq}` | Remove an entry and its image |
| `/update {seq} {field} {value}` | Edit `shortCode`, `fullName`, `commonName`, `zoneCode`, `zoneName`, `tags` or `description` |
| `/help` | Usage, plus every known plant `shortCode` and `zoneCode` |

## Questions (`/ask`, `/resp`)

Ask anything about the journal in plain English:

```text
/ask which plants are native to MN but missing the mn tag?
/ask what zones don't have a zone pic yet?
/ask I want to post a robin photo to the maple zone. What's the caption?
```

`/resp` continues the last `/ask` thread; a new `/ask` starts a fresh one.

```text
/resp what about animals?
/resp actually, just list the zone codes
```

The bot answers from a precomputed rollup of every plant, zone and photo. Both commands
take a suffix that picks the model for that turn:

| Command | Model |
|---|---|
| `/ask1`, `/resp1` | `gemini-3.5-flash-lite` |
| `/ask2`, `/resp2` | `gemini-3.8-flash` |
| `/ask`, `/ask3`, `/resp3` | `gemini-4-argon` (default) |

Each reply includes an approximate token count and cost.

## Proposed changes (`/confirm`)

When an answer implies a change, the bot also drafts a numbered list of bot commands.
You can ask for a change directly or let one fall out of a question:

```text
/ask tag every tomato as edible
/ask which orphan pics are in the maple zone?
/resp also any in the side bed?
```

The agent never runs anything itself, and it can only propose commands from an
allowlist (`ALLOWED_VERBS` in `worker/src/ask.ts`): `/addtag`, `/removetag`, `/update`,
`/merge`, `/accept`, `/annotate`, `/addzone`, `/renamezone`, `/deletezonepic`,
`/delete`, `/deleteannotation`, `/remove`, `/restore`, `/relate`, `/unrelate` and
`/reltype`. It never proposes `/deletezone`; run that by hand.

| Command | Effect |
|---|---|
| `/confirm` | Run every proposal from the most recent turn |
| `/confirm 1 3` | Run only the listed proposals (space or comma separated) |
| `/cancel` | Drop the pending list |

Proposals expire after an hour and are replaced by the next turn that drafts a new set.
Confirmed commands run in chunks of 25 to stay within Cloudflare and GitHub API limits,
and the bot posts a summary when the batch finishes.

## Identifying a photo (`/identify`, `/pick`)

Send a photo with the caption `/identify`, optionally with a hint:

```text
/identify
/identify shrub in fb1, maybe a viburnum
```

Gemini 3.8 Flash looks at the image alongside the rollup of existing plants and zones,
the location (Minneapolis, MN, USDA zone 4b/5a) and the current date, so seasonality
counts toward plausibility. A hint is treated as a strong signal for both species and
zone. Long requests move to the job queue so the webhook never blocks.

The bot replies with up to three candidates, most likely first. Each has a common and
scientific name, a `high`, `medium` or `low` confidence, a one-line note on the
features it used, and a ready-to-use caption. The caption reuses the `shortCode` of an
existing plant when the photo matches one; otherwise it drafts a new plant and the
`shortCode` is generated from the species name.

| Command | Effect |
|---|---|
| `/pick 2` | Save the photo with option 2's identification |
| `/cancel` | Discard the options |

Options expire after an hour. If nothing fits, the bot says why and suggests a clearer
photo, a better hint, or posting it as unidentified (`id // {zoneCode}`).

## Ecological fit (`/analyze`)

For every plant or animal and zone pair, the bot can write a short ecological-niche
analysis grounded in Google Search, with a `GOOD`, `BAD` or `MIXED` verdict. Cited
URLs are checked against the search results the model actually used. Jobs go through
Gemini's Batch API to keep cost down, so submitting and loading are separate steps.

| Command | Effect |
|---|---|
| `/analyze` | Submit a batch for every pair without an analysis |
| `/analyze {zoneCode}` | Same, limited to one zone (the full rollup still informs it) |
| `/analyze-load` | Check the pending job; when done, validate references and commit |
| `/analyze-attach {jobName}` | Reattach to an existing batch if the KV pointer was lost |

Results are committed to `public/data/ai_analysis.json` and shown on the site (see
[SITE_GUIDE.md](SITE_GUIDE.md#ecological-fit)).
