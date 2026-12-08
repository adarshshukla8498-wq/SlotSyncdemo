# Part B — Debug & Review Answers

## B1 — React

### Bugs Found & Production Consequences

1. **Stale `useEffect` dependency array (`[counsellorId]` omits `day`)**: When the user changes `day`, the effect does not re-run, leaving stale slots for the previous date on screen and causing students to book the wrong day.
2. **Missing `useEffect` abort/cleanup and error handling**: Rapidly switching `counsellorId` or `day` creates a race condition where an older network response can overwrite a newer one, and failed/non-2xx responses (`r.ok` not checked) crash `.then(d => setSlots(d.data))` or silently render blank UI.
3. **Direct state mutation (`slots[i].seatsLeft = ...; setSlots(slots)`)**: Mutating the existing array and passing the same reference fails `Object.is` bailout checks in React, so the UI may not re-render at all and breaks React StrictMode/immutability guarantees.
4. **Missing `Content-Type: application/json` header on `POST /api/bookings`**: Express `express.json()` will not parse a `text/plain` body, causing `req.body` to be `undefined` or empty in production and failing every booking with 400/422.
5. **No `res.ok` check or rollback on booking failure**: If the server returns `409` (slot full) or `422` (window closed), the decremented seat count remains wrong on screen and the user receives no feedback.
6. **No in-flight guard on the Book button**: Double-clicking fires two concurrent `POST /api/bookings` requests before the first finishes, creating duplicate requests and flickering seat counts.
7. **Array index as React `key={i}`**: Reordering, filtering, or removing slots causes React to reuse component state across different slots, binding clicks or loading states to the wrong slot.
8. **Hardcoded future date `useState("2026-08-22")`**: Users always land on a hardcoded date instead of the current date, which breaks usability once that date passes.

### Corrected Code

```jsx
import { useEffect, useState } from "react";

function SlotBoard({ counsellorId }) {
  const [slots, setSlots] = useState([]);
  const [day, setDay] = useState(() => new Date().toISOString().slice(0, 10));
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [bookingId, setBookingId] = useState(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);

    fetch(
      `/api/slots?counsellor=${encodeURIComponent(counsellorId)}&day=${encodeURIComponent(day)}`,
      { signal: controller.signal, credentials: "include" }
    )
      .then(async (res) => {
        const body = await res.json();
        if (!res.ok) throw new Error(body?.error?.message || "Failed to load slots");
        return body;
      })
      .then((d) => setSlots(d.data ?? []))
      .catch((err) => {
        if (err.name !== "AbortError") setError(err.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [counsellorId, day]);

  const book = async (slotId) => {
    if (bookingId) return;
    setError(null);
    setBookingId(slotId);

    const previousSlots = slots;
    setSlots((prev) =>
      prev.map((s) =>
        s._id === slotId ? { ...s, seatsLeft: Math.max(0, s.seatsLeft - 1) } : s
      )
    );

    try {
      const res = await fetch("/api/bookings", {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": crypto.randomUUID(),
        },
        body: JSON.stringify({ slotId }),
      });
      const body = await res.json();
      if (!res.ok) {
        throw new Error(body?.error?.message || "Booking failed");
      }
    } catch (err) {
      setSlots(previousSlots);
      setError(err.message);
    } finally {
      setBookingId(null);
    }
  };

  if (loading) return <div>Loading slots...</div>;

  return (
    <div>
      {error && <div role="alert">{error}</div>}
      {slots.map((s) => (
        <Slot
          key={s._id}
          {...s}
          disabled={bookingId === s._id || s.seatsLeft <= 0}
          onBook={() => book(s._id)}
        />
      ))}
    </div>
  );
}
```

---

## B2 — Express + Mongoose

### Bugs Found & Production Consequences

1. **Read-then-write race condition (overselling)**: `Slot.findById` followed by `if (slot.booked >= slot.capacity)` and `slot.save()` is non-atomic; under concurrent requests, multiple handlers read `booked = 4` on a 5-seat slot and all increment and save, overselling capacity.
2. **No database transaction across `Slot` and `Booking`**: If `Booking.create()` throws (e.g., validation or `E11000` duplicate booking), `slot.booked` stays incremented forever, permanently leaking capacity.
3. **Null pointer crash when `slotId` does not exist or is malformed**: `Slot.findById` returns `null` (or throws `CastError` with no error handler), crashing the request with an unhandled 500 instead of 404/400.
4. **Past-slot check happens *after* incrementing `slot.booked` and creating the booking—and never rolls back `slot.booked`**: If the slot is in the past, it deletes the `Booking` but leaves `slot.booked` incremented by 1, corrupting seat counts; it also fails to enforce the 30-minute booking window.
5. **Wrong HTTP status codes (`400` instead of `409` / `422`)**: Returning `400` for a full slot (`409`) or booking window/past slot (`422`) breaks API semantics and client retry/UI logic.
6. **N+1 query + PII leak (`classmates` loop)**: Querying `User.findById` inside a `for` loop triggers unbounded round-trips under load AND exposes every other student's full `User` document (potentially including `passwordHash`, emails, roles) to the caller.
7. **Missing overlap check, RBAC (`student` role check), and input validation**: Counsellors/admins or students with overlapping bookings are not blocked, and unvalidated `req.body` allows `CastError` crashes or injection shapes.

### Corrected Code

```js
router.post(
  "/bookings",
  auth,
  requireRole("student"),
  validate({ body: createBookingSchema }),
  asyncHandler(async (req, res) => {
    const { slotId } = req.body;
    const studentId = req.user.id;
    const session = await mongoose.startSession();
    let createdBooking;

    try {
      await session.withTransaction(async () => {
        const slot = await Slot.findById(slotId).session(session);
        if (!slot) {
          throw new AppError(404, "SLOT_NOT_FOUND", "Slot not found");
        }

        const thirtyMinMs = 30 * 60 * 1000;
        if (slot.startsAt.getTime() - Date.now() < thirtyMinMs) {
          throw new AppError(422, "BOOKING_WINDOW_CLOSED", "Booking closed within 30 minutes of start");
        }

        const overlap = await Booking.findOne({
          student: studentId,
          status: "booked",
          slot: { $ne: slot._id },
          slotStart: { $lt: slot.endsAt },
          slotEnd: { $gt: slot.startsAt },
        }).session(session);

        if (overlap) {
          throw new AppError(409, "BOOKING_OVERLAP", "Overlapping active booking exists");
        }

        const updatedSlot = await Slot.findOneAndUpdate(
          { _id: slot._id, $expr: { $lt: ["$bookedCount", "$capacity"] } },
          { $inc: { bookedCount: 1 } },
          { new: true, session }
        );

        if (!updatedSlot) {
          throw new AppError(409, "SLOT_FULL", "Slot is full");
        }

        const [booking] = await Booking.create(
          [
            {
              slot: updatedSlot._id,
              student: studentId,
              counsellor: updatedSlot.counsellor,
              slotStart: updatedSlot.startsAt,
              slotEnd: updatedSlot.endsAt,
              status: "booked",
            },
          ],
          { session }
        );
        createdBooking = booking;
      });
    } finally {
      await session.endSession();
    }

    res.status(201).json({ success: true, data: { booking: createdBooking } });
  })
);
```

---

## B3 — Aggregation

### Bugs Found & Production Consequences

1. **`$lookup` and `$unwind` run on the entire `bookings` collection *before* `$match`**: Joining `users` and `slots` for every booking in the database causes full collection scans and massive memory/I/O overhead as data grows, instead of filtering first.
2. **Unnecessary `users` `$lookup`**: Student fields are never used in `$match` or `$group`, wasting an entire join per booking.
3. **`req.params.counsellorId` is a string, not an `ObjectId`**: In an aggregation `$match`, Mongoose does **not** auto-cast strings to `ObjectId`; the pipeline silently returns `[]` in production.
4. **Missing IST timezone in `$dateToString`**: Without `timezone: "Asia/Kolkata"`, MongoDB groups in **UTC**, which splits an Indian user's day at `05:30 IST`—slots scheduled between `00:00` and `05:29 IST` (i.e. `18:30–23:59 UTC` the previous UTC day) get bucketed into yesterday's date.
5. **Non-existent `$leadMinutes` field**: `$avg: "$leadMinutes"` averages `null` (returning `null` or `0`) because `leadMinutes` is never projected/computed via `$dateDiff` between booking `createdAt` and `slot.startsAt`.

### Corrected Pipeline, Index & Explanation

Start from `Slot` (which already holds `counsellor` and `startsAt`), filter by `ObjectId` first, then look up bookings:

```js
const counsellorObjectId = new mongoose.Types.ObjectId(req.params.counsellorId);

const stats = await Slot.aggregate([
  { $match: { counsellor: counsellorObjectId } },
  {
    $lookup: {
      from: "bookings",
      let: { slotId: "$_id" },
      pipeline: [
        {
          $match: {
            $expr: {
              $and: [
                { $eq: ["$slot", "$$slotId"] },
                { $ne: ["$status", "cancelled"] },
              ],
            },
          },
        },
      ],
      as: "bookings",
    },
  },
  { $unwind: "$bookings" },
  {
    $project: {
      istDay: {
        $dateToString: {
          format: "%Y-%m-%d",
          date: "$startsAt",
          timezone: "Asia/Kolkata",
        },
      },
      leadMinutes: {
        $max: [
          0,
          {
            $dateDiff: {
              startDate: "$bookings.createdAt",
              endDate: "$startsAt",
              unit: "minute",
            },
          },
        ],
      },
    },
  },
  {
    $group: {
      _id: "$istDay",
      total: { $sum: 1 },
      avgLead: { $avg: "$leadMinutes" },
    },
  },
  { $sort: { total: -1 } },
  { $limit: 5 },
]);
```

- **Supporting indexes**: `{ counsellor: 1, startsAt: 1 }` on `slots` (so the initial `$match` is an `IXSCAN` covering only that counsellor's slots) and `{ slot: 1, status: 1 }` on `bookings` (so the `$lookup` sub-pipeline uses an index instead of scanning `bookings`).
- **Why day buckets are wrong for India**: IST is `UTC+05:30`. Without `timezone: "Asia/Kolkata"`, `$dateToString` defaults to UTC, shifting midnight IST to `18:30 UTC` the prior calendar day and misattributing early-morning IST sessions (`00:00–05:29 IST`) to the previous day.

---

## B4 — Docker

### Problems Found (More Than 8)

1. **Mongo runs as standalone instead of a replica set (`--replSet rs0`)**: Every multi-document MongoDB transaction in the application immediately fails with `MongoServerError: Transaction numbers are only allowed on a replica set member or mongos`.
2. **`MONGO_URI=mongodb://localhost:27017/slotsync` inside the `api` container**: Inside Docker networking, `localhost` refers to the `api` container itself, not the `mongo` service; `api` fails to connect on startup.
3. **Real/hardcoded secret (`ENV JWT_SECRET=exam-secret`) baked into Dockerfile**: Anyone who pulls or inspects the image layer (`docker history` / `docker inspect`) can read the signing key and forge arbitrary JWTs.
4. **Unpinned image tags (`node:latest`, `image: mongo`)**: Builds are non-reproducible and break silently when upstream pushes breaking major versions.
5. **Single-stage Dockerfile with `npm install` + devDependencies + `CMD npm run dev`**: Ships dev tools/test runners into production, runs a file-watching dev server (`nodemon`/`--watch`) in prod, ignores `package-lock.json` determinism (`npm ci`), and breaks signal handling (`npm` swallows `SIGTERM` instead of forwarding directly to `node`).
6. **Running as `root` user**: Container compromise immediately grants root inside the container.
7. **`COPY . .` before `npm install` (and no `.dockerignore`)**: Copies local `node_modules`, `.env`, and `.git` into the image, leaks secrets, and invalidates Docker's dependency layer cache on every source edit.
8. **`depends_on: [mongo]` without healthcheck**: `api` starts before `mongod` is listening or the replica set is elected primary, crashing the API on cold boot.
9. **No Mongo data volume**: Restarting or recreating containers wipes the entire database.
10. **No `NODE_ENV=production`**: Express skips view/route optimizations and leaks verbose error details.

### Production-Grade Multi-Stage `Dockerfile` & `docker-compose.yml`

```dockerfile
# api/Dockerfile
FROM node:24.13.0-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY src ./src
COPY scripts ./scripts

RUN chown -R node:node /app
USER node

EXPOSE 4000
CMD ["node", "src/server.js"]
```

```yaml
# docker-compose.yml
services:
  mongo:
    image: mongo:8.0.4
    command: ["mongod", "--replSet", "rs0", "--bind_all"]
    ports:
      - "27017:27017"
    volumes:
      - mongo_data:/data/db
    healthcheck:
      test:
        [
          "CMD",
          "mongosh",
          "--quiet",
          "--eval",
          "try { rs.status().ok } catch (e) { rs.initiate({ _id: 'rs0', members: [{ _id: 0, host: 'mongo:27017' }] }).ok }",
        ]
      interval: 5s
      timeout: 5s
      retries: 15
      start_period: 10s

  api:
    build:
      context: ./api
    ports:
      - "4000:4000"
    environment:
      NODE_ENV: production
      PORT: 4000
      MONGO_URI: ${MONGO_URI:-mongodb://mongo:27017/slotsync?replicaSet=rs0}
      JWT_ACCESS_SECRET: ${JWT_ACCESS_SECRET:?set in .env}
      JWT_REFRESH_SECRET: ${JWT_REFRESH_SECRET:?set in .env}
      CORS_ORIGIN: ${CORS_ORIGIN:-http://localhost:8080}
    depends_on:
      mongo:
        condition: service_healthy

  web:
    build:
      context: ./web
    ports:
      - "8080:8080"
    depends_on:
      - api

volumes:
  mongo_data:
```
