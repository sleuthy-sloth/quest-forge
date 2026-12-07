# System Guide: AI & Engine Architecture

## Story Engine
The Quest Forge Story Engine uses **OpenRouter** to generate immersive, personalized narratives — primary model `google/gemma-4-26b-a4b-it:free`, fallback `openrouter/free` (dynamic routing). (An earlier draft of this guide said Google Gemini Pro; there is no Gemini integration in the code — see `src/lib/ai/client.ts`.)

### Core Prompts
- **Quest Flavor**: Transforms mundane chore titles into heroic tasks.
  - *Input*: "Clean the kitchen"
  - *Output*: "The Great Scouring of the Granite Hall"
- **Chapter Narrative**: Generates weekly story updates based on household progress.
  - *Context*: Player names, classes, completed quests, boss status.
- **Victory Chronicles**: Celebrates the defeat of a boss with a cinematic epilogue.

### AI Implementation Details
- **Location**: `src/lib/ai/` (client, story, edu, flavor) with routes under `src/app/api/{story,edu,quests,chores}/`
- **Rate Limiting**: Implemented via a usage tracker in the `api_usage` table.
- **Fallbacks**: If the AI key is missing or quota is exceeded, the system falls back to pre-defined "Ancient Scroll" templates.

## Database & RLS
- **Supabase**: Used for data persistence and authentication.
- **Row-Level Security (RLS)**: Crucial for household isolation.
- **Schema**:
  - `profiles`: Core user data and stats.
  - `chores`: Quest definitions and assignments.
  - `story_chapters`: Narrative segments and boss state.
  - `edu_completions`: Academic performance tracking.

## Procedural Bosses
Bosses are rendered by `src/components/boss/BossSprite.tsx` — canvas 2D, palette-swapped sprite bitmaps (`src/lib/sprites/palette`, `src/lib/sprites/proceduralBosses`), driven by the boss arena (`src/components/player/BossArena.tsx`).
- **Palettes**: Themes based on the current Story Arc (e.g., `blight_hollow`, `frost_hollow`).
- **Scaling**: Boss HP is scaled **once, at seed time**, from the household's player count (`src/lib/story/seed-chapters.ts`: `actual_hp = base_hp × (0.5 + 0.5 × player_count)`) — it is not re-calculated dynamically. (A React SVG alternative, `src/components/play/BossRenderer.tsx`, is used by the Academy battle view `src/components/games/BattleArena.tsx`, not by the main boss arena.)
