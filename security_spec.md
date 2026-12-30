# ALSHUKRI PLUS — Security Specification & Threat Model

## 1. Core Data Invariants
1. No user can register with an already registered or pending phone number (`+249...`).
2. No normal user can access chat, group, status, or profile APIs until manually approved by the Super Admin **and** verified via a single-use, expiring, server-hashed verification code.
3. No normal user can obtain admin permissions or read registration requests, verification code records, reports, or other users' private phone numbers (when `showPhone` is `false`).
4. Verification codes are stored exclusively as salted `scrypt` hashes with strict expiration (`otpExpiryMinutes`) and maximum attempt lockouts (5 attempts -> lockout).
5. Messages, deletions, and group role mutations verify active conversation membership and sender/admin role on the server.
6. Uploaded files are checked against a strict MIME + extension allowlist, size limit, renamed with random UUIDs, and confined inside `/uploads` with `path.resolve` + `path.sep` boundary validation.
7. Super Admin email matching in Firestore security rules requires `request.auth.token.email_verified == true`.

## 2. Dirty Dozen Negative Test Payloads
1. **Privilege Escalation**: Normal user sends `{ "role": "super_admin" }` on profile update -> rejected.
2. **Shadow Field Injection**: Client creates registration request with extra field `{ "approved": true }` -> rejected by `hasOnly(...)`.
3. **Spoofed Admin Email**: Unverified Firebase Auth token with `email: "Mndhrmhmd696@gmail.com"`, `email_verified: false` -> rejected.
4. **Duplicate Phone Registration**: Second registration request with identical normalized phone -> HTTP 409 Conflict.
5. **OTP Brute Force**: 6 consecutive invalid verification code attempts -> HTTP 429 lockout with cooldown.
6. **Expired / Reused OTP**: Submitting a previously verified or expired verification code -> HTTP 400 rejected.
7. **PII Leak (Phone Read)**: Non-owner attempts `get /users/{otherUid}/private/info` -> `PERMISSION_DENIED`.
8. **Blanket List Query**: Authenticated non-admin attempts `list /registrationRequests` without owner scope -> `PERMISSION_DENIED`.
9. **ID Poisoning**: Creating document with 1500-char ID or invalid characters (`../etc`) -> rejected by `isValidId()`.
10. **Non-Member Message Injection**: User outside group attempts to create message in `/conversations/{id}/messages/{msg}` -> `PERMISSION_DENIED`.
11. **Path Traversal Download**: Requesting `/api/media/..%2F..%2Fserver.ts` -> HTTP 400/403 blocked.
12. **Member Admin Override**: Regular group member attempts to delete another member or change `onlyAdminsSend` -> HTTP 403 rejected.
