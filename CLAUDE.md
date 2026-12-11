# Cat Dash

## Code style

- Do not use single letters for variable names (parameters, callback arguments, loop variables and destructured names included); the code should be understandable to read. Write `box`, `feeder`, `point`, `value`, not `b`, `f`, `p`, `v`. The exceptions:
  - `e` for `event` in event handlers, when it is obvious.
  - `x` and `y` for coordinates.
  - `h` when it means height, and `w` when it means width.
  - `i` for an index counter in a loop.

## Commands

- Backend (run from backend/): `uv run pytest`, one file: `uv run pytest tests/test_hopper.py`, lint: `uv run ruff check`
- Frontend (run from frontend/): `npm run check` (format, lint, typecheck, tests), one file: `npx vitest run js/readouts.test.js`
