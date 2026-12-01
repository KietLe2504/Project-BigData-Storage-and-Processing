# Phân tích nâng cao — page override

Inherits ../MASTER.md. Updated 2026-11-30.

## Verified design guidance

ui-ux-pro-max chart searches: geographic choropleth/density, hierarchical sunburst,
and distribution/violin. Geographic guidance fits state regions, visible borders,
legends and table alternatives. Hierarchical guidance fits State → Airport → Carrier,
three levels and fewer than 500 displayed nodes, with a collapsible text tree.
Statistical guidance supports boxplots and violin with explicit distribution provenance.
The initial broad density/violin result was off topic and was not used.

## Rules specific to this page

- Eight views below a compact year selector. Persist year/view/airport/delay/range in URL.
- Categorical state colors identify regions only. Sequential volume mode is separate.
  Arc colors retain the selected traffic/delay/cancellation meaning.
- Geography includes 50 states + DC; state identity has names/postal codes and a table,
  never color alone. Local state filter does not silently filter unrelated charts.
- Hexagon weights follow currently displayed route endpoints, not unique flight counts.
  Projected 85km cells and visualization heights have explicit aggregation captions.
- Cross-filter airport only where charts share the same route grain.
- Calendar dates without coverage remain blank; partial year has visible warning.
- Sunburst remainder nodes preserve counts; hierarchy is also a keyboard-operable tree.
- Violin is a labeled approximation of weighted 5-minute histograms, not raw records.
- Distinguish dated HDFS profiling from MongoDB observation samples. No invented CPU,
  Kafka throughput, aircraft GPS, PageRank, ETL drops or live status.
- Lazy-load advanced chart families. Resize chart/map frames to actual container size.
- Mobile uses one column, wrapping toolbars and horizontally scrollable tabs/tables.
  Keep reduced-motion support, data alternatives, useful captions and PNG export.

## Command Center v2 override

Follow the active override in MASTER.md. Primary navigation moves to the contextual sidebar. Existing secondary chart tabs are retained in Explore, not duplicated on primary pages. Airport symbols use the relevant airport aggregate, never Top-route endpoint movements. New profile fields remain snapshot/source/window-bound; B/C items in the PDF are explicit extension work.
