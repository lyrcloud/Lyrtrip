# Lyrtrip

A music trip planning application built with [Next.js](https://nextjs.org), [TypeScript](https://www.typescriptlang.org/), AWS S3/CloudFront/Lambda, Amazon Cognito, and MongoDB Atlas.

## Tech Stack

- **Frontend**: Next.js 16 with App Router and TypeScript
- **Styling**: Tailwind CSS
- **Hosting**: S3 and CloudFront
- **API**: AWS Lambda behind CloudFront at `/api/*`
- **Auth**: Amazon Cognito User Pools
- **Database**: MongoDB Atlas
- **Package Manager**: npm

## Getting Started

### Prerequisites

- Node.js 18+ and npm
- A MongoDB Atlas cluster
- An Amazon Cognito User Pool with an app client that supports `USER_PASSWORD_AUTH`
- A Google Maps API key with the Maps JavaScript API and Places API enabled

### Setup

1. Install dependencies:

```bash
npm install
```

2. Create a `.env.local` file based on `.env.local.example`:

```bash
cp .env.local.example .env.local
```

3. Add credentials to `.env.local`:

- `NEXT_PUBLIC_COGNITO_REGION`
- `NEXT_PUBLIC_COGNITO_USER_POOL_CLIENT_ID`
- `COGNITO_USER_POOL_ID`
- `COGNITO_USER_POOL_CLIENT_ID`
- `MONGODB_URI`
- `MONGODB_DB_NAME`
- `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY`
- `NEXT_PUBLIC_COGNITO_DOMAIN` (Cognito Hosted UI domain, for Google/Facebook sign-in)
- `NEXT_PUBLIC_WECHAT_APP_ID` (WeChat Open Platform app ID, for WeChat sign-in)

See [SETUP_GUIDE.md](SETUP_GUIDE.md) for how to configure Google, Facebook, and WeChat sign-in end to end.

4. Run the development server:

```bash
npm run dev
```

5. Open [http://localhost:3000](http://localhost:3000).

## Project Structure

```txt
src/
├── app/              # Next.js App Router pages and layouts
├── components/       # Reusable React components
├── lib/              # Auth and API helpers
└── types/            # TypeScript type definitions

infra/
├── lambda/           # Lambda API handler and package metadata
├── deploy.sh         # S3/CloudFront/Lambda deployment script
└── template.yml      # CloudFormation/SAM template
```

## AWS Deployment

The production setup exports the Next.js frontend to static files for S3 and routes `/api/*` through Lambda behind CloudFront.

Set these environment variables before deployment:

- `AWS_REGION`
- `STACK_NAME`
- `LAMBDA_FUNCTION_NAME`
- `MONGODB_URI`
- `MONGODB_DB_NAME`
- `COGNITO_USER_POOL_ID`
- `COGNITO_USER_POOL_CLIENT_ID`
- `NEXT_PUBLIC_COGNITO_REGION`
- `NEXT_PUBLIC_COGNITO_USER_POOL_CLIENT_ID`
- `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY`

For Cloudflare or external DNS, also set `ACM_CERTIFICATE_ARN` to an ACM certificate in `us-east-1`.

```bash
chmod +x infra/deploy.sh
ENABLE_ROUTE53=false \
  ACM_CERTIFICATE_ARN=arn:aws:acm:us-east-1:123456789012:certificate/abcdef01-2345-6789-abcd-ef0123456789 \
  AWS_REGION=us-east-1 \
  STACK_NAME=lyrtrip-site \
  LAMBDA_FUNCTION_NAME=Lyrtrip \
  ./infra/deploy.sh www.lyrtrip.com
```

Then add a DNS record for the CloudFront distribution domain.

> The live site doesn't use `infra/deploy.sh` or `infra/template.yml`. In the current account
> (479664683751), www.lyrtrip.com runs on resources made by hand, and `infra/deploy-site.sh` updates them.

## Setting up in a new AWS account

The whole site can be rebuilt from this repo. Run these with a profile for the new account, in `us-east-1`.
The move itself (users, data, DNS) is planned in the Lyrcloud repo's `docs/migration-plan.md`.

1. **The shared Lyr pool** (stack `lyrtrip-cognito`):

   ```bash
   aws cloudformation deploy --region us-east-1 --stack-name lyrtrip-cognito \
     --template-file infra/cognito.yml --capabilities CAPABILITY_IAM \
     --parameter-overrides CreatePartnerClients=true \
       GoogleClientId=... GoogleClientSecret=... FacebookAppId=... FacebookAppSecret=...
   ```

   - `CreatePartnerClients=true` creates the `lyrshop-web` and `lyr-account-bridge` clients, which were
     made by hand in the old account. **Never turn it on in the old account**: that would create second copies.
   - `LyrpayClientId` names the client Lyrpay's stack makes in this pool. Deploy Lyrpay, then run this again
     with `LyrpayClientId=<its new client ID>`, so Lyrpay's code emails keep their branding.
   - `DomainPrefix` stays `lyrtrip-auth` only once the old pool's domain is deleted. The Android app's
     allowed hosts name that domain, so keeping the prefix avoids a new app release.
   - Give the outputs `LyrshopClientId` and `AccountBridgeClientId` to Lyrshop and Lyrcloud.
2. **The site's resources** (stack `lyrtrip-live`, `infra/live.yml`): the search and checkout functions,
   the HTTP API, the 5-minute sweep, the job-profiles and website buckets, and both CloudFront
   distributions.

   ```bash
   CERTIFICATE_ARN=arn:aws:acm:us-east-1:<account>:certificate/<id> bash infra/deploy-live.sh
   ```

   The script refuses to run in the old account. It prints the stack's outputs and the next steps.
3. **Settings:**
   - In `.env.local`, point `NEXT_PUBLIC_SEARCH_LAMBDA_URL`, `NEXT_PUBLIC_STRIPE_LAMBDA_URL` and
     `NEXT_PUBLIC_UBER_LAMBDA_URL` at the new API URL.
   - Point the Cognito values at the new pool.
   - Copy the functions' environment variables from the old account with
     `scripts/migrate/function-env.mjs` (Lyrcloud repo). It never prints the values.
4. **Deploy:** run `bash infra/deploy-site.sh`. When the `lyrtrip-live` stack exists, this script and
   `mobile/publish-apk.sh` read their function names, API, bucket and distributions from it. Otherwise
   they use the old account's values. The stack owns the role, the sweep and the API's CORS. The script
   still adds the `/api` routes, uploads the code and settings, and creates the SES inbound rule.
5. **Duffel:** register the webhook again with `bash infra/register-duffel-webhook.sh`. It reads the API
   URL from the stack. Then update the other outside services: Stripe webhooks, and the Google and
   Facebook redirect URLs for the new pool.

## Available Scripts

- `npm run dev` - Start the development server
- `npm run build` - Build and export the static site
- `npm run start` - Start the production server
- `npm run lint` - Run ESLint
- `npm run test` - Run Vitest

## Resources

- [Next.js Documentation](https://nextjs.org/docs)
- [Amazon Cognito Documentation](https://docs.aws.amazon.com/cognito/)
- [MongoDB Atlas Documentation](https://www.mongodb.com/docs/atlas/)
- [AWS Lambda Documentation](https://docs.aws.amazon.com/lambda/)
