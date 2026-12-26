# 先に node scripts/fetch-models.mjs server で models/ を用意する
FROM python:3.12-slim
COPY --from=ghcr.io/astral-sh/uv:0.9 /uv /bin/uv
WORKDIR /app
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev --compile-bytecode
COPY flatscan_server ./flatscan_server
COPY models ./models
USER nobody
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
EXPOSE 8000
# HTTPS は手前のプロキシか配信サービスで終端する
CMD [".venv/bin/uvicorn", "--factory", "flatscan_server.app:main_app", "--host", "0.0.0.0", "--port", "8000", "--no-access-log", "--no-server-header"]
