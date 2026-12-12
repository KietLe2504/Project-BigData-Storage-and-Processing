from pyspark.sql import SparkSession
SparkSession.builder.master("local[1]").appName("AERO-Connector-Cache").getOrCreate().stop()
