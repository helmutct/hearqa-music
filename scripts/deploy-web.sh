#!/usr/bin/env bash
# Deploy the Music web build (dist-web/) to S3 + invalidate CloudFront.
#
# Usage:
#   npm run deploy:web              # builds, then runs this
#   npm run build:web && bash scripts/deploy-web.sh
#
# Pre-req:
#   - AWS credentials configured (AWS_PROFILE=techrocks) for us-east-1
#   - The bucket + distribution exist (hearqa-terraform/website-music/)
#
# IMPORTANT: always deploy through this script, never a raw `aws s3 sync`.
# hearqa-website hit a real production bug from that shortcut — the Service
# Worker's CACHE_NAME must change on every deploy or an already-installed SW
# never re-installs and keeps serving stale JS forever, regardless of how
# fresh S3/CloudFront are.

set -euo pipefail

OUT_DIR="$(dirname "$0")/../dist-web"
BUCKET="hearqa-music-website"
REGION="us-east-1"

# Resolved from terraform rather than hardcoded, so a rebuilt distribution
# can't silently invalidate the wrong one. Override with DISTRIBUTION=... to
# skip the lookup.
if [[ -z "${DISTRIBUTION:-}" ]]; then
  DISTRIBUTION=$(cd "$(dirname "$0")/../../hearqa-terraform" \
    && terraform output -raw hearqa_music_website_cloudfront_distribution_id 2>/dev/null || true)
fi
if [[ -z "${DISTRIBUTION:-}" ]]; then
  echo "[deploy-web] could not resolve the CloudFront distribution id." >&2
  echo "[deploy-web] run 'terraform apply' in hearqa-terraform/ first, or set" >&2
  echo "[deploy-web] DISTRIBUTION=<id> explicitly. Aborting." >&2
  exit 2
fi

if [[ ! -d "$OUT_DIR" ]]; then
  echo "[deploy-web] dist-web/ not found at $OUT_DIR — run 'npm run build:web' first" >&2
  exit 1
fi

# Build freshness guard — catches a stale/crashed build being deployed by
# mistake rather than failing silently much later.
MAX_OUT_AGE_MIN=10
ASSETS_DIR="$OUT_DIR/assets"
if [[ ! -d "$ASSETS_DIR" ]]; then
  echo "[deploy-web] freshness: $ASSETS_DIR does not exist." >&2
  echo "[deploy-web] freshness: did 'npm run build:web' succeed? Aborting." >&2
  exit 4
fi
fresh_chunk=$(find "$ASSETS_DIR" -maxdepth 1 -name '*.js' -mmin -$MAX_OUT_AGE_MIN -print -quit)
if [[ -z "$fresh_chunk" ]]; then
  newest_chunk=$(ls -1t "$ASSETS_DIR"/*.js 2>/dev/null | head -1)
  newest_age="(none)"
  if [[ -n "$newest_chunk" ]]; then
    newest_age=$(stat -c '%y' "$newest_chunk" 2>/dev/null || stat -f '%Sm' "$newest_chunk" 2>/dev/null)
  fi
  echo "[deploy-web] freshness: no .js chunk in $ASSETS_DIR has been written" >&2
  echo "[deploy-web] freshness: in the last $MAX_OUT_AGE_MIN minutes (newest: $newest_age)." >&2
  echo "[deploy-web] freshness: re-run 'npm run build:web', then retry. Aborting to avoid" >&2
  echo "[deploy-web] freshness: shipping a stale bundle." >&2
  exit 5
fi
echo "[deploy-web] freshness check OK (newest chunk is < $MAX_OUT_AGE_MIN min old)"

# Service-worker cache-bust — see public-web/sw.js's CACHE_NAME.
SW_FILE="$OUT_DIR/sw.js"
if [[ -f "$SW_FILE" ]]; then
  git_sha=$(git rev-parse --short HEAD 2>/dev/null || echo nogit)
  build_id="${git_sha}-$(date +%s)"
  if grep -q '__HEARQA_BUILD_ID__' "$SW_FILE"; then
    sed "s/__HEARQA_BUILD_ID__/${build_id}/g" "$SW_FILE" > "$SW_FILE.tmp"
    mv "$SW_FILE.tmp" "$SW_FILE"
    echo "[deploy-web] stamped sw.js CACHE_NAME BUILD_ID=$build_id"
  else
    echo "[deploy-web] WARNING: __HEARQA_BUILD_ID__ placeholder not found in dist-web/sw.js" >&2
    echo "[deploy-web] WARNING: SW may not update on this deploy — check public-web/sw.js" >&2
  fi
else
  echo "[deploy-web] WARNING: $SW_FILE not found — skipping SW cache-bust" >&2
fi

echo "[deploy-web] syncing $OUT_DIR -> s3://$BUCKET ..."
aws s3 sync "$OUT_DIR/" "s3://$BUCKET/" --delete --region "$REGION" --only-show-errors

# Force-upload the manifest with application/manifest+json — without an
# explicit content-type the AWS CLI infers application/octet-stream and Chrome
# refuses to parse it as a PWA manifest.
if [[ -f "$OUT_DIR/manifest.json" ]]; then
  echo "[deploy-web] re-uploading manifest.json with application/manifest+json ..."
  aws s3 cp "$OUT_DIR/manifest.json" "s3://$BUCKET/manifest.json" \
    --content-type "application/manifest+json" \
    --metadata-directive REPLACE \
    --region "$REGION" \
    --only-show-errors
fi

echo "[deploy-web] invalidating CloudFront /* ..."
invalidation_id=$(aws cloudfront create-invalidation \
  --distribution-id "$DISTRIBUTION" \
  --paths "/*" \
  --query 'Invalidation.Id' \
  --output text)
echo "[deploy-web] invalidation id: $invalidation_id"
echo "[deploy-web] done — https://music.hearqa.com"
