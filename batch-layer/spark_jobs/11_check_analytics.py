from pyspark.sql import SparkSession, functions as F

spark = SparkSession.builder.appName("AERO-check-analytics").getOrCreate()
spark.sparkContext.setLogLevel("WARN")
A = "hdfs://namenode:9000/aero/analytics/eda"
conf = spark._jsc.hadoopConfiguration()
for sub in ("kpi", "box", "base"):
    path = spark._jvm.org.apache.hadoop.fs.Path(A + "/" + sub)
    for st in path.getFileSystem(conf).listStatus(path):
        name = st.getPath().getName()
        n = spark.read.parquet(A + "/" + sub + "/" + name).count()
        print(sub + "/" + name + ": " + format(n, ",") + " dòng")
yo = spark.read.parquet(A + "/kpi/year_overall").orderBy("year")
yo.select("year", "n_days", "flights").show()
print("TOTAL FLIGHTS:", yo.agg(F.sum("flights")).first()[0])