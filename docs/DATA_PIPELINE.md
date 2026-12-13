# Data pipeline

All data lives in `public/data/` as JSON committed to this repo. The Telegram worker
writes entries; a GitHub Action (`.github/workflows/compute-metadata.yml`) enriches
them whenever `pics.json`, `plants.json` or `zone_pics.json` changes, then commits the
results and triggers a site rebuild.

Every step is incremental: it only fills in what is missing, so re-runs are cheap.
Third-party failures (404s, rate limits) are caught and never fail the build.

## Image metadata

`scripts/compute-image-metadata.py` backfills per-image fields:

| Field | Stored in | Used for |
|---|---|---|
| `width`, `height` | `pics.json` | Layout placeholders before images load |
| `phash` | `pic-metadata.json` | DCT perceptual hash; the **duplicates** sort surfaces near-identical photos |
| `dominantColors` | `pic-metadata.json` | Three main CIELAB colors (k-means); the **color** sort and image placeholders |

## Species enrichment

Each unique `fullName` gets an entry in `species.json`, keyed by slug. Each source
records itself in the entry's `sources` list, so it is queried only once per species.

| Source | Adds |
|---|---|
| [GBIF](https://www.gbif.org/) | Taxonomy (kingdom to species) and English vernacular names |
| [POWO (Kew)](https://powo.science.kew.org/) | Native range, where GBIF falls short |
| [Wikipedia](https://en.wikipedia.org/) | Lead section as the description, using the base species name |
| [iNaturalist](https://www.inaturalist.org/) | Local observation counts, vernacular names, and monthly phenology (flowering, fruiting, leaf-out, fall color), from Minnesota first and the US as a fallback |
| [Wikidata](https://www.wikidata.org/) | Link to the species' Wikidata item |
| [NatureServe](https://explorer.natureserve.org/) | Global and Minnesota conservation status |

Higher taxa (kingdom through genus) are collected into `taxa.json` with Wikipedia
descriptions. `scripts/build-rollup.py` then writes `rollup.min.json`, the compact
summary of every plant, zone and photo that the bot's agent reads.

## BioCLIP embeddings and classification

[`imageomics/bioclip-2`](https://huggingface.co/imageomics/bioclip-2) is a vision model
trained on the Tree of Life dataset. It groups species, families and plant forms far
better than general-purpose vision models. `scripts/compute-embeddings.py` runs it once
per new image and keeps two results:

1. **Embedding:** a 768-dimension unit vector in `embeddings.json`, used by the
   similarity sort.
2. **Species prediction:** the same features scored against `pybioclip`'s Tree of Life
   species embeddings. The best match is written to the photo's record in `pics.json`
   as `bioclipSpeciesId`, `bioclipCommonName` and `bioclipScore`.

The site compares each prediction with the recorded species and flags matches, shared
genera and contradictions. Model weights and classifier assets are cached between
Action runs.

## Ecological fit analyses

Analyses from the bot's `/analyze` command (see
[TELEGRAM_BOT.md](TELEGRAM_BOT.md#ecological-fit-analyze)) are stored in
`ai_analysis.json`: one entry per organism and zone pair, with a verdict, the prose
analysis and grounded source URLs.
