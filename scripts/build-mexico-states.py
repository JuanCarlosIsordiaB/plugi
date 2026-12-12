"""Package INEGI's state polygons for offline station classification."""

import argparse
import gzip
import json
from pathlib import Path

SOURCE = "https://gaia.inegi.org.mx/wscatgeo/v2/geo/mgee/"
OUTPUT = Path(__file__).resolve().parents[1] / "backend/data/mexico-states.ndjson.gz"
DISPLAY_NAMES = {
    "05": "Coahuila",
    "15": "Estado de México",
    "16": "Michoacán",
    "30": "Veracruz",
}


def build(data):
    features = []
    for item in data["features"]:
        props = item["properties"]
        code = props["cve_ent"]
        geometry = item["geometry"]
        if geometry["type"] != "MultiPolygon" or not geometry["coordinates"]:
            raise ValueError(f"Missing state geometry for {code}")
        if geometry["crs"]["properties"]["name"] != "EPSG:6365":
            raise ValueError("Unexpected coordinate system. Check INEGI's source metadata.")
        for polygon in geometry["coordinates"]:
            if not polygon:
                raise ValueError(f"Empty polygon for {code}")
            for ring in polygon:
                if len(ring) < 4 or ring[0] != ring[-1]:
                    raise ValueError(f"Invalid ring for {code}")
                if any(not (-120 < lon < -85 and 13 < lat < 34) for lon, lat in ring):
                    raise ValueError(f"Unexpected coordinates for {code}")
        features.append({
            "type": "Feature",
            "properties": {"code": code, "name": DISPLAY_NAMES.get(code, props["nomgeo"])},
            "geometry": geometry,
        })
    features.sort(key=lambda feature: feature["properties"]["code"])
    if [f["properties"]["code"] for f in features] != [f"{i:02}" for i in range(1, 33)]:
        raise ValueError("Expected exactly one feature for each of Mexico's 32 entities")
    return features


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help=f"GeoJSON downloaded from {SOURCE}")
    args = parser.parse_args()
    data = json.loads(args.source.read_bytes())
    features = build(data)
    with gzip.GzipFile(filename=str(OUTPUT), mode="wb", mtime=0) as output:
        for feature in features:
            # Stream one state at a time in the API to bound parsing memory.
            feature["source"] = SOURCE
            feature["attribution"] = data["metadatos"]["Fuente_informacion_vectorial"]
            line = json.dumps(feature, ensure_ascii=False, separators=(",", ":"))
            output.write((line + "\n").encode())
    print(f"Packaged {len(features)} entities in {OUTPUT.name}")
