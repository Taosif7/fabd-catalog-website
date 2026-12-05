---
name: Fab D Catalog PWA
overview: "Build Fab D as a single Firebase-hosted PWA (minimal public UI + basic /admin): phone-OTP operator login, drag-and-drop catalog/image customization, watermarked previews, WhatsApp manual unlock, coupons with access limits + 3-day expiry, zip download, and Firebase Analytics. Polish public design after core flows work."
todos:
  - id: firebase-foundation
    content: Scaffold Vite React PWA + Firebase (Auth phone OTP, Firestore, Storage, Hosting, Functions, Analytics) and security rules
    status: pending
  - id: admin-catalogs
    content: Build Firebase-hosted /admin with phone OTP login, catalog CRUD, and drag-and-drop reorder for catalogs + images (hero/preview/full)
    status: pending
  - id: watermark-fn
    content: Cloud Function to watermark preview uploads into preview_wm/
    status: pending
  - id: public-catalog-ui
    content: Public home carousel, catalog list/detail, free previews, WhatsApp Unlock
    status: pending
  - id: coupon-redeem
    content: Coupon generate/redeem with editable maxAccesses, date expiry (default/max 3 days), session-aware URL access counting (no device bind)
    status: pending
  - id: zip-download
    content: Authorized Download-all zip for free catalogs and redeemed paid catalogs
    status: pending
  - id: analytics
    content: Firebase Analytics events + simple admin overview counters
    status: pending
isProject: false
---

# Fab D Catalog PWA (Firebase)

## Product decisions (locked)

- Brand: **Fab D**
- Buyers: B2B design firms
- Payments v1: manual via WhatsApp (`wa.me`); operator generates coupon after payment
- Every catalog shows **at least some free preview images** (no fully-blank paid catalogs)
- Free catalogs: all images downloadable without coupon
- Paid catalogs: previews free + full set after coupon
- Coupon limit: **URL access count**, editable per coupon at generation time
- Coupon **expiry**: date-based; default **3 days** from creation; operator can set a different expiry date at generation (capped at 3 days max from creation unless we later raise the cap)
- **No per-device lock in v1** — access count + revoke is enough; device bind deferred unless abuse appears
- Previews are **watermarked**; unlocked full images stay clean
- Operator scale: single-operator WhatsApp flow is fine for v1
- Stack: **Firebase-only** (Hosting, Auth, Firestore, Storage, Cloud Functions, Analytics)
- Client: installable **PWA** (public site + operator dashboard in the **same** Firebase Hosting app)
- Operator login: **phone number OTP** (Firebase Phone Auth), allowlisted numbers only
- Admin UX: **drag-and-drop** friendly customization for catalog order and images inside a catalog

## Why no device lock (v1 decision)

Firebase Anonymous Auth `uid` is **only partially stable**:

- Stable across refresh and normal reopen in the **same browser profile**
- Usually stable after Add to Home Screen (same profile)
- **Breaks** when: WhatsApp in-app browser vs Chrome, clear site data, new phone, private mode, another employee’s laptop

For design firms, that breakage hits legitimate buyers (phone open → desktop download, or two designers) harder than it stops casual forwarding. **Recommendation: do not lock per device in v1.**

Abuse controls that stay:

1. Unguessable coupon codes in the URL
2. Editable `maxAccesses` (operator sets 1–N at generation)
3. Session-aware counting (same tab/session refresh does not burn multiple uses)
4. Operator revoke + reissue from dashboard
5. Watermarked previews so unpaid sharing is low value

If forwarding becomes a real problem later, add an optional “lock to first browser” toggle on coupon create — not the default.

## Coupon access rules (v1)

1. Customer opens redeem URL: `/catalog/:slug?coupon=XXXX`
2. Cloud Function `redeemCoupon`:
   - Validates code, catalog match, status `active`
   - Rejects if `now > expiresAt` → treat as expired (`status` may flip to `expired`)
   - Rejects if `accessCount >= maxAccesses`
   - Increments access once per **browser session** (`sessionId`); same session refresh reuses unlock without burning another access
   - New browser / new session burns another access until exhausted
3. Unlocked full images served only via short-lived **Storage signed URLs** after redeem succeeds
4. When `accessCount >= maxAccesses`, status → `exhausted`
5. On create: `expiresAt = createdAt + 3 days` by default; operator can pick an earlier date; UI enforces max 3 days from creation

Buyer Auth: **not required** for browsing/redeem in v1. Operator Auth: **phone OTP** only.

## End-to-end flow

```mermaid
sequenceDiagram
  participant Firm as DesignFirm
  participant PWA as FabDPWA
  participant Fn as CloudFunctions
  participant WA as WhatsApp
  participant Op as Operator
  participant FS as FirestoreStorage

  Firm->>PWA: Browse catalogs and watermarked previews
  Firm->>PWA: Tap Unlock
  PWA->>WA: wa.me with catalog link and message
  Op->>WA: Collect UPI payment
  Op->>FS: Create coupon maxAccesses editable
  Op->>WA: Send redeem URL
  Firm->>PWA: Open URL with coupon
  PWA->>Fn: redeemCoupon
  Fn->>FS: Increment access if new session
  Fn-->>PWA: Unlock plus signed URLs
  Firm->>PWA: Download all zip
  PWA->>Fn: createCatalogZip
  Fn-->>Firm: Zip download
```

## Information architecture

**Public PWA**
- Home: brand-forward hero, carousel of featured catalogs, clear B2B catalog positioning
- Catalog list: hero thumb, free/paid badge, preview count
- Catalog detail: hero, watermarked preview gallery, Unlock (paid) or Download all (free)
- Coupon unlock view: remaining accesses, Download all
- Install prompt / PWA manifest (Fab D name + icons)

**Operator dashboard** (same Firebase Hosting app at `/admin`)
- Login: Indian phone number + SMS OTP (Firebase Phone Auth); only numbers in `admins` allowlist can enter
- Catalogs list: drag to reorder featured/public order; create/edit/delete
- Catalog editor (friendly DnD UI):
  - Upload images in bulk
  - Drag images between buckets: **Hero** (one), **Free preview**, **Full (locked)**
  - Drag to reorder within each bucket (public gallery + zip order follow this)
  - Mark free vs paid, price label, title, featured toggle
  - Live thumb strip so operators see order before save
- Coupon create: select catalog, editable `maxAccesses` (default 3), expiry date (default +3 days, max +3 days), optional note (WhatsApp name / amount), copy redeem URL
- Coupon list: code, catalog, access used/max, expires at, created at, revoke
- Analytics overview: catalog views, unlock taps, redeems, downloads, top catalogs (from Analytics + thin Firestore counters)

## Data model (Firestore)

- `catalogs/{id}` — `title`, `slug`, `isFree`, `priceLabel`, `featured`, `sortOrder`, `whatsappMessage`, `createdAt`, `updatedAt`
- `catalogs/{id}.images[]` — ordered items `{ id, path, role: hero|preview|full, sortOrder }` (array order + `sortOrder` kept in sync on drag-save)
- `coupons/{code}` — `catalogId`, `maxAccesses`, `accessCount`, `lastSessionId`, `expiresAt`, `note`, `status` (`active|revoked|exhausted|expired`), `createdBy`, `createdAt`
- `analyticsDaily/{yyyy-mm-dd}` — counters for dashboard (optional aggregate docs)
- `admins/{phoneE164}` — allowlisted operator phones (e.g. `+91...`); after login, rules check Auth phone matches

Storage layout: `catalogs/{id}/images/{imageId}` originals; `catalogs/{id}/preview_wm/{imageId}` watermarked derivatives for `role=preview`.

## Firebase backend responsibilities

- **Hosting**: one SPA for public PWA + `/admin` dashboard
- **Auth**: Phone OTP for operators (reCAPTCHA / invisible); buyers unauthenticated
- **Storage**: originals + watermarked previews; security rules deny public read of `role=full` paths
- **Cloud Functions**:
  - `onPreviewUpload` / on image role→preview → generate watermarked derivative (“Fab D”)
  - `redeemCoupon` → validate expiry + session-aware access increment
  - `createCatalogZip` → zip full images for authorized redeem, stream/signed URL
- **Analytics**: events `catalog_view`, `unlock_tap`, `coupon_redeem`, `download_all`, `pwa_install`

## Watermarking

- Apply **only to free preview images** on upload (Cloud Function + sharp)
- Visible diagonal “Fab D” mark; keep previews useful but not print-ready
- Full catalog images remain unmarked after unlock

## WhatsApp unlock (v1)

- Config: business number + message template
- Unlock button opens: `https://wa.me/<number>?text=<urlencoded>`
- Message includes catalog name + public catalog URL
- No WhatsApp Business API in v1

## Design direction (v1 = minimal, polish later)

- **Public site v1: minimal functional UI** — clear layout, Fab D name, catalog list/detail, Unlock / Download; no polished showroom visual pass yet
- **Dashboard v1: basic** — usable forms, lists, DnD; no design-system polish
- Revisit public website visual design **after** core flows work (post-dev design pass)
- Still mobile-usable and installable as PWA; English-first
- Deferred design goals (post-dev): showroom feel, navy/charcoal + fabric neutrals, brand-first hero composition, carousel polish

## Suggested implementation stack

- Vite + React + TypeScript
- `vite-plugin-pwa`
- Firebase JS SDK + Cloud Functions (Node 20)
- React Router
- `@dnd-kit/core` + `@dnd-kit/sortable` for catalog/image drag-and-drop
- Admin: routes under `/admin/*` in the same app (no separate admin host)

## MVP scope (build order)

1. Firebase project wiring, Phone Auth, rules, PWA shell with Fab D branding
2. `/admin` phone OTP login + allowlist
3. Admin catalog CRUD + bulk upload + drag-and-drop buckets/reorder
4. Watermark function when images are marked preview
5. Public home + catalog list/detail + carousel (respects saved order)
6. WhatsApp Unlock deep link
7. Coupon generate/redeem + access limits + 3-day max date expiry
8. Download-all zip for free catalogs and redeemed paid catalogs
9. Firebase Analytics events + admin counters

## Delivery focus

- **Code only** for this build: app UI, Firebase wiring, Cloud Functions, rules, PWA
- **UI priority:** working flows over looks — minimal public site + basic dashboard; design revisit after features ship
- Skip tests, test harnesses, coverage goals, and formal QA write-ups unless explicitly asked later
- Skip extra docs beyond what’s needed to run (env/config notes in README only if required to boot)

## Out of scope for v1

- Automated tests (unit/widget/e2e) and test scaffolding
- Freeform canvas / absolute x-y image placement (reorder + buckets only)
- Per-device / browser coupon lock (revisit only if abuse shows up)
- Razorpay / in-site UPI
- WhatsApp Business API automation
- Multi-operator roles / permissions matrix
- Email/password operator login
- Hindi localization
- Per-image à la carte purchase

## Main risks (accepted / mitigated)

- Coupon URL can be forwarded until access count is exhausted — accepted for B2B; operator sets low `maxAccesses` when needed and can revoke
- Session model means one person refreshing is fine; a new phone/browser burns another access — intentional
- Phone Auth needs Firebase reCAPTCHA setup + billing for SMS in India — configure early
- Large zips on mobile → compress uploads; show size estimate before download
- Admin DnD is desktop-first; phone login works on mobile but heavy image sorting is better on laptop
