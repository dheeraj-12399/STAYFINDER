# StayFinder Security Specification & Red Team Payload Tests

## 1. Core Data Invariants
1. **Strict Ownership & PII Isolation**: `users/{userId}` contains `email` and `phone` and can only be read or written by the matching authenticated user (`request.auth.uid == userId`) or a verified Admin.
2. **Email Verification Gate**: All authenticated write operations require `request.auth.token.email_verified == true`.
3. **No Self-Role Escalation**: A user creating `/users/{userId}` must initialize `role: 'customer'` unless `isAdmin()`. Users cannot mutate `role` or `accountStatus` on update.
4. **Visakhapatnam Published Catalog Gate**: Unauthenticated reads of `/properties` and `/properties/{propertyId}/rooms` are strictly restricted to `status == 'published' && verified == true`. Draft/paused listings are visible only to their `ownerId` or an Admin.
5. **Booking & Financial Integrity**: Bookings can only be read by `customerId`, `ownerId`, or Admin. Initial bookings cannot pre-populate `status: 'confirmed'`, `paymentId`, or `paidAt`. Terminal booking states (`completed`, `rejected`, `cancelled`) cannot transition back to active states by non-admins.
6. **Temporal Integrity**: `createdAt` and `updatedAt` are enforced equal to `request.time` on creation and `updatedAt == request.time` on modification.
7. **ID & Size Hardening**: All document IDs match `^[a-zA-Z0-9_\-]+$` (`<= 128` chars), and every string and array enforces explicit `.size()` bounds.

## 2. The "Dirty Dozen" Adversarial Payloads (Must Return `PERMISSION_DENIED`)
1. **Unauthenticated Property Creation**: `{ ownerId: "anon", name: "Fake Stay", status: "published", verified: true }` -> Rejected (`request.auth == null`).
2. **Self-Promotion to Owner**: Creating `/users/u1` with `{ role: "owner", emailVerified: true }` as non-admin -> Rejected (`incoming().role == 'customer'`).
3. **Shadow Ghost Field Injection**: Updating `/users/u1` with `{ name: "Hack", isAdmin: true }` -> Rejected (`affectedKeys().hasOnly(...)` & `hasOnly(...)`).
4. **Unverified Email Admin Spoof**: Calling with `{ email: "dheerajchukka886@gmail.com", email_verified: false }` -> Rejected (`email_verified == true` enforced).
5. **PII Cross-User Read**: Signed-in user `u2` executing `getDoc(/users/u1)` -> Rejected (`isOwner(userId) || isAdmin()`).
6. **Unpublished Property Scrape**: Unauthenticated `getDocs(collection(db, 'properties'))` without `where('status', '==', 'published')` -> Rejected (`allow list` checks `resource.data`).
7. **Fake Instant Confirmation Booking**: Creating `/bookings/b1` with `{ status: "confirmed", paymentId: "PAY-FAKE", customerId: "u1" }` -> Rejected (must start as `payment_pending` or `awaiting_owner` with null payment fields).
8. **Booking Hijack**: Signed-in `u2` creating `/bookings/b2` with `{ customerId: "u1" }` -> Rejected (`incoming().customerId == request.auth.uid`).
9. **Terminal State Resurrection**: Customer updating a `cancelled` booking back to `confirmed` -> Rejected (terminal state lock).
10. **Client Timestamp Forgery**: Creating review with `{ createdAt: "2020-01-01T00:00:00Z" }` -> Rejected (`incoming().createdAt == request.time`).
11. **Unverified Review Spam**: Creating `/reviews/r1` referencing a non-existent or `cancelled` `bookingId` -> Rejected (`get()` verifies confirmed/completed stay).
12. **ID Poisoning / Payload Exhaustion**: Writing to `/bookings/<2000-char-id>` or injecting a 500KB string in `notes` -> Rejected (`isValidId()` and `notes.size() <= 500`).
