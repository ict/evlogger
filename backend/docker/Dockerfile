# Use a Python image with uv pre-installed
FROM ghcr.io/astral-sh/uv:python3.12-bookworm-slim

# Install the project into `/code`
WORKDIR /code

# Enable bytecode compilation
ENV UV_COMPILE_BYTECODE=1

# Copy from the cache instead of linking since it's a mounted volume
ENV UV_LINK_MODE=copy

# Install the project's dependencies using the lockfile and settings
RUN --mount=type=cache,target=/root/.cache/uv \
    --mount=type=bind,source=uv.lock,target=uv.lock \
    --mount=type=bind,source=pyproject.toml,target=pyproject.toml \
    uv sync --frozen --no-install-project --no-dev

COPY ../app /code/app

# Run as an unprivileged user
RUN groupadd --gid 10001 appuser && \
    useradd --uid 10001 --gid appuser --shell /usr/sbin/nologin --no-create-home appuser

# Place executables in the environment at the front of the path
ENV PATH="/code/.venv/bin:$PATH"

USER appuser

# Reset the entrypoint, don't invoke `uv`
ENTRYPOINT []
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0"]
