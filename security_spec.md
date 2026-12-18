# Security Specification — Word Shelf Firestore Rules

## 1. Data Invariants
1. Every word, archived word, and metadata document under `/users/{userId}/...` belongs strictly to `{userId}` (`ownerId == request.auth.uid == userId`).
2. Unauthenticated or unverified users (`request.auth == null || request.auth.token.email_verified != true`) cannot read, list, create, update, or delete any user document.
3. Document IDs (`{userId}`, `{wordId}`, `{metaId}`) must match `^[a-zA-Z0-9_\-]+$` and be at most 128 characters.
4. Every write must use server-enforced timestamps (`request.time`) for `createdAt` (on create, immutable thereafter), `updatedAt` (on create and update), and `archivedAt` (on archived create).
5. Unknown/ghost fields are rejected via `keys().hasOnly(...)` on create and `affectedKeys().hasOnly(...)` on update.
6. All strings and arrays have explicit upper bounds to prevent storage exhaustion.

## 2. The "Dirty Dozen" Attack Payloads (Expected: PERMISSION_DENIED)
1. **Unauthenticated read/list**: `GET /users/userA/words` with `auth = null`.
2. **Unverified email write**: `CREATE /users/userA/words/test` with `auth = { uid: "userA", token: { email_verified: false } }`.
3. **Cross-user read/write**: `GET /users/userA/words/cauldron` or `CREATE /users/userA/words/hack` with `auth.uid = "userB"`.
4. **Owner spoofing**: `CREATE /users/userA/words/cauldron` with `ownerId: "userB"` while authenticated as `"userA"`.
5. **Owner reassignment on update**: `UPDATE /users/userA/words/cauldron` changing `ownerId` from `"userA"` to `"userB"`.
6. **Ghost / shadow field injection**: `CREATE /users/userA/words/cauldron` containing an unallowed field `isAdmin: true` or `verified: true`.
7. **Client-forged timestamp**: `CREATE /users/userA/words/cauldron` with `createdAt` or `updatedAt` not equal to `request.time`.
8. **Immutable createdAt tampering**: `UPDATE /users/userA/words/cauldron` modifying `createdAt`.
9. **ID poisoning**: `CREATE /users/userA/words/invalid$id..slash` or a 200-character document ID.
10. **Oversized string / Denial-of-Wallet**: `CREATE /users/userA/words/big` with `definition` > 5000 chars or `word` > 200 chars.
11. **Unbounded array / invalid element**: `CREATE /users/userA/words/arr` with `synonyms` array length > 20 or `synonyms[0]` as a number (`123`).
12. **Invalid difficulty enum**: `UPDATE /users/userA/words/cauldron` setting `difficulty: "impossible"`.
