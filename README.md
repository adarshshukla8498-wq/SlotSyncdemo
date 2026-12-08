# SlotSync

Counselling-slot booking platform built with React 18, Vite, Tailwind CSS, Redux Toolkit (RTK Query), Node.js, Express, and MongoDB (single-node replica set with multi-document transactions).

## Quick Setup (<= 5 Commands)

```bash
cp .env.example .env
docker compose up -d --build
docker compose exec api npm run seed
```

Then open `http://localhost:8080` (API healthcheck at `http://localhost:4000/api/health`).

To run the automated test suite without Docker (uses `mongodb-memory-server` in replica-set mode):

```bash
cd api && npm ci && npm test
```

To run the live-defence 40-concurrent-booking script or index benchmark:

```bash
cd api && npm run demo:concurrency -- --memory
cd api && npm run benchmark:index
```

## Live Access & Test Credentials

> Replace the URLs below after deploying to your hosting environment.

- **Live Web URL:** `<DEPLOYED_WEB_URL>`
- **Live API URL:** `<DEPLOYED_API_URL>`

Seeded accounts created by `npm run seed` (change passwords before public exposure if needed):

| Role | Email | Password |
| --- | --- | --- |
| Admin | `admin@slotsync.local` | `AdminPass123!` |
| Counsellor | `counsellor1@slotsync.local` | `Counsellor123!` |
| Student | `student1@slotsync.local` | `Student123!` |

## Passing Test Run

![Passing Vitest and Supertest run](./docs/test-run.png)

## Feature Status

| Area | Feature | Status | Notes |
| --- | --- | --- | --- |
| P0 | Auth (`register`, `login`, `logout`, `me`, bcrypt >= 12, 15m JWT) | Done | Verified by integration tests |
| P0 | RBAC (`401`/`403` + counsellor slot ownership) | Done | Verified by integration tests |
| P0 | Data models (`User`, `Slot`, `Booking`, `WaitlistEntry`, `AuditLog`) | Done | Partial unique index + UTC storage |
| P0 | Atomic capacity & 40-request concurrency hard gate (`5 x 201`, `35 x 409`) | Done | Transaction + conditional `$inc`; verified by test & script |
| P0 | Overlap prevention (`409`) & 30-min booking window (`422`) | Done | Indexed overlap query + server time |
| P0 | 2-hour cancellation cutoff (`422`) & atomic FIFO waitlist promotion + `AuditLog` | Done | Verified under simultaneous cancellations |
| P0 | Centralized booking state machine (`booked -> attended \| no_show \| cancelled`) | Done | `services/bookingStateMachine.js` |
| P0 | Single-pipeline `$facet` analytics with IST (`Asia/Kolkata`) bucketing | Done | Zero JS loops; verified by fixture test |
| P0 | Frontend (Student, Counsellor, Admin dashboards, RTK Query, responsive) | Done | Production `vite build` passes |
| P0 | Seed script (1 admin, 5 counsellors, 200 students, 300 slots, ~5k bookings, ~800 waitlist) | Done | Verified against wiredTiger replica set |
| P0 | Docker Compose (`mongo` rs0 healthcheck, multi-stage `Dockerfile`, non-root, `.dockerignore`) | Partial | Files complete; not executed on host without Docker Engine |
| P0 | Test suite (21 integration tests with `supertest` + `mongodb-memory-server`) | Done | All 21 tests pass |
| P1 | Refresh token rotation (`httpOnly`, `SameSite=Strict`, family revocation on reuse) | Done | Verified by test |
| P1 | `POST /api/bookings` `Idempotency-Key` under simultaneous retries | Done | Verified by test |
| P1 | Optimistic concurrency on `PATCH /api/slots/:id` (`version` + capacity guard) | Done | Verified by test |
| P1 | Index proof (`explain("executionStats")` before/after in `PERFORMANCE.md`) | Done | Measured on 5,000 seeded bookings |
| P1 | Cursor-based pagination on `GET /api/slots` (no `skip()`) | Done | Verified by test |
| P1 | Hardening (`helmet`, CORS, login rate limit, 32kb body limit, Zod, error map) | Done | Verified by test |
| P1 | Append-only `AuditLog` rejecting updates/deletes at model layer | Done | Verified by test |
| P2 | Live seats-left updates via SSE (`/api/slots/stream`) | Done | Wired to Student dashboard |
| P2 | Optimistic UI on booking with rollback on failure | Done | RTK Query `onQueryStarted` rollback |
| P2 | Persisted Tailwind dark mode | Done | Stored in `localStorage` |
| P2 | GitHub Actions CI (lint + tests + build) | Done | `.github/workflows/ci.yml` |
| P2 | Structured JSON logging with `X-Request-Id` | Done | `requestContext` + `logger` |
| Deploy | Publicly hosted live URL | Not done | Pending deployment to your target host |

## Documentation

- [Engineering Decisions](./DECISIONS.md)
- [Index & Query Performance](./PERFORMANCE.md)
- [Part B — Debug & Review Answers](./PART_B_ANSWERS.md)
- [Postman Collection](./postman_collection.json)
