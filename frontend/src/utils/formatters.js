export const PROCUREMENT_STAGES = [
  { key: 'GATE', label: 'Gate Entry' },
  { key: 'QUALITY_CHECK', label: 'Quality Check' },
  { key: 'WEIGHMENT', label: 'Weighment' },
  { key: 'PROCUREMENT', label: 'Procurement' },
  { key: 'PAYMENT', label: 'Payment (Simulated)' },
];

export function formatDateOffset(days = 0) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatTimestamp(ts) {
  if (!ts) return '—';
  return new Date(ts).toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatWaitDuration(minutes, lang = 'en') {
  if (minutes === null || minutes === undefined) return '—';
  if (minutes <= 0) return lang === 'hi' ? 'अगला / तैयार' : 'Next / Ready';
  if (minutes < 60) return lang === 'hi' ? `${minutes} मिनट` : `${minutes} min`;
  const hrs = Math.floor(minutes / 60);
  const mins = minutes % 60;
  if (lang === 'hi') {
    return mins > 0 ? `${hrs} घंटे ${mins} मिनट` : `${hrs} घंटे`;
  }
  return mins > 0 ? `${hrs} hr ${mins} min` : `${hrs} hr`;
}

export function getStatusBadgeClasses(status) {
  switch (status) {
    case 'CONFIRMED':
    case 'WAITING':
      return 'bg-sky-50 text-sky-700 border-sky-200';
    case 'CALLED':
      return 'bg-amber-50 text-amber-800 border-amber-200';
    case 'IN_PROGRESS':
    case 'PROCESSING':
      return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    case 'COMPLETED':
      return 'bg-green-100 text-green-800 border-green-300';
    case 'CANCELLED':
      return 'bg-rose-50 text-rose-700 border-rose-200';
    default:
      return 'bg-slate-100 text-slate-700 border-slate-200';
  }
}
