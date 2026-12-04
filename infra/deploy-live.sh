#!/usr/bin/env bash
# New account only: create or update the lyrtrip-live stack (infra/live.yml), which holds what the old
# account made by hand: functions, HTTP API, sweep, buckets and the two CloudFront distributions.
#
#   CERTIFICATE_ARN=arn:aws:acm:us-east-1:...:certificate/... bash infra/deploy-live.sh
#
# Deploy infra/cognito.yml (stack lyrtrip-cognito) first: the admin console needs its pool. Leave
# CERTIFICATE_ARN out for a first deploy without the domains. Then run `bash infra/deploy-site.sh`,
# which uploads the code and settings and publishes the site.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
R="--region us-east-1"
STACK="${LIVE_STACK_NAME:-lyrtrip-live}"

ACCOUNT=$(aws sts get-caller-identity --query Account --output text)
if [[ "$ACCOUNT" == 479664683751 ]]; then
  echo "This is the old account: its Lyrtrip resources were made by hand, and this stack would make second copies." >&2
  exit 1
fi

POOL_ID="${LYR_USER_POOL_ID:-$(aws cloudformation describe-stacks $R --stack-name lyrtrip-cognito \
  --query "Stacks[0].Outputs[?OutputKey=='UserPoolId'].OutputValue | [0]" --output text 2>/dev/null || true)}"
[[ -n "$POOL_ID" && "$POOL_ID" != None ]] || { echo "No lyrtrip-cognito stack: deploy infra/cognito.yml first, or set LYR_USER_POOL_ID" >&2; exit 1; }

PARAMS=("LyrUserPoolId=$POOL_ID")
[[ -n "${CERTIFICATE_ARN:-}" ]] && PARAMS+=("CertificateArn=$CERTIFICATE_ARN")
[[ -n "${WEBSITE_BUCKET_NAME:-}" ]] && PARAMS+=("WebsiteBucketName=$WEBSITE_BUCKET_NAME")

aws cloudformation deploy $R --stack-name "$STACK" --template-file infra/live.yml \
  --capabilities CAPABILITY_NAMED_IAM --no-fail-on-empty-changeset --parameter-overrides "${PARAMS[@]}"

aws cloudformation describe-stacks $R --stack-name "$STACK" --query 'Stacks[0].Outputs[].[OutputKey,OutputValue]' --output table
API_URL=$(aws cloudformation describe-stacks $R --stack-name "$STACK" --query "Stacks[0].Outputs[?OutputKey=='ApiUrl'].OutputValue | [0]" --output text)
cat <<EOF

Next:
  1. In .env.local set NEXT_PUBLIC_SEARCH_LAMBDA_URL, NEXT_PUBLIC_STRIPE_LAMBDA_URL and
     NEXT_PUBLIC_UBER_LAMBDA_URL to $API_URL
     and the COGNITO_* / NEXT_PUBLIC_COGNITO_* values to the lyrtrip-cognito stack's outputs.
  2. Copy the old functions' settings: node scripts/migrate/function-env.mjs in the Lyrcloud repo.
  3. bash infra/deploy-site.sh
  4. Point www.lyrtrip.com and lyrtrip.com at the two distributions above.
EOF
