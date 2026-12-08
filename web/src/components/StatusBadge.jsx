const STYLES = {
  booked: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-950/60 dark:text-emerald-300',
  attended: 'bg-sky-50 text-sky-700 ring-sky-600/20 dark:bg-sky-950/60 dark:text-sky-300',
  no_show: 'bg-amber-50 text-amber-800 ring-amber-600/20 dark:bg-amber-950/60 dark:text-amber-300',
  cancelled: 'bg-slate-100 text-slate-600 ring-slate-500/20 dark:bg-slate-800 dark:text-slate-400',
  waiting: 'bg-indigo-50 text-indigo-700 ring-indigo-600/20 dark:bg-indigo-950/60 dark:text-indigo-300',
};

const LABELS = {
  booked: 'Confirmed',
  attended: 'Attended',
  no_show: 'No Show',
  cancelled: 'Cancelled',
  waiting: 'Waitlisted',
};

export function StatusBadge({ status }) {
  const cls = STYLES[status] || STYLES.cancelled;
  const label = LABELS[status] || status;
  return (
    <span className={`inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${cls}`}>
      {label}
    </span>
  );
}
