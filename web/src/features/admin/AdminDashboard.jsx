import { useState } from 'react';
import { Layout } from '../../components/Layout';
import {
  useCreateCounsellorMutation,
  useCreateSlotMutation,
  useGetAuditLogsQuery,
  useGetCounsellorAnalyticsQuery,
  useGetCounsellorsQuery,
  useGetInstituteAnalyticsQuery,
  useGetSlotsQuery,
  useUpdateSlotMutation,
} from '../api/slotsyncApi';

function formatIst(iso) {
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(iso));
}

function toLocalInputValue(iso) {
  const d = new Date(iso);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function AdminDashboard() {
  const [tab, setTab] = useState('analytics');
  const [selectedCounsellorId, setSelectedCounsellorId] = useState('institute');
  const [banner, setBanner] = useState(null);

  // Counsellors
  const { data: counsellorsData } = useGetCounsellorsQuery();
  const counsellors = counsellorsData?.data?.counsellors || [];

  // Analytics
  const {
    data: instAnalytics,
    isLoading: instLoading,
    isError: instError,
    refetch: refetchInstituteAnalytics,
  } = useGetInstituteAnalyticsQuery(undefined, {
    skip: selectedCounsellorId !== 'institute',
  });
  const {
    data: counsAnalytics,
    isLoading: counsLoading,
    isError: counsError,
    refetch: refetchCounsellorAnalytics,
  } = useGetCounsellorAnalyticsQuery(selectedCounsellorId, {
    skip: selectedCounsellorId === 'institute',
  });

  const analytics =
    selectedCounsellorId === 'institute' ? instAnalytics?.data : counsAnalytics?.data;
  const analyticsLoading = selectedCounsellorId === 'institute' ? instLoading : counsLoading;
  const analyticsError = selectedCounsellorId === 'institute' ? instError : counsError;
  const refetchAnalytics =
    selectedCounsellorId === 'institute'
      ? refetchInstituteAnalytics
      : refetchCounsellorAnalytics;

  // Slots management
  const [slotCursorStack, setSlotCursorStack] = useState([undefined]);
  const currentSlotCursor = slotCursorStack[slotCursorStack.length - 1];
  const { data: slotsData, isLoading: slotsLoading } = useGetSlotsQuery({
    cursor: currentSlotCursor,
    limit: 15,
  });
  const slots = slotsData?.data?.slots || [];
  const slotsMeta = slotsData?.meta || {};

  const [createSlot, { isLoading: creatingSlot }] = useCreateSlotMutation();
  const [updateSlot, { isLoading: updatingSlot }] = useUpdateSlotMutation();
  const [createCounsellor, { isLoading: creatingCounsellor }] = useCreateCounsellorMutation();

  // Create Slot Form State
  const [newSlot, setNewSlot] = useState({
    counsellorId: '',
    title: '',
    startsAt: '',
    endsAt: '',
    capacity: 10,
  });

  // Edit Slot State
  const [editingSlot, setEditingSlot] = useState(null);

  // Create Counsellor Form State
  const [newCounsellor, setNewCounsellor] = useState({
    name: '',
    email: '',
    password: '',
    specialty: '',
  });

  // Audit Logs
  const [auditEntity, setAuditEntity] = useState('');
  const [auditCursorStack, setAuditCursorStack] = useState([undefined]);
  const { data: auditData, isLoading: auditLoading } = useGetAuditLogsQuery(
    {
      entity: auditEntity || undefined,
      cursor: auditCursorStack[auditCursorStack.length - 1],
      limit: 20,
    },
    { skip: tab !== 'audit' },
  );

  async function handleCreateSlot(e) {
    e.preventDefault();
    setBanner(null);
    try {
      const targetCounsellor = newSlot.counsellorId || counsellors[0]?._id;
      await createSlot({
        counsellorId: targetCounsellor,
        title: newSlot.title,
        startsAt: new Date(newSlot.startsAt).toISOString(),
        endsAt: new Date(newSlot.endsAt).toISOString(),
        capacity: Number(newSlot.capacity),
      }).unwrap();
      setNewSlot({ counsellorId: targetCounsellor, title: '', startsAt: '', endsAt: '', capacity: 10 });
      setBanner({ type: 'success', text: 'Slot created.' });
    } catch (err) {
      setBanner({ type: 'error', text: err?.data?.error?.message || 'Failed to create slot.' });
    }
  }

  async function handleSaveSlotEdit(e) {
    e.preventDefault();
    if (!editingSlot) return;
    setBanner(null);
    try {
      await updateSlot({
        id: editingSlot._id,
        version: Number(editingSlot.version),
        title: editingSlot.title,
        startsAt: new Date(editingSlot.startsAtLocal).toISOString(),
        endsAt: new Date(editingSlot.endsAtLocal).toISOString(),
        capacity: Number(editingSlot.capacity),
      }).unwrap();
      setEditingSlot(null);
      setBanner({ type: 'success', text: 'Slot updated.' });
    } catch (err) {
      setBanner({ type: 'error', text: err?.data?.error?.message || 'Failed to update slot.' });
    }
  }

  async function handleCreateCounsellor(e) {
    e.preventDefault();
    setBanner(null);
    try {
      await createCounsellor(newCounsellor).unwrap();
      setNewCounsellor({ name: '', email: '', password: '', specialty: '' });
      setBanner({ type: 'success', text: 'Counsellor account created.' });
    } catch (err) {
      setBanner({ type: 'error', text: err?.data?.error?.message || 'Failed to create counsellor.' });
    }
  }

  const maxBucketCount = Math.max(
    1,
    ...(analytics?.leadTimeBuckets?.map((b) => b.count) || [1]),
  );

  return (
    <Layout title="Admin Console · Analytics, Slot Operations & Audit">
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
            className="ml-4 text-xs underline"
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="mb-6 flex flex-wrap gap-2 border-b border-slate-200 pb-3 dark:border-slate-800">
        {[
          ['analytics', 'Analytics'],
          ['slots', 'Manage Slots'],
          ['counsellors', 'Counsellors'],
          ['audit', 'Audit Log'],
        ].map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`rounded-md px-3 py-1.5 text-xs font-medium ${
              tab === id
                ? 'bg-emerald-700 text-white'
                : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'analytics' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-semibold">Single-Pipeline Utilisation &amp; Lead-Time Analytics</h2>
            <select
              aria-label="Select analytics scope"
              value={selectedCounsellorId}
              onChange={(e) => setSelectedCounsellorId(e.target.value)}
              className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
            >
              <option value="institute">Institute-wide (All Counsellors)</option>
              {counsellors.map((c) => (
                <option key={c._id} value={c._id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          {analyticsLoading ? (
            <div className="h-40 animate-pulse rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900" />
          ) : analyticsError ? (
            <div
              role="alert"
              className="rounded-lg border border-rose-300 bg-rose-50 p-4 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-200"
            >
              <p>Analytics could not be loaded.</p>
              <button type="button" onClick={refetchAnalytics} className="mt-2 underline">
                Retry
              </button>
            </div>
          ) : analytics ? (
            <>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                {[
                  ['Total Slots', analytics.totalSlots],
                  ['Confirmed', analytics.totalConfirmedBookings],
                  ['Utilisation', `${analytics.utilisationPct}%`],
                  ['No-Show Rate', `${analytics.noShowPct}%`],
                  ['Cancellation', `${analytics.cancellationPct}%`],
                  ['Avg Lead Time', `${analytics.avgLeadTimeMinutes} min`],
                ].map(([label, val]) => (
                  <div
                    key={label}
                    className="rounded-lg border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900"
                  >
                    <div className="text-[11px] uppercase tracking-wide text-slate-500">{label}</div>
                    <div className="mt-1 text-lg font-semibold tabular-nums">{val}</div>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                <div className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                  <h3 className="text-sm font-semibold">Lead-Time Distribution (minutes before slot)</h3>
                  <div className="mt-4 space-y-3">
                    {analytics.leadTimeBuckets.map((bucket) => {
                      const pct = Math.round((bucket.count / maxBucketCount) * 100);
                      return (
                        <div key={bucket.range}>
                          <div className="mb-1 flex justify-between text-xs">
                            <span className="font-mono text-slate-600 dark:text-slate-300">
                              {bucket.range} min
                            </span>
                            <span className="font-semibold tabular-nums">{bucket.count}</span>
                          </div>
                          <div className="h-3 w-full overflow-hidden rounded bg-slate-100 dark:bg-slate-800">
                            <div
                              className="h-full rounded bg-emerald-600 transition-all"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                  <h3 className="text-sm font-semibold">Busiest 5 Slots</h3>
                  {analytics.busiestSlots.length === 0 ? (
                    <p className="mt-3 text-xs text-slate-500">No slots yet.</p>
                  ) : (
                    <div className="mt-3 overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                          <tr>
                            <th className="py-2 pr-3">Session</th>
                            <th className="py-2 pr-3">Start (IST)</th>
                            <th className="py-2 text-right">Booked</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {analytics.busiestSlots.map((s) => (
                            <tr key={s._id}>
                              <td className="py-2 pr-3 font-medium">{s.title}</td>
                              <td className="py-2 pr-3 text-slate-500">{formatIst(s.startsAt)}</td>
                              <td className="py-2 text-right font-semibold tabular-nums">
                                {s.confirmedBookings}/{s.capacity}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                <h3 className="text-sm font-semibold">Last 14 Days Series (Bucketed in IST / Asia/Kolkata)</h3>
                {analytics.dailySeriesIST.length === 0 ? (
                  <p className="mt-3 text-xs text-slate-500">No slots in the last 14 days.</p>
                ) : (
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                        <tr>
                          <th className="py-2 pr-4">Date (IST)</th>
                          <th className="py-2 pr-4 text-right">Slots</th>
                          <th className="py-2 pr-4 text-right">Confirmed Bookings</th>
                          <th className="py-2 text-right">Cancellations</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {analytics.dailySeriesIST.map((row) => (
                          <tr key={row.dateIST}>
                            <td className="py-1.5 pr-4 font-mono">{row.dateIST}</td>
                            <td className="py-1.5 pr-4 text-right tabular-nums">{row.slots}</td>
                            <td className="py-1.5 pr-4 text-right font-medium tabular-nums">
                              {row.confirmedBookings}
                            </td>
                            <td className="py-1.5 text-right tabular-nums text-slate-500">
                              {row.cancellations}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          ) : (
            <p className="text-sm text-slate-500">No analytics are available yet.</p>
          )}
        </div>
      )}

      {tab === 'slots' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <form
            onSubmit={handleCreateSlot}
            className="space-y-3 rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 lg:col-span-4"
          >
            <h2 className="text-sm font-semibold">Create Slot</h2>
            <div>
              <label className="block text-xs font-medium">Counsellor</label>
              <select
                required
                value={newSlot.counsellorId || counsellors[0]?._id || ''}
                onChange={(e) => setNewSlot((p) => ({ ...p, counsellorId: e.target.value }))}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
              >
                {counsellors.map((c) => (
                  <option key={c._id} value={c._id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium">Title</label>
              <input
                type="text"
                required
                value={newSlot.title}
                onChange={(e) => setNewSlot((p) => ({ ...p, title: e.target.value }))}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                placeholder="Resume Review Session"
              />
            </div>
            <div>
              <label className="block text-xs font-medium">Starts At</label>
              <input
                type="datetime-local"
                required
                value={newSlot.startsAt}
                onChange={(e) => setNewSlot((p) => ({ ...p, startsAt: e.target.value }))}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs font-medium">Ends At</label>
              <input
                type="datetime-local"
                required
                value={newSlot.endsAt}
                onChange={(e) => setNewSlot((p) => ({ ...p, endsAt: e.target.value }))}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs font-medium">Capacity</label>
              <input
                type="number"
                required
                min={1}
                max={500}
                value={newSlot.capacity}
                onChange={(e) => setNewSlot((p) => ({ ...p, capacity: e.target.value }))}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <button
              type="submit"
              disabled={creatingSlot || counsellors.length === 0}
              className="w-full rounded-md bg-emerald-700 px-3 py-2 text-xs font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
            >
              {creatingSlot ? 'Creating...' : 'Create slot'}
            </button>
          </form>

          <div className="space-y-4 lg:col-span-8">
            {editingSlot && (
              <form
                onSubmit={handleSaveSlotEdit}
                className="rounded-lg border border-emerald-400 bg-white p-4 dark:border-emerald-700 dark:bg-slate-900"
              >
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold">
                    Edit Slot (Version {editingSlot.version})
                  </h3>
                  <button
                    type="button"
                    onClick={() => setEditingSlot(null)}
                    className="text-xs text-slate-500 underline"
                  >
                    Cancel
                  </button>
                </div>
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <input
                    type="text"
                    required
                    value={editingSlot.title}
                    onChange={(e) => setEditingSlot((p) => ({ ...p, title: e.target.value }))}
                    className="rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                  />
                  <input
                    type="number"
                    required
                    min={1}
                    value={editingSlot.capacity}
                    onChange={(e) => setEditingSlot((p) => ({ ...p, capacity: e.target.value }))}
                    className="rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                  />
                  <input
                    type="datetime-local"
                    required
                    value={editingSlot.startsAtLocal}
                    onChange={(e) => setEditingSlot((p) => ({ ...p, startsAtLocal: e.target.value }))}
                    className="rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                  />
                  <input
                    type="datetime-local"
                    required
                    value={editingSlot.endsAtLocal}
                    onChange={(e) => setEditingSlot((p) => ({ ...p, endsAtLocal: e.target.value }))}
                    className="rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
                <button
                  type="submit"
                  disabled={updatingSlot}
                  className="mt-3 rounded-md bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50"
                >
                  {updatingSlot ? 'Saving...' : 'Save changes'}
                </button>
              </form>
            )}

            <div className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <h2 className="text-sm font-semibold">All Slots (Cursor Paginated)</h2>
              {slotsLoading ? (
                <p className="mt-3 text-xs text-slate-500">Loading slots...</p>
              ) : (
                <>
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                        <tr>
                          <th className="py-2 pr-3">Title</th>
                          <th className="py-2 pr-3">Counsellor</th>
                          <th className="py-2 pr-3">Start (IST)</th>
                          <th className="py-2 pr-3 text-right">Booked/Cap</th>
                          <th className="py-2 pr-3 text-right">Ver</th>
                          <th className="py-2 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {slots.map((s) => (
                          <tr key={s._id}>
                            <td className="py-2 pr-3 font-medium">{s.title}</td>
                            <td className="py-2 pr-3 text-slate-500">{s.counsellor?.name}</td>
                            <td className="py-2 pr-3 text-slate-500">{formatIst(s.startsAt)}</td>
                            <td className="py-2 pr-3 text-right tabular-nums">
                              {s.bookedCount}/{s.capacity}
                            </td>
                            <td className="py-2 pr-3 text-right font-mono">v{s.version}</td>
                            <td className="py-2 text-right">
                              <button
                                type="button"
                                onClick={() =>
                                  setEditingSlot({
                                    ...s,
                                    startsAtLocal: toLocalInputValue(s.startsAt),
                                    endsAtLocal: toLocalInputValue(s.endsAt),
                                  })
                                }
                                className="text-emerald-700 hover:underline dark:text-emerald-400"
                              >
                                Edit
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="mt-3 flex justify-between">
                    <button
                      type="button"
                      disabled={slotCursorStack.length <= 1}
                      onClick={() => setSlotCursorStack((p) => p.slice(0, -1))}
                      className="rounded border border-slate-300 px-2.5 py-1 text-xs disabled:opacity-40 dark:border-slate-700"
                    >
                      Previous
                    </button>
                    <button
                      type="button"
                      disabled={!slotsMeta.hasMore}
                      onClick={() => setSlotCursorStack((p) => [...p, slotsMeta.nextCursor])}
                      className="rounded border border-slate-300 px-2.5 py-1 text-xs disabled:opacity-40 dark:border-slate-700"
                    >
                      Next
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {tab === 'counsellors' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <form
            onSubmit={handleCreateCounsellor}
            className="space-y-3 rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 lg:col-span-4"
          >
            <h2 className="text-sm font-semibold">Create Counsellor</h2>
            <input
              type="text"
              required
              placeholder="Full name"
              value={newCounsellor.name}
              onChange={(e) => setNewCounsellor((p) => ({ ...p, name: e.target.value }))}
              className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
            />
            <input
              type="email"
              required
              placeholder="Email"
              value={newCounsellor.email}
              onChange={(e) => setNewCounsellor((p) => ({ ...p, email: e.target.value }))}
              className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
            />
            <input
              type="password"
              required
              minLength={8}
              placeholder="Temporary password (min 8 chars)"
              value={newCounsellor.password}
              onChange={(e) => setNewCounsellor((p) => ({ ...p, password: e.target.value }))}
              className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
            />
            <input
              type="text"
              placeholder="Specialty (e.g. Interview Prep)"
              value={newCounsellor.specialty}
              onChange={(e) => setNewCounsellor((p) => ({ ...p, specialty: e.target.value }))}
              className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
            />
            <button
              type="submit"
              disabled={creatingCounsellor}
              className="w-full rounded-md bg-emerald-700 px-3 py-2 text-xs font-medium text-white disabled:opacity-50"
            >
              {creatingCounsellor ? 'Creating...' : 'Create counsellor'}
            </button>
          </form>

          <div className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 lg:col-span-8">
            <h2 className="text-sm font-semibold">Counsellor Directory ({counsellors.length})</h2>
            <ul className="mt-3 divide-y divide-slate-200 dark:divide-slate-800">
              {counsellors.map((c) => (
                <li key={c._id} className="flex items-center justify-between py-2.5 text-xs">
                  <div>
                    <div className="font-medium">{c.name}</div>
                    <div className="text-slate-500">{c.email}</div>
                  </div>
                  <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] dark:bg-slate-800">
                    {c.specialty || 'General'}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {tab === 'audit' && (
        <div className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold">Append-Only Audit Log</h2>
            <select
              aria-label="Filter audit logs by entity"
              value={auditEntity}
              onChange={(e) => {
                setAuditEntity(e.target.value);
                setAuditCursorStack([undefined]);
              }}
              className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs dark:border-slate-700 dark:bg-slate-950"
            >
              <option value="">All entities</option>
              <option value="Booking">Booking</option>
              <option value="WaitlistEntry">WaitlistEntry</option>
              <option value="Slot">Slot</option>
              <option value="User">User</option>
            </select>
          </div>

          {auditLoading ? (
            <p className="text-xs text-slate-500">Loading audit trail...</p>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                    <tr>
                      <th className="py-2 pr-3">When (IST)</th>
                      <th className="py-2 pr-3">Action</th>
                      <th className="py-2 pr-3">Entity</th>
                      <th className="py-2 pr-3">Actor</th>
                      <th className="py-2">Reason</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {(auditData?.data?.logs || []).map((log) => (
                      <tr key={log._id}>
                        <td className="py-2 pr-3 whitespace-nowrap text-slate-500">
                          {formatIst(log.occurredAt)}
                        </td>
                        <td className="py-2 pr-3 font-mono font-medium">{log.action}</td>
                        <td className="py-2 pr-3">{log.entityType}</td>
                        <td className="py-2 pr-3 text-slate-600 dark:text-slate-300">
                          {log.actor?.email || 'System'}
                        </td>
                        <td className="py-2 text-slate-600 dark:text-slate-400">{log.reason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="mt-3 flex justify-between">
                <button
                  type="button"
                  disabled={auditCursorStack.length <= 1}
                  onClick={() => setAuditCursorStack((p) => p.slice(0, -1))}
                  className="rounded border border-slate-300 px-2.5 py-1 text-xs disabled:opacity-40 dark:border-slate-700"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={!auditData?.meta?.hasMore}
                  onClick={() =>
                    setAuditCursorStack((p) => [...p, auditData.meta.nextCursor])
                  }
                  className="rounded border border-slate-300 px-2.5 py-1 text-xs disabled:opacity-40 dark:border-slate-700"
                >
                  Next
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </Layout>
  );
}
