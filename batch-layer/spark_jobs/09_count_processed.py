from pyspark.sql import SparkSession

spark = SparkSession.builder.appName("AERO-count-processed").getOrCreate()
spark.sparkContext.setLogLevel("WARN")
base = "hdfs://namenode:9000/aero/processed"
df = spark.read.option("basePath", base).parquet(base)
df.groupBy("year", "month").count().orderBy("year", "month").show(100, truncate=False)
print("TOTAL ROWS:", df.count())