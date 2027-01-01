#!/usr/bin/env bash
# Deploy www.lyrtrip.com: the search API Lambda (from HEAD) and the static frontend.
#
#   bash infra/deploy-site.sh
#
# Lyrbot, the help assistant, answers with Gemini first (the shared lyrsoft/gemini secret) and Claude
# when Gemini can't; set ANTHROPIC_API_KEY in .env.local for the Claude part.
# Needs DUFFEL_API_KEY in .env.local. While it is a duffel_test_ key, flight checkouts are paid
# with the Stripe TEST key from .env.local (STRIPE_SECRET_KEY=sk_test_...) so no real card is
# charged for a test ticket; the site's own Stripe key on the Lambda is left alone. With a
# duffel_live_ key, flights are paid with the Lambda's main STRIPE_SECRET_KEY, which must be
# sk_live_ (checkout refuses otherwise).
#
# Steps: rollback version → deploy API code from HEAD → merge settings (Duffel in, leftover
# TRAVELPORT_* out) → API routes → build and publish the frontend.
set -euo pipefail

R="--region us-east-1"

cd "$(git rev-parse --show-toplevel)"
# FUNCTION, API_ID, BUCKET, DISTRIBUTIONS...: from the lyrtrip-live stack in a new account, the old values otherwise
. infra/stack-values.sh
[[ -z "$(git status --porcelain infra/lambda src)" ]] || { echo "Uncommitted changes in infra/lambda or src; commit first" >&2; exit 1; }
node scripts/extract-i18n.mjs --check
set -a; . ./.env.local; set +a
[[ -n "${DUFFEL_API_KEY:-}" ]] || { echo "Missing DUFFEL_API_KEY in .env.local" >&2; exit 1; }
if [[ "$DUFFEL_API_KEY" == duffel_test_* ]]; then
  [[ "${STRIPE_SECRET_KEY:-}" == sk_test_* ]] || { echo "Duffel test mode needs a Stripe TEST key (sk_test_...) in .env.local" >&2; exit 1; }
  export DUFFEL_STRIPE_SECRET_KEY="$STRIPE_SECRET_KEY"
else
  export DUFFEL_STRIPE_SECRET_KEY=""
fi

echo "1/5 rollback point"
aws lambda publish-version --function-name $FUNCTION $R --description "before deploy of $(git rev-parse --short HEAD)" --query Version --output text
# Keep the 10 newest rollback points; older ones are dropped (each names its commit, so the code stays in git)
for v in $(aws lambda list-versions-by-function --function-name $FUNCTION $R --query 'Versions[?Version!=`$LATEST`].Version' --output text | tr '\t' '\n' | sort -n | head -n -10); do
  aws lambda delete-function --function-name $FUNCTION --qualifier "$v" $R >/dev/null
done

echo "2/5 deploy API code from $(git rev-parse --short HEAD)"
T=$(mktemp -d)
for f in search.mjs rewards.mjs lyrpay.mjs partner.mjs courier.mjs people.mjs sso.mjs notify.mjs package.json package-lock.json i18n-strings.json; do git show "HEAD:infra/lambda/$f" > "$T/$f"; done
for f in "$T"/*.mjs; do node --check "$f"; done   # never upload code that can't load
(cd "$T" && npm ci --omit=dev --silent && zip -qr "$T.zip" .)
aws lambda update-function-code --function-name $FUNCTION $R --zip-file "fileb://$T.zip" --query LastUpdateStatus --output text
aws lambda wait function-updated-v2 --function-name $FUNCTION $R
if [[ "$LIVE_STACK" == 1 ]]; then
  # The stack made the checkout function with placeholder code. (In the old account it was uploaded by hand.)
  C=$(mktemp -d); git show HEAD:infra/lambda/stripe-checkout.mjs > "$C/stripe-checkout.mjs"
  (cd "$C" && zip -q "$C.zip" stripe-checkout.mjs)
  aws lambda update-function-code --function-name $CHECKOUT_FUNCTION $R --zip-file "fileb://$C.zip" --query LastUpdateStatus --output text
  aws lambda wait function-updated-v2 --function-name $CHECKOUT_FUNCTION $R
fi

echo "3/5 settings (Duffel, Anthropic, Easyship, Uber Direct and Guest Rides in, TRAVELPORT_* out, existing keys kept)"
ENV_FILE=$(mktemp); chmod 600 "$ENV_FILE"
export PUBLIC_API_URL JOB_PROFILE_BUCKET_FROM_STACK
aws lambda get-function-configuration --function-name $FUNCTION $R --query 'Environment.Variables' --output json |
  node -e '
    let s = ""; process.stdin.on("data", d => s += d).on("end", () => {
      const cur = JSON.parse(s || "{}") || {};
      const dropped = Object.keys(cur).filter(k => k.startsWith("TRAVELPORT_"));
      for (const k of dropped) delete cur[k];
      cur.DUFFEL_API_KEY = process.env.DUFFEL_API_KEY;
      // Hotel requests: emails from the verified lyrtrip.com domain, admin sign-in via Cognito ID tokens
      // Sender of every Lyrtrip email: support@ has a Google account whose photo Gmail shows beside the sender
      cur.SES_FROM_EMAIL = process.env.SES_FROM_EMAIL || "support@lyrtrip.com";
      for (const k of ["COGNITO_USER_POOL_ID", "COGNITO_USER_POOL_CLIENT_ID"]) if (process.env[k]) cur[k] = process.env[k];
      // Lyrbot (the help assistant) answers with Claude; without a key it offers WhatsApp and email instead
      if (process.env.ANTHROPIC_API_KEY) cur.ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY;
      // Shipping tab: courier rates and labels from Easyship
      if (process.env.EASYSHIP_API_KEY) cur.EASYSHIP_API_KEY = process.env.EASYSHIP_API_KEY;
      // Hotels, events, study, jobs and the price calendars (SerpAPI), and ride distances (Google Maps)
      for (const k of ["SERPAPI_KEY", "GOOGLE_MAPS_API_KEY"]) if (process.env[k]) cur[k] = process.env[k];
      // Partner shipping (partner.mjs): the key Lyrshop calls with, and optional markups on its labels and couriers
      for (const k of ["LYRSHOP_PARTNER_KEY", "LYRSHOP_SHIP_MARKUP", "LYRSHOP_DELIVERY_MARKUP"]) if (process.env[k]) cur[k] = process.env[k];
      // Mobile sign-in: the Lyrtrip Twilio Verify service (the account itself comes from the lyrshop/twilio secret)
      if (process.env.TWILIO_VERIFY_SERVICE_SID) cur.TWILIO_VERIFY_SERVICE_SID = process.env.TWILIO_VERIFY_SERVICE_SID;
      // Booking updates by text and push (notify.mjs): Twilio sender, Web Push keys, Firebase for the app,
      // and the Duffel webhook secret for airline schedule changes
      for (const k of ["SMS_ENABLED", "SMS_US_ENABLED", "TWILIO_SMS_FROM", "TWILIO_MESSAGING_SERVICE_SID", "VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "FCM_ENABLED", "DUFFEL_WEBHOOK_SECRET"]) if (process.env[k]) cur[k] = process.env[k];
      // Dash courier delivery: Uber Direct
      for (const k of ["UBER_DIRECT_CUSTOMER_ID", "UBER_DIRECT_CLIENT_ID", "UBER_DIRECT_CLIENT_SECRET"]) if (process.env[k]) cur[k] = process.env[k];
      // Second courier provider: DoorDash Drive, used only when DOORDASH_ENABLED=true (never with sandbox keys)
      for (const k of ["DOORDASH_ENABLED", "DOORDASH_DEVELOPER_ID", "DOORDASH_KEY_ID", "DOORDASH_SIGNING_SECRET"]) if (process.env[k]) cur[k] = process.env[k];
      // Pay with Lyrpay (lyrpay.mjs): the keys lyrpay.com/#admin > Lyr apps showed for lyrtrip
      for (const k of ["LYRPAY_SECRET_KEY", "LYRPAY_WEBHOOK_SECRET"]) if (process.env[k]) cur[k] = process.env[k];
      // Job profiles: photos and CVs in a private S3 bucket (created once by hand; see the commit notes)
      if (process.env.JOB_PROFILE_BUCKET_FROM_STACK) cur.JOB_PROFILE_BUCKET = process.env.JOB_PROFILE_BUCKET_FROM_STACK;
      else if (process.env.JOB_PROFILE_BUCKET) cur.JOB_PROFILE_BUCKET = process.env.JOB_PROFILE_BUCKET;
      // Links in study-application emails point at this API
      cur.PUBLIC_API_URL = process.env.PUBLIC_API_URL;
      // Car tab ride booking (Guest Rides): off unless RIDES_ENABLED=true; the base URL can point at the sandbox or a mock
      for (const k of ["RIDES_ENABLED", "UBER_GUEST_RIDES_BASE_URL", "UBER_GUEST_RIDES_TOKEN", "UBER_GUEST_RIDES_CLIENT_ID", "UBER_GUEST_RIDES_CLIENT_SECRET", "UBER_GUEST_RIDES_PRIVATE_KEY", "UBER_GUEST_RIDES_KEY_ID"]) if (process.env[k]) cur[k] = process.env[k];
      if (process.env.DUFFEL_STRIPE_SECRET_KEY) cur.DUFFEL_STRIPE_SECRET_KEY = process.env.DUFFEL_STRIPE_SECRET_KEY;
      else delete cur.DUFFEL_STRIPE_SECRET_KEY;   // live Duffel pays with the main STRIPE_SECRET_KEY
      require("fs").writeFileSync(process.argv[1], JSON.stringify({ Variables: cur }));
      const missing = ["SERPAPI_KEY", "GOOGLE_MAPS_API_KEY", "STRIPE_SECRET_KEY", "MONGODB_URI"].filter(k => !cur[k]);
      if (missing.length) console.log("WARNING, not set on the live server, so parts of the site will not work:", missing.join(", "));
      console.log("dropped:", dropped.join(", ") || "(none)");
    });' "$ENV_FILE"
aws lambda update-function-configuration --function-name $FUNCTION $R --timeout 120 \
  --environment "file://$ENV_FILE" --query LastUpdateStatus --output text
rm -f "$ENV_FILE"
aws lambda wait function-updated-v2 --function-name $FUNCTION $R

echo "4/5 admin permissions, API routes and CORS"
# The admin console (/admin) manages accounts in the Lyrtrip user pool only; mobile sign-in also
# creates phone accounts there and texts codes through the Twilio account Lyrshop keeps in Secrets Manager;
# Lyrbot reads the Gemini key the Lyr sites share (lyrsoft/gemini).
[[ -n "${COGNITO_USER_POOL_ID:-}" ]] || { echo "Missing COGNITO_USER_POOL_ID in .env.local" >&2; exit 1; }
if [[ "$LIVE_STACK" == 1 ]]; then
  echo "role permissions and the 5-minute sweep come from the $LIVE_STACK_NAME stack"
else
POOL_ARN=$(aws cognito-idp describe-user-pool --user-pool-id "$COGNITO_USER_POOL_ID" $R --query UserPool.Arn --output text)
ROLE_ARN=$(aws lambda get-function-configuration --function-name $FUNCTION $R --query Role --output text)
aws iam put-role-policy --role-name "${ROLE_ARN##*/}" --policy-name lyrtrip-admin-cognito --policy-document "{
  \"Version\": \"2012-10-17\",
  \"Statement\": [{
    \"Effect\": \"Allow\",
    \"Action\": [\"cognito-idp:ListUsers\", \"cognito-idp:AdminGetUser\", \"cognito-idp:AdminCreateUser\",
                 \"cognito-idp:AdminSetUserPassword\", \"cognito-idp:AdminUpdateUserAttributes\", \"cognito-idp:AdminDeleteUser\",
                 \"cognito-idp:AdminEnableUser\", \"cognito-idp:AdminDisableUser\"],
    \"Resource\": \"$POOL_ARN\"
  }, {
    \"Effect\": \"Allow\",
    \"Action\": \"secretsmanager:GetSecretValue\",
    \"Resource\": [\"arn:aws:secretsmanager:us-east-1:$(aws sts get-caller-identity --query Account --output text):secret:lyrshop/twilio-*\",
                 \"arn:aws:secretsmanager:us-east-1:$(aws sts get-caller-identity --query Account --output text):secret:lyrsoft/gemini-*\"]
  }, {
    \"Effect\": \"Allow\",
    \"Action\": [\"logs:CreateLogGroup\", \"logs:CreateLogStream\", \"logs:PutLogEvents\"],
    \"Resource\": \"arn:aws:logs:us-east-1:*:log-group:/aws/lambda/$FUNCTION:*\"
  }, {
    \"Effect\": \"Allow\",
    \"Action\": [\"ses:SendEmail\", \"ses:SendRawEmail\"],
    \"Resource\": [\"arn:aws:ses:us-east-1:$(aws sts get-caller-identity --query Account --output text):identity/lyrtrip.com\",
                 \"arn:aws:ses:us-east-1:$(aws sts get-caller-identity --query Account --output text):configuration-set/*\"]
  }]
}"
echo "admin policy on ${ROLE_ARN##*/}"
# Every 5 minutes: tracking emails for shipments and courier deliveries (and the ride sweep when rides are on)
RULE=lyrtrip-search-sweep
RULE_ARN=$(aws events put-rule --name $RULE $R --schedule-expression "rate(5 minutes)" --query RuleArn --output text)
FUNCTION_ARN=$(aws lambda get-function-configuration --function-name $FUNCTION $R --query FunctionArn --output text)
aws lambda add-permission --function-name $FUNCTION $R --statement-id $RULE --action lambda:InvokeFunction \
  --principal events.amazonaws.com --source-arn "$RULE_ARN" >/dev/null 2>&1 || echo "schedule permission exists"
aws events put-targets --rule $RULE $R --targets "Id=$FUNCTION,Arn=$FUNCTION_ARN" --query FailedEntryCount --output text
fi
FUNCTION_ARN=$(aws lambda get-function-configuration --function-name $FUNCTION $R --query FunctionArn --output text)
# Employer replies to job applications: lyrtrip.com's MX is SES inbound (rule set lyrsoft-inbound). Its
# lyrsoft-mailboxes rule stores every message in S3; lyrtrip-job-replies, right after it, invokes this
# Lambda, which acts only on jobs-<code>@lyrtrip.com and reads the stored copy (AmazonS3ReadOnlyAccess).
MAIL_RULE_SET=lyrsoft-inbound
MAIL_RULE=lyrtrip-job-replies
ACCOUNT=$(aws sts get-caller-identity --query Account --output text)
aws lambda add-permission --function-name $FUNCTION $R --statement-id ses-$MAIL_RULE --action lambda:InvokeFunction \
  --principal ses.amazonaws.com --source-account "$ACCOUNT" \
  --source-arn "arn:aws:ses:us-east-1:$ACCOUNT:receipt-rule-set/$MAIL_RULE_SET:receipt-rule/$MAIL_RULE" >/dev/null 2>&1 || echo "inbound mail permission exists"
MAIL_RULE_JSON="{\"Name\":\"$MAIL_RULE\",\"Enabled\":true,\"TlsPolicy\":\"Optional\",\"ScanEnabled\":true,\"Recipients\":[\"lyrtrip.com\"],
  \"Actions\":[{\"LambdaAction\":{\"FunctionArn\":\"$FUNCTION_ARN\",\"InvocationType\":\"Event\"}}]}"
if aws ses describe-receipt-rule --rule-set-name $MAIL_RULE_SET --rule-name $MAIL_RULE $R >/dev/null 2>&1; then
  aws ses update-receipt-rule --rule-set-name $MAIL_RULE_SET $R --rule "$MAIL_RULE_JSON" && echo "updated mail rule $MAIL_RULE"
else
  aws ses create-receipt-rule --rule-set-name $MAIL_RULE_SET --after lyrsoft-mailboxes $R --rule "$MAIL_RULE_JSON" && echo "created mail rule $MAIL_RULE"
fi
INTEGRATION=$(aws apigatewayv2 get-routes --api-id $API_ID $R --query "Items[?RouteKey=='POST /api/search'].Target" --output text)
for ROUTE in "GET /api/uber/estimates" "POST /api/flight/{proxy+}" "POST /api/hotel/{proxy+}" "GET /api/tours" "POST /api/tours" "GET /api/tours/{id}" "POST /api/admin" "POST /api/rewards" "POST /api/ship/{proxy+}" "POST /api/delivery/{proxy+}" "POST /api/ride/{proxy+}" "POST /api/jobs" "POST /api/study" "GET /api/study/doc" "GET /api/digest/unsubscribe" "POST /api/digest/unsubscribe" "POST /api/events" "POST /api/packages" "POST /api/helicopter" "POST /api/freight" "POST /api/legal" "POST /api/donations" "POST /api/client-error" "POST /api/assistant/chat" "GET /api/rates" "POST /api/i18n" "POST /api/auth/phone/{proxy+}" "POST /api/auth/lyrshop" "POST /api/auth/handoff" "POST /api/partner/{proxy+}" "POST /api/notify/{proxy+}" "POST /api/lyrpay/callback"; do
  if aws apigatewayv2 get-routes --api-id $API_ID $R --query "Items[?RouteKey=='$ROUTE'].RouteId" --output text | grep -q .; then
    echo "exists: $ROUTE"
  else
    aws apigatewayv2 create-route --api-id $API_ID $R --route-key "$ROUTE" --target "$INTEGRATION" --query RouteKey --output text
  fi
done
# Tours send the Cognito access token, so preflight must allow GET and the authorization header.
# localhost:3000 lets a local build of the site talk to this API.
if [[ "$LIVE_STACK" != 1 ]]; then   # the stack sets the same CORS in a new account
aws apigatewayv2 update-api --api-id $API_ID $R --cors-configuration \
  '{"AllowOrigins":["https://www.lyrtrip.com","https://lyrtrip.com","http://localhost:3000"],"AllowMethods":["GET","POST","OPTIONS"],"AllowHeaders":["authorization","content-type"],"MaxAge":86400}' \
  --query CorsConfiguration.AllowMethods --output text
fi
ROUTE_ID=$(aws apigatewayv2 get-routes --api-id $API_ID $R --query "Items[?RouteKey=='POST /api/travelport/{proxy+}'].RouteId" --output text)
if [[ -n "$ROUTE_ID" && "$ROUTE_ID" != None ]]; then
  aws apigatewayv2 delete-route --api-id $API_ID $R --route-id "$ROUTE_ID" && echo "removed: POST /api/travelport/{proxy+}"
else
  echo "no Travelport route"
fi

echo "5/5 frontend"
rm -rf out && npm run build >/dev/null
cd out
ROUTES=$(find . -name '*.html' ! -name index.html ! -name 404.html ! -name '_not-found.html' | sed 's|^\./||; s|\.html$||')
EXCL=""; for r in $ROUTES; do EXCL="$EXCL --exclude $r"; done
aws s3 sync . $BUCKET/ --exclude "*.html" $EXCL --only-show-errors
for f in $(find . -name '*.html' | sed 's|^\./||'); do aws s3 cp "$f" "$BUCKET/$f" --content-type text/html --cache-control no-cache --only-show-errors; done
for r in $ROUTES; do aws s3 cp "$r.html" "$BUCKET/$r" --content-type text/html --cache-control no-cache --only-show-errors; done
# Keep earlier builds' hashed JS/CSS: tabs still running an old build load them after this deploy; downloads/ holds the APK from mobile/publish-apk.sh
aws s3 sync . $BUCKET/ --delete $EXCL --exclude "_next/static/*" --exclude "downloads/*" --only-show-errors
for d in $DISTRIBUTIONS; do aws cloudfront create-invalidation --distribution-id $d --paths "/*" --query Invalidation.Id --output text; done

echo "Done. In a minute, check https://www.lyrtrip.com"
