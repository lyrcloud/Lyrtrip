# Sourced by infra/deploy-site.sh and mobile/publish-apk.sh: where www.lyrtrip.com lives.
#
# In a new account everything comes from the lyrtrip-live stack (infra/live.yml). The old account
# (479664683751) has no such stack: its functions, API, bucket and distributions were made by hand,
# so the values below are its own.
LIVE_STACK_NAME="${LIVE_STACK_NAME:-lyrtrip-live}"

_live_output() {
  aws cloudformation describe-stacks --region us-east-1 --stack-name "$LIVE_STACK_NAME" \
    --query "Stacks[0].Outputs[?OutputKey=='$1'].OutputValue | [0]" --output text
}

if aws cloudformation describe-stacks --region us-east-1 --stack-name "$LIVE_STACK_NAME" >/dev/null 2>&1; then
  LIVE_STACK=1
  FUNCTION=$(_live_output SearchFunctionName)
  CHECKOUT_FUNCTION=$(_live_output CheckoutFunctionName)
  API_ID=$(_live_output ApiId)
  PUBLIC_API_URL=$(_live_output ApiUrl)
  BUCKET="s3://$(_live_output WebsiteBucket)"
  JOB_PROFILE_BUCKET_FROM_STACK=$(_live_output JobProfileBucket)
  DISTRIBUTIONS=$(_live_output DistributionIds)
else
  LIVE_STACK=0
  FUNCTION=lyrtrip-search
  CHECKOUT_FUNCTION=lyrtrip-stripe-checkout
  API_ID=73j9469lxd
  PUBLIC_API_URL=https://73j9469lxd.execute-api.us-east-1.amazonaws.com
  BUCKET=s3://lyrtrip-website-hosting
  JOB_PROFILE_BUCKET_FROM_STACK=
  DISTRIBUTIONS="E2MAYSXZB0XTQ1 E2T1R9OO63W8NI"
fi
