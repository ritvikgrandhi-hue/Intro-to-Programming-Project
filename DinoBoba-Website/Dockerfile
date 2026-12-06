FROM python:3.13-slim
WORKDIR /app
RUN pip install --no-cache-dir 'gunicorn>=23,<27' tzdata && useradd --system --uid 10001 appuser && mkdir /data && chown appuser /data
COPY --chown=appuser . .
USER appuser
ENV DINO_DATA_DIR=/data
EXPOSE 8000
CMD ["sh", "-c", "exec gunicorn --bind 0.0.0.0:${PORT:-8000} --workers 1 --threads 4 server:application"]
