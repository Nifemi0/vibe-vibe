# @degen/web: the 3D trading desk

First-person trading-desk front end for Degen Descent in a bright, chunky voxel style, with a lobby (profile, season tier, events, locker, standings). Built with Next.js + React Three Fiber.
The rules are **not** reimplemented here: every click becomes an engine `Action`, applied with
`step()` from `@degen/engine`, and the full action log is kept so the API can replay and verify the run.

```bash
npm install            # from the repo root
npm run dev:web        # http://localhost:3000
```

Uses webpack (`--webpack`) rather than Turbopack, because the engine's `.js` import specifiers point at `.ts` files.

## How it fits together

| Folder | What it does |
| --- | --- |
| `src/game/useGame.ts` | Holds the `RunState` and action log. Diffs state before/after each action into visual `Fx` events (hits, deaths, leverage changes). |
| `src/game/locker.ts` | Local guest profile, season tiers, run history and cosmetic unlocks (localStorage). Cosmetic only, never touches the engine. |
| `src/game/api.ts` | Optional read-only calls to `apps/api` (daily seed, daily leaderboard) when `NEXT_PUBLIC_API_URL` is set. |
| `src/game/describe.ts` | Read-only helpers that turn engine state into UI text (card text, intents, incoming damage). |
| `src/scene/` | The 3D room: `Arena` (canvas, camera rig, shake), `Room` (ticker boards, crowd, rain, sirens), `Desk` (lamp, leverage lever, hedge chips, hype bulbs, position holograms), `Enemies`, `models.ts` (voxel characters authored in code), `voxel.tsx` (instanced voxel renderer), `themes.ts` (per-act look). |
| `src/ui/` | HTML overlay: lobby, hand of cards, combat HUD, map, reward / shop / rest / event / game-over screens. |

## Controls

- Click a card (or press 1–9). If there are several targets, click an enemy across the desk; if a Close card has several positions, click a hologram first.
- Crank the brass lever's red knob to raise leverage, tap the white button to lower it (or ↑ / ↓). Once per turn.
- End turn with the red button or **E**. Esc or right-click cancels a selection.
- `Retro on/off` toggles a low-res, nearest-neighbour render.

## URL flags

- `?seed=abc` skip the lobby and start a specific run.
- `?act=2` / `?act=3` preview the Dark Pool / Liquidation Core look (only Act 1 has content in the engine yet).
- `?debug=1` exposes `window.__degen.botStep()` so automated play-tests can drive the engine's bot through the UI.

## Not done yet

- X sign-in (button is stubbed; needs an X developer app) and syncing the local profile to the server.
- Submitting the action log to `apps/api` for daily runs and VIBE points (needs sign-in).
- Sound, card draw/play animations in 3D, deck viewer.
