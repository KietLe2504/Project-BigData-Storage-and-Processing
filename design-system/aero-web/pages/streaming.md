# Streaming Explorer page override

Inherits AERO Web MASTER.md: dark data-dense operations workspace, semantic colors,
readable Vietnamese typography, reduced motion, truthful source/freshness states.

Verified ui-ux-pro-max chart lookup: `trend time-series line --domain chart -n 1` returned
**Trend Over Time** (charts.csv), fitting window observations. Follow its line/area,
zoom/reset and tabular fallback guidance. Avoid smooth invented interpolation and
claims of a trend with a single observed point. Radar comparison was an irrelevant
first search match and is excluded.

Seven URL-backed tabs divide the 22 charts and route map into pulse, observation time,
airlines, airports, routes, delay and quality. Keep upper KPI/window context stable.
Controls wrap at small widths; horizontal tab navigation remains keyboard accessible.
No continuously moving ticker, fake flights or animation that suggests new API data.

Treemap = traffic share, bubble = volume vs delay rate with valid sample size,
heatmap = sparse pairwise traffic or mean flights/window, 100% stacked bars =
three disjoint delay buckets. Missing values remain missing. No radar or box plot
without appropriate comparable attributes or underlying delay distribution.

Contextual notes distinguish single-window reference rankings from scope-filtered
KPIs/timelines. PNG export and equivalent data tables complement hover interactions.

After visual review: coincident bubble groups retain exact coordinates, share one compact
label, and list each group in the tooltip; no jittered fake rates. Heatmaps suppress
redundant series legends so their quantitative color scales stay readable. At 651–1100px,
KPI cards use three then two columns to preserve long values, and controls continue to wrap.


## PDF chart expansion

Eight business views retain the existing window/KPI context. Advanced subviews use a labelled select with URL persistence. Exact R-7 quartiles come from M4 deduplicated departure delays; 5-minute histograms preserve explicit tails. Box/Violin require 20 valid samples per displayed group, following the verified **Distribution / Statistical → Box Plot** skill lookup. Violin density is explicitly approximate. Sparse time coverage stays missing; ThemeRiver only connects contiguous sampled windows. Radar uses comparable ratios, parallel axes keep separate units, and operations gauges use real coverage/budget. Do not fabricate CPU/Kafka throughput or raw-flight positions.

## Command Center v2 override

Follow the active override in MASTER.md. Primary navigation moves to the contextual sidebar. Existing secondary chart tabs are retained in Explore, not duplicated on primary pages. Airport symbols use the relevant airport aggregate, never Top-route endpoint movements. New profile fields remain snapshot/source/window-bound; B/C items in the PDF are explicit extension work.
