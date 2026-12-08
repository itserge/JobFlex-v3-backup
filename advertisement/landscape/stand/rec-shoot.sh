#!/bin/bash
# The landscape demo recording, one format: a fresh stand (every take saves an estimate and sends a proposal, so every
# take starts from a new copy of dev.db), then the camera.
#   bash advertisement/landscape/stand/rec-shoot.sh 16x9|4x5
# Needs the build: bash advertisement/landscape/stand/build.sh
cd /c/Projects/JobFlex-v3-copy
export PORT=${PORT:-4111} DIST=${DIST:-.next-lawnrec-prod} STAND=${STAND:-.cache/lawn-rec} DBNAME=${DBNAME:-rec.db}
export BASE=http://localhost:$PORT
# a node_modules with playwright-core (the npx playwright cache on the shoot's machine)
export NODE_PATH=${NODE_PATH:-C:/Users/ivana/AppData/Local/npm-cache/_npx/9833c18b2d85bc59/node_modules}
pid=$(netstat -ano | grep ":$PORT .*LISTENING" | awk '{print $NF}' | head -1)
[ -n "$pid" ] && taskkill //PID $pid //F //T >/dev/null
sleep 2
DST=$STAND/$DBNAME python advertisement/landscape/stand/make-db.py >/dev/null || exit 1
# dev.db trails the schema (columns added since it was made): the stand's copy is brought up to it
DATABASE_URL="file:C:/Projects/JobFlex-v3-copy/$STAND/$DBNAME" npx prisma db push --skip-generate --accept-data-loss >/dev/null 2>&1 || { echo "db push failed"; exit 1; }
node advertisement/landscape/stand/serve.cjs >/dev/null
for i in $(seq 1 60); do curl -s -o /dev/null -w "%{http_code}" $BASE/auth/login 2>/dev/null | grep -q 200 && break; sleep 2; done
export MSYS_NO_PATHCONV=1
node advertisement/landscape/stand/login.cjs && node advertisement/landscape/record.js ${1:-16x9}
