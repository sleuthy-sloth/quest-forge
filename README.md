# Quest Forge

> Turn your real life into an RPG. Chores become quests. Goals become storylines. You become the hero.

Quest Forge wraps daily tasks and learning goals in a high fantasy RPG framework. Do the dishes? That's a side quest — +50 XP. Finish that online course? That's a main story chapter. Hit the gym three times this week? You just cleared a dungeon.

Built because motivation is easier to find when there's a level-up screen involved.

Live: https://quest-forge-sable.vercel.app/

---

## How It Works

- **Create a quest** — "Clean the garage" becomes a side quest with XP reward, difficulty rating, and deadline
- **Complete it** — Mark it done, earn XP and loot
- **Level up** — Hit XP thresholds to advance your character
- **Progress the story** — Major real-world goals (finish a course, land a job, hit a fitness milestone) advance the main storyline
- **Unlock rewards** — In-game items, character upgrades, new areas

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
