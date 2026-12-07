FROM python:3.12-slim

WORKDIR /app
COPY streaming-layer/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY streaming-layer/api_client.py streaming-layer/flight_schema.py streaming-layer/producer.py streaming-layer/consumer.py ./
COPY batch-layer/docker/producer/sim_producer.py ./
RUN useradd -m app && mkdir -p state && chown app state
USER app