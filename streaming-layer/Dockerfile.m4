FROM apache/spark:3.5.3
USER root
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PYTHONPATH=/app
RUN python3 -m pip install --no-cache-dir pymongo==4.10.1 'kafka-python>=2.2,<3'
# Resolve the pinned connector at build time, not on every container restart.
COPY streaming-layer/preload_connector.py /tmp/preload.py
RUN /opt/spark/bin/spark-submit --driver-memory 512m --conf spark.jars.ivy=/opt/spark/ivy --packages org.apache.spark:spark-sql-kafka-0-10_2.12:3.5.3 /tmp/preload.py \
    && rm /tmp/preload.py
COPY serving-layer/m5 /app/m5
COPY batch-layer/spark_jobs/m4_flight_status.py batch-layer/spark_jobs/12_backfill_stream_distributions.py /app/
COPY streaming-layer/m4_worker.py streaming-layer/producer_runtime.py /app/
ENTRYPOINT ["python3", "/app/m4_worker.py"]
