# Site guide

A tour of what [plantyj.com](https://plantyj.com) shows and how to navigate it. For
where the data comes from, see [DATA_PIPELINE.md](DATA_PIPELINE.md).

## Views

The header switcher has five views. Clicking a plant short code or zone name anywhere
in the app jumps to that plant or zone.

| View | Shows |
|---|---|
| **Wall** | Every photo in a masonry wall, grouped by month, with sorting and filters |
| **Tree** | The collection's taxonomy as an interactive tree |
| **Web** | Ecological relationships between plants and animals as a force-directed graph |
| **Zone** | One zone: a hero image and every plant and zone photo recorded there, newest first |
| **Plant** | One plant: a hero image and a strip of every other photo of it |

Plant and Zone pick their subject from a dropdown with previous and next buttons.

### Tree view

A phylogenetic tree built from GBIF taxonomy, with ranks (kingdom to species) as
columns. Leaves show a thumbnail and common name.

- Pan and zoom with the mouse wheel or by dragging
- Search by scientific name, common name or taxon
- Click a node for its photos and a link to the gallery filtered to that taxon
- Clicking a rank in the plant info drawer opens the tree at that node

### Web view

Each edge is a relationship such as host plant, pollinator, predator and prey, seed
disperser or nesting habitat, stored in `public/data/relationships.json`. Relationships
are added with the bot's `/relate` command, often proposed by the agent, and the
**Relationships** menu filters which types are shown.

## Plant info drawer

Opening the info drawer on a photo shows:

- **Identity and notes:** common name, scientific name, short code, description and tags
- **Photo timeline:** every other photo of the plant, in order
- **Zone:** where it lives, and the other plants in that zone
- **Species overview:** the Wikipedia description and other common names from GBIF
- **Taxonomy:** the full lineage. Each rank filters the gallery or opens the tree
- **Native range** from POWO
- **Conservation status:** NatureServe's global and Minnesota ranks, and whether the
  species is native or introduced in Minnesota
- **Seasonality:** when the species flowers, fruits and leafs out, from iNaturalist
- **BioCLIP prediction:** the model's species guess and confidence, flagged when it
  disagrees with the recorded species
- **Ecological fit:** see [below](#ecological-fit)
- **Links** to the GBIF, POWO, Wikipedia, iNaturalist, Wikidata and NatureServe records

## Ecological fit

Analyses from the bot's `/analyze` command appear in two places:

- **Plant info drawer:** a verdict meter, the analysis and its sources, for the plant
  in its current zone
- **Tree view node detail:** the same, with a switcher when the species grows in more
  than one zone

The **Verdict** filter narrows the gallery to `GOOD`, `BAD` or `MIXED` entries.

## About modal

The header's info button opens a modal with four tabs: **About**, **Stats**, **Plants**
and **Zones**. Stats shows:

- How many days the journal has been running
- Totals for photos, plant species, animal species and zones
- **Biodiversity:** a donut chart of photos by a rank you choose; click a slice to filter
- **Activity:** photos over time, by day, week or month depending on the span
- **Zones:** the most photographed and the most diverse zone
- **Machine ID:** BioCLIP's average confidence, its disagreements (click to filter) and
  how many photos are unidentified

## Sorting

| Sort | Order |
|---|---|
| Newest, Oldest | Date added |
| Color | A walk around the hue wheel by each photo's dominant color |
| Similarity | Nearest-neighbor chain over BioCLIP embeddings, which clusters by species and form |
| Duplicates | Groups near-identical photos by perceptual hash |

## Filters

| Filter | Matches |
|---|---|
| Plant | Short codes, labeled by common name |
| Zone | Zone codes, labeled by zone name |
| Tags | Free-text tags |
| Posted by | Telegram user |
| Conservation | MN native; non-native (introduced in Minnesota per NatureServe); at risk (NatureServe rank 1–3 or extirpated, globally or in Minnesota) |
| Verdict | Ecological fit verdict |
