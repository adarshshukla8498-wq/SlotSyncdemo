import { useEffect, useMemo, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { Layout } from '../../components/Layout';
import { StatusBadge } from '../../components/StatusBadge';
import {
  slotsyncApi,
  useCancelBookingMutation,
  useCreateBookingMutation,
  useGetCounsellorsQuery,
  useGetMyBookingsQuery,
  useGetSlotsQuery,
  useJoinWaitlistMutation,
} from '../api/slotsyncApi';

function formatRangeIst(startIso, endIso) {
  const start = new Date(startIso);
  const end = new Date(endIso);
  const datePart = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    weekday: 'short',
    day: '2-digit',
    month: 'short',
  }).format(start);
  const timeFmt = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  return `${datePart} · ${timeFmt.format(start)}–${timeFmt.format(end)} IST`;
}

export function StudentDashboard() {
  const dispatch = useDispatch();
  const accessToken = useSelector((state) => state.auth.accessToken);

  const [counsellorId, setCounsellorId] = useState('');
  const [cursorStack, setCursorStack] = useState([undefined]);
  const [inFlightSlotId, setInFlightSlotId] = useState(null);
  const [cancellingId, setCancellingId] = useState(null);
  const [banner, setBanner] = useState(null);

  const currentCursor = cursorStack[cursorStack.length - 1];
  const fromIso = useMemo(() => new Date().toISOString(), []);

  const queryArgs = useMemo(
    () => ({
      from: fromIso,
      counsellorId: counsellorId || undefined,
      cursor: currentCursor,
      limit: 12,
    }),
    [fromIso, counsellorId, currentCursor],
  );

  const { data: counsellorsData } = useGetCounsellorsQuery();
  const {
    data: slotsData,
    isLoading: slotsLoading,
    isFetching: slotsFetching,
    error: slotsError,
    refetch: refetchSlots,
  } = useGetSlotsQuery(queryArgs);

  const {
    data: myData,
    isLoading: myLoading,
    error: myError,
  } = useGetMyBookingsQuery();

  const [createBooking] = useCreateBookingMutation();
  const [cancelBooking] = useCancelBookingMutation();
  const [joinWaitlist] = useJoinWaitlistMutation();

  // Live seats-left updates via Server-Sent Events (P2)
  useEffect(() => {
    if (!accessToken) return undefined;
    const base = import.meta.env.VITE_API_BASE_URL || '/api';
    const source = new EventSource(`${base}/slots/stream?token=${encodeURIComponent(accessToken)}`);

    const onSlotUpdated = (event) => {
      try {
        const payload = JSON.parse(event.data);
        dispatch(
          slotsyncApi.util.updateQueryData('getSlots', queryArgs, (draft) => {
            const target = draft?.data?.slots?.find((s) => s._id === payload.slotId);
            if (target) {
              target.capacity = payload.capacity;
              target.bookedCount = payload.bookedCount;
              target.seatsLeft = payload.seatsLeft;
              target.version = payload.version;
            }
          }),
        );
      } catch {
        // Ignore malformed event payloads
      }
    };

    source.addEventListener('slot_updated', onSlotUpdated);
    return () => {
      source.removeEventListener('slot_updated', onSlotUpdated);
      source.close();
    };
  }, [accessToken, dispatch, queryArgs]);

  const counsellors = counsellorsData?.data?.counsellors || [];
  const slots = slotsData?.data?.slots || [];
  const meta = slotsData?.meta || {};
  const myBookings = useMemo(() => myData?.data?.bookings || [], [myData]);
  const myWaitlist = useMemo(() => myData?.data?.waitlist || [], [myData]);

  const activeSlotIds = useMemo(
    () => new Set(myBookings.filter((b) => b.status === 'booked').map((b) => b.slot?._id || b.slot)),
    [myBookings],
  );
  const waitlistedSlotIds = useMemo(
    () => new Set(myWaitlist.map((w) => w.slot?._id || w.slot)),
    [myWaitlist],
  );

  async function handleBook(slotId) {
    setBanner(null);
    setInFlightSlotId(slotId);
    const idempotencyKey = crypto.randomUUID();
    try {
      await createBooking({ slotId, idempotencyKey }).unwrap();
      setBanner({ type: 'success', text: 'Booking confirmed.' });
    } catch (err) {
      setBanner({
        type: 'error',
        text: err?.data?.error?.message || 'Could not complete booking.',
      });
    } finally {
      setInFlightSlotId(null);
    }
  }

  async function handleJoinWaitlist(slotId) {
    setBanner(null);
    setInFlightSlotId(slotId);
    try {
      await joinWaitlist(slotId).unwrap();
      setBanner({ type: 'success', text: 'Added to waitlist. You will be auto-promoted if a seat opens.' });
    } catch (err) {
      setBanner({
        type: 'error',
        text: err?.data?.error?.message || 'Unable to join waitlist.',
      });
    } finally {
      setInFlightSlotId(null);
    }
  }

  async function handleCancel(bookingId) {
    setBanner(null);
    setCancellingId(bookingId);
    try {
      const res = await cancelBooking(bookingId).unwrap();
      const promoted = res?.data?.promotedBooking;
      setBanner({
        type: 'success',
        text: promoted
          ? 'Booking cancelled and the next waitlisted student was promoted.'
          : 'Booking cancelled and seat freed.',
      });
    } catch (err) {
      setBanner({
        type: 'error',
        text: err?.data?.error?.message || 'Unable to cancel booking.',
      });
    } finally {
      setCancellingId(null);
    }
  }

  return (
    <Layout title="Student Portal · Browse & Book Counselling Sessions">
      {banner && (
        <div
          role="status"
          className={`mb-5 flex items-center justify-between rounded-md border px-4 py-2.5 text-sm ${
            banner.type === 'error'
              ? 'border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-200'
              : 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200'
          }`}
        >
          <span>{banner.text}</span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="ml-4 text-xs underline opacity-80 hover:opacity-100"
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="lg:col-span-8">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold">Upcoming Slots</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Live seat counts update automatically. Booking closes 30 min before start.
              </p>
            </div>
            <select
              aria-label="Filter by counsellor"
              value={counsellorId}
              onChange={(e) => {
                setCounsellorId(e.target.value);
                setCursorStack([undefined]);
              }}
              className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
            >
              <option value="">All counsellors</option>
              {counsellors.map((c) => (
                <option key={c._id} value={c._id}>
                  {c.name} {c.specialty ? `(${c.specialty})` : ''}
                </option>
              ))}
            </select>
          </div>

          {slotsLoading ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {Array.from({ length: 4 }).map((_, i) => (
                <div
                  key={i}
                  className="h-36 animate-pulse rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
                />
              ))}
            </div>
          ) : slotsError ? (
            <div className="rounded-lg border border-rose-300 bg-rose-50 p-4 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-200">
              <p>Failed to load available slots.</p>
              <button
                type="button"
                onClick={() => refetchSlots()}
                className="mt-2 rounded bg-rose-700 px-3 py-1 text-xs font-medium text-white"
              >
                Retry
              </button>
            </div>
          ) : slots.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400">
              No upcoming slots match the selected filter.
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {slots.map((slot) => {
                  const isBooked = activeSlotIds.has(slot._id);
                  const isWaitlisted = waitlistedSlotIds.has(slot._id);
                  const isFull = slot.seatsLeft <= 0;
                  const busy = inFlightSlotId === slot._id;

                  return (
                    <article
                      key={slot._id}
                      className="flex flex-col justify-between rounded-lg border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900"
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="text-sm font-semibold leading-snug">{slot.title}</h3>
                          <span
                            className={`shrink-0 rounded px-2 py-0.5 text-xs font-semibold tabular-nums ${
                              isFull
                                ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                                : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                            }`}
                          >
                            {slot.seatsLeft}/{slot.capacity} left
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                          {slot.counsellor?.name || 'Counsellor'}
                          {slot.counsellor?.specialty ? ` · ${slot.counsellor.specialty}` : ''}
                        </p>
                        <p className="mt-2 text-xs font-medium text-slate-700 dark:text-slate-300">
                          {formatRangeIst(slot.startsAt, slot.endsAt)}
                        </p>
                      </div>

                      <div className="mt-4 flex items-center justify-end gap-2">
                        {isBooked ? (
                          <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                            Already booked
                          </span>
                        ) : isWaitlisted ? (
                          <span className="text-xs font-medium text-indigo-700 dark:text-indigo-400">
                            On waitlist
                          </span>
                        ) : isFull ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleJoinWaitlist(slot._id)}
                            className="rounded-md border border-indigo-600 px-3 py-1.5 text-xs font-medium text-indigo-700 hover:bg-indigo-50 disabled:opacity-50 dark:border-indigo-400 dark:text-indigo-300 dark:hover:bg-indigo-950/50"
                          >
                            {busy ? 'Joining...' : 'Join waitlist'}
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleBook(slot._id)}
                            className="rounded-md bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            {busy ? 'Booking...' : 'Book seat'}
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>

              <div className="mt-4 flex items-center justify-between">
                <button
                  type="button"
                  disabled={cursorStack.length <= 1 || slotsFetching}
                  onClick={() => setCursorStack((prev) => prev.slice(0, -1))}
                  className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium disabled:opacity-40 dark:border-slate-700"
                >
                  Previous
                </button>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Page {cursorStack.length}
                </span>
                <button
                  type="button"
                  disabled={!meta.hasMore || slotsFetching}
                  onClick={() => setCursorStack((prev) => [...prev, meta.nextCursor])}
                  className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium disabled:opacity-40 dark:border-slate-700"
                >
                  Next page
                </button>
              </div>
            </>
          )}
        </section>

        <aside className="space-y-6 lg:col-span-4">
          <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <h2 className="text-base font-semibold">My Bookings</h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Cancellations allowed up to 2 hours before start.
            </p>

            {myLoading ? (
              <p className="mt-4 text-xs text-slate-500">Loading your bookings...</p>
            ) : myError ? (
              <p className="mt-4 text-xs text-rose-600">Failed to load bookings.</p>
            ) : myBookings.length === 0 ? (
              <p className="mt-4 text-xs text-slate-500 dark:text-slate-400">
                You have no bookings yet.
              </p>
            ) : (
              <ul className="mt-3 divide-y divide-slate-200 dark:divide-slate-800">
                {myBookings.map((b) => (
                  <li key={b._id} className="py-3 first:pt-0 last:pb-0">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-xs font-semibold">{b.slot?.title || 'Session'}</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {b.slot?.counsellor?.name}
                        </div>
                        <div className="mt-1 text-[11px] text-slate-600 dark:text-slate-300">
                          {formatRangeIst(b.slotStart, b.slotEnd)}
                        </div>
                        {b.promotedFromWaitlist && (
                          <span className="mt-1 inline-block text-[10px] font-medium text-indigo-600 dark:text-indigo-400">
                            Promoted from waitlist
                          </span>
                        )}
                      </div>
                      <StatusBadge status={b.status} />
                    </div>
                    {b.status === 'booked' && (
                      <div className="mt-2 flex justify-end">
                        <button
                          type="button"
                          disabled={cancellingId === b._id}
                          onClick={() => handleCancel(b._id)}
                          className="rounded border border-rose-300 px-2.5 py-1 text-[11px] font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50 dark:border-rose-800 dark:text-rose-300 dark:hover:bg-rose-950/40"
                        >
                          {cancellingId === b._id ? 'Cancelling...' : 'Cancel booking'}
                        </button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <h2 className="text-base font-semibold">Active Waitlist</h2>
            {myWaitlist.length === 0 ? (
              <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
                Not waiting on any slots.
              </p>
            ) : (
              <ul className="mt-3 space-y-2.5">
                {myWaitlist.map((w) => (
                  <li
                    key={w._id}
                    className="rounded-md border border-slate-200 p-2.5 dark:border-slate-800"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium">{w.slot?.title}</span>
                      <StatusBadge status="waiting" />
                    </div>
                    {w.slot?.startsAt && (
                      <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                        {formatRangeIst(w.slot.startsAt, w.slot.endsAt)}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </aside>
      </div>
    </Layout>
  );
}
