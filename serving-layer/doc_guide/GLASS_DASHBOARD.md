# Photographic Glass Dashboard

The AERODATA dashboard uses the aircraft-and-clouds photo supplied by the user, locally hosted Inter Variable, an icon sidebar and frosted chart cards. The theme covers Historical, Streaming and Explore. Main stylesheet: `web/src/glass.css`.

The shell fills the viewport without an outer inset or rounded frame. The header and sidebar stay fixed; `.main-shell` owns vertical content scrolling. Route changes reset that scroll position. The overview heading and subtitle use bold type with dark text shadows for contrast over the photograph.

All dashboard copy is English, including chart notes, tooltips, accessibility labels, source status and API warnings. Numbers and dates use `en-US`; timestamps retain UTC and 24-hour time.

Detailed notes are available through each source, chart or map **ⓘ** button. Open the full table using **Data** at the bottom of the page or **Table & CSV Export** in navigation. Filters, tables, CSV/PNG exports and chart expansion remain available.

## Update an existing Docker deployment

Run in PowerShell from the project root:

```powershell
docker compose -f .\serving-layer\compose.yml -f .\serving-layer\compose.web.yml up -d --build api web
if ($LASTEXITCODE -ne 0) { throw 'Dashboard build failed; inspect the logs.' }
Start-Process 'http://localhost:3000'
```

Press **Ctrl + F5** once the build finishes. If you configured `M5_WEB_PORT`, use that port instead. Both `api` and `web` are rebuilt because API-generated warnings and labels also changed. For first-time setup, follow the existing React/FastAPI guide or run `serving-layer/scripts/start_web.ps1`.

If the English interface update is already deployed and you only need the latest fullscreen AERODATA branding and background changes, rebuild the frontend only:

```powershell
docker compose -f .\serving-layer\compose.yml -f .\serving-layer\compose.web.yml up -d --build --no-deps web
```

## Assets and validation

- Photo: `web/public/images/aerodata-earth.png` (1536×1024), copied unchanged from the user's `C:\Users\Admin\Downloads\aero2.png`. Provenance is recorded in `aerodata-earth.source.json`.
- Logo: `web/public/images/aerodata-logo.svg`, a vector recreation of the supplied `aerologo.png` reference with a transparent canvas. Used by the header and favicon; provenance is recorded in `aerodata-logo.source.json`.
- Font: `web/public/fonts/InterVariable.woff2`; SIL OFL license in `Inter-LICENSE.txt`.
- The dashboard loads its photo and font locally.
- Browser checks use existing M2 fixtures and simulated Streaming fixtures; they do not call AviationStack or use the provider quota. Screenshots are stored in `serving-layer/evidence/glass_dashboard/`.
- This update does not require rerunning M1/M2/M3/M4 or reloading the dataset.
