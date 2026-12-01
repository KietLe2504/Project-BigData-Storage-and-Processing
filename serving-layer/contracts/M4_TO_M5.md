# M4 → M5 — Full window aggregates, canonical storage v2

The streaming job calls `m5.stream_writer.write_full_aggregate(db, record)`.
M4 owns event-time/window/state processing; M5 owns validation, storage/indexes,
revision guards, serving queries and visualization. This is one shared sink,
not two independent writers for the same collection.

## Input from M4

Exactly seven top-level fields:

```json
{
  "pipeline_id": "m4-flight-status-v1",
  "source": "aviationstack",
  "window_start": "2026-11-29T10:00:00Z",
  "window_end": "2026-11-29T10:05:00Z",
  "revision": 0,
  "dimensions": {"carrier": "AA", "origin": "JFK"},
  "metrics": {
    "flights": 10, "dep_n": 8, "on_time": 5, "delayed15": 3,
    "delayed60": 1, "cancelled": 1, "diverted": 0, "sum_dep_delay": 125.5
  }
}
```

This is an illustrative schema, not live evidence. `revision=0` is a placeholder
for `write_full_aggregate`; it assigns the durable version from MongoDB.
`write_window` and the JSONL CLI instead require the caller's explicit revision.
Do not use both revision strategies for one active pipeline.

- Source is `aviationstack` or `simulated`, reflecting the real provenance.
- Timestamps have timezones and start < end. MongoDB retains full UTC datetimes.
- Dimensions contain only actual `carrier`, `origin`, `dest` keys; `{}` is overall.
  A missing grouping dimension is displayed as `.` in flat storage, not in input.
- Counts are nonnegative signed-64-bit integers, never booleans; each count <= flights.
- `delayed60` is a subset of `delayed15`.
- `dep_n` is the number of latest flight observations with valid scheduled departure
  and finite departure delay. `on_time + delayed15 = dep_n` when all three exist.
- `sum_dep_delay` is finite and nonnegative: the sum of positive departure delays.
  Early departures do not subtract from this sum. The average divides by dep_n,
  including valid early/zero-delay observations in the denominator.
- Cancellation/diversion status is counted independently from reported delay.
  Do not add those status counts to the punctuality donut: they may overlap.
- Legacy `arr_n` and `sum_arr_delay` remain readable, with arrival semantics.
  Do not substitute arr_n or scheduled flights for dep_n.
- Flights are distinct flight_key instances WITHIN one source/window/group.
  Do not sum overall, carrier and airport grouping levels together. Do not call
  the sum of multiple windows unique physical flights over the whole period.

## MongoDB output

Collection: `stream_window_kpi` in `M5_DATABASE` (normally `aero_m5`).
Canonical rows contain `schema_version=2`, source/pipeline, full BSON UTC
`window_start_utc` and `window_end_utc`, display date/clock fields, `scope`, flat
carrier/origin/dest, flat metrics, revision, content hashes and `ingested_at`.
`delay_basis` identifies departure, arrival or unknown metric populations.

Logical `_id` remains the SHA-256 of the original normalized identity:
source + pipeline + full UTC window + actual dimensions. Existing checkpoints
and valid previous records keep their identity; there is no delete/drop migration.
Readers adapt old nested rows and old flat date/clock rows in memory. A legacy
five-minute window crossing midnight is reconstructed with end on the next day.
Legacy rows with missing ingestion timestamps are shown as unknown freshness.

Indexes: `stream_recent_v2` (source/pipeline/date/full UTC start) and
`stream_scope_v2` (source/pipeline/scope/full UTC start), plus MongoDB's unique _id.
No TTL deletion is enabled automatically.

## Updates, replay and restart

- The sink stores a FULL snapshot, not a delta.
- Auto-revision: new identity gets revision 1; a changed business payload gets the
  previous MongoDB revision + 1; unchanged payload does not touch ingestion time.
- Explicit-revision writer: replay is ignored, stale revision is ignored, equal
  revision with conflicting payload raises an error.
- Compare-and-swap and duplicate-insert retry prevent lost writes. One active
  M4 query is required per pipeline/checkpoint. CAS cannot order unrelated jobs.
- Spark uses its existing HDFS checkpoint. Never replace revision by batch_id,
  and never delete checkpoints as a normal restart procedure.
- These guards do not prove exactly-once end-to-end. Test replay, late data,
  sink failure and restart against the actual source/query/sink combination.

## Query and UI

UI selects one source/pipeline and one grouping level before aggregation. Latest
KPI cards refer to ONE window; rates use valid dep_n. Trend gaps remain missing,
not zero. A bounded read is reported when truncated. Full UTC time determines
chronology across days; date and clock fields are only for display.

The dashboard refreshes every 10 seconds, but does not poll AviationStack. The
current producer defaults to one API request, or a 12-hour interval with --loop;
unchanged snapshots may emit no message. Ingestion age is not an API health check.

Use mock/database `aero_m4_test` for fixtures. Do not inject mock as aviationstack,
reset production offsets, or seed a serving database to make charts appear.

## Verification and evidence

Run `scripts/start_m4.ps1`, then `scripts/verify_streaming.ps1`. The verification
reads aggregates and exports a report/JSONL; it does not call the API. See
[the operational guide](../doc_guide/HOAN_THIEN_M5_STREAMING.md).


## Optional departure-distribution supplement (v1)

The seven-field canonical input and eight KPI metrics remain unchanged. M4 can pass
`distribution=` to `write_full_aggregate`; the sink validates it and stores
`departure_distribution` atomically inside the KPI document. It contains `n`,
exact R-7 min/Q1/median/Q3/max, five-minute bins in [-60,240), and separate tail
counts. Counts reconcile to `dep_n`; no raw flight IDs are exposed. A distribution
change increments the durable revision even if the base KPI metrics are unchanged.
Replaying an identical KPI/distribution is unchanged. Older writers/records remain
readable; invalid optional statistics never hide valid base KPIs.

A one-time retained-Kafka profiling job may attach the missing extension to the
same unchanged business payload using a CAS on ID/revision/business hash. It does
not replace KPI values, advance checkpoints/consumer groups, or change KPI freshness.
It records `distribution_profiled_at` separately. See
[Streaming chart guide](../doc_guide/STREAMING_CHARTS_THEO_PDF.md).
