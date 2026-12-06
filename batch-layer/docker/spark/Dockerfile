FROM apache/spark:3.5.3

USER root
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3-pip \
 && pip3 install --no-cache-dir pandas "pyarrow<18" \
 && rm -rf /var/lib/apt/lists/*

COPY spark_jobs/ /opt/spark_jobs/

USER spark
WORKDIR /opt/spark_jobs