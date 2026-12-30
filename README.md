# Quickpoint

**Multimodal Disruption & Demand-Surge Forecasting Console**

Quickpoint combines live, no-key public transportation, weather, satellite, marine, and market feeds with a classical neural network (MLP), a 4-qubit variational quantum circuit (VQC) simulator, a QUBO resource allocation optimizer, and a tamper-evident HMAC-SHA-256 audit log.

## Features

- **Overview (`Live Roadmap & Heatmaps`)**
  - Detailed Leaflet roadmap (`Dark Roads`, `Streets`, `Atlas`) with Esri road-outline overlay across **all 50 US states + DC (including Alaska & Hawaii)**.
  - State business heatmap (lowest to highest), click-to-zoom state selection, and a separate `+6h / +24h / +72h` **Predicted Business Map** (`d3-geo`).
  - Live aircraft tracking (`api.adsb.lol`), live AIS vessel tracking (`ais.openwaters.io`) with clickable vessel details, 48 major US airports with live FAA delays, NEXRAD Doppler radar, and UW-Madison SSEC RealEarth global infrared satellite imagery.
  - **Map controls**: state capitals appear automatically when zoomed in (`z5+`), hold **`Z`** to zoom in around your cursor, and hold **`X`** to zoom back out (release to restore).
  - Active **3-second auto-refresh** with pause/resume toggle and silent background polling.

- **Predictors (`Classical MLP vs. 4-Qubit VQC`)**
  - Compares a classical neural network against a 4-qubit statevector variational quantum circuit across 10 multimodal corridor hubs.
  - Interactive what-if disruption sliders (air, road, weather, shipping, spillover), percolation tipping-point curve, statevector probabilities, coupling matrix, and on-demand retraining (`+12 epochs`).

- **Optimizer (`QUBO Resource Allocation`)**
  - Balances deployment budget (`$25k–$200k`), target business vertical (`All Modes`, `Rideshare`, `Freight`, `Hospitality`, `Retail`), and neighbor spillover coupling (`J_ij`) across 10 hubs.
  - Runs 4 annealing replicas over 60 sweeps with an exact feasible branch-and-bound optimality check, aligned convergence curve, **Synergy Share** breakdown summing directly to the headline bonus, and audit logging on every **Run Annealing** execution.

- **Stocks (`Live Market Tracker & Rise/Fall Signals`)**
  - Tracks 16 live quotes via Yahoo Finance (`GET /api/stocks`) with 5-day sparklines, momentum-based `RISE` / `HOLD` / `FALL` indicators linked to disruption signals, **Auto 3s** refresh with countdown, and manual **Refresh Now**.
  - *Informational model only — not financial advice.*

- **Audit (`HMAC-SHA-256 Hash-Chained Log`)**
  - Sequential `prev_hash` links, monotonic sequence numbers, `--strict-keyed` verification, key rotation with retired-key fallback attribution, fail-closed exit codes (`0–4`), JSONL copy, and export (`quickpoint-audit.jsonl`).
  - Includes `ingest_snapshot`, `model_forecast`, `model_retrain`, `qubo_allocation`, and `key_rotation` events.
  - *Note: In this standalone build, audit signing uses a client-side demo key label (no personal API keys are stored). For regulated production compliance, move HMAC signing server-side using a secret environment variable.*

## Live Data Sources (No API Keys Required)

- **Weather & Marine**: Open-Meteo Weather & Marine APIs
- **Aviation & Alerts**: FAA NAS Status, NWS Severe/Extreme Alerts
- **Live Flights**: `api.adsb.lol`
- **Live Vessels**: `ais.openwaters.io`
- **Satellite & Radar**: UW-Madison SSEC RealEarth (`globalir`) & NEXRAD Doppler radar
- **Market Quotes**: Yahoo Finance chart endpoint

## Tech Stack

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, Leaflet, `d3-geo`, `topojson-client`, `us-atlas`, `lucide-react`
- **Backend**: Node.js, Express (`server.ts`) with in-memory TTL caching to protect free public feeds
- **Testing**: Node's built-in test runner via `tsx --test`

## Local Development

```bash
npm install
npm run dev
```

The server listens on `http://localhost:3000` (configurable via `PORT`). No API keys are required to run Quickpoint.

### Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start Express + Vite dev server on port 3000 |
| `npm run build` | Build production frontend bundle (`dist/`) |
| `npm start` | Run server (`tsx server.ts`) |
| `npm run lint` | TypeScript type check (`tsc --noEmit`) |
| `npm test` | Run unit tests (`src/lib/engines/engines.test.ts`) |

### Backend Endpoints

| Route | Description |
| --- | --- |
| `GET /api/health` | Server health check |
| `GET /api/feeds` | Live weather, marine, FAA delay, and NWS alert feed bundle |
| `GET /api/flights` | Live aircraft positions across US airspace |
| `GET /api/vessels` | Live AIS vessel positions around US coasts and ports |
| `GET /api/stocks` | Live stock quotes and 5-day trend series |

## Environment Variables

Optional runtime variables (no secrets required):

- `PORT` — server port (default `3000`)
- `NODE_ENV` — set to `production` to serve built assets from `dist/`

`.env.example` contains template placeholders only; `.env*` files are ignored by `.gitignore`.

## License

All data from public third-party feeds remains subject to each provider's terms of use.
