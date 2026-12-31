# ZANKO Google Cloud Auto-Backup Security Specification

1. All reads and writes require Firebase authentication (`isSignedIn()`), supporting silent anonymous device sessions (`signInAnonymously`) with zero public/unauthenticated access.
2. Every document enforces strict schema allowlists (`keys().hasAll(...)` and `keys().hasOnly(...)`), bounded sizes, valid document IDs (`isValidId`), `storeId == 'zanko-main'`, immutable creation fields (`createdAt`, `productId`/`invoiceId`, `storeId`), and server-enforced `request.time` timestamps.
3. Every `allow update` validates `isValid...` AND restricts changed keys via `incoming().diff(existing()).affectedKeys().hasOnly(...)`.
4. All `allow list` queries strictly check `existing().storeId == 'zanko-main'`.
5. Member accounts synced in `/members/{memberId}` store only salted one-way password hashes (`PBKDF2-HMAC-SHA-256`, legacy `SHA-256` read-compatible) — never plaintext passwords, emails, or base64 profile photos — and primary admin (`role == 'اصلی'`) records cannot be deleted via Firestore rules.
6. All member mutations trigger immediate Firestore batch sync and remote account changes update or revoke active sessions cleanly.
