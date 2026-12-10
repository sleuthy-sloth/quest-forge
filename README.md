# Quest Forge

> Turn your real life into an RPG. Chores become quests. Goals become storylines. You become the hero.

Quest Forge wraps daily tasks and learning goals in a high fantasy RPG framework. Do the dishes? That's a side quest — +50 XP. Weekly bosses fall as your family clears their quests. The Academy drills math, reading, science, history, vocabulary, logic, and life skills.

Built because motivation is easier to find when there's a level-up screen involved.

Live: https://quest-forge-sable.vercel.app/

---

## Teaser

<video src="https://raw.githubusercontent.com/sleuthy-sloth/quest-forge/main/public/videos/quest-forge-teaser.mp4" poster="https://raw.githubusercontent.com/sleuthy-sloth/quest-forge/main/public/images/landing/hero.webp" controls width="100%"></video>

[Watch the official teaser](public/videos/quest-forge-teaser.mp4) — 50 seconds: the Hollow, the chores, the bosses, and the Emberlight.

---

## How It Works

- **Create a quest** — "Clean the garage" becomes a side quest with XP reward, difficulty rating, and deadline
- **Complete it** — Mark it done, earn XP and loot
- **Level up** — Hit XP thresholds to advance your character
- **Progress the story** — A weekly boss bar fed by the family's completed quests; clear the boss to unlock the next chapter of the saga
- **Unlock rewards** — Real-world rewards, cosmetics, and power-ups from the loot store, paid in XP and gold

The RPG wrapper is cosmetic but intentional — it reframes productivity as progression, which is a surprisingly effective motivation hack.

---

## Background

I built this with AI agents. I gave a coding agent the concept — "gamified habit tracker with fantasy RPG flavor" — and it built the first version. I've been refining it since. It's a proof of concept that works and that I actually use.

---

## Tech Stack

| Layer | Tech |
|-------|------|
| Framework | Next.js 16 (App Router) + React 19 |
| Styling | Tailwind CSS 3.4 |
| State | Zustand + Supabase Realtime |
| Database / Auth | Supabase (PostgreSQL + Auth + Row-Level Security) |
| AI | OpenRouter (Gemma free primary, `openrouter/free` fallback) |
| Deployment | Vercel |

---

## Getting Started

```bash
npm install
npm run dev
```

---

## License

CC BY-NC 4.0.
