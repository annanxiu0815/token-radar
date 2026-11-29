# Token Radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/annanxiu0815/token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/annanxiu0815/token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A program that reads a frozen DefiLlama protocol snapshot and writes a ranked
board of the pre-token protocols most worth farming next, plus the dashboard
that shows it. Entry for the make.fun bounty **"Build the best token launch
radar"** (token-radar-01).

## What it answers

> Which pre-token protocol is worth farming next, and what do I do about it?

Every row is a protocol with no token on record. Each one gets an **implied
value** — a model estimate of what its token would be worth if it launched —
and a **farm playbook**: the concrete steps to position for a future airdrop,
each with a cost and a time.

## The model

Implied value is a five-factor product, fitted on the 128 tokenized protocols
in the snapshot that have a real market cap:

```
implied = base x Rc x F_growth x F_age x F_chain
```

- **base** — the OLS log-log fit of market cap on TVL. `ln(mcap) = alpha +
  beta x ln(tvl)`, beta clamped to [0.65, 1.00] and alpha re-anchored so the
  fit still passes through the data mean after clamping. On this snapshot
  beta = 0.676, R-squared = 0.470, in-sample MdAPE 0.847 before category
  shrinkage and 0.751 after.
- **Rc** — the category's median market-cap/TVL ratio, de-extremed and shrunk
  toward 1. Categories with few comps are pulled toward the global median so
  a single outlier cannot set the price.
- **F_growth** — seven-day TVL change, mapped to [0.70, 1.30]. A protocol
  bleeding TVL is worth less than one growing.
- **F_age** — months listed with no token. Rises slowly to a peak around
  18 months, then decays: old enough to trust, young enough to still launch.
- **F_chain** — the chain mix. More chains and stronger primary chains score
  higher, capped at 1.15.

The dashboard recomputes every row from the stored factors in the browser and
flags any row whose recomputed value does not match the board — so a stale
`data.js` cannot silently pass as current.

## The board

160 rows, in three groups:

| Group | Rows | What it is |
| --- | --- | --- |
| Watchlist | 40 | Every protocol with TVL >= $50M and no token — the floor. All 40 are ranked. |
| Track A | 80 | Below the floor, ranked by discovery score (implied value x growth x age). |
| Track B | 40 | Below the floor, the best of each category (max 8 per category), so no single category takes over. |

339 protocols are set aside as noise: wrapped, staked, bridged, CEX, or token
metadata with no market cap. `usdd` is ranked normally (rank 5) — it has no
token metadata on record, so it enters the board like any other protocol.

## The farm engine

`src/farm.ts` builds a playbook per row from pure, deterministic functions.
There are 10+ category playbooks (Lending, Dexs, Yield, RWA, Risk Curators,
and more) plus a generic DeFi fallback. Steps are seeded by an FNV-1a hash of
the protocol slug, so the same protocol always gets the same plan, and the
plan changes with the protocol's own chain, tier, gas band, capital band and
hold period. Every step carries a `Cost:` and a `Time:`. A plan is a
suggestion, not advice — the dashboard says so on every row.

## The dashboard

`dashboard/` is a single-page, no-network app (HTML + CSS + JS, 43,352 bytes
of source — under the 64 KiB dossier cap). It reads `../data.js` from the
`/output` root. It has the ranked board with search and filters, a log-log
scatter of market cap against TVL with the OLS fit line, category bars, a
comps tab with the fit's residual distribution, and a detail drawer per row
with the factor waterfall, the nearest tokenized comps, and the farm playbook.

## Running it

Node 22+, standard library only, no dependencies.

```sh
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input <path/to/snapshot.json>
```

That writes `out/board.json`, `out/data.js`, `out/dashboard/`,
`out/screenshots/` and `out/dossier.json`. The sealed run reads
`/input/snapshot.json` when `--input` is omitted. Two runs on the same
snapshot are byte-identical (verified: `diff -r out1 out2` is empty).

## Layout

```
main.ts                  entrypoint: read snapshot, score, write /output
src/model.ts             OLS fit, five factors, board selection, hard asserts
src/farm.ts              deterministic farm playbooks
dashboard/               index.html, app.css, app.js (the dashboard source)
vendor/makefun-board.ts  the kit's dossier library, byte for byte
screenshots/             1-board.png, 2-detail.png, 3-filtered.png
```

## Notes

- The dashboard source is hand-written; `vendor/makefun-board.ts` is the
  kit's library, copied verbatim as the scorer requires.
- Implied value is a model, not a price. The snapshot is frozen at
  2026-11-14; nothing here fetches live data.
- No keys, no wallet data, no private information in this repository.
