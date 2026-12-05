# @degen/web: the 3D trading desk

First-person trading-desk front end for Degen Descent in a bright, chunky voxel style, with a lobby (profile, season tier, events, locker, standings). Built with Next.js + React Three Fiber.
The rules are **not** reimplemented here: every click becomes an engine `Action`, applied with
`step()` from `@degen/engine`, and the full action log is kept so the API can replay and verify the run.

```bash
npm install            # from the repo root
npm run dev:web        # http://localhost:3000
```

To play ranked runs, run `apps/api` too and set `NEXT_PUBLIC_API_URL` (see `.env.example`). The API's
`SIWE_DOMAIN` / `SIWE_URI` / `CORS_ORIGIN` must match where the web app is served (defaults: `localhost:3000`).
Without the API the game still works fully offline as practice.

Uses webpack (`--webpack`) rather than Turbopack, because the engine's `.js` import specifiers point at `.ts` files.

## How it fits together

| Folder | What it does |
| --- | --- |
| `src/game/useGame.ts` | Holds the `RunState` and action log. Diffs state before/after each action into visual `Fx` events (hits, deaths, leverage changes). |
| `src/game/locker.ts` | Local guest profile, season tiers, run history and cosmetic unlocks (localStorage). Cosmetic only, never touches the engine. |
| `src/game/api.ts` | Calls to `apps/api` when `NEXT_PUBLIC_API_URL` is set: daily seed, leaderboard, start or resume a ranked run, commit each turn (`/runs/:id/actions`), submit its action log. |
| `src/game/wallet.ts` | Wallet sign-in: Sign-In with Ethereum via the browser's injected wallet (MetaMask, Rabby, Coinbase Wallet, wallet in-app browsers). A signature only, no transaction or gas. |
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

- WalletConnect (QR / mobile wallets outside their in-app browser) needs a WalletConnect project id.
- X sign-in, and syncing locker/profile to the server (they live in localStorage today).
- Sound, card draw/play animations in 3D, deck viewer.
