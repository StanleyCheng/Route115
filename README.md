# Hong Kong Bus 115

An unofficial Route 115 map with the official Transport Department route geometry, KMB and Citybus arrival predictions, and ETA-derived vehicle estimates. The map is static HTML, CSS and JavaScript. No build, backend, API key or secret is required.

## GitHub Pages

1. This repository and the GitHub Pages site are public.
2. Open **Settings → Pages**.
3. Under **Build and deployment**, choose **Deploy from a branch**, then **main** and **/(root)**. Save.
4. Once deployed, open the URL shown under **Settings → Pages** and confirm both operator feeds, stop labels, direction arrows and automatic refresh work.

The browser fetches arrival data directly over HTTPS and estimates bus positions locally. The marker positions and counts are not GPS and can miss or miscount vehicles.

Sources: [Hong Kong Transport Department](https://data.gov.hk/en-data/dataset/hk-td-tis_23-routes-fares-geojson), [KMB](https://data.gov.hk/en-data/dataset/hk-td-tis_21-etakmb), [Citybus](https://data.gov.hk/en-data/dataset/ctb-eta-transport-realtime-eta). Basemap: OpenStreetMap. The bundled Leaflet license is in `leaflet-LICENSE`.
