#!/bin/bash
# Own prod build for the landscape film; tsconfig.json put back byte-for-byte after.
#   bash advertisement/landscape/stand/build.sh
# The browser's Google Maps key and the PostHog key are left out of THIS build (NEXT_PUBLIC_* are baked in at build
# time): no map load is billed — the lawn estimator draws on its own USDA aerial photo when there is no map key — and
# no analytics leave the stand.
# The type check is left to `npx tsc --noEmit` (JOBFLEX_TYPECHECKED=1): its worker runs out of a 4 GB heap here.
cd /c/Projects/JobFlex-v3-copy
DIST=${DIST:-.next-lawnrec-prod}; STAND=${STAND:-.cache/lawn-rec}
mkdir -p $STAND
cp tsconfig.json $STAND/tsconfig.before.json
node -e "const f='tsconfig.json',j=JSON.parse(require('fs').readFileSync(f,'utf8'));j.include=j.include.filter(p=>!/^\.next-/.test(p)&&!p.startsWith('.next/dev/'));require('fs').writeFileSync(f,JSON.stringify(j,null,2))"
NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY= NEXT_PUBLIC_POSTHOG_KEY= NEXT_PUBLIC_SENTRY_DSN= NEXT_PUBLIC_META_PIXEL_ID= \
JOBFLEX_TYPECHECKED=1 NODE_OPTIONS=--max-old-space-size=12288 JOBFLEX_DIST_DIR=$DIST NODE_ENV=production node --max-old-space-size=12288 node_modules/next/dist/bin/next build > $STAND/build.log 2>&1
echo "exit $?" >> $STAND/build.log
cp $STAND/tsconfig.before.json tsconfig.json
