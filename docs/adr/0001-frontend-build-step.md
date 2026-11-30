# 1. The frontend has a build step

Date: 2026-11-30 · Status: accepted

## Context

The dashboard started as plain HTML/CSS/JS modules served as-is by the backend ("no build
step"). It's moving to React, which needs JSX compiled, and it needs a test runner and type
checking for the read-out module that comes first.

## Decision

- `frontend/` is a Vite project: Vite builds, Vitest tests, TypeScript type-checks
  (`checkJs`). Code is JavaScript with JSDoc types and `// @ts-check` for now; a conversion to
  TypeScript is planned.
- `vite build` writes to `frontend/dist`. `dist/` is not committed. The backend serves
  `frontend/dist` when it exists and logs how to build it when it doesn't.
- Day to day, the Vite dev server serves the dashboard and proxies `/api` to the backend on
  `:8000`.
- `demo.html` is a second Vite entry and builds to a static page that needs no backend.

## Consequences

- Running the dashboard from the backend alone needs Node and `npm run build` once.
- No more "edit a file, reload" against the backend; that's the dev server's job now.
- Future architecture reviews shouldn't suggest going back to no-build: React and the tests
  depend on it.
