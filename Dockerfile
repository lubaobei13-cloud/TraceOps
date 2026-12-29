ARG REGISTRY=docker.io
FROM ${REGISTRY}/library/node:24-alpine AS browser
WORKDIR /app/web
COPY web/package*.json ./
RUN npm ci --no-fund --no-audit
COPY web/ ./
RUN npm run build

FROM ${REGISTRY}/library/python:3.13-slim
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 UV_LINK_MODE=copy
COPY pyproject.toml uv.lock ./
ARG PIP_INDEX_URL=https://pypi.org/simple
RUN pip install --no-cache-dir uv==0.10.8 \
    && uv export --frozen --no-emit-project --no-dev -o requirements.txt \
    && uv venv \
    && uv pip sync --no-config --index-url "$PIP_INDEX_URL" --require-hashes requirements.txt
COPY scripts/fetch_encoder.py scripts/downloads.py scripts/
COPY models/ models/
ARG HF_ENDPOINT=https://huggingface.co
RUN python scripts/fetch_encoder.py
COPY traceops/ traceops/
COPY examples/ examples/
COPY --from=browser /app/web/dist web/dist
RUN mkdir -p /app/data && chown 10001 /app/data
USER 10001
EXPOSE 8078
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s CMD python -c "import urllib.request;urllib.request.urlopen('http://127.0.0.1:8078/api/health',timeout=4)"
CMD ["/app/.venv/bin/python","-m","uvicorn","traceops.api:app","--host","0.0.0.0","--port","8078"]
