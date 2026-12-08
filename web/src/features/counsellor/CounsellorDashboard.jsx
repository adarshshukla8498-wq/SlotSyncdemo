import { useMemo, useState } from 'react';
import { useSelector } from 'react-redux';
import { Layout } from '../../components/Layout';
import { StatusBadge } from '../../components/StatusBadge';
import {
  useGetCounsellorAnalyticsQuery,
  useGetSlotRosterQuery,
  useGetSlotsQuery,
  useMarkOutcomeMutation,
} from '../api/slotsyncApi';

function todayIstDateString() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function formatTimeIst(iso) {
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(iso));
}

export function CounsellorDashboard() {
  const user = useSelector((state) => state.auth.user);
  const [selectedDay, setSelectedDay] = useState(todayIstDateString);
  const [selectedSlotId, setSelectedSlotId] = useState(null);
  const [actionError, setActionError] = useState('');
  const [markingId, setMarkingId] = useState(null);

  const dayBounds = useMemo(() => {
    const from = `${selectedDay}T00:00:00.000+05:30`;
    const to = `${selectedDay}T23:59:59.999+05:30`;
    return { from, to };
  }, [selectedDay]);

  const {
    data: slotsData,
    isLoading: slotsLoading,
    error: slotsError,
  } = useGetSlotsQuery({
    counsellorId: user?.id,
    from: dayBounds.from,
    to: dayBounds.to,
    limit: 50,
  });

  const slots = slotsData?.data?.slots || [];
  const activeSlotId = selectedSlotId && slots.some((s) => s._id === selectedSlotId)
    ? selectedSlotId
    : slots[0]?._id;

  const {
    data: rosterData,
    isLoading: rosterLoading,
    error: rosterError,
  } = useGetSlotRosterQuery(activeSlotId, { skip: !activeSlotId });

  const { data: analyticsData } = useGetCounsellorAnalyticsQuery(user?.id, {
    skip: !user?.id,
  });

  const [markOutcome] = useMarkOutcomeMutation();

  async function handleOutcome(bookingId, status) {
    setActionError('');
    setMarkingId(bookingId);
    try {
      await markOutcome({ bookingId, status }).unwrap();
    } catch (err) {
      setActionError(err?.data?.error?.message || 'Failed to mark outcome.');
    } finally {
      setMarkingId(null);
    }
  }

  const metrics = analyticsData?.data;
  const roster = rosterData?.data;

  return (
    <Layout title="Counsellor Portal · Day Schedule & Attendance Roster">
      {metrics && (
        <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
            <div className="text-[11px] uppercase tracking-wide text-slate-500">Total Slots</div>
            <div className="mt-1 text-xl font-semibold tabular-nums">{metrics.totalSlots}</div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
            <div className="text-[11px] uppercase tracking-wide text-slate-500">Utilisation</div>
            <div className="mt-1 text-xl font-semibold tabular-nums">{metrics.utilisationPct}%</div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
            <div className="text-[11px] uppercase tracking-wide text-slate-500">No-Show Rate</div>
            <div className="mt-1 text-xl font-semibold tabular-nums">{metrics.noShowPct}%</div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
            <div className="text-[11px] uppercase tracking-wide text-slate-500">Avg Lead Time</div>
            <div className="mt-1 text-xl font-semibold tabular-nums">{metrics.avgLeadTimeMinutes}m</div>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="lg:col-span-5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold">Day View (IST)</h2>
            <input
              type="date"
              aria-label="Select schedule date"
              value={selectedDay}
              onChange={(e) => {
                setSelectedDay(e.target.value);
                setSelectedSlotId(null);
              }}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
            />
          </div>

          {slotsLoading ? (
            <div className="h-32 animate-pulse rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900" />
          ) : slotsError ? (
            <div className="rounded-lg border border-rose-300 bg-rose-50 p-4 text-xs text-rose-800 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-200">
              Could not load your slots for this day.
            </div>
          ) : slots.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-300 bg-white p-6 text-center text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400">
              No slots scheduled for {selectedDay}.
            </div>
          ) : (
            <div className="space-y-2">
              {slots.map((slot) => {
                const isSelected = slot._id === activeSlotId;
                return (
                  <button
                    key={slot._id}
                    type="button"
                    onClick={() => setSelectedSlotId(slot._id)}
                    className={`w-full rounded-lg border p-3 text-left transition ${
                      isSelected
                        ? 'border-emerald-600 bg-emerald-50/50 dark:border-emerald-500 dark:bg-emerald-950/30'
                        : 'border-slate-200 bg-white hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium">{slot.title}</span>
                      <span className="text-xs font-semibold tabular-nums text-slate-600 dark:text-slate-300">
                        {slot.bookedCount}/{slot.capacity}
                      </span>
                    </div>
                    <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      {formatTimeIst(slot.startsAt)}–{formatTimeIst(slot.endsAt)} IST
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        <section className="lg:col-span-7">
          <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <h2 className="text-base font-semibold">Booking Roster &amp; Outcomes</h2>

            {actionError && (
              <div
                role="alert"
                className="mt-3 rounded-md border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-200"
              >
                {actionError}
              </div>
            )}

            {!activeSlotId ? (
              <p className="mt-4 text-xs text-slate-500 dark:text-slate-400">
                Select a slot on the left to inspect its booking roster.
              </p>
            ) : rosterLoading ? (
              <p className="mt-4 text-xs text-slate-500">Loading roster...</p>
            ) : rosterError ? (
              <p className="mt-4 text-xs text-rose-600">Unable to load slot roster.</p>
            ) : (
              <div className="mt-4 space-y-5">
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Bookings ({roster?.bookings?.length || 0})
                  </h3>
                  {roster?.bookings?.length === 0 ? (
                    <p className="mt-2 text-xs text-slate-500">No bookings for this slot yet.</p>
                  ) : (
                    <div className="mt-2 divide-y divide-slate-200 dark:divide-slate-800">
                      {roster.bookings.map((b) => (
                        <div
                          key={b._id}
                          className="flex flex-wrap items-center justify-between gap-2 py-2.5"
                        >
                          <div>
                            <div className="text-xs font-medium">{b.student?.name}</div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              {b.student?.email}
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <StatusBadge status={b.status} />
                            {b.status === 'booked' && (
                              <>
                                <button
                                  type="button"
                                  disabled={markingId === b._id}
                                  onClick={() => handleOutcome(b._id, 'attended')}
                                  className="rounded bg-emerald-700 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
                                >
                                  Attended
                                </button>
                                <button
                                  type="button"
                                  disabled={markingId === b._id}
                                  onClick={() => handleOutcome(b._id, 'no_show')}
                                  className="rounded border border-amber-400 px-2.5 py-1 text-[11px] font-medium text-amber-800 hover:bg-amber-50 disabled:opacity-50 dark:border-amber-700 dark:text-amber-300 dark:hover:bg-amber-950/40"
                                >
                                  No-show
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Waitlist Queue ({roster?.waitlist?.length || 0})
                  </h3>
                  {roster?.waitlist?.length === 0 ? (
                    <p className="mt-2 text-xs text-slate-500">Waitlist is empty.</p>
                  ) : (
                    <ol className="mt-2 space-y-1.5">
                      {roster.waitlist.map((w, idx) => (
                        <li
                          key={w._id}
                          className="flex items-center justify-between rounded bg-slate-50 px-3 py-1.5 text-xs dark:bg-slate-800/60"
                        >
                          <span>
                            #{idx + 1} · {w.student?.name} ({w.student?.email})
                          </span>
                          <StatusBadge status="waiting" />
                        </li>
                      ))}
                    </ol>
                  )}
                </div>
              </div>
            )}
          </div>
        </section>
      </div>
    </Layout>
  );
}
