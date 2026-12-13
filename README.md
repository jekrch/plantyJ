# PlantyJ :seedling:

![Version](https://img.shields.io/badge/version-1.0-blue)
[![Tests](https://img.shields.io/github/actions/workflow/status/jekrch/plantyJ/test.yml?branch=main&label=tests)](https://github.com/jekrch/plantyJ/actions/workflows/test.yml)
[![Deploy](https://img.shields.io/github/actions/workflow/status/jekrch/plantyJ/deploy-frontend.yml?branch=main&label=deploy)](https://github.com/jekrch/plantyJ/actions/workflows/deploy-frontend.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

An agentic garden journal, live at [plantyj.com](https://plantyj.com).

Photos and short prompts sent to a Telegram bot become a browsable catalog of the plants
and animals around our house in Minneapolis. The bot can identify species, answer
questions about the collection, and draft changes, but nothing is written until someone
types `/confirm`. Everything else (taxonomy, native range, seasonality, conservation
status, image similarity) is filled in automatically.

![The wall view: a masonry grid of garden photos grouped by month](docs/screenshots/wall.jpg)

| Tree | Web |
|---|---|
| ![Taxonomy tree from kingdom to species, with a thumbnail on each leaf](docs/screenshots/tree.jpg) | ![Force-directed graph of ecological relationships between plants and animals](docs/screenshots/web.jpg) |

## Features

- **Five views.** A photo wall, a taxonomy tree, a web of ecological relationships
  (pollinators, host plants, predators and prey), and spotlights for a single plant or
  zone
- **Sorting and filters.** Sort by date, dominant color, BioCLIP visual similarity or
  near-duplicates; filter by plant, zone, tag, contributor, conservation status and
  ecological fit
- **Species details.** Pulled automatically from GBIF, POWO, Wikipedia, iNaturalist,
  Wikidata and NatureServe
- **BioCLIP.** Image embeddings and a species prediction for every photo, flagged when
  it disagrees with the recorded identification
- **Telegram agent.** Add photos, identify species, ask questions and propose bulk
  edits, powered by Gemini
- **Ecological fit analyses.** A short write-up and `GOOD`, `BAD` or `MIXED` verdict for
  each plant in its zone, grounded in web search with cited sources
- **Bring your own garden.** Visitors can keep their own journal in Google Drive and
  publish it

## Using the bot

A photo with a caption is the whole upload. Only the short code is required, and blank
fields carry over from the plant's last entry:

```text
tmt-c // Solanum lycopersicum 'Cherokee Purple' // Cherokee Purple Tomato // Front Bed 1 (fb1) // edible // first ripe fruit
```

Questions and edits are plain English. When an answer implies a change, the bot drafts
the commands and waits:

```text
/ask which plants are native to MN but missing the mn tag?
/confirm 1 3
```

See the [Telegram bot guide](docs/TELEGRAM_BOT.md) for every command.

## How it works

```text
Telegram → Cloudflare Worker → GitHub repo → GitHub Actions → GitHub Pages
```

There is no database. The worker parses each message and commits images and JSON to this
repo through the GitHub API. A GitHub Action enriches new entries with image metadata,
species data and BioCLIP embeddings, then the static site rebuilds. Every change to the
garden is a commit, so the full history is in `git log`.

## Documentation

| Doc | Covers |
|---|---|
| [Site guide](docs/SITE_GUIDE.md) | Views, the info drawer, stats, sorting and filters |
| [Telegram bot guide](docs/TELEGRAM_BOT.md) | Caption format and every bot command |
| [Data pipeline](docs/DATA_PIPELINE.md) | Image metadata, species enrichment and BioCLIP |
| [Agent](docs/AGENT.md) | How the agent reads the garden and proposes changes |
| [Worker design](docs/WORKER_DESIGN.md) | Worker triggers, storage and key flows |
| [Worker setup](worker/README.md) | Deploying the worker: secrets, KV and queues |

## Project layout

| Path | Contents |
|---|---|
| `src/` | React frontend |
| `worker/` | Cloudflare Worker: Telegram webhook, Gemini agent, GitHub writes |
| `scripts/` | Python enrichment (metadata, species sources, BioCLIP) and the prerender step |
| `public/data/` | The journal itself: plants, photos, zones, species, relationships and analyses |
| `public/images/` | Photos, one folder per plant short code |
| `.github/workflows/` | Tests, metadata enrichment, and frontend and worker deploys |

## Development

Requires [Bun](https://bun.sh).

```bash
bun install
bun run dev     # dev server
bun test        # unit tests
bun run build   # production build
```

The metadata scripts in `scripts/` need Python 3.11 and `scripts/requirements.txt`.

## Stack

| Layer | Tools |
|---|---|
| Frontend | React, TypeScript, Tailwind, Vite |
| Bot | Cloudflare Workers, Gemini |
| Data processing | Python, PyTorch, OpenCLIP, pybioclip, scikit-image |
| Storage and hosting | JSON and images in Git, served by GitHub Pages |

## License

[MIT](LICENSE)
