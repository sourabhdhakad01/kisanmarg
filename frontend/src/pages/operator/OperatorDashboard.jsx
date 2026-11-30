import { useEffect, useState, useCallback } from 'react';
import {
  Play,
  CheckCircle,
  Megaphone,
  Gauge,
  Wrench,
  Users,
  Warehouse,
  Truck,
  PauseCircle,
  RotateCcw,
  AlertTriangle,
  FlaskConical,
} from 'lucide-react';
import api from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import Navbar from '../../components/Navbar';
import StageTracker from '../../components/StageTracker';
import {
  PROCUREMENT_STAGES,
  formatDateOffset,
  formatTimestamp,
  getStatusBadgeClasses,
} from '../../utils/formatters';

export default function OperatorDashboard() {
  const { user } = useAuth();

  const [centres, setCentres] = useState([]);
  const [selectedCentreId, setSelectedCentreId] = useState(
    user?.assignedCentreId ? String(user.assignedCentreId) : ''
  );
  const [queueDate, setQueueDate] = useState(formatDateOffset(0));
  const [overview, setOverview] = useState(null);
  const [durationInput, setDurationInput] = useState('');
  const [stageNote, setStageNote] = useState('');
  const [feedback, setFeedback] = useState({ type: '', text: '' });
  const [busy, setBusy] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState('');

  const loadCentres = useCallback(async () => {
    try {
      const res = await api.get('/centres');
      const list = res.data.centres || [];
      setCentres(list);
      setSelectedCentreId((prev) => prev || (list[0] ? String(list[0].id) : ''));
    } catch (err) {
      console.error('Error loading centres:', err);
    }
  }, []);

  const loadQueue = useCallback(async () => {
    if (!selectedCentreId) return;
    setSyncing(true);
    try {
      const res = await api.get(
        `/operator/queue?centreId=${selectedCentreId}&date=${queueDate}`
      );
      setOverview(res.data);
      setLastSyncedAt(
        new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
      );
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err.response?.data?.message || 'Failed to load centre queue.',
      });
    } finally {
      setSyncing(false);
    }
  }, [selectedCentreId, queueDate]);

  useEffect(() => {
    loadCentres();
  }, [loadCentres]);

  useEffect(() => {
    loadQueue();
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') {
        loadQueue();
      }
    }, 12000);
    return () => clearInterval(timer);
  }, [loadQueue]);

  const runAction = async (fn) => {
    setBusy(true);
    setFeedback({ type: '', text: '' });
    try {
      const res = await fn();
      setFeedback({ type: 'success', text: res.data.message });
      await loadQueue();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err.response?.data?.message || 'Action failed.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleCallNext = () =>
    runAction(() =>
      api.post('/operator/queue/call-next', {
        centreId: Number(selectedCentreId),
        queueDate,
      })
    );

  const handleStartProcessing = (tokenId) =>
    runAction(() => api.post(`/operator/tokens/${tokenId}/start`));

  const handleStageUpdate = (tokenId, stage) =>
    runAction(() =>
      api.post(`/operator/tokens/${tokenId}/stage`, {
        stage,
        status: 'COMPLETED',
        notes: stageNote.trim() || undefined,
      })
    );

  const handleCompleteProcessing = (tokenId) =>
    runAction(() =>
      api.post(`/operator/tokens/${tokenId}/complete`, {
        ...(durationInput ? { durationMinutes: Number(durationInput) } : {}),
        notes: stageNote.trim() || undefined,
      })
    ).then(() => {
      setDurationInput('');
      setStageNote('');
    });

  const handleSimulate = (eventType, value, reason) =>
    runAction(() =>
      api.post('/operator/simulate', {
        centreId: Number(selectedCentreId),
        eventType,
        ...(value !== undefined ? { value } : {}),
        ...(reason ? { reason } : {}),
      })
    );

  const centre = overview?.centre;
  const cap = centre?.capacity;
  const currentlyServing = overview?.currentlyServing;
  const tokens = overview?.tokens || [];
  const waitingCount = tokens.filter((t) => t.status === 'WAITING').length;
  const completedCount = tokens.filter((t) => t.status === 'COMPLETED').length;

  const resourceMeters = cap
    ? [
        { label: 'Machinery', value: cap.machineCapacity, icon: Wrench },
        { label: 'Labour', value: cap.labourCapacity, icon: Users },
        { label: 'Storage', value: cap.storageCapacity, icon: Warehouse },
        { label: 'Transport', value: cap.transportCapacity, icon: Truck },
      ]
    : [];

  return (
    <div className="min-h-screen bg-slate-50">
      <Navbar onManualRefresh={loadQueue} lastSyncedAt={lastSyncedAt} syncing={syncing} />

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        {/* Top Bar */}
        <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold text-slate-900">
              {centre ? centre.name : 'Centre Operator Console'}
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              {centre
                ? `${centre.village}, ${centre.district} • Hours: ${centre.openTime}–${centre.closeTime} • ETA Base: ${
                    overview?.etaEngine?.avgMinutes
                  } min (${
                    overview?.etaEngine?.source === 'HISTORICAL_ROLLING'
                      ? `Rolling avg of ${overview.etaEngine.sampleCount} records`
                      : 'Demo fallback'
                  }) • Adjusted: ${overview?.etaEngine?.adjustedAvgMinutes ?? 'Paused'} min`
                : 'Select a centre to manage'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {user?.role === 'ADMIN' && (
              <select
                value={selectedCentreId}
                onChange={(e) => setSelectedCentreId(e.target.value)}
                className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-medium bg-white"
              >
                {centres.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            )}
            <input
              type="date"
              value={queueDate}
              onChange={(e) => setQueueDate(e.target.value)}
              className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-medium bg-white"
            />
          </div>
        </section>

        {feedback.text && (
          <div
            className={`p-3.5 rounded-xl border text-sm font-medium ${
              feedback.type === 'error'
                ? 'bg-rose-50 border-rose-200 text-rose-800'
                : 'bg-emerald-50 border-emerald-200 text-emerald-800'
            }`}
          >
            {feedback.text}
          </div>
        )}

        {/* Active Desk + Capacity Monitor */}
        <section className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Active Desk */}
          <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-slate-900">Active Processing Desk</h2>
                <p className="text-xs text-slate-500">
                  Waiting: <strong>{waitingCount}</strong> • Completed Today:{' '}
                  <strong>{completedCount}</strong>
                </p>
              </div>
              {!currentlyServing && (
                <button
                  type="button"
                  disabled={busy || waitingCount === 0}
                  onClick={handleCallNext}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-sm disabled:opacity-50"
                >
                  <Megaphone className="w-4 h-4" />
                  Call Next Eligible Farmer
                </button>
              )}
            </div>

            {currentlyServing ? (
              <div className="space-y-4">
                <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-2xl font-extrabold text-emerald-800">
                        {currentlyServing.tokenCode}
                      </span>
                      <span
                        className={`text-xs font-semibold px-2.5 py-0.5 rounded-full border ${getStatusBadgeClasses(
                          currentlyServing.status
                        )}`}
                      >
                        {currentlyServing.status}
                      </span>
                    </div>
                    <div className="text-sm font-semibold text-slate-900 mt-1">
                      {currentlyServing.booking?.farmer?.fullName} ({currentlyServing.booking?.farmer?.phone})
                    </div>
                    <div className="text-xs text-slate-600">
                      {currentlyServing.booking?.cropType} •{' '}
                      {currentlyServing.booking?.estimatedQuantityQuintals} quintals • Slot{' '}
                      {currentlyServing.booking?.slot?.startTime}–{currentlyServing.booking?.slot?.endTime}
                    </div>
                  </div>

                  {currentlyServing.status === 'CALLED' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleStartProcessing(currentlyServing.id)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                    >
                      <Play className="w-4 h-4" />
                      Start Processing (Gate Check-In)
                    </button>
                  )}
                </div>

                {currentlyServing.status === 'PROCESSING' && (
                  <>
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-bold text-slate-700">
                          Update Procurement Stages (Click to mark Completed)
                        </label>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {PROCUREMENT_STAGES.map((st) => (
                          <button
                            key={st.key}
                            type="button"
                            disabled={busy}
                            onClick={() => handleStageUpdate(currentlyServing.id, st.key)}
                            className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-emerald-50 hover:border-emerald-400 text-xs font-semibold text-slate-800"
                          >
                            Mark {st.label} Done
                          </button>
                        ))}
                      </div>
                      <input
                        type="text"
                        value={stageNote}
                        onChange={(e) => setStageNote(e.target.value)}
                        placeholder="Optional stage note (e.g. Moisture 11.2%, Weight 18 qtl)"
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                      />
                    </div>

                    <StageTracker trackingEvents={currentlyServing.booking?.trackingEvents || []} />

                    <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center gap-3">
                      <div className="flex-1">
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Record Processing Time (minutes — optional, auto-calculates if blank)
                        </label>
                        <input
                          type="number"
                          min="1"
                          step="0.5"
                          value={durationInput}
                          onChange={(e) => setDurationInput(e.target.value)}
                          placeholder="e.g. 5 or 8 (leave blank for elapsed time)"
                          className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
                        />
                      </div>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleCompleteProcessing(currentlyServing.id)}
                        className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-green-700 hover:bg-green-800 text-white text-xs font-semibold sm:mt-5"
                      >
                        <CheckCircle className="w-4 h-4" />
                        Complete Processing
                      </button>
                    </div>
                  </>
                )}
              </div>
            ) : (
              <div className="p-8 rounded-xl bg-slate-50 border border-dashed border-slate-300 text-center text-xs text-slate-500">
                No farmer is currently at the desk. Click <strong>Call Next Eligible Farmer</strong> above to bring the next waiting token forward.
              </div>
            )}
          </div>

          {/* Capacity & Bottleneck Monitor */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Gauge className="w-5 h-5 text-emerald-600" />
                <h2 className="text-base font-bold text-slate-900">Capacity & Bottleneck</h2>
              </div>
              {cap && (
                <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-800">
                  Eff: {cap.effectiveCapacity}/{cap.baselineDailyCapacity}
                </span>
              )}
            </div>

            {centre?.isTemporarilyClosed && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 font-semibold">
                Centre Temporarily Closed: {centre.closureReason}
              </div>
            )}

            {cap && (
              <>
                <div className="text-xs text-slate-600 bg-slate-50 p-3 rounded-xl border border-slate-200">
                  <strong>Formula:</strong> Effective Capacity = MIN(Machine, Labour, Storage, Transport) ={' '}
                  <strong className="text-slate-900">{cap.effectiveCapacity}/day</strong>
                  <div className="mt-1">
                    Limiting Resource:{' '}
                    <strong className={cap.isConstrained ? 'text-amber-700' : 'text-emerald-700'}>
                      {cap.limitingResourceLabel}
                    </strong>
                  </div>
                </div>

                <div className="space-y-2.5">
                  {resourceMeters.map((m) => {
                    const Icon = m.icon;
                    const pct = Math.min(
                      100,
                      Math.round((m.value / Math.max(1, cap.baselineDailyCapacity)) * 100)
                    );
                    const isLow = m.value < cap.baselineDailyCapacity;
                    return (
                      <div key={m.label} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="flex items-center gap-1.5 font-medium text-slate-700">
                            <Icon className="w-3.5 h-3.5 text-slate-500" />
                            {m.label}
                          </span>
                          <span className={`font-bold ${isLow ? 'text-rose-700' : 'text-slate-800'}`}>
                            {m.value}/{cap.baselineDailyCapacity}
                          </span>
                        </div>
                        <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all ${
                              m.value === 0
                                ? 'bg-rose-600'
                                : isLow
                                ? 'bg-amber-500'
                                : 'bg-emerald-600'
                            }`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>

                {cap.warnings?.length > 0 && (
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-1">
                    <div className="font-bold flex items-center gap-1">
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-700" />
                      Active Bottleneck Warnings
                    </div>
                    {cap.warnings.map((w, i) => (
                      <div key={i}>• {w}</div>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        </section>

        {/* Live Procurement Simulation Controls */}
        <section className="bg-white rounded-2xl border-2 border-purple-200 shadow-sm p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div className="flex items-center gap-2">
              <FlaskConical className="w-5 h-5 text-purple-700" />
              <h2 className="text-lg font-bold text-slate-900">
                Live Procurement Simulation Controls
              </h2>
              <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-purple-100 text-purple-800 border border-purple-200">
                SIMULATED DEMO MODE
              </span>
            </div>
            <span className="text-xs text-slate-500">
              Triggers real DB updates, ETA recalculation, farmer notifications & audit logs (not real sensors).
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5">
            <button
              type="button"
              disabled={busy}
              onClick={() => handleSimulate('SPEED_CHANGE', 0.5, 'Slow throughput test')}
              className="p-2.5 rounded-xl border border-slate-200 hover:bg-amber-50 text-xs font-semibold text-slate-800"
            >
              Speed 0.5x (Slow)
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => handleSimulate('SPEED_CHANGE', 1.5, 'Fast throughput test')}
              className="p-2.5 rounded-xl border border-slate-200 hover:bg-emerald-50 text-xs font-semibold text-slate-800"
            >
              Speed 1.5x (Fast)
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => handleSimulate('MACHINE_BREAKDOWN', 10)}
              className="p-2.5 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-xs font-semibold text-rose-800"
            >
              Machine Breakdown
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => handleSimulate('MACHINE_RESTORED')}
              className="p-2.5 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-xs font-semibold text-emerald-800"
            >
              Restore Machine
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => handleSimulate('LABOUR_SHORTAGE', 15)}
              className="p-2.5 rounded-xl border border-amber-200 bg-amber-50 hover:bg-amber-100 text-xs font-semibold text-amber-900"
            >
              Labour Shortage
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => handleSimulate('STORAGE_REDUCED', 12)}
              className="p-2.5 rounded-xl border border-amber-200 bg-amber-50 hover:bg-amber-100 text-xs font-semibold text-amber-900"
            >
              Reduce Storage
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => handleSimulate('TRANSPORT_DISRUPTION', 10)}
              className="p-2.5 rounded-xl border border-amber-200 bg-amber-50 hover:bg-amber-100 text-xs font-semibold text-amber-900"
            >
              Transport Delay
            </button>
            {centre?.isTemporarilyClosed ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => handleSimulate('CENTRE_REOPENED')}
                className="p-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center justify-center gap-1"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reopen Centre
              </button>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  handleSimulate('CENTRE_CLOSED', undefined, 'Simulated power outage / gate closure')
                }
                className="p-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold flex items-center justify-center gap-1"
              >
                <PauseCircle className="w-3.5 h-3.5" />
                Close Centre
              </button>
            )}
          </div>

          {!centre?.isTemporarilyClosed && cap?.isConstrained && (
            <button
              type="button"
              disabled={busy}
              onClick={() => handleSimulate('CENTRE_REOPENED')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-800"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Restore All Capacities & Speed to Baseline
            </button>
          )}
        </section>

        {/* Queue Tokens Table */}
        <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-4">
          <h2 className="text-lg font-bold text-slate-900">
            Today&apos;s Queue & Tokens ({queueDate})
          </h2>
          {tokens.length === 0 ? (
            <p className="text-xs text-slate-500">No bookings or tokens for this date.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 border-y border-slate-200">
                  <tr>
                    <th className="py-2.5 px-3">Token</th>
                    <th className="py-2.5 px-3">Farmer</th>
                    <th className="py-2.5 px-3">Slot</th>
                    <th className="py-2.5 px-3">Crop</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3">Est. Wait</th>
                    <th className="py-2.5 px-3">Rec. Arrival</th>
                    <th className="py-2.5 px-3">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {tokens.map((t) => (
                    <tr key={t.id}>
                      <td className="py-2.5 px-3 font-bold text-slate-900">{t.tokenCode}</td>
                      <td className="py-2.5 px-3">
                        <div className="font-semibold text-slate-800">
                          {t.booking?.farmer?.fullName}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {t.booking?.farmer?.phone} • {t.booking?.farmer?.farmerProfile?.village}
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        {t.booking?.slot?.startTime}–{t.booking?.slot?.endTime}
                      </td>
                      <td className="py-2.5 px-3">
                        {t.booking?.cropType} ({t.booking?.estimatedQuantityQuintals} qtl)
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`px-2 py-0.5 rounded-full border font-semibold ${getStatusBadgeClasses(
                            t.status
                          )}`}
                        >
                          {t.status}
                        </span>
                      </td>
                      <td className="py-2.5 px-3">
                        {t.status === 'COMPLETED'
                          ? `${t.processingRecord?.durationMinutes ?? '—'} min actual`
                          : `${t.estimatedWaitMinutes} min`}
                      </td>
                      <td className="py-2.5 px-3">{t.recommendedArrivalTime || '—'}</td>
                      <td className="py-2.5 px-3">
                        {['WAITING', 'CALLED'].includes(t.status) && !currentlyServing && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleStartProcessing(t.id)}
                            className="text-emerald-700 font-semibold hover:underline"
                          >
                            Start
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Recent Simulation Events */}
        {overview?.simulationEvents?.length > 0 && (
          <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-3">
            <h2 className="text-base font-bold text-slate-900">
              Recent Simulation Events Log (Clearly Labeled Simulated)
            </h2>
            <div className="space-y-2">
              {overview.simulationEvents.map((ev) => (
                <div
                  key={ev.id}
                  className="p-3 rounded-xl bg-purple-50/50 border border-purple-100 text-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1"
                >
                  <div>
                    <span className="font-bold text-purple-900">{ev.eventType}</span>:{' '}
                    <span className="text-slate-700">{ev.description}</span>
                  </div>
                  <span className="text-[11px] text-slate-500 shrink-0">
                    By {ev.triggeredBy?.fullName} • {formatTimestamp(ev.createdAt)}
                  </span>
                </div>
              ))}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
