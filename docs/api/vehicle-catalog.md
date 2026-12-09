# Electric vehicle catalog and private vehicle profile

The base path is `/api/v1`. The catalog is public. The vehicle profile requires a buscaPila access token in `Authorization: Bearer <token>`.

| Method and path | Input | Success |
| --- | --- | --- |
| `GET /vehicle-catalog` | No input | `200` with `{ makes: [{ name, models }] }`, where `models` is an array of strings |
| `GET /account/vehicle` | Access token | `200` with `{ vehicle }`. `vehicle` is null until the owner saves one. |
| `PUT /account/vehicle` | Access token and `{ make, model, plate?, vin? }` | `200` with `{ vehicle: { make, model, plate, vin } }` |
| `DELETE /account/vehicle` | Access token | `204`, including when the owner has no saved profile |

Each account can save one private vehicle profile. A save replaces the previous profile. Make and model are required together and may be entered manually. Omit both identifiers to store only a make and model, or provide one Mexican plate or one VIN. Omitted identifiers are returned as null. Invalid input returns `400`, and invalid or missing account authentication returns `401`.

The private profile stays outside the charging contact directory. Saving or removing it does not affect any separate driver-contact registration for the same vehicle. The app tells the user that setup is optional. Remove private profile data through the private profile endpoint.

## Catalog sources and refresh

The compiled snapshot was generated on 2026-12-02 from the U.S. EPA and Department of Energy [FuelEconomy.gov download](https://fueleconomy.gov/feg/ws/index.shtml#vehicle), plus nameplates confirmed on official Mexican manufacturer pages. The source ZIP used for this snapshot has SHA-256 `5aedc6ba26b38ffbfa7c5995a3c686b51af7151b7becc63e350a4d94ca4e25b4`. The snapshot includes 48 makes and 169 model names, with EPA entries spanning model years 1998–2027. It covers the listed source markets and accepts manual entries for vehicles absent from the picker.

The importer keeps records with `atvType=EV` and `fuelType1=Electricity`, folds case, and consolidates known trim labels to the model name. The Mexican additions are from [BYD](https://www.byd.com/mx), [Chevrolet](https://www.chevrolet.com.mx/vehiculos-electricos/spark-euv), [Geely](https://www.geelymexico.com/autos-electricos), [GWM](https://www.gwm-mx.com/es/models/ora-03-back), [JAC electric models](https://info.jac.mx/lp-familia-electricos), [JAC E30X](https://www.jac.mx/e30x), [MG4](https://www.mgmotor.com.mx/vehiculos/mg4), [MG Cyberster](https://coacalco.mgmotor.com.mx/vehiculos/cyberster), [Renault Kangoo E-Tech](https://www.renault.com.mx/vehiculos-utilitarios/kangoo-e-tech.html), and [Renault Megane E-Tech](https://www.renault.com.mx/autos-electricos/megane-e-tech-100-electric.html).

Download the current `vehicles.csv.zip` from FuelEconomy.gov and run `python3 scripts/build-vehicle-catalog.py /path/to/vehicles.csv.zip` from the repository root. Review the generated `backend/data/vehicle-catalog.json` and update this snapshot description when refreshing it. The backend build bundles the snapshot in `dist/data`. The API serves it locally. Saved identifiers are encrypted with the existing backend `AUTH_ENCRYPTION_KEY`.
