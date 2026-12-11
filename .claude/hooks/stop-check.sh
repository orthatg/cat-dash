#!/usr/bin/env bash
# Runs when Claude tries to end its turn. Exit 2 = "not done yet".
cd "$CLAUDE_PROJECT_DIR" || exit 0

# Nothing changed under backend/ (new untracked files included)? Let Claude stop.
[ -z "$(git status --porcelain -- backend/)" ] && exit 0

cd backend
# stderr goes back to Claude as the reason it can't stop yet.
uv run ruff check 1>&2 && uv run pytest -q 1>&2 || exit 2
