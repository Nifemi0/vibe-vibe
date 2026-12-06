# @degen/web: the 3D trading desk

First-person trading-desk front end for Degen Descent in a hand-cut low-poly style (a sunset trading floor, a midnight dark pool, a furnace-red liquidation core), with a lobby (profile, season tier, events, locker, standings). Built with Next.js + React Three Fiber.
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
| `src/scene/` | The 3D room: `Arena` (canvas, camera rig, shake), `Room` (ticker boards, crowd, rain, sirens), `Desk` (lamp, leverage lever, hedge chips, hype bulbs, position holograms), `Enemies`, `characters.ts` (the low-poly cast authored in code), `facet.ts` (low-poly sculpting kit), `lowpoly.tsx` / `voxel.tsx` (faceted prop renderers), `themes.ts` (per-act look). |
| `src/ui/` | HTML overlay: lobby, hand of cards, combat HUD, map, reward / shop / rest / event / game-over screens. |

## Controls

- Click a card (or press 1–9). If there are several targets, click an enemy across the desk; if a Close card has several positions, click a hologram first.
- Crank the brass lever's red knob to raise leverage, tap the white button to lower it (or ↑ / ↓). Once per turn.
- End turn with the red button or **E**. Esc or right-click cancels a selection.
- `Retro on/off` toggles a low-res, nearest-neighbour render.

## URL flags

- `?seed=abc` skip the lobby and start a specific run.
- `?act=2` / `?act=3` force the Dark Pool / Liquidation Core look (the arena otherwise follows the run's act).
- `?cast=1|2|3|traders` lines up an act's cast (or the four traders) in the lobby, posing, for art review.
- `?fight=rug_lord,liquidity_pool` drops you straight into one practice fight in that enemy's act
  (`&trader=quant|degen|whale`, `&asc=0..15`). Enemy ids are in `packages/engine/src/content/enemies.ts`.
- `?quality=low|high` forces the render tier (phones and wallet in-app browsers default to low).
- `?debug=1` exposes `window.__degen.botStep()` so automated play-tests can drive the engine's bot through the UI.

## Not done yet

- WalletConnect (QR / mobile wallets outside their in-app browser) needs a WalletConnect project id.
- X sign-in, and syncing locker/profile to the server (they live in localStorage today).
- Sound, card draw/play animations in 3D, deck viewer.

## Look and feel (Phase 2)

- Characters are sculpted in code in a low-poly style (`src/scene/facet.ts` kit, `src/scene/characters.ts` cast): every shape is the convex hull of a few jittered points, flat-shaded with a per-facet colour wobble. Each is a six-part rig (body, head, arms, legs), so a character is 6 draw calls and no model files. Look-dev renders and the Blender scripts behind the style live in the project files (`degen-3d/blender/`).
- Animations: idle, wind-up and lunge on enemy attacks, flinch on hits, run-away on flee, shatter into shards on death (`src/scene/Enemies.tsx`). Bursts come from one pooled particle mesh (`src/scene/particles.tsx`).
- Audio is synthesized with Web Audio (`src/game/audio.ts`): SFX recipes plus a loop per act, with drums only in fights. Music and SFX toggles are saved per device.
- Card motion (deal, play, discard) is CSS plus measured ghost cards (`src/ui/CombatHud.tsx`); screen flashes and banners live in `src/ui/ScreenFx.tsx`.
- Phones and wallet browsers (`src/game/device.ts`): capped pixel ratio, adaptive resolution (drei PerformanceMonitor), smaller shadows, no MSAA, on-screen leverage buttons, portrait layouts, safe-area insets, audio paused in the background.
