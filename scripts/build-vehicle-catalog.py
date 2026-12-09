"""Generate the EV picker catalog from the official FuelEconomy.gov vehicle ZIP."""

import argparse
import csv
import io
import json
import re
import zipfile
from collections import defaultdict
from pathlib import Path

# EPA labels often distinguish tire sizes, batteries and drivetrain trims.
# Only known nameplates are collapsed; unfamiliar labels remain selectable.
FAMILIES = {
    "Acura": ("ZDX",),
    "Audi": ("A6 e-tron", "e-tron", "e-tron GT", "e-tron S", "e-tron Sportback",
             "Q4", "Q6", "Q8", "RS e-tron GT", "S e-tron GT", "S6 e-tron", "SQ6", "SQ8"),
    "BMW": ("i3", "i3s", "i4", "i5", "i7", "iX", "iX3", "iX4", "iX5"),
    "Cadillac": ("Celestiq", "Lyriq", "Optiq", "Vistiq"),
    "Chevrolet": ("Blazer EV", "Bolt EUV", "Bolt EV", "Equinox EV", "Silverado EV"),
    "Dodge": ("Charger",),
    "Fiat": ("500e",),
    "Fisker": ("Ocean",),
    "Ford": ("F-150 Lightning", "Mustang Mach-E"),
    "GMC": ("Hummer EV Pickup", "Hummer EV SUV", "Sierra EV"),
    "Genesis": ("Electrified G80", "Electrified GV70", "GV60"),
    "Honda": ("Prologue",),
    "Hyundai": ("Ioniq Electric", "Ioniq 5", "Ioniq 6", "Ioniq 9", "Kona Electric"),
    "Jaguar": ("I-Pace",),
    "Jeep": ("Recon", "Wagoneer S"),
    "Kia": ("EV3", "EV6", "EV9"),
    "Lexus": ("ES", "RZ", "TZ"),
    "Lucid": ("Air", "Gravity"),
    "Maserati": ("Grecale Folgore",),
    "Mercedes-Benz": ("AMG EQE", "AMG EQS", "AMG GT", "EQB", "EQE", "EQS", "GLB"),
    "MINI": ("Countryman SE ALL4",),
    "Nissan": ("Ariya", "Leaf"),
    "Polestar": ("2", "3", "4"),
    "Porsche": ("Cayenne", "Macan", "Taycan"),
    "Rivian": ("R1S", "R1T", "R2"),
    "Rolls-Royce": ("Spectre",),
    "Subaru": ("Solterra", "Trailseeker", "Uncharted"),
    "Tesla": ("Cybertruck", "Model 3", "Model S", "Model X", "Model Y", "Roadster"),
    "Toyota": ("bZ", "bZ Woodland", "bZ4X", "C-HR", "RAV4 EV"),
    "VinFast": ("VF 6", "VF 7", "VF 8", "VF 9"),
    "Volkswagen": ("ID. Buzz", "ID.4"),
    "Volvo": ("C40", "EC40", "EX30", "EX40", "EX60", "EX90", "XC40"),
}

RENAMED = {
    ("Audi", "q4"): "Q4 e-tron",
    ("Audi", "q6"): "Q6 e-tron",
    ("Audi", "q8"): "Q8 e-tron",
    ("Audi", "sq6"): "SQ6 e-tron",
    ("Audi", "sq8"): "SQ8 e-tron",
    ("Chevrolet", "bolt"): "Bolt EV",
    ("Dodge", "charger"): "Charger Daytona",
    ("Lexus", "es"): "ES Electric",
}

# These nameplates are confirmed by Mexican manufacturer sites.
MEXICO_MODELS = {
    "BYD": ("Dolphin Mini", "Seal", "Sealion 7", "Yuan Pro"),
    "Chevrolet": ("Spark EUV",),
    "Geely": ("EX2", "EX5"),
    "GWM": ("ORA 03",),
    "JAC": ("E 10X", "E30X", "E J7", "E Sei4 Pro"),
    "MG": ("Cyberster", "MG4"),
    "Renault": ("Kangoo E-Tech", "Megane E-Tech"),
}


def normalize_model(make, model):
    model = " ".join(model.split())
    for family in sorted(FAMILIES.get(make, ()), key=len, reverse=True):
        if re.match(re.escape(family) + r"(?=$|[\s(])", model, re.IGNORECASE):
            model = family
            break
    return RENAMED.get((make, model.casefold()), model)


def build_catalog(source):
    grouped = defaultdict(dict)
    with zipfile.ZipFile(source) as archive, archive.open("vehicles.csv") as csv_file:
        rows = csv.DictReader(io.TextIOWrapper(csv_file, encoding="utf-8-sig"))
        if not {"make", "model", "atvType", "fuelType1"} <= set(rows.fieldnames or []):
            raise ValueError("FuelEconomy.gov vehicle columns are missing")
        for row in rows:
            if row["atvType"] != "EV" or row["fuelType1"] != "Electricity":
                continue
            make = row["make"].strip()
            if make.casefold() == "vinfast":
                make = "VinFast"
            model = normalize_model(make, row["model"])
            if make and model:
                grouped[make][model.casefold()] = model

    if not grouped:
        raise ValueError("No battery electric vehicles found in the source")
    for make, models in MEXICO_MODELS.items():
        for model in models:
            grouped[make][model.casefold()] = model
    return {"makes": [
        {"name": make, "models": sorted(models.values(), key=str.casefold)}
        for make, models in sorted(grouped.items(), key=lambda item: item[0].casefold())
    ]}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="FuelEconomy.gov vehicles.csv.zip")
    parser.add_argument("--output", type=Path,
                        default=Path(__file__).resolve().parents[1] / "backend/data/vehicle-catalog.json")
    args = parser.parse_args()
    catalog = build_catalog(args.source)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(catalog, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"{len(catalog['makes'])} makes, {sum(len(make['models']) for make in catalog['makes'])} models")


if __name__ == "__main__":
    main()
