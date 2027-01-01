#!/bin/sh
# Rebuild site/data from NYC Open Data and data.ny.gov. Needs python3, curl and network access.
set -e
cd "$(dirname "$0")/.."
mkdir -p raw
[ -d .venv ] || python3 -m venv .venv
.venv/bin/pip -q install shapely
C=https://data.cityofnewyork.us/resource
get(){ curl -fsSg --retry 2 -o "raw/$1" "$2"; }
get streets.json "$C/inkn-q76z.geojson?\$limit=200000&\$select=the_geom,rw_type,number_travel_lanes,streetwidth,stname_label,full_street_name,boroughcode" & p1=$!
get parks.json "$C/enfh-gkve.geojson?\$limit=5000&\$select=signname,typecategory,acres,multipolygon" & p2=$!
get boro.json "$C/gthc-hcne.geojson" & p3=$!
get nta.json "$C/9nt8-h7nd.geojson?\$limit=400" & p4=$!
get seats.json "$C/esmy-s8q5.json?\$limit=20000" & p5=$!
get pops.json "$C/rvih-nhyn.json?\$limit=2000" & p6=$!
get restrooms.json "$C/i7jb-7jku.json?\$limit=5000" & p7=$!
get subway.json "https://data.ny.gov/resource/39hk-dx4f.json?\$limit=1000" & p8=$!
for p in $p1 $p2 $p3 $p4 $p5 $p6 $p7 $p8; do wait "$p"; done
.venv/bin/python tools/build.py raw site/data
python3 tools/sw.py
