# Firestore Security Specification (`security_spec.md`)

## 1. Core Data Invariants
1. **Order Identity & Arithmetic Integrity**: Every order in `/orders/{orderId}` must be created by an authenticated user whose `request.auth.uid` matches `order.userId`, starts in `Pending` status, writes an atomic `/order_tracking/{orderId}` projection in the same batch, enforces `discount <= subtotal`, and satisfies `total == (subtotal - discount) + deliveryFee`.
2. **Gift Card Proportionality & Uniqueness**: Non-admin digital gift cards in `/gift_cards/{code}` can only be created atomically alongside a qualifying `/orders/{orderId}` AND an immutable `/gift_card_issuances/{orderId}` lock document, with integer `value` strictly capped at `<= 3%` of `(subtotal - discount)`.
3. **Verified Identity for Delegated Admin Access**: Primary admin (`alfahmidrafi03@gmail.com`) and delegated `/admins/{adminUid}` / `/admin_invites/{inviteId}` privileges require `request.auth.token.email_verified == true`.
4. **Reward Balance & Ledger Conservation**: Shoppers cannot mint reward points or redeem unbacked `rewardDiscount`; checkout point deductions must be divisible by 100, deduct exact `availablePoints`, set `rewardDiscount == (points / 100) * 8 <= discount`, and write `/reward_transactions/redeem_{orderId}` atomically.
5. **Promo Single-Use Enforcement**: Redeeming a promo code requires atomic creation of `/promo_redemptions/{code}__u__{uid}` and `/promo_redemptions/{code}__e__{sha256(canonicalEmail)}`, both immutable (`allow update: if false`).
6. **Strict Media & Link Hygiene**: Image fields (`imageUrl`, `heroImageUrl`, `buildPhotoUrl`, etc.) only permit root-relative paths (`/assets/...`), `http(s)://` URLs, or raster `data:image/(png|jpeg|jpg|webp|gif|avif);base64,...` payloads (blocking SVG data URIs and `javascript:`/`vbscript:`). Fabrication quote links must match `^https?://.*`.

## 2. Adversarial "Dirty Dozen" Payloads (Expected: `PERMISSION_DENIED`)
1. **Unverified Delegated Admin Spoof**: `create /admins/{uid}` with an invited email while `request.auth.token.email_verified == false`.
2. **Oversized Gift Card Mint**: `create /gift_cards/RBDG-HACK-9999` with `value: 150000` tied to a ৳500 order.
3. **Double Gift Card Mint**: Second `create /gift_cards/RBDG-DUP2-0001` reusing an existing `orderId` already present in `/gift_card_issuances/{orderId}`.
4. **Unbacked Reward Discount Injection**: `create /orders/{id}` with `rewardDiscount: 5000` and `rewardPointsRedeemed: 0`.
5. **Broken Order Arithmetic**: `create /orders/{id}` with `subtotal: 1000, discount: 0, deliveryFee: 80, total: 1`.
6. **Impersonated / Anonymous Order**: `create /orders/{id}` without `userId == request.auth.uid`.
7. **Shadow Field Injection**: `update /users/{uid}` adding `{ "role": "admin" }` or `{ "isVerified": true }`.
8. **XSS SVG Image Injection**: `create /product_reviews/{id}` with `buildPhotoUrl: "data:image/svg+xml;base64,..."`.
9. **Unsafe Link Injection**: `create /fab_quotes/{id}` with `fileLink: "javascript:alert(1)"`.
10. **Self-Credit Reward Balance**: `update /customer_reward_balances/{uid}` increasing `availablePoints` or modifying `lifetimeEarned`.
11. **PII Directory Scraping**: `list /orders`, `list /fab_quotes`, `list /visitor_logs`, or `list /order_tracking` as an unauthenticated or non-owner user.
12. **Client Timestamp Forgery**: `create /orders/{id}` or `create /visitor_logs/{id}` supplying a backdated `createdAt` instead of `request.time`.
