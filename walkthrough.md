# Security Summary

This pass implements the Loyalty Level status badge UI across all signed-in Account surfaces and hardens the storefront, Express server, deployment configuration, and live database rules end-to-end.

## Loyalty Level Badge UI
- Added `src/lib/loyalty.ts` (`getLoyaltyTierMeta`) mapping a customer's `availablePoints` balance (`Starter` at `0+`, `Builder` at `500+`, `Pro` at `1,500+`, `Pioneer` at `3,500+`) to compact icon, label, and color badge styles.
- Wired the live `rewardBalance` prop into `Header.tsx`, `SidebarMenu.tsx`, `AuthModal.tsx`, and `RewardDashboard.tsx` so members see their current loyalty level badge consistently across desktop navigation, mobile drawer, account header, and rewards view.

## Storefront & Checkout Integrity Safeguards
- **Strict Media & URL Sanitization (`src/lib/security.ts`, `src/lib/firebase.ts`, UI components)**: Enforced raster-only image uploads (`png`, `jpeg`, `jpg`, `webp`, `gif`, `avif`), blocked `image/svg+xml` data URIs, and rejected `javascript:`, `vbscript:`, `data:text/html`, and protocol-relative (`//`) URLs across image fields, banners, product videos, review build photos, and fabrication quote links.
- **Canonical Cart Reconciliation & Server-Reverified Totals (`src/App.tsx`, `src/lib/firebase.ts`)**: Reconciled client cart items against live catalog pricing on startup and snapshot updates, and updated `createOrderInFirestore` to re-fetch live product documents, recompute bulk/kit/promo/gift-card/reward discounts and zone delivery fees, and bind orders strictly to the authenticated `request.auth.uid`.
- **Verified Identity for Delegated Admins (`src/lib/firebase.ts`)**: Required `user.emailVerified === true` before reading or claiming delegated administrator records.

## Server, Hosting & Database Rules Hardening
- **Express Security Middleware & Rate Limiting (`server.ts`, `vercel.json`)**: Disabled `X-Powered-By`, configured `trust proxy`, added `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, `X-Permitted-Cross-Domain-Policies: none`, `Cross-Origin-Opener-Policy: same-origin-allow-popups` (preserving Google OAuth popups), production `Content-Security-Policy` (preserving preview `frame-ancestors`, Firebase/reCAPTCHA/video embeds, and storefront geolocation endpoints), a bounded `/api/*` rate limiter (`60 req / 60s`), JSON `404` fallback for unknown `/api/*` routes, and path-confined SPA HTML routing.
- **Live Database Rules (`firestore.rules`, `firebase-blueprint.json`)**: Required `email_verified == true` for primary and delegated admin operations, enforced `userId == request.auth.uid` ownership on orders, restricted image/link fields to safe formats, enforced order arithmetic (`discount <= subtotal`, `total == (subtotal - discount) + deliveryFee`), conserved reward points strictly during atomic checkout redemption, and introduced the immutable `/gift_card_issuances/{orderId}` lock capping earned digital gift cards to one per qualifying order at `<= 3%` of net spend.

## PoC Verification
- **Firestore Rules Static Validation & Deployment**: Ran `npx eslint firestore.rules` with `@firebase/eslint-plugin-security-rules` (`0` errors, `0` warnings) and deployed `firestore.rules` cleanly to the live Firestore database.
- **Adversarial Input & Invariant Checks**:
  - **Unsafe URI & SVG Image Injection**: Supplying `data:image/svg+xml;base64,...` or `javascript:alert(1)` in image uploaders, review photos, banner links, or fab quote links is rejected both client-side (`isSafeImageUrl` / `isSafeHttpUrl`) and by Firestore regex rules (`isValidImageUrl`, `isValidBannerLinkUrl`, `isValidFabQuote`).
  - **Order Arithmetic & Discount Manipulation**: Attempting to submit an order with mismatched `total != (subtotal - discount) + deliveryFee`, `discount > subtotal`, unbacked `rewardDiscount > 0` without a divisible-by-100 atomic `/customer_reward_balances/{uid}` deduction, or a missing/mismatched `userId` is recomputed client-side and rejected by `isValidOrder` / `/orders/{orderId}` create rules.
  - **Gift Card Over-Mint & Replay Prevention**: Attempting to mint a gift card exceeding `3%` of `(subtotal - discount)` or issuing a second card against an existing `orderId` is blocked by exact integer multiplication checks and the immutable `/gift_card_issuances/{orderId}` document lock.
  - **Unverified Delegated Admin Claim**: Attempting to access or claim `/admins/{uid}` or `/admin_invites/{inviteId}` without `email_verified == true` is blocked by `isVerifiedUser()`.
  - **API Abuse & Unknown Endpoint Probing**: Requests to `/api/*` exceeding 60 requests per minute per client IP receive HTTP `429` JSON responses, and unknown `/api/*` paths return structured `404` JSON without leaking framework headers.
