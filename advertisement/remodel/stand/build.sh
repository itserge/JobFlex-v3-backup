#!/bin/bash
# Own prod build for the remodel film; tsconfig.json put back byte-for-byte after.
#   bash advertisement/remodel/stand/build.sh
cd /c/Projects/JobFlex-v3-copy
DIST=${DIST:-.next-remodelrec-prod}; STAND=${STAND:-.cache/remodel-rec}
mkdir -p $STAND
cp tsconfig.json $STAND/tsconfig.before.json
node -e "const f='tsconfig.json',j=JSON.parse(require('fs').readFileSync(f,'utf8'));j.include=j.include.filter(p=>!/^\.next-/.test(p)&&!p.startsWith('.next/dev/'));require('fs').writeFileSync(f,JSON.stringify(j,null,2))"
# nothing paid or tracked in the browser bundle: no Maps key (address fields stay plain text), no Pixel, no Stripe, no PostHog
NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY= NEXT_PUBLIC_META_PIXEL_ID= NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY= NEXT_PUBLIC_POSTHOG_KEY= \
  NODE_OPTIONS=--max-old-space-size=8192 JOBFLEX_DIST_DIR=$DIST NODE_ENV=production node --max-old-space-size=8192 node_modules/next/dist/bin/next build > $STAND/build.log 2>&1
echo "exit $?" >> $STAND/build.log
cp $STAND/tsconfig.before.json tsconfig.json
