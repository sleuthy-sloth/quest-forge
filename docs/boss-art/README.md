# Boss art overhaul — generation kit

46 weekly bosses currently render generic 64×64 pixel sheets or a repeated
family image. You (the maintainer) are generating one painting per boss;
this kit makes each one land in the app with zero extra wiring.

## Deliverable spec

- **Where**: drop each file into `public/images/bosses/` (exact filename
  from `prompts.md`).
- **Format**: `.webp` or `.png` — if you give me a PNG I will convert and
  compress it the same way as the rest of the art (WebP q80).
- **Shape**: square. The renderer shows it in a 1:1 frame at up to ~768px,
  so export at 1024×1024 (or whatever your tool gives, ≥512).
- **Background**: include it — the six existing bosses are full-bleed
  paintings with their environment, and the frame/glow treatment sits on
  top of them. No transparency needed.
- **Subject**: the creature filling most of the frame, centered, facing
  the viewer, slight low-angle hero shot.

## The style block (pasted at the top of every prompt)

> Dark fantasy digital painting, cinematic concept-art quality, dramatic
> rim lighting against a near-black background, one saturated magical
> accent color glowing from within the creature, painterly detail on
> textures, no text, no borders, no watermark, no pixel art, no cartoon
> outlines, square composition, monster centered and monumental.

Each prompt in `prompts.md` adds the boss's own name, description, arc
mood, and its accent color (taken from the chapter's existing glow color,
so the painting harmonizes with the frame that will surround it).

## Consistency across the set

Generate the first one (week 5), check you like the style, then use that
finished image as a **style reference** for the rest if your tool supports
it. Same framing, same background depth, same detail budget.

## What I do with them

1. You drop files in (any time, in batches — 4 a day is fine).
2. I convert/compress, verify each file exists against the manifest, run
   the checks, and commit.
3. When all 46 exist, I apply migration `030_per_week_boss_art.sql` to the
   live database — from that moment every week shows its own boss.

## Already covered (no art needed)

| Week | Boss | Uses |
|---|---|---|
| 1 | Thornmaw, the Blighted Root | thornmaw.webp (existing) |
| 2 | The Whispering Swarm | whisperingswarm.webp (existing, drawn for this name, never wired) |
| 3 | Grulk, the Stillborn Giant | grulk.webp (existing) |
| 4 | Cindra, the False Flame | cindra.webp (existing) |
| 9 | Rustvein, the Corroded Sentinel | groveguardian.webp (tentative — it's an automaton; replace if it doesn't read as "corroded") |
| 51 | The Hollow King (Phase 1) | hollowking.webp (existing) |

## Prompts

See `prompts.md` — 46 prompts, one per missing boss, each ending with the
exact filename to save as.
