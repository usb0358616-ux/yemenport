# Firestore Security Specification & Red-Team Audit Matrix

## Phase 0: Data Invariants
1. **Verified Authentication Gate**: All read/write access (except `/test/connection` probe) requires `request.auth != null` and write operations strictly require `request.auth.token.email_verified == true`.
2. **Identity & Ownership Integrity**: Every operational document (`/travelers`, `/reports`, `/mofaRequests`, `/seizures`, `/migrants`, `/refugees`, `/foreigners`, `/permits`, `/companies`, `/citizenshipCases`, `/correspondence`, `/movements`, `/portOfficers`, `/auditLogs`, `/uploadBatches`) MUST bind `ownerId == request.auth.uid` on `create` and preserve `incoming().ownerId == existing().ownerId` on `update`.
3. **Privilege Escalation Prevention**: Users creating `/users/{userId}` can ONLY assign `role: 'officer'` and `status: 'active'` unless verified admin; self-modification of `role` or `status` on `/users/{userId}` is forbidden. `/admins/{userId}` is writable only by verified admins (`saddamm2006@gmail.com` or existing trusted admin marker).
4. **PII Split-Collection Isolation**: Officer email, phone, and military serial reside exclusively in `/users/{userId}/private/{docId}` readable only by the owner or verified admin. Public `/users/{userId}` omits PII and is readable only by the owner or admin.
5. **Master Gate on Subcollections**: `/uploadBatches/{batchId}/chunks/{chunkId}` verifies `exists(/databases/.../uploadBatches/$(batchId))` on create and checks parent `ownerId == request.auth.uid` on single-doc `get`/`update`/`delete`. `allow list` never uses `get()` or `exists()` and strictly constrains `resource.data.ownerId == request.auth.uid` (or `isBootstrapAdmin()`).
6. **Temporal Integrity & Immutability**: `createdAt == request.time` on `create`; `updatedAt == request.time` on both `create` and `update`; `createdAt`, `id`, and `ownerId` are immutable on `update`.
7. **Append-Only Audit Logs**: `/auditLogs/{logId}` permits verified `create` (with `ownerId == request.auth.uid` and `createdAt == request.time`), strictly denies `update` and `delete` for non-admins, and enforces owner/admin scoping on `get` and `list`.
8. **Terminal State Locking**: `/uploadBatches/{batchId}` with `status == 'completed'` and `/reports/{reportId}` with `status == 'معتمد'` or `'مرفوض'` cannot be modified by non-admin owners once finalized.

## Phase 0: The "Dirty Dozen" Attack Payloads
1. **Identity Spoofing on Traveler Create**: `{ "id": "t1", "ownerId": "other_uid", "fullName": "Fake", ... }` -> **DENIED** (`ownerId != request.auth.uid`).
2. **Self-Role Escalation**: Non-admin user creates `/users/myUid` with `{ "uid": "myUid", "role": "admin", ... }` -> **DENIED** (`role == 'officer'` enforced).
3. **Role Mutation on User Update**: Officer updates `/users/myUid` with `{ "role": "supervisor", ... }` -> **DENIED** (`affectedKeys()` excludes `role` for non-admin).
4. **Shadow Ghost Field Injection**: `{ ..., "isVerified": true, "bypassWatchlist": true }` on `/travelers/t1` -> **DENIED** (`keys().hasOnly(...)`).
5. **Email Spoofing Without Verification**: `auth.token.email == 'saddamm2006@gmail.com'` with `email_verified == false` -> **DENIED** (`isVerified()` checks `email_verified == true`).
6. **Blanket PII Scraping**: Non-owner queries `/users/victimUid/private/contact` -> **DENIED** (`isOwner(userId) || isAdmin()`).
7. **List Scraping Without Owner Filter**: Non-admin executes collection-wide `getDocs(collection(db, 'travelers'))` without `where('ownerId', '==', uid)` -> **DENIED** (`resource.data.ownerId == request.auth.uid`).
8. **ID Poisoning**: Document path `/travelers/bad..id$$1500chars` -> **DENIED** (`isValidId()` regex + `<= 128`).
9. **Client Timestamp Forgery**: `createdAt: Timestamp.fromDate(new Date('2020-01-01'))` -> **DENIED** (`createdAt == request.time`).
10. **Orphaned Upload Chunk**: Write to `/uploadBatches/nonExistent/chunks/c1` -> **DENIED** (`exists()` on parent batch fails).
11. **Oversized String / Resource Poisoning**: Writing 1.5MB string into `dataSlice` or `fullName` -> **DENIED** (`dataSlice.size() <= 750000`, `fullName.size() <= 220`).
12. **Audit Log Tampering / Deletion**: Officer calls `updateDoc` or `deleteDoc` on `/auditLogs/log1` -> **DENIED** (`allow update, delete: if false;` on auditLogs).
