#!/bin/bash
# The remodel demo recording, one format: a fresh stand (the take creates a project, a proposal, a change order and a
# payment, so every take starts from a new copy of the database), then the camera.
#   bash advertisement/remodel/stand/rec-shoot.sh 16x9|4x5
# Needs the build: bash advertisement/remodel/stand/build.sh
cd /c/Projects/JobFlex-v3-copy
export PORT=${PORT:-4137} DIST=${DIST:-.next-remodelrec-prod} STAND=${STAND:-.cache/remodel-rec} DBNAME=${DBNAME:-rec.db}
export BASE=http://localhost:$PORT
# a node_modules with playwright-core (the npx playwright cache on the shoot's machine)
export NODE_PATH=${NODE_PATH:-C:/Users/ivana/AppData/Local/npm-cache/_npx/9833c18b2d85bc59/node_modules}
# stop this stand's own server from the last take (its pid file) — never whatever else holds a port
[ -f $STAND/server.pid ] && taskkill //PID $(cat $STAND/server.pid) //F //T >/dev/null 2>&1 && sleep 2
if netstat -ano | grep -q ":$PORT .*LISTENING"; then echo "port $PORT is taken by another process — set PORT=…"; exit 1; fi
DST=$STAND/$DBNAME python advertisement/remodel/stand/make-db.py >/dev/null
node advertisement/remodel/stand/serve.cjs | sed -n "s/^pid //p" > $STAND/server.pid
for i in $(seq 1 60); do curl -s -o /dev/null -w "%{http_code}" $BASE/auth/login 2>/dev/null | grep -q 200 && break; sleep 2; done
export MSYS_NO_PATHCONV=1
[ -n "$NO_REC" ] && exit 0
node advertisement/remodel/stand/login.cjs && node advertisement/remodel/record.js ${1:-16x9}
