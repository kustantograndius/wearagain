# WearAgain

**The wardrobe agent that revives your least-worn clothes — and scores every new buy by the outfits it unlocks.**

Built for HackTheFashion Global'26 (Styling & Wardrobe track) on the Clothsy AI try-on API.

## The problem

The average closet is full of clothes that are almost never worn, while shoppers keep buying
new pieces that clash with everything they own. Generic outfit planners ignore both halves of
that problem. WearAgain attacks them directly:

1. **Rescue list.** Every garment carries a cost-per-wear. The pieces you paid the most for and
   wear the least float to the top — and the planner deliberately reaches for them first.
2. **Agentic week planner.** A transparent rule system (no black box): warmth matched to the
   temperature, formality matched to the occasion, colours checked for harmony, no garment
   repeated in a week, least-worn first.
3. **Unlock Score.** Before you buy anything, WearAgain counts how many *new* outfits the piece
   creates with the closet you already own — and lists them. A score of 0 means the smartest
   buy is nothing.
4. **See it on you first.** Candidate pieces and planned outfits are tried on you with the
   Clothsy AI try-on API — with explicit consent, adults only, and AI labelling on every result.
5. **Built for one-season closets.** Most styling apps assume four seasons. WearAgain plans
   for tropical reality: 29–32°C days, humidity, and sudden rain (rainy days get a waterproof
   layer) — plus a style vibe (minimal / classic / bold) that never outranks the rescue rule.
6. **A living closet.** Add your own garments (they get an illustrated placeholder in your
   colour — never a stranger's stock photo) and tap *Wore it today*: cost-per-wear updates
   immediately and the Rescue List re-ranks. Additions and wear logs persist in
   `data/user-state.json`; delete that file to reset to the sample closet.

The hero number is real, computed from the closet itself: in the sample closet, **42.3% of
the money spent ($282 of $666) has been worn 3 times or less**, at an average cost-per-wear of
$19.29. One generated week drops that to $14.57 with zero new purchases.

## Run it

```bash
npm start          # http://localhost:4173  (Node 18+, zero dependencies)
npm test           # 28 unit tests: planner, closet store, Clothsy consent gate + image upload
```

## Demo mode vs live mode

- **Demo mode (default):** no API key needed. Try-ons return a clearly labelled sample image
  and cost no credits, so the full experience can be explored end to end.
- **Live mode:** set `CLOTHSY_API_KEY` in the environment and restart. The key is used
  server-side only and never reaches the browser.

```bash
CLOTHSY_API_KEY=... npm start
```

## How the Clothsy API is used

`lib/clothsy.js` implements the documented flow: `POST /tryons` with the person's photo, the
garment image, the garment title (which improves placement) and `consent: true`, then polls
`GET /tryons/{id}` every 2.5s until success. The required `Idempotency-Key` header is sent
once per try-on and reused on 5xx retries, so a retry can never double-charge. One finished
try-on costs 1 credit; failed try-ons are refunded by Clothsy. Results are shown with an
on-screen AI-generated label, and the measured end-to-end latency is reported with every
live result.

Consent is enforced on the server, not just in the UI: `POST /api/tryon` without
`consent: true` is refused with HTTP 403 before any photo is processed. Closet garments
without a photo are uploaded through `POST /images` so a piece you own can be tried on live,
not only garments from a URL.

## Static demo build (public testing link)

`node build-static.js` assembles `docs/` (served by GitHub Pages) from the exact same tested sources
(`lib/planner.js`, `lib/colors.js`, the seed closet, and the UI): the planner, Rescue List,
Unlock Score and closet run entirely in the browser, and the try-on runs the demo branch
with the same consent gate. The static build is demo-mode by design — the Clothsy key must
never ship in browser code — so the public testing link works free for every judge, while
live try-ons run from the Node server with `CLOTHSY_API_KEY` set.

## Layout

- `lib/planner.js` — pure planner logic: planWeek, rescueList, unlockScore, costPerWear,
  closetStats (the hero number), planImpact (the after-number)
- `lib/clothsy.js` — Clothsy client (live + demo fallback)
- `lib/store.js` — closet persistence: user-added garments + wear logs on top of the seed
- `lib/colors.js` — colour-name → hex map for placeholders and the demo try-on
- `server.js` — zero-dependency HTTP server and JSON API (`/api/closet`, `/api/wear`,
  `/api/plan`, `/api/unlock`, `/api/images`, `/api/tryon`, `/api/placeholder/:color/:category`)
- `public/` — single-page UI (photo upload inputs for person + garment, consent first)
- `data/closet.json` — sample tropical one-season closet (seed; user state is separate)
- `assets/batik-shirt-indigo.jpg` — sample closet garment photo for live try-ons
- `tools/live-tryon.js` — one-command live try-on with measured latency (uploads both
  photos via `POST /images`, then runs and downloads the result)
- `build-static.js` + `docs/` — static demo build served by GitHub Pages
- `test/` — node:test suite (28 tests)
