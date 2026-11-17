# The remodel film's own database: a copy of prisma/dev.db brought up to schema.prisma (dev.db lags it: no
# Project.kind, no ProjectStage/ProjectSelection tables), with QA Co (qa@acme.test's org) dressed as a remodeling
# company, its test clients put away, two remodels already on the books and the homeowner the film's project is for.
#   DST=.cache/remodel-rec/rec.db python advertisement/remodel/stand/make-db.py   (overwritten)
# The schema push runs once into $STAND/base.db (prisma db push on the copy — dev.db itself is never written);
# REBASE=1 makes it again (after a pull that changed the schema).
import sqlite3, time, os, subprocess
ROOT = 'C:/Projects/JobFlex-v3-copy'
SRC = 'prisma/dev.db'; DST = os.environ.get('DST', '.cache/remodel-rec/rec.db')
BASE = os.path.join(os.path.dirname(DST), 'base.db')
os.makedirs(os.path.dirname(DST), exist_ok=True)
if os.environ.get('REBASE') or not os.path.exists(BASE):
    if os.path.exists(BASE): os.remove(BASE)
    s = sqlite3.connect(SRC); b = sqlite3.connect(BASE); s.backup(b); s.close(); b.close()
    env = dict(os.environ, DATABASE_URL='file:' + os.path.abspath(BASE).replace('\\', '/'))
    subprocess.run('npx prisma db push --skip-generate --accept-data-loss', shell=True, check=True, cwd=ROOT, env=env)
if os.path.exists(DST): os.remove(DST)
s = sqlite3.connect(BASE); d = sqlite3.connect(DST); s.backup(d); s.close()
oid = d.execute("select activeOrgId from User where email='qa@acme.test'").fetchone()[0]
now = int(time.time() * 1000); DAY = 86400000
# a paid Classic plan (manual): no plan cap, no page gate, the client's links live (a lapsed plan pauses them)
d.execute("delete from Subscription where organizationId=?", (oid,))
d.execute("insert into Subscription (id, organizationId, plan, status, provider, createdAt, updatedAt) values ('remodelrec_sub', ?, 'ENTERPRISE', 'ACTIVE', 'MANUAL', ?, ?)", (oid, now, now))
d.execute("update Organization set name='Alder & Oak Remodeling', phone='(734) 555-0148', address='2210 S State St, Ann Arbor, MI 48104', isInternal=0 where id=?", (oid,))
d.execute("delete from SyncState where key like 'rl:%'")
d.execute("update Lead set status='LOST' where organizationId=? and status in ('NEW','CLAIMED','CONTACTED')", (oid,))
d.execute("update User set name='Sam Whitaker' where email='qa@acme.test'")
# the QA runs' clients are put away (soft delete, the app's own way): the client list holds homeowners only
d.execute("update Client set deletedAt=? where organizationId=? and deletedAt is null", (now, oid))
# homeowners: 555-01xx is the fictional exchange, example.com the reserved domain
CLIENTS = [
    ('remodelrec_client', 'Laura Bennett', 'laura.bennett@example.com', '(734) 555-0183', '2418 Packard St', 'Ann Arbor', '48104'),
    ('remodelrec_c2', 'David Nguyen', 'david.nguyen@example.com', '(734) 555-0126', '1507 Granger Ave', 'Ann Arbor', '48104'),
    ('remodelrec_c3', 'Rachel Kim', 'rachel.kim@example.com', '(734) 555-0191', '3318 Burbank Dr', 'Ann Arbor', '48105'),
]
for cid, name, email, phone, addr, city, zip_ in CLIENTS:
    d.execute("delete from Client where id=?", (cid,))
    d.execute("insert into Client (id, organizationId, name, email, phone, address, city, state, zip, createdAt, updatedAt) values (?, ?, ?, ?, ?, ?, ?, 'MI', ?, ?, ?)",
              (cid, oid, name, email, phone, addr, city, zip_, now - 40 * DAY, now - 40 * DAY))
# the QA runs' proposals go to another org of the copy (the proposals list and the bell show this shop's work only);
# Michigan's 6% sales tax is the org's default rate the builder starts from, so the shop sits in Ann Arbor
other = d.execute("select id from Organization where id<>? order by createdAt limit 1", (oid,)).fetchone()[0]
d.execute("update Proposal set organizationId=? where organizationId=?", (other, oid))
# two remodels already on the books, so the workspace opens on a company's list, not an empty page
d.execute("delete from Project where organizationId=?", (oid,))
for pid, num, name, cid, budget, start, end, desc in [
    ('remodelrec_p1', 1001, 'Nguyen hall bath', 'remodelrec_c2', 18900, -12, 16, 'Hall bath: tub to walk-in shower, tile floor and wainscot, new vanity and lighting.'),
    ('remodelrec_p2', 1002, 'Kim basement finish', 'remodelrec_c3', 47200, 9, 62, 'Finish 780 sf: family room, guest bedroom and a 3/4 bath; egress window.'),
]:
    d.execute("insert into Project (id, organizationId, name, description, status, startsAt, endsAt, budget, clientId, kind, number, createdAt, updatedAt) values (?, ?, ?, ?, 'ACTIVE', ?, ?, ?, ?, 'REMODEL', ?, ?, ?)",
              (pid, oid, name, desc, now + start * DAY, now + end * DAY, budget, cid, num, now - 30 * DAY, now - 2 * DAY))
d.commit()
print('org', oid, d.execute("select name, slug from Organization where id=?", (oid,)).fetchone())
