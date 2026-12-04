import { CheckCircle2, Circle, Clock } from 'lucide-react';
import { PROCUREMENT_STAGES, formatTimestamp } from '../utils/formatters';
import { useLanguage } from '../context/LanguageContext';

export default function StageTracker({ trackingEvents = [] }) {
  const { t } = useLanguage();
  // Determine latest status for each of the 5 procurement stages
  const stageState = {};
  for (const st of PROCUREMENT_STAGES) {
    stageState[st.key] = { status: 'PENDING', event: null };
  }

  for (const ev of trackingEvents) {
    stageState[ev.stage] = { status: ev.status, event: ev };
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
        {PROCUREMENT_STAGES.map((stage, idx) => {
          const info = stageState[stage.key];
          const isDone = info.status === 'COMPLETED';
          const isActive = info.status === 'IN_PROGRESS';

          return (
            <div
              key={stage.key}
              className={`p-3 rounded-xl border text-left transition ${
                isDone
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : isActive
                  ? 'bg-amber-50 border-amber-300 text-amber-950 ring-1 ring-amber-300'
                  : 'bg-slate-50 border-slate-200 text-slate-500'
              }`}
            >
              <div className="flex items-center justify-between mb-1">
                <span className="text-[11px] font-bold uppercase tracking-wider">
                  {t('stages.step', { num: idx + 1 })}
                </span>
                {isDone ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                ) : isActive ? (
                  <Clock className="w-4 h-4 text-amber-600 animate-pulse" />
                ) : (
                  <Circle className="w-4 h-4 text-slate-300" />
                )}
              </div>
              <div className="text-xs font-semibold">{t(`stages.${stage.key}`)}</div>
              <div className="text-[11px] mt-0.5">{t(`status.${info.status}`)}</div>
            </div>
          );
        })}
      </div>

      {trackingEvents.length > 0 && (
        <div className="bg-slate-50 rounded-xl border border-slate-200 p-3">
          <div className="text-xs font-semibold text-slate-700 mb-2">
            {t('stages.historyTitle')}
          </div>
          <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
            {[...trackingEvents].reverse().map((ev) => (
              <div
                key={ev.id}
                className="text-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 bg-white px-2.5 py-1.5 rounded-lg border border-slate-100"
              >
                <div>
                  <span className="font-semibold text-slate-800">
                    {t(`stages.${ev.stage}`)} ({t(`status.${ev.status}`)})
                  </span>
                  {ev.notes && <span className="text-slate-600"> — {ev.notes}</span>}
                </div>
                <span className="text-[11px] text-slate-400 shrink-0">
                  {formatTimestamp(ev.createdAt)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
