# Balance notes (rules 0.3.0, re-checked at 0.4.0)

Rules 0.4.0 (card review: leverage 1x-3x, Liquidate takes one position, combo cards, Shorts
Whale-only, simpler Market Seed) was re-run with `npx tsx scripts/balance.ts 6 0 encounters`.
The encounter table stayed within a few points of the one below for every fight (for example,
Act 1 normals 12-20% lost, The Great Bear 98%). The bot doesn't plan combos, so it can't check
the "no one-turn boss kill before Act 3" ceiling; that needs play-testing.

Run the sim with `npx tsx scripts/balance.ts [runs] [ascensions] [mode]`:

- `acts` (default): full 3-act bot runs per trader and Ascension.
- `per-act`: each act on its own, starting with a deck typical for that depth.
- `encounters`: every encounter on its own at full Capital. This is the useful one for tuning.

The bot plans whole turns with a peek at the enemy turn, but it is still far weaker than a
person (it barely uses leverage and closes Longs early), so whole-run win rates are near zero
for every trader. Read the numbers **relatively**: act vs act, trader vs trader, A0 vs A15.

## Tuning targets used

- Normal fights: Act 1 costs the bot 10-20% of max Capital; Acts 2-3 about 15-30%.
- Elites: 25-50%, deaths under ~15%.
- Bosses: about as deadly as the Great Bear (the Act 1 boss was left untouched).

## Encounter table at A0 (12 fights per trader, after tuning)

```
12 fights per encounter per trader; Capital lost as % of max (deaths count as 10

act1 easy   Bear Cub                                   lost   3%  died   0%  | b
act1 easy   Paper Hands + Paper Hands                  lost   3%  died   0%  | b
act1 easy   FUD Spreader + Paper Hands                 lost   3%  died   0%  | b
act1 normal Bear Cub + Paper Hands                     lost  15%  died   0%  | b
act1 normal Panic Seller + FUD Spreader                lost  11%  died   0%  | b
act1 normal Bear Cub + FUD Spreader                    lost  18%  died   0%  | b
act1 normal Panic Seller + Paper Hands + Paper Hands   lost  17%  died   0%  | b
act1 elite  Leverage Shark                             lost  10%  died   0%  | b
act1 elite  Bull Trap                                  lost  24%  died   0%  | b
act1 boss   The Great Bear                             lost  99%  died  94%  | b
act2 easy   Shill Bot + Shill Bot + Shill Bot          lost   9%  died   2%  | b
act2 easy   Phisher                                    lost   4%  died   0%  | b
act2 easy   Front-Runner                               lost   9%  died   0%  | b
act2 normal Phisher + Shill Bot + Shill Bot            lost  21%  died   0%  | b
act2 normal Front-Runner + Shill Bot                   lost  21%  died   0%  | b
act2 normal Pump & Dumper + Phisher                    lost  20%  died   0%  | b
act2 normal Pump & Dumper + Shill Bot                  lost   8%  died   0%  | b
act2 elite  Rug Puller                                 lost  48%  died   8%  | b
act2 elite  The Spoofer                                lost  28%  died   0%  | b
act2 elite  Honeypot                                   lost  25%  died   0%  | b
act2 boss   Liquidity Pool + The Rug Lord              lost  99%  died  96%  | b
act2 boss   The Wash Trader                            lost  94%  died  88%  | b
act3 easy   Margin Clerk                               lost   3%  died   0%  | b
act3 easy   Liquidation Bot                            lost   2%  died   0%  | b
act3 easy   Risk Officer                               lost   3%  died   0%  | b
act3 normal Margin Clerk + Liquidation Bot             lost  42%  died   8%  | b
act3 normal Risk Officer + HFT Bot                     lost  25%  died   0%  | b
act3 normal Liquidation Bot + HFT Bot                  lost  20%  died   0%  | b
act3 normal HFT Bot + HFT Bot                          lost  15%  died   0%  | b
act3 normal Margin Clerk + Risk Officer                lost  41%  died   2%  | b
act3 elite  Margin Engine                              lost  30%  died   0%  | b
act3 elite  Bear Raider                                lost  54%  died   8%  | b
act3 elite  Hedge Fund                                 lost  28%  died   0%  | b
act3 boss   The Liquidator                             lost  94%  died  85%  | b
act3 boss   The Central Banker                         lost  85%  died  75%  | b
act3 boss   The Black Swan                             lost  74%  died  56%  | b
```

## What changed while tuning

Pump & Dumper, Rug Puller, Margin Clerk, Risk Officer, HFT Bot and Bear Raider were toned
down; the two-bot Act 3 "easy" fight moved to the normal pool; boss health came down
(Rug Lord 280→210, Wash Trader 290→250, Liquidator 400→330, Central Banker 390→330,
Black Swan 430→380). The Quant went from 60 to 64 Capital: it was last for every encounter.

## Known open questions

- Bosses still kill the bot most of the time even at full Capital; real players need to
  play-test before we cut boss health further.
- Act 3 normals with a Margin Clerk are the hardest normals (leverage forced up).
