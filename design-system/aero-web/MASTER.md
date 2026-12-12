# AERO Web design system

Direction: Data-Dense Dashboard, subtle glass surfaces, indigo accents, operations workspace.
Verified using ui-ux-pro-max `data analytics dashboard --design-system --density 8 --motion 2`,
React effect-cleanup guidance, and real-time chart guidance. The generated Enterprise Gateway
hero/contact-sales pattern is irrelevant to this analysis tool and is intentionally excluded.
Minute-window observations use periodic line charts, not simulated high-frequency tickers.

## Tokens
Dark background #090e1c, surface #111b2d, elevated #18243b, text #edf2ff,
muted #a4b3ce, border #2b3b57, focus #a9baff. Accent #879dff.
Traffic indigo #879dff, on-time mint #4ed8bb, delay amber #f5bd6b,
cancellation/severe rose #f58ba5, distribution lavender #b5a1f7.
Inter/system sans with Vietnamese support; tabular numerals for metrics.
Body 14–16px; chart labels >=12px; supporting labels >=12px; headings 24–32px.
4/8px spacing rhythm, cards 16–24px padding, 14–18px radius, subtle borders.
Motion 150–200ms for opacity/color, reduced-motion disables nonessential animation.

## Components and layout
240px collapsible sidebar, compact breadcrumb topbar, contextual title and filters.
Five KPI cards above plots on desktop, responsive two/one-column cards on mobile.
Panels: title, unit, scope note, interactive plot, equivalent table/summary and PNG export.
Tables: server pagination/search/sort, full filtered CSV with query-bound warnings.
No fixed content obscures keyboard focus. Filter state lives in the URL.
Loading, empty, no-match, error, refreshing, stale and unknown states are distinct.
Status text supplements color. Source polling and aggregate freshness are separate.

## Streaming
Cards refer to one source/pipeline/scope/window; rates use valid denominators.
Refresh every 10s, pause updates, preserve filters and old data on errors.
Stopped producer is amber with clear wording; never label a historic observation LIVE.
No fabricated flights, repeated cached observations or fake changing numbers.

## Verification
Check 375/390, 768, 1024 and 1440/1536px, landscape, keyboard and reduced motion.
Normal text contrast >=4.5:1, meaningful controls/focus contrast >=3:1.
Maps and charts have non-hover data alternatives and captions explaining aggregation.

## Command Center v2 — active override (30/11/2026)

The user-provided AERO Command Center v2 PDF pages 14–21 supersede the earlier spacious shell above. Header 52px, sidebar 196px/collapsed 56px, padding 12–16px, grid gap 8–12px, panel radius 6px. Six real KPI/sparkline cards; hero 9/12 and insight rail 3/12 at ≥1440px, three bottom panels; rail below hero at 1024–1439px, tablet two columns, mobile drawer/one column.

Canvas #081120, panel #0F1B2D, border #1E3350, text #E6EEF8; muted text brightened to #AEBDD0 for dense small labels. Volume #38BDF8, on-time #34D399, delay15 #FBBF24, delay60 #FB7185, cancellation #A78BFA, diversion #A5B4FC, unknown #64748B. Header switches Historical/Streaming; contextual sidebars replace duplicate in-page navigation. Primary pages use compact cards, secondary charts live in Explore/disclosures. Methodology sits in accessible details/drawers.

Verified ui-ux-pro-max style search: Data-Dense Dashboard (styles.csv); React memo/rendering search: keep measured memoization and stable keys. Generic Enterprise Gateway marketing sections from automatic design-system output are irrelevant and excluded. The PDF is the source for layout/colors. Use a single deck.gl engine, no moving aircraft, no fabricated weather/airspace/alerts. Atlas lists 82 PDF IDs, with B/C explicitly requiring further data work. See serving-layer/doc_guide/COMMAND_CENTER_V2.md.

## Photographic glass — latest user override (30/11/2026)

The user's three new reference images supersede the PDF's opaque, square, dense visual styling. Keep its analytics and source semantics. Use their exact aircraft photograph as the local background (`public/images/aero-night.jpg`), a slim 76px icon rail by default, a photographic heading, round pill controls, and 21–25px frosted cards. Desktop frame inset 18px; mobile inset 8px. Header 70px desktop / 64px mobile. Local Inter Variable (SIL OFL) with Vietnamese support; weight 320 for display, 400–500 for labels and metrics. Font identity in a screenshot cannot be verified exactly; Inter is the implemented visual match.

Verified skill style: Glassmorphism, translucent surfaces, backdrop blur and readable foreground. Surfaces use a gray/green translucent gradient, `backdrop-filter: blur(22px) saturate(115%)`, fine light borders and subtle shadow. Blur only the background, keep data and labels crisp. No artificial live movements or fake numbers. Keep semantic chart colors, unknown indicators, source status and reduced motion. High-contrast and no-backdrop-filter fallbacks use opaque dark panels.

Primary view: short chart titles, actual values and necessary controls. Long source/methodology, snapshot IDs and map caveats move to accessible information Sheets. Chart tables and notes live in each chart's information Sheet. The full dataset table is a closed disclosure, still reachable from navigation and CSV controls. Keep errors and absent-data states visible. Do not hide simulator labels or misrepresent collection cadence.

Start the map at a legible mainland extent; “Toàn mạng” explicitly fits all airports including Alaska/Hawaii/territories. It changes the camera, never the source data or KPI population.

## English interface — latest language override (30/11/2026)

All React dashboard copy is English: navigation, chart titles, controls, tooltips, accessible names, tables, empty/error states, source status and methodology drawers. API warnings and derived fallback labels are also English. Use `en-US` number/date formatting, preserve UTC and 24-hour time. Document language is `en`. Keep data field keys, API routes, source/pipeline identifiers and numeric computations unchanged. The full-network map control is now “Full network” and the dataset disclosure is “Data”.

## Fullscreen AERODATA — latest layout and branding override (01/12/2026)

Remove the previous 18px/8px outer insets and outer corner radius. Fill the viewport with the user's unchanged `aero2.png`, stored locally as `public/images/aerodata-earth.png` (aircraft over clouds; replaces the earlier Earth photograph). Keep the header and sidebar fixed against the viewport edges; scroll content inside `.main-shell` only. Reset content scroll when the route pathname changes. Header heights remain 70px desktop / 64px mobile. Preserve frosted, rounded chart cards and accessible information drawers.

The brand is **AERODATA**, weight 850, beside `public/images/aerodata-logo.svg`, a transparent vector recreation of the user's reference emblem. Use it as the favicon too. The overview title and subtitle use weight 800 and dark layered text shadows. Keep all interface copy English and preserve existing data semantics and collection cadence. Verified with the skill's Focus Not Obscured guidance: persistent navigation must not hide keyboard-focused content.

## Comparison controls and chart readability — latest override (01/12/2026)

Airlines and Airports use accessible checkbox pickers, searchable by code. Empty selection preserves the original default; explicit choices filter only compatible chart dimensions. Overall KPI scope is unchanged by local comparison choices. Apply the same behavior in Historical, Streaming and their Explore views. Historical has seven KPI cards including diversion rate; Streaming keeps six.

All RouteMap instances offer fullscreen/exit and keep information dialogs inside the fullscreen element. Horizontal category bars show every label and allocate at least 34px/category plus chart padding; remove the old 145px insight-rail height override. Donut labels and legends show percentages. Scatter/bubble panels span a wider grid region on desktop, normalize point size relative to the sample and preserve actual coordinates. Calendar, airport-month heatmap and OD matrix offer metric selectors.

Remove PDF Reference, Filters and Data Health from the sidebar; retain the existing page scope controls. Flight Analytics in Explore uses bound Spark data, with schedule offsets when elapsed times are absent and a clearly limited flight-record sample. Source/time/snapshot distinctions and missing-data states remain visible through chart information. Coverage audit: serving-layer/doc_guide/DOI_CHIEU_TESTING_VA_NANG_CAP_CHART.md.
