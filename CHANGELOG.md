# Changelog

Weekly releases of cat-dash, newest first. Each release lists the pull
requests merged into `main` since the one before. Tags are `vYYYY.MM.DD`, the
UTC date of the release, with `.2`, `.3` and so on for a second or third
release on the same day.

## v2026.12.28 (2026-12-28)

- Warn when the litter hopper stalls; record litter height and dispenses ([#26](https://github.com/orthatg/cat-dash/pull/26))
- Run Cat Dash on a Synology NAS, with one-command deploys ([#25](https://github.com/orthatg/cat-dash/pull/25))
- NAS deploy: take the password from the Mac's Keychain ([#27](https://github.com/orthatg/cat-dash/pull/27))

**Full diff:** [v2026.12.21...v2026.12.28](https://github.com/orthatg/cat-dash/compare/v2026.12.21...v2026.12.28)

## v2026.12.21 (2026-12-21)

- Gaps tile: drop the trailing period from the empty-state text ([#23](https://github.com/orthatg/cat-dash/pull/23))
- Petlibro: ask for cat visits as well as feeds ([#24](https://github.com/orthatg/cat-dash/pull/24))

**Full diff:** [v2026.12.15...v2026.12.21](https://github.com/orthatg/cat-dash/compare/v2026.12.15...v2026.12.21)

## v2026.12.15 (2026-12-15)

- CI: backend, frontend and release-script checks on every PR ([#22](https://github.com/orthatg/cat-dash/pull/22))

**Full diff:** [v2026.12.11...v2026.12.15](https://github.com/orthatg/cat-dash/compare/v2026.12.11...v2026.12.15)

## v2026.12.11 (2026-12-11)

- Add read-only Roomba i7+ status (local MQTT, API, dashboard tile) ([#1](https://github.com/orthatg/cat-dash/pull/1))
- Dashboard redesign: attention bar, gauge tiles, feeders panel ([#2](https://github.com/orthatg/cat-dash/pull/2))
- Rings-and-drawings dashboard redesign ([#3](https://github.com/orthatg/cat-dash/pull/3))
- Roadmap: refresh rates, change-only pushes and manual refresh ([#4](https://github.com/orthatg/cat-dash/pull/4))
- Responsive hero and cat cards; dashed drawer notch ([#5](https://github.com/orthatg/cat-dash/pull/5))
- Demo page with local data model and settings panel ([#6](https://github.com/orthatg/cat-dash/pull/6))
- Estimate the LitterHopper level ([#7](https://github.com/orthatg/cat-dash/pull/7))
- Frontend build step: Vite, Vitest, TypeScript checking ([#8](https://github.com/orthatg/cat-dash/pull/8))
- Read-outs: one tested module for what every card says ([#9](https://github.com/orthatg/cat-dash/pull/9))
- Port the dashboard to React ([#10](https://github.com/orthatg/cat-dash/pull/10))
- Memoized read-out selectors: cards render only when what they say changes ([#11](https://github.com/orthatg/cat-dash/pull/11))
- Add Prettier ([#12](https://github.com/orthatg/cat-dash/pull/12))
- Add ESLint, lenient to start ([#13](https://github.com/orthatg/cat-dash/pull/13))
- Review fixes: say when history fails, read-outs use their own now, remove leftovers ([#14](https://github.com/orthatg/cat-dash/pull/14))
- Array functions instead of loops; CSS instead of styling math in JS ([#15](https://github.com/orthatg/cat-dash/pull/15))
- Add CLAUDE.md with the naming rule ([#16](https://github.com/orthatg/cat-dash/pull/16))
- Readable names; move the data source out of an ignored folder ([#17](https://github.com/orthatg/cat-dash/pull/17))
- Backend review fixes: fixed data folder, 404 for unknown devices, partial Petlibro failures ([#18](https://github.com/orthatg/cat-dash/pull/18))
- Roomba: start, stop, find and bin-pause commands ([#19](https://github.com/orthatg/cat-dash/pull/19))
- Stop hook: run backend lint and tests before Claude ends a turn ([#20](https://github.com/orthatg/cat-dash/pull/20))
- Weekly release workflow with a generated changelog ([#21](https://github.com/orthatg/cat-dash/pull/21))

**Full diff:** [first-pass...v2026.12.11](https://github.com/orthatg/cat-dash/compare/first-pass...v2026.12.11)
