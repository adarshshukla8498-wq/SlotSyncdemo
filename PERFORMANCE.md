# Performance & Index Proof

## Overlap-Detection Query

When a student attempts to book a slot, `bookingService.createBooking` checks whether the student already holds an active booking whose time window overlaps `[slot.startsAt, slot.endsAt)`:

```js
Booking.findOne({
  student: studentId,
  status: "booked",
  slotStart: { $lt: slot.endsAt },
  slotEnd: { $gt: slot.startsAt },
});
```

To benchmark this query at realistic volume, `api/scripts/benchmarkIndex.js` seeds `5,000` bookings across `200` students and `300` slots on a WiredTiger replica set and runs `explain("executionStats")` before and after creating the compound index.

## Compound Index & Field Order Justification

```js
bookingSchema.index({ student: 1, status: 1, slotStart: 1, slotEnd: 1 });
```

Field order follows **ESR (Equality -> Sort -> Range)**:

1. **`student` (Equality)** — Highest-selectivity equality predicate; immediately narrows the B-tree search to ~25 bookings belonging to that single student instead of scanning all 5,000 bookings.
2. **`status` (Equality)** — Second equality predicate; restricts keys to active `'booked'` rows, skipping historical `'attended'`, `'no_show'`, and `'cancelled'` bookings.
3. **`slotStart` (Range)** — Upper-bound range predicate (`$lt: slot.endsAt`); terminates the index scan as soon as `slotStart >= slot.endsAt`.
4. **`slotEnd` (Range)** — Lower-bound predicate (`$gt: slot.startsAt`) included in the index key so MongoDB filters non-overlapping earlier slots directly from index keys without fetching documents from disk (`totalDocsExamined: 0` when no overlap exists).

Placing `slotStart` or `slotEnd` before `student` would force the index scan to traverse bookings belonging to all 200 students in that time range and discard ~99.5% of them on `student`.

## `explain("executionStats")` Results (5,000 Seeded Bookings)

Reproduce via:

```bash
cd api
npm run benchmark:index
```

### Before Compound Index

```json
{
  "winningStage": "COLLSCAN",
  "nReturned": 0,
  "totalKeysExamined": 0,
  "totalDocsExamined": 5000,
  "executionTimeMillis": 8
}
```

### After Compound Index (`{ student: 1, status: 1, slotStart: 1, slotEnd: 1 }`)

```json
{
  "winningStage": "FETCH -> IXSCAN",
  "nReturned": 0,
  "totalKeysExamined": 1,
  "totalDocsExamined": 0,
  "executionTimeMillis": 3
}
```

### Summary Comparison

| Metric | Before Index | After Compound Index | Improvement |
| --- | --- | --- | --- |
| Winning Plan Stage | `COLLSCAN` | `FETCH -> IXSCAN` | Full collection scan eliminated |
| `totalDocsExamined` | `5000` | `0` | 100% reduction in document fetches |
| `totalKeysExamined` | `0` | `1` | Bounded single-student key lookup |
| `nReturned` | `0` | `0` | Identical result |
| `executionTimeMillis` | `8 ms` | `3 ms` | Scales `O(log N)` as bookings grow |
