# The landscape film's own database: a copy of prisma/dev.db with QA Co (qa@acme.test's org) dressed as a
# landscaping company, the homeowner the estimate goes to, and the filmed lot served from the app's parcel cache.
#   DST=.cache/lawn-rec/rec.db python advertisement/landscape/stand/make-db.py   (overwritten every take)
import sqlite3, time, os, json
SRC = 'prisma/dev.db'; DST = os.environ.get('DST', '.cache/lawn-rec/rec.db')
os.makedirs(os.path.dirname(DST), exist_ok=True)
if os.path.exists(DST): os.remove(DST)
s = sqlite3.connect(SRC); d = sqlite3.connect(DST); s.backup(d); s.close()
uid, oid = d.execute("select id, activeOrgId from User where email='qa@acme.test'").fetchone()
now = int(time.time() * 1000)
# a paid plan (manual), so neither the free plan's proposal cap nor a page gate gets in the way
d.execute("delete from Subscription where organizationId=?", (oid,))
d.execute("insert into Subscription (id, organizationId, plan, status, provider, createdAt, updatedAt) values ('lawnrec_sub', ?, 'ENTERPRISE', 'ACTIVE', 'MANUAL', ?, ?)", (oid, now, now))
# a made-up shop; the town only (no street of anyone's)
d.execute("update Organization set name='Fernwood Lawn & Landscape', phone='(919) 555-0154', address='Fuquay-Varina, NC 27526', isInternal=0 where id=?", (oid,))
d.execute("delete from SyncState where key like 'rl:%'")
d.execute("update Lead set status='LOST' where organizationId=? and status in ('NEW','CLAIMED','CONTACTED')", (oid,))
# the owner gets a person's name; the lawn estimator is an admin preview (lib/lawn/access): the stand's copy of the
# account is one, as the walks' stand account is (qa/walks/lawn-job.walk.ts)
d.execute("update User set name='Chris Navarro', isPlatformAdmin=1 where id=?", (uid,))
# the shop's own lawn rates (Settings → My prices): the estimator prices from them, not the market's middle
rates = {"ratePerPersonHour": 58, "crewSize": 2, "mowers": ["21", "48", "61rider"], "minimumStop": 50, "stopMinutes": 8,
         "mulchCostPerYd": 38, "deliveryFee": 75, "fertCostPer1000": 4.5, "seedCostPer1000": 14, "materialMarkupPct": 30,
         "haulFee": 55, "equipmentFee": 45}
d.execute("delete from SyncState where key like ?", ('lawndraft:' + oid + ':%',))
d.execute("delete from SyncState where key=?", ('lawnsettings:' + oid,))
d.execute("insert into SyncState (key, cursor, updatedAt) values (?, ?, ?)", ('lawnsettings:' + oid, json.dumps(rates), now))
# the homeowner at the filmed house; 555 is the fictional exchange, example.com the reserved domain
ADDR, CITY, ZIP = os.environ.get('C_ADDR', '7211 Sunset View Ct'), os.environ.get('C_CITY', 'Willow Spring'), os.environ.get('C_ZIP', '27592')
d.execute("delete from Client where id='lawnrec_client'")
d.execute("insert into Client (id, organizationId, name, email, phone, address, city, state, zip, createdAt, updatedAt) values ('lawnrec_client', ?, 'Emily Carter', 'emily.carter@example.com', '(919) 555-0148', ?, ?, 'NC', ?, ?, ?)",
          (oid, ADDR, CITY, ZIP, now, now))
# The filmed lot's county parcel (stand/parcels.json, saved from Wake County's open parcel data by fetch-parcel.cjs) goes
# in the stand's parcel cache, where the lawn read looks first; marked as read with the assessor's record, so no refresh
# is asked for. No owner is stored. The house outlines then come from USA Structures (public).
here = os.path.dirname(os.path.abspath(__file__))
for p in json.load(open(os.path.join(here, 'parcels.json')))['parcels']:
    ring = p['rings'][0]
    wkt = 'MULTIPOLYGON(((' + ','.join(f'{x} {y}' for x, y in ring) + ')))'
    lon = sum(x for x, _ in ring) / len(ring); lat = sum(y for _, y in ring) / len(ring)
    d.execute("delete from ParcelCache where robustId=?", ('wake-' + p['pin'],))
    d.execute("insert into ParcelCache (robustId, parcelId, owner, address, city, zip, acreage, wkt, lat, lon, fetchedAt, addressKey, countyName, stateAbbr, enrichedAt) values (?, ?, null, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
              ('wake-' + p['pin'], p['pin'], p['address'].title(), CITY, p['zip'], p['acres'], wkt, lat, lon, now, p['address'].upper(), p['county'], p['state'], now))
d.commit()
print('org', oid, d.execute("select name from Organization where id=?", (oid,)).fetchone()[0], '· client lawnrec_client')
