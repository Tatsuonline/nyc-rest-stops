# NYC rest stops

Finds the nearest public restrooms and public seating in New York City. Use your location, tap the map, or search for a station, park, neighborhood or cross street. After the first open it works without a signal.

Unofficial. Not made or endorsed by the city or the MTA.

## Layout

```
site/        the app: plain HTML, CSS and JavaScript, no build step
  data/      restrooms, seating and map (generated)
  sw.js      saves the app for offline use (generated)
tools/       scripts that generate site/data and sw.js
test/        browser test
```

## Run it

```
python3 -m http.server -d site 8000
```

Open http://localhost:8000. Location and offline saving need `localhost` or an HTTPS address.

To test (needs Playwright): `node test/app.js`

## Publish it

Every push to `main` publishes `site/` with GitHub Pages. The workflow skips itself while the repository is private. One-time setup: Settings > Pages > Source: "GitHub Actions".

## Change it

- After any edit in `site/`, run `python3 tools/sw.py`. Without it, phones keep the old version, and publishing fails its check.
- To refresh the data, run `tools/refresh.sh`, then commit. It prints any opening hours it could not understand.

## Known gaps

- Most benches inside parks, most subway station restrooms, and restrooms in shops, cafes and hotels are missing.
- "Likely open" is worked out from listed hours. It does not know about holidays, cleaning or repairs.
- "Dusk" is a rough time for each month.
- Seating at privately owned public spaces is what the city requires there, not a check that it is in place.
- Distances are straight lines; walking times are estimates.

## Data

- NYC Open Data: Public Restrooms, Seating Locations, Privately Owned Public Spaces, Centerline, Parks Properties, Borough Boundaries, 2020 Neighborhood Tabulation Areas
- data.ny.gov: MTA Subway Stations
- Leaflet, BSD 2-Clause. Figtree typeface, SIL Open Font License.
