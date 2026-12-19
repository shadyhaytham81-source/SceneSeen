# API or worker:  docker build -f infra/Dockerfile -t sceneseen .   (worker: command "python -m backend worker")
FROM python:3.11-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg libgl1 libglib2.0-0 && rm -rf /var/lib/apt/lists/* && useradd -m -u 10001 app
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir torch==2.14.1 torchvision==0.29.1 --index-url https://download.pytorch.org/whl/cpu && pip install --no-cache-dir -r requirements.txt
COPY backend backend
COPY sceneseen sceneseen
COPY config config
COPY models models
RUN mkdir -p data && chown -R app data
USER app
ENV SCENESEEN_ENV=production HOST=0.0.0.0 PORT=8000
EXPOSE 8000
HEALTHCHECK CMD python -c "import urllib.request,os;urllib.request.urlopen('http://127.0.0.1:%s/health'%os.environ['PORT'])"
CMD ["sh", "-c", "uvicorn backend.main:app --host $HOST --port $PORT --no-server-header"]
