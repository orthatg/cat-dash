# Cat Dash

A cat module for a larger home integration dashboard. Cat Dash pulls data from
**Litter-Robot** and **Petlibro** devices and shows charts and current status for
the litter box and the automatic feeder.

## Goals

- Current status at a glance: litter box (waste drawer level, last cycle, errors) and feeder (food level, last/next feeding).
- Historical charts: litter box usage over time, feeding amounts and schedule.
- Embeddable as a module in a larger home dashboard.

## Planned stack

- **Backend:** Python (device API clients, polling, data storage, HTTP API)
- **Frontend:** JavaScript web app (Electron wrapper is a possibility)

## Layout

- `backend/`: Python service (see [backend/README.md](backend/README.md))
- `frontend/`: the dashboard, React on Vite ([ADR 1](docs/adr/0001-frontend-build-step.md)).
  `js/readouts.js` decides what every card says; `src/useDashboard.js` keeps the data current;
  `src/dataSource.js` is where data comes from: the live backend (`src/liveSource.js`), or the demo model in `demo/`.
  `npm run dev` serves it on :5173 with `/api` proxied to the backend; `npm run build` writes
  `frontend/dist`, which the backend serves at `/`. `npm run check` type-checks and tests.
  The demo (`/demo.html`) needs no backend.
- `CONTEXT.md`: the domain language (litter box, waste drawer, hopper, read-out…)
- `docs/integration-plan.md`: how each device's data is accessed, and what's still unverified
- `docs/roadmap.md`: next steps (alerts, interface) and the Roomba idea

## Configuration

Account credentials for Litter-Robot and Petlibro must never be committed.
Login emails go in `backend/.env` (git-ignored; template in `backend/.env.example`);
passwords go in the macOS Keychain via `uv run cat-dash-secrets set <integration>`.
