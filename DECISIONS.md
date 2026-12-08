# Architecture & Engineering Decisions

## 1. Making Overselling Impossible

A controller-level check (`findById` followed by `if (booked < capacity)` and `save()`) fails under concurrency because two requests read the same snapshot before either writes. Both pass the guard and both increment, overselling the slot.

SlotSync enforces capacity atomically inside a MongoDB multi-document transaction (`session.withTransaction`) using a conditional update:

```js
Slot.findOneAndUpdate(
  { _id: slotId, $expr: { $lt: ["$bookedCount", "$capacity"] } },
  { $inc: { bookedCount: 1 } },
  { new: true, session }
)
```

WiredTiger takes a write lock on the `Slot` document, serializing concurrent transactions. Conflicting writers receive a `WriteConflict` (`TransientTransactionError`), retry cleanly inside `withTransaction`, and once `bookedCount === capacity`, `findOneAndUpdate` returns `null` and aborts with `409 SLOT_FULL`. A partial unique index `{ slot: 1, student: 1 }` on active statuses prevents duplicate bookings at the storage layer, while `IdempotencyRecord` deduplicates concurrent retries inside the same transaction.

## 2. Waitlist Promotion Under Simultaneous Cancellations

When a student cancels outside the 2-hour cutoff, freeing a seat and promoting the earliest waitlist entry must be one atomic unit. If two students cancel simultaneously on a full slot with two waitlisted students, non-atomic promotion risks promoting the same waitlist entry twice or promoting past capacity.

Inside the cancellation transaction, SlotSync transitions the booking via a centralized state machine, decrements `slot.bookedCount`, and claims the earliest waiting entry via:

```js
WaitlistEntry.findOneAndUpdate(
  { slot: slotId, status: "waiting" },
  { $set: { status: "promoted", promotedAt: now } },
  { sort: { createdAt: 1, _id: 1 }, new: true, session }
)
```

If two cancellations race, WiredTiger serializes them on the head `WaitlistEntry` document: the first promotes entry #1, and the second retries against the post-commit snapshot and claims entry #2. Before confirming promotion, we check overlap for the promoted student (expiring ineligible entries and continuing FIFO) and re-claim the seat conditionally (`$lt: ["$bookedCount", "$capacity"]`), writing an `AuditLog` record in the same transaction.

## 3. Timezone Handling & IST Day-Bucketing

Every timestamp is persisted in MongoDB as a UTC `Date`, and every API request schema enforces ISO-8601 strings with an explicit timezone offset (`z.string().datetime({ offset: true })`), rejecting naive local strings at the boundary. All server-side cutoffs—the 30-minute booking window and 2-hour cancellation cutoff—compare UTC epoch milliseconds (`slot.startsAt.getTime() - Date.now()`), making business logic invariant to the host OS timezone.

In analytics, bucketing `startsAt` into calendar days using UTC shifts Indian Standard Time (`UTC+05:30`) boundaries by 5.5 hours, misattributing sessions between `00:00` and `05:29 IST` (`18:30–23:59 UTC`) to the previous day. SlotSync delegates day-bucketing to MongoDB's `$dateToString` with `timezone: "Asia/Kolkata"` inside the single `Slot.aggregate()` pipeline, ensuring accurate IST daily series without pulling documents into Node.

## 4. Index Choices & Cursor Pagination

Overlap detection queries `Booking` with `{ student, status: "booked", slotStart: { $lt: endsAt }, slotEnd: { $gt: startsAt } }`, backed by `{ student: 1, status: 1, slotStart: 1, slotEnd: 1 }`. This follows the ESR rule: equality filters (`student`, `status`) narrow the scan to a single student's active bookings first, followed by range bounds (`slotStart`, `slotEnd`). Putting range fields first would force scanning across all students.

Similarly, `Slot` has `{ counsellor: 1, startsAt: 1, endsAt: 1 }` for counsellor overlap checks and analytics `$match`, and `{ startsAt: 1, _id: 1 }` for slot browsing. `GET /api/slots` uses keyset cursor pagination (`(startsAt, _id)`) rather than `skip()`: `skip(N)` forces MongoDB to scan and discard `N` index entries linearly (`O(N)`) and drifts when slots are inserted or edited mid-scroll, whereas keyset seeks remain `O(log N + limit)`.

## 5. Verification & Known Gaps

Automated verification runs against `mongodb-memory-server` in WiredTiger single-node replica-set mode via Vitest and Supertest (21 tests): auth/RBAC (`401`/`403`), 40 concurrent bookings on a 5-seat slot (`5 x 201`, `35 x 409`, `countDocuments === 5`), overlap detection, 30-minute window and 2-hour cutoff enforcement, simultaneous FIFO waitlist promotions, centralized state-machine rejections (`422`), refresh-token reuse family revocation, simultaneous `Idempotency-Key` deduplication, optimistic `Slot` versioning, append-only `AuditLog` guards, and IST analytics math. Index efficiency was verified against 5,000 seeded bookings via `explain("executionStats")`.

Because Docker Engine and a local `mongod` binary are absent on the build host, `docker compose up` and live container networking were verified by static inspection and production `vite build` rather than executing containers on this machine.

## 6. Scope Trade-offs & Next Steps

P0 and P1 were prioritized end-to-end because atomic concurrency, RBAC, single-pipeline analytics, and token/idempotency hardening define system correctness. From P2, I implemented SSE live seats-left updates, optimistic UI rollback on booking failure, persisted Tailwind dark mode, structured JSON request-id logging, and GitHub Actions CI.

Refresh tokens use opaque SHA-256 hashed tokens in an `httpOnly`, `SameSite=Strict` cookie with family tracking rather than stateless JWT refresh tokens so reuse immediately revokes the entire session family server-side.

With two more days, I would add Playwright end-to-end browser tests running inside `docker compose`, Redis-backed distributed rate limiting for multi-instance API scaling, automated waitlist expiry sweeps for unpromoted entries once slots start, and Prometheus latency histograms on transaction retries.
