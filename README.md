# Fab D Catalog

Firebase-hosted PWA for Fab D design catalogues (public site + `/admin` dashboard).

## Stack

- Vite + React + TypeScript (PWA)
- Firebase Auth (phone OTP), Firestore, Storage, Hosting, Cloud Functions, Analytics

## Local setup

1. Use Firebase account `taosif.7@gmail.com` and project `fabd-project`
2. Copy env (already created locally as `web/.env` — do not commit):
   - Set `VITE_WHATSAPP_NUMBER` (digits with country code, e.g. `9198XXXXXXXX`)
3. Enable products in Firebase Console (see below)
4. Install & run:

```bash
npm --prefix web install
npm --prefix functions install
npm run dev
```

Open http://localhost:5173

## Firebase Console checklist (`fabd-project`)

Do these once (~10–15 min):

1. **Upgrade to Blaze** (needed for Cloud Functions + Phone Auth SMS)  
   https://console.firebase.google.com/project/fabd-project/usage/details
2. **Firestore** → Create database → production mode → location `asia-south1`  
   https://console.firebase.google.com/project/fabd-project/firestore
3. **Storage** → Get started → same region if asked  
   https://console.firebase.google.com/project/fabd-project/storage
4. **Authentication** → Sign-in method → enable **Phone**  
   https://console.firebase.google.com/project/fabd-project/authentication/providers
5. Add authorized domains if needed (`localhost` is default)
6. Deploy rules + functions after Blaze is on:

```bash
npm run deploy:rules
npm run deploy:functions
npm run deploy:hosting
```

7. **Admin allowlist** — in Firestore create document:
   - Collection: `admins`
   - Document ID: `+91XXXXXXXXXX` (exact E.164 phone)
   - Fields: `{ "name": "Operator" }` (any field is fine)

## Admin

- `/admin/login` → phone OTP (allowlisted in Firestore `admins/+91…`, then `syncAdminClaim` sets `admin` custom claim)
- Catalogues: create, drag reorder, edit images (Hero / Preview / Full buckets)
- Coupons: max accesses + expiry (default/max 3 days), copy redeem URL

## Public

- `/` catalogue list
- `/catalog/:slug` previews + WhatsApp unlock
- `/catalog/:slug?coupon=CODE` unlock + download zip

## CI / deploy (GitHub Actions)

Push to `main` (or **Actions → Deploy Firebase → Run workflow**) deploys Hosting + Rules + Functions.

One-time secrets (personal GitHub account `Taosif7`):

```bash
gh auth login   # as Taosif7
./scripts/set-ci-secrets.sh /tmp/fabd-github-sa.json
```

Service account: `github-actions-deploy@fabd-project.iam.gserviceaccount.com` (already created in GCP).

Live site: https://fabd-project.web.app
