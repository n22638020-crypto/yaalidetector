# Security Specification — Yaali Detector Firestore Rules

## Data Invariants
1. **Default Deny**: All unmatched paths are denied for both reads and writes.
2. **Owner-Only PII**: `/users/{userId}` holds email PII and can only be read or written by the authenticated user matching `userId`; collection `list` on `/users` is forbidden.
3. **Verified Writes**: Every write requires `request.auth != null && request.auth.token.email_verified == true`.
4. **Master Gate**: `/users/{userId}/reports/{reportId}` requires an existing parent `/users/{userId}` document on single-document reads/creates/updates/deletes and enforces `ownerId == userId && request.auth.uid == userId`.
5. **No Self-Elevated Plans**: Client creation locks `plan == 'Free Plan'`; updates cannot modify `plan`, `ownerId`, `email`, or `createdAt`.
6. **Immutable Report Outcomes**: After creation, users may only toggle `saved` (and server-checked `updatedAt`) on a report summary.
7. **Strict Timestamps & Bounds**: Every string and array is bounded, all document IDs match `^[a-zA-Z0-9_\-]+$`, and `createdAt`/`updatedAt` must equal `request.time`.

## The "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. **Unauthenticated read** of `/users/uid_alice`.
2. **Cross-user PII read**: `uid_bob` attempts `get` on `/users/uid_alice`.
3. **User collection enumeration**: `uid_alice` attempts `list` on `/users`.
4. **Unverified email write**: `uid_alice` with `email_verified: false` creates `/users/uid_alice`.
5. **Identity spoofing**: `uid_alice` writes `/users/uid_alice` with `ownerId: "uid_bob"`.
6. **Shadow field injection**: `uid_alice` writes `/users/uid_alice` including `role: "ADMIN"`.
7. **Self-assigned paid plan**: `uid_alice` creates `/users/uid_alice` with `plan: "Enterprise Team"`.
8. **Client-forged timestamp**: `uid_alice` creates `/users/uid_alice` with `createdAt: "2020-01-01T00:00:00Z"`.
9. **ID poisoning**: `uid_alice` creates `/users/uid_alice/reports/bad!id$with*symbols`.
10. **Orphaned report write**: `uid_alice` creates `/users/uid_alice/reports/rep_1` before `/users/uid_alice` exists.
11. **Report verdict tampering**: `uid_alice` updates `/users/uid_alice/reports/rep_1` changing `result` or `confidence`.
12. **Unbounded array / value poisoning**: `uid_alice` creates `/users/uid_alice/reports/rep_2` with `findings` containing 25 elements or `title` exceeding 255 chars.
