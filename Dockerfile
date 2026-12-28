# Cat Dash: the backend, serving the built dashboard at /.
#
# Build for the Synology DS420j (ARM64) on an Apple Silicon Mac:
#   docker buildx build --platform linux/arm64 --provenance=false -t cat-dash:latest --load .
# Steps for exporting and running it on the NAS: deploy/synology.md.

# --- 1. Dashboard: static files, so build them on the build machine's own platform ---
FROM --platform=$BUILDPLATFORM node:24-slim AS frontend
WORKDIR /src/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

# --- 2. Python dependencies and the cat-dash package, into /app/.venv ---
FROM python:3.12-slim AS backend
COPY --from=ghcr.io/astral-sh/uv:0.13.9 /uv /usr/local/bin/uv
# Use the image's Python (never download one), and install real files, not links to
# uv's cache, so the venv can be copied into the final stage.
ENV UV_PYTHON_DOWNLOADS=never \
    UV_PYTHON=/usr/local/bin/python3.12 \
    UV_LINK_MODE=copy \
    UV_COMPILE_BYTECODE=1 \
    UV_PROJECT_ENVIRONMENT=/app/.venv
WORKDIR /src/backend
# Dependencies first, so editing the code doesn't reinstall them.
COPY backend/pyproject.toml backend/uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project
COPY backend/README.md ./
COPY backend/src ./src
RUN uv sync --frozen --no-dev --no-editable

# --- 3. Runtime: Python, the venv and the dashboard; no uv, no Node ---
FROM python:3.12-slim
COPY --from=backend /app/.venv /app/.venv
COPY --from=frontend /src/frontend/dist /app/frontend/dist
ENV PATH=/app/.venv/bin:$PATH \
    PYTHONUNBUFFERED=1 \
    # No Keychain here: passwords come only from CATDASH_*_PASSWORD env vars.
    PYTHON_KEYRING_BACKEND=keyring.backends.null.Keyring \
    CATDASH_HOST=0.0.0.0 \
    CATDASH_PORT=8000 \
    CATDASH_DATA_DIR=/data \
    CATDASH_FRONTEND_DIR=/app/frontend/dist
WORKDIR /app
VOLUME /data
EXPOSE 8000
HEALTHCHECK --interval=60s --timeout=5s --start-period=30s --retries=3 \
    CMD ["python", "-c", "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/api/health', timeout=4)"]
CMD ["cat-dash"]
