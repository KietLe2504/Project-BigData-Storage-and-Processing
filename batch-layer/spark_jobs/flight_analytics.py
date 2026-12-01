"""Bounded advanced BTS artifacts from clean flights, with UTC aircraft ordering."""
from pathlib import Path
from pyspark.sql import functions as F, Window


def build_flight_analytics(spark, clean, transitions_only=False):
    spark.conf.set('spark.sql.session.timeZone', 'UTC')
    def project(frame):
        def col(*names, kind='string'):
            name = next((n for n in names if n in frame.columns), None)
            return F.col(name).cast(kind) if name else F.lit(None).cast(kind)
        return frame.select(col('FL_DATE', kind='date').alias('date'), col('year', kind='int').alias('year'),
            col('OP_UNIQUE_CARRIER', 'OP_CARRIER').alias('carrier'), col('ORIGIN').alias('origin'), col('DEST').alias('dest'),
            col('TAIL_NUM').alias('tail'), F.regexp_replace(col('OP_CARRIER_FL_NUM', 'OP_FL_NUM', 'FL_NUM'), r'\.0$', '').alias('flight_number'),
            col('CRS_DEP_TIME', kind='int').alias('scheduled_departure_local'), col('CRS_ARR_TIME', kind='int').alias('scheduled_arrival_local'),
            col('DEP_DELAY', kind='double').alias('dep_delay'), col('ARR_DELAY', kind='double').alias('arr_delay'),
            col('CRS_ELAPSED_TIME', kind='double').alias('scheduled_elapsed'), col('ACTUAL_ELAPSED_TIME', kind='double').alias('actual_elapsed'),
            col('DISTANCE', kind='double').alias('distance'), col('CANCELLED', kind='double').alias('cancelled'),
            col('DIVERTED', kind='double').alias('diverted'), col('ORIGIN_AIRPORT_ID').alias('origin_id'))
    directories = sorted({path.rsplit('/', 1)[0] for path in clean.inputFiles()})
    frames = []
    for directory in directories:
        import re
        match = re.search(r'year=(\d{4})', directory)
        if not match:
            raise ValueError('Missing year partition in ' + directory)
        frame = spark.read.parquet(directory).withColumn('year', F.lit(int(match.group(1))))
        frames.append(project(frame))
    if not frames:
        raise ValueError('No clean Parquet files')
    df = frames[0]
    for frame in frames[1:]:
        df = df.unionByName(frame)
    tz_path = Path(__file__).with_name('airport_timezones.csv')
    tz = spark.read.option('header', True).csv(str(tz_path))
    df = df.join(F.broadcast(tz.select(F.col('code').alias('origin'), F.col('timezone').alias('origin_timezone'))), 'origin', 'left')
    clock = F.col('scheduled_departure_local')
    mins = F.when(clock.between(0, 2400) & ((clock % 100) < 60), F.floor(clock/100)*60 + clock % 100)
    df = df.withColumn('dep_hour', F.when(mins.isNotNull(), (F.floor(mins/60) % 24).cast('int')))
    local = F.timestamp_seconds(F.unix_timestamp('date') + mins*60)
    df = df.withColumn('scheduled_departure_utc', F.when(F.col('origin_timezone').isNotNull(), F.to_utc_timestamp(local, F.col('origin_timezone'))))
    df = df.withColumn('scheduled_arrival_utc', F.timestamp_seconds(F.col('scheduled_departure_utc').cast('long') + F.col('scheduled_elapsed')*60))
    operated = (F.col('cancelled') == 0) & (F.col('diverted') == 0)
    df = df.withColumn('departure_utc', F.when(operated, F.timestamp_seconds(F.col('scheduled_departure_utc').cast('long') + F.col('dep_delay')*60)))
    df = df.withColumn('arrival_utc', F.when(operated, F.timestamp_seconds(F.col('scheduled_arrival_utc').cast('long') + F.col('arr_delay')*60)))
    def transitions(frame):
        w = Window.partitionBy('tail').orderBy(F.col('scheduled_departure_utc').asc_nulls_last(), 'carrier', 'flight_number', 'origin', 'dest')
        legs = frame.where("tail is not null and trim(tail) != '' and scheduled_departure_utc is not null")
        for name in ('origin','departure_utc','dep_delay'):
            legs = legs.withColumn('next_'+name, F.lead(name).over(w))
        # Published delay values suffice: no arrival date is invented when elapsed time is absent.
        legs = legs.where(operated & (F.col('next_origin') == F.col('dest')) & F.col('arr_delay').isNotNull()
            & F.col('next_dep_delay').isNotNull() & (F.col('next_departure_utc') > F.col('departure_utc'))
            & ((F.col('next_departure_utc').cast('long')-F.col('departure_utc').cast('long')) <= 24*3600))
        def severity(c):
            return F.when(c < 0, 'Early').when(c < 15, '0–14 min').when(c < 60, '15–59 min').otherwise('60+ min')
        return [r.asDict() for r in legs.withColumn('arrival_group', severity(F.col('arr_delay')))
            .withColumn('next_departure_group', severity(F.col('next_dep_delay')))
            .groupBy('year','arrival_group','next_departure_group').count().collect()]
    if transitions_only:
        return transitions(df)
    # Spill to disk instead of competing with the live M4 worker for heap space.
    from pyspark import StorageLevel
    df.persist(StorageLevel.DISK_ONLY)
    valid = operated & F.col('arr_delay').isNotNull()
    def rows(frame):
        return [r.asDict(recursive=True) for r in frame.collect()]
    result = {'coverage': rows(df.groupBy('year').agg(F.count('*').alias('flights'),
        F.count('scheduled_departure_utc').alias('timezone_covered'), F.count('flight_number').alias('flight_numbers')))}
    result['weekday_hour'] = rows(df.withColumn('dow', ((F.dayofweek('date')+5) % 7 + 1)).where('dep_hour is not null')
        .groupBy('year', 'dow', 'dep_hour').agg(F.count('*').alias('flights'), F.sum(F.when(valid, 1).otherwise(0)).alias('arr_n'),
        F.sum(F.when(valid & (F.col('arr_delay') >= 15), 1).otherwise(0)).alias('delayed15'))
        .withColumn('delay15_rate', F.when(F.col('arr_n') > 0, F.col('delayed15')/F.col('arr_n'))))
    cells = (df.where(valid & (F.col('distance') > 0)).withColumn('distance_bin', (F.floor(F.col('distance')/100)*100).cast('int'))
        .withColumn('delay_bin', (F.floor(F.col('arr_delay')/5)*5).cast('int')).groupBy('year','distance_bin','delay_bin').count()
        .withColumn('rank', F.row_number().over(Window.partitionBy('year').orderBy(F.desc('count'), 'distance_bin','delay_bin')))
        .where('rank <= 5000').drop('rank'))
    result['distance_delay'] = rows(cells)
    tails = (df.where("tail is not null and trim(tail) != ''").groupBy('year','carrier','tail').agg(F.count('*').alias('flights'))
        .withColumn('rank', F.row_number().over(Window.partitionBy('year').orderBy(F.desc('flights'),'carrier','tail'))).where('rank <= 50').drop('rank'))
    result['tails'] = rows(tails)
    result['transitions'] = transitions(df)
    sample = (df.withColumn('rank', F.row_number().over(Window.partitionBy('year').orderBy(F.desc('date'), 'carrier','flight_number','origin','dest')))
        .where('rank <= 250').drop('rank'))
    for name in ('date','scheduled_departure_utc','scheduled_arrival_utc','departure_utc','arrival_utc'):
        sample = sample.withColumn(name, F.col(name).cast('string'))
    result['flights'] = rows(sample)
    df.unpersist()
    return result
