FROM apache/spark:3.5.3

USER root
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3-pip \
 && python3 -m pip install --no-cache-dir pymongo==4.10.1 dnspython==2.6.1 \
 && rm -rf /var/lib/apt/lists/*
COPY serving-layer/m5 /opt/serving-layer/m5
COPY batch-layer/spark_jobs/ /opt/spark_jobs/
ENV PYTHONPATH=/opt/serving-layer PYTHONUNBUFFERED=1
USER spark
WORKDIR /opt/spark_jobs