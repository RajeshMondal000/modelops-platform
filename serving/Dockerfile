FROM python:3.13-slim

ENV PYTHONDONTWRITEBYTECODE=1
ENV PYTHONUNBUFFERED=1
ENV PIP_DISABLE_PIP_VERSION_CHECK=1

WORKDIR /app

# Install only serving dependencies.
COPY serving/requirements.txt ./requirements.txt

RUN python -m pip install --no-cache-dir --upgrade pip \
    && python -m pip install --no-cache-dir -r requirements.txt

# Copy the independent serving application.
COPY serving/app ./app

# Run as a non-root user.
RUN useradd --create-home --uid 10002 serving \
    && chown -R serving:serving /app

USER serving

EXPOSE 8000

# Readiness checks wait until the configured model is loaded.
HEALTHCHECK \
    --interval=10s \
    --timeout=5s \
    --start-period=120s \
    --retries=5 \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/health/ready', timeout=3)" || exit 1

# One model process per container. Do not use multiple Uvicorn workers:
# each worker would load another copy of the model into memory.
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "1"]