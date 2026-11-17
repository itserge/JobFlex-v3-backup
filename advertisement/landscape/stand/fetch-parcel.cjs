// The filmed lot's county parcel, saved once from Wake County's open parcel data (a free public ArcGIS service — the
// same lot line a ReportAll lookup returns, without the billed lookup). make-db.py puts it in the stand's parcel
// cache, where the lawn estimator reads its lot line first. The owner's name is not kept.
//   node advertisement/landscape/stand/fetch-parcel.cjs 0696340778 [more PINs]   → stand/parcels.json
const fs = require("fs"), path = require("path");
const WAKE = "https://maps.wakegov.com/arcgis/rest/services/Property/Parcels/MapServer/0/query";
(async () => {
  const pins = process.argv.slice(2);
  const q = new URLSearchParams({ where: `PIN_NUM IN (${pins.map((p) => `'${p.replace(/\D/g, "")}'`).join(",")})`, outFields: "PIN_NUM,SITE_ADDRESS,ZIPNUM,DEED_ACRES,YEAR_BUILT", returnGeometry: "true", outSR: "4326", f: "json" });
  const j = await (await fetch(`${WAKE}?${q}`)).json();
  const out = (j.features || []).map((f) => ({ pin: f.attributes.PIN_NUM, address: f.attributes.SITE_ADDRESS, zip: String(f.attributes.ZIPNUM || ""), acres: f.attributes.DEED_ACRES, yearBuilt: f.attributes.YEAR_BUILT, county: "Wake", state: "NC", rings: f.geometry.rings }));
  fs.writeFileSync(path.join(__dirname, "parcels.json"), JSON.stringify({ source: WAKE, fetched: new Date().toISOString().slice(0, 10), parcels: out }, null, 1));
  console.log(out.map((p) => `${p.pin} ${p.address} ${p.acres} ac, ${p.rings[0].length} pts`).join("\n"));
})();
