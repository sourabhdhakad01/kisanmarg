import { useEffect, useState, useCallback } from 'react';
import {
  MapPin,
  Clock,
  CalendarCheck,
  AlertTriangle,
  Ticket,
  Calculator,
  XCircle,
  User,
  Building2,
} from 'lucide-react';
import api from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import Navbar from '../../components/Navbar';
import StageTracker from '../../components/StageTracker';
import NotificationPanel from '../../components/NotificationPanel';
import {
  formatDateOffset,
  formatWaitDuration,
  getStatusBadgeClasses,
} from '../../utils/formatters';

export default function FarmerDashboard() {
  const { user } = useAuth();

  const [centres, setCentres] = useState([]);
  const [bookings, setBookings] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);

  // Slot Booking Form State
  const [selectedCentreId, setSelectedCentreId] = useState('');
  const [selectedDate, setSelectedDate] = useState(formatDateOffset(0));
  const [slots, setSlots] = useState([]);
  const [selectedSlotId, setSelectedSlotId] = useState('');
  const [cropType, setCropType] = useState('Wheat');
  const [quantity, setQuantity] = useState(15);

  const [loadingSlots, setLoadingSlots] = useState(false);
  const [submittingBooking, setSubmittingBooking] = useState(false);
  const [feedback, setFeedback] = useState({ type: '', text: '' });
  const [syncing, setSyncing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState('');

  const dateChoices = [
    { label: `Today (${formatDateOffset(0)})`, value: formatDateOffset(0) },
    { label: `Tomorrow (${formatDateOffset(1)})`, value: formatDateOffset(1) },
    { label: `Day After (${formatDateOffset(2)})`, value: formatDateOffset(2) },
  ];

  const loadDashboardData = useCallback(async () => {
    setSyncing(true);
    try {
      const [centresRes, bookingsRes, notifRes] = await Promise.all([
        api.get('/centres'),
        api.get('/bookings/my'),
        api.get('/notifications'),
      ]);

      const fetchedCentres = centresRes.data.centres || [];
      setCentres(fetchedCentres);
      setBookings(bookingsRes.data.bookings || []);
      setNotifications(notifRes.data.notifications || []);
      setUnreadCount(notifRes.data.unreadCount || 0);
      setLastSyncedAt(
        new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
      );

      setSelectedCentreId((prev) => prev || (fetchedCentres[0] ? String(fetchedCentres[0].id) : ''));
    } catch (err) {
      console.error('Failed to sync farmer dashboard:', err);
    } finally {
      setSyncing(false);
    }
  }, []);

  const loadSlots = useCallback(async () => {
    if (!selectedCentreId || !selectedDate) return;
    setLoadingSlots(true);
    try {
      const res = await api.get(`/centres/${selectedCentreId}/slots?date=${selectedDate}`);
      setSlots(res.data.slots || []);
      setSelectedSlotId('');
    } catch {
      setSlots([]);
    } finally {
      setLoadingSlots(false);
    }
  }, [selectedCentreId, selectedDate]);

  useEffect(() => {
    loadDashboardData();
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') {
        loadDashboardData();
      }
    }, 12000);
    return () => clearInterval(timer);
  }, [loadDashboardData]);

  useEffect(() => {
    loadSlots();
  }, [loadSlots]);

  const handleBookSlot = async (e) => {
    e.preventDefault();
    if (!selectedSlotId) {
      setFeedback({ type: 'error', text: 'Please select an available time slot first.' });
      return;
    }

    setSubmittingBooking(true);
    setFeedback({ type: '', text: '' });
    try {
      const res = await api.post('/bookings', {
        centreId: Number(selectedCentreId),
        slotId: Number(selectedSlotId),
        cropType,
        estimatedQuantityQuintals: Number(quantity),
      });
      setFeedback({ type: 'success', text: res.data.message });
      await Promise.all([loadDashboardData(), loadSlots()]);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err.response?.data?.message || 'Booking failed. Please try again.',
      });
    } finally {
      setSubmittingBooking(false);
    }
  };

  const handleCancelBooking = async (bookingId) => {
    setFeedback({ type: '', text: '' });
    try {
      const res = await api.patch(`/bookings/${bookingId}/cancel`, {
        reason: 'Cancelled by farmer from dashboard',
      });
      setFeedback({ type: 'success', text: res.data.message });
      await Promise.all([loadDashboardData(), loadSlots()]);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err.response?.data?.message || 'Could not cancel booking.',
      });
    }
  };

  const handleMarkRead = async (id) => {
    await api.patch(`/notifications/${id}/read`);
    loadDashboardData();
  };

  const handleMarkAllRead = async () => {
    await api.patch('/notifications/read-all');
    loadDashboardData();
  };

  const activeBookings = bookings.filter((b) => ['CONFIRMED', 'IN_PROGRESS'].includes(b.status));
  const primaryActive = activeBookings[0] || null;
  const pastBookings = bookings.filter((b) => ['COMPLETED', 'CANCELLED'].includes(b.status));
  const selectedCentreObj = centres.find((c) => String(c.id) === String(selectedCentreId));

  return (
    <div className="min-h-screen bg-slate-50">
      <Navbar
        onManualRefresh={loadDashboardData}
        lastSyncedAt={lastSyncedAt}
        syncing={syncing}
      />

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        {/* Welcome + Profile Header */}
        <section className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2 bg-gradient-to-r from-emerald-700 to-emerald-600 rounded-2xl p-6 text-white shadow-sm">
            <h1 className="text-xl sm:text-2xl font-bold">
              Namaste, {user?.fullName}!
            </h1>
            <p className="text-emerald-100 text-sm mt-1">
              Plan your mandi visit with live queue tracking, real capacity bottleneck alerts, and smart arrival recommendations.
            </p>
            <div className="mt-4 flex flex-wrap gap-3 text-xs">
              <span className="px-3 py-1 rounded-full bg-white/15 backdrop-blur-sm">
                Active Bookings: <strong>{activeBookings.length}</strong>
              </span>
              <span className="px-3 py-1 rounded-full bg-white/15 backdrop-blur-sm">
                Available Centres: <strong>{centres.length}</strong>
              </span>
              <span className="px-3 py-1 rounded-full bg-white/15 backdrop-blur-sm">
                Unread Alerts: <strong>{unreadCount}</strong>
              </span>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-500 mb-3">
              <User className="w-4 h-4 text-emerald-600" />
              <span>Farmer Profile</span>
            </div>
            <div className="space-y-1.5 text-sm">
              <div className="font-semibold text-slate-900">{user?.fullName}</div>
              <div className="text-xs text-slate-600">Phone: {user?.phone} (Unverified login ID)</div>
              {user?.farmerProfile && (
                <div className="text-xs text-slate-600 flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5 text-slate-400" />
                  <span>
                    {user.farmerProfile.village}, {user.farmerProfile.district}, {user.farmerProfile.state}
                  </span>
                </div>
              )}
              {user?.farmerProfile?.farmerIdCode && (
                <div className="text-xs text-emerald-700 font-medium">
                  Farmer ID: {user.farmerProfile.farmerIdCode}
                </div>
              )}
            </div>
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

        {/* Live Queue, ETA & Procurement Progress */}
        {primaryActive && primaryActive.liveQueue ? (
          <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <Ticket className="w-5 h-5 text-emerald-600" />
                  <h2 className="text-lg font-bold text-slate-900">
                    Live Queue & Procurement Tracker
                  </h2>
                  <span
                    className={`text-xs font-semibold px-2.5 py-0.5 rounded-full border ${getStatusBadgeClasses(
                      primaryActive.queueToken?.status
                    )}`}
                  >
                    {primaryActive.queueToken?.status}
                  </span>
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  {primaryActive.centre.name} • {primaryActive.bookingDate} ({primaryActive.slot.startTime}–
                  {primaryActive.slot.endTime}) • {primaryActive.cropType} ({primaryActive.estimatedQuantityQuintals} qtl)
                </p>
              </div>

              {primaryActive.status === 'CONFIRMED' && primaryActive.queueToken?.status === 'WAITING' && (
                <button
                  type="button"
                  onClick={() => handleCancelBooking(primaryActive.id)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 self-start"
                >
                  <XCircle className="w-4 h-4" />
                  Cancel Booking
                </button>
              )}
            </div>

            {(primaryActive.centre.isTemporarilyClosed ||
              primaryActive.liveQueue.capacityWarnings?.length > 0) && (
              <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 text-xs space-y-1">
                <div className="flex items-center gap-1.5 font-bold">
                  <AlertTriangle className="w-4 h-4 text-amber-700" />
                  <span>
                    {primaryActive.centre.isTemporarilyClosed
                      ? 'Centre Temporarily Closed (Simulated/Disruption)'
                      : `Capacity Constraint Detected (Bottleneck: ${primaryActive.liveQueue.limitingResource})`}
                  </span>
                </div>
                {primaryActive.centre.closureReason && (
                  <p>{primaryActive.centre.closureReason}</p>
                )}
                {primaryActive.liveQueue.capacityWarnings?.map((w, idx) => (
                  <p key={idx}>• {w}</p>
                ))}
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
                <div className="text-xs text-slate-500">Now Serving</div>
                <div className="text-xl font-bold text-slate-900 mt-1">
                  {primaryActive.liveQueue.nowServingToken}
                </div>
              </div>
              <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200">
                <div className="text-xs text-emerald-700 font-medium">Your Token</div>
                <div className="text-2xl font-extrabold text-emerald-800 mt-1">
                  {primaryActive.queueToken?.tokenCode}
                </div>
              </div>
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
                <div className="text-xs text-slate-500">Farmers Ahead</div>
                <div className="text-xl font-bold text-slate-900 mt-1">
                  {primaryActive.liveQueue.farmersAhead}
                </div>
              </div>
              <div className="p-4 rounded-xl bg-sky-50 border border-sky-200">
                <div className="text-xs text-sky-700 font-medium">Estimated Wait</div>
                <div className="text-xl font-bold text-sky-900 mt-1">
                  {primaryActive.liveQueue.isPaused
                    ? 'Paused'
                    : formatWaitDuration(primaryActive.liveQueue.estimatedWaitMinutes)}
                </div>
              </div>
              <div className="col-span-2 sm:col-span-1 p-4 rounded-xl bg-amber-50 border border-amber-200">
                <div className="text-xs text-amber-800 font-medium">Recommended Arrival</div>
                <div className="text-lg font-bold text-amber-950 mt-1">
                  {primaryActive.liveQueue.recommendedArrivalTime}
                </div>
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 flex items-start gap-2">
              <Calculator className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <div>
                <strong>How ETA is calculated:</strong> {primaryActive.liveQueue.formulaText}
              </div>
            </div>

            <div>
              <h3 className="text-sm font-semibold text-slate-900 mb-3">
                Live Procurement Progress (Gate → Simulated Payment)
              </h3>
              <StageTracker trackingEvents={primaryActive.trackingEvents} />
            </div>
          </section>
        ) : (
          <section className="bg-white rounded-2xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-600">
            You have no active booking in today&apos;s queue. Book a slot below to receive a unique queue token, live ETA, and recommended arrival time!
          </section>
        )}

        {/* Main Workspace Grid: Slot Booking + Notifications */}
        <section className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Smart Slot Booking */}
          <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-5">
            <div className="flex items-center gap-2">
              <CalendarCheck className="w-5 h-5 text-emerald-600" />
              <h2 className="text-lg font-bold text-slate-900">Smart Slot Booking</h2>
            </div>

            <form onSubmit={handleBookSlot} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    1. Select Procurement Centre
                  </label>
                  <select
                    value={selectedCentreId}
                    onChange={(e) => setSelectedCentreId(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  >
                    {centres.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.district}) {c.isTemporarilyClosed ? '— CLOSED' : ''}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    2. Select Date
                  </label>
                  <select
                    value={selectedDate}
                    onChange={(e) => setSelectedDate(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  >
                    {dateChoices.map((d) => (
                      <option key={d.value} value={d.value}>
                        {d.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {selectedCentreObj && (
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 flex flex-wrap gap-4">
                  <span>
                    Hours: <strong>{selectedCentreObj.openTime}–{selectedCentreObj.closeTime}</strong>
                  </span>
                  <span>
                    Effective Capacity:{' '}
                    <strong>
                      {selectedCentreObj.capacity?.effectiveCapacity}/{selectedCentreObj.dailyCapacity} per day
                    </strong>
                  </span>
                  <span>
                    Avg Speed: <strong>{selectedCentreObj.liveStats?.adjustedAvgMinutes ?? 'Paused'} min/farmer</strong>
                  </span>
                  {selectedCentreObj.capacity?.isConstrained && (
                    <span className="text-amber-700 font-semibold">
                      Bottleneck: {selectedCentreObj.capacity.limitingResourceLabel}
                    </span>
                  )}
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-2">
                  3. Available Time Slots
                </label>
                {loadingSlots ? (
                  <p className="text-xs text-slate-500">Loading slots...</p>
                ) : slots.length === 0 ? (
                  <p className="text-xs text-slate-500">No slots available for this selection.</p>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    {slots.map((slot) => {
                      const full = slot.availableSpots <= 0;
                      const chosen = String(selectedSlotId) === String(slot.id);
                      return (
                        <button
                          key={slot.id}
                          type="button"
                          disabled={full}
                          onClick={() => setSelectedSlotId(String(slot.id))}
                          className={`p-3 rounded-xl border text-left transition ${
                            full
                              ? 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed'
                              : chosen
                              ? 'bg-emerald-50 border-emerald-500 ring-2 ring-emerald-500 text-emerald-950'
                              : 'bg-white border-slate-200 hover:border-emerald-300'
                          }`}
                        >
                          <div className="flex items-center gap-1 text-xs font-bold">
                            <Clock className="w-3.5 h-3.5" />
                            <span>
                              {slot.startTime}–{slot.endTime}
                            </span>
                          </div>
                          <div className="text-[11px] mt-1">
                            {full ? 'Slot Full' : `${slot.availableSpots} of ${slot.maxBookings} open`}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Crop Type</label>
                  <input
                    value={cropType}
                    onChange={(e) => setCropType(e.target.value)}
                    required
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Estimated Quantity (Quintals)
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="500"
                    value={quantity}
                    onChange={(e) => setQuantity(e.target.value)}
                    required
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={submittingBooking || !selectedSlotId}
                className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-sm transition disabled:opacity-50"
              >
                {submittingBooking ? 'Booking & Generating Token...' : 'Confirm Slot Booking'}
              </button>
            </form>
          </div>

          {/* Notifications */}
          <div>
            <NotificationPanel
              notifications={notifications}
              unreadCount={unreadCount}
              onMarkRead={handleMarkRead}
              onMarkAllRead={handleMarkAllRead}
            />
          </div>
        </section>

        {/* Available Procurement Centres Overview */}
        <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-4">
          <div className="flex items-center gap-2">
            <Building2 className="w-5 h-5 text-emerald-600" />
            <h2 className="text-lg font-bold text-slate-900">Available Procurement Centres</h2>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {centres.map((c) => (
              <div key={c.id} className="p-4 rounded-xl border border-slate-200 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="font-semibold text-slate-900 text-sm">{c.name}</h3>
                    <p className="text-xs text-slate-500">
                      {c.village}, {c.district}, {c.state} • Code: {c.code}
                    </p>
                  </div>
                  <span
                    className={`text-[11px] font-bold px-2 py-0.5 rounded-full border ${
                      c.isTemporarilyClosed
                        ? 'bg-rose-50 text-rose-700 border-rose-200'
                        : c.capacity?.isConstrained
                        ? 'bg-amber-50 text-amber-800 border-amber-200'
                        : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    }`}
                  >
                    {c.isTemporarilyClosed
                      ? 'Temporarily Closed'
                      : c.capacity?.isConstrained
                      ? `Bottleneck: ${c.capacity.limitingResourceLabel}`
                      : 'Normal Capacity'}
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2 pt-1 text-xs">
                  <div className="bg-slate-50 p-2 rounded-lg">
                    <span className="text-slate-500 block">Now Serving</span>
                    <strong className="text-slate-900">
                      {c.liveStats?.currentlyServingToken || 'None'}
                    </strong>
                  </div>
                  <div className="bg-slate-50 p-2 rounded-lg">
                    <span className="text-slate-500 block">Waiting</span>
                    <strong className="text-slate-900">{c.liveStats?.waitingCount ?? 0}</strong>
                  </div>
                  <div className="bg-slate-50 p-2 rounded-lg">
                    <span className="text-slate-500 block">Effective Cap</span>
                    <strong className="text-slate-900">
                      {c.capacity?.effectiveCapacity}/{c.dailyCapacity}
                    </strong>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Booking History */}
        <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-4">
          <h2 className="text-lg font-bold text-slate-900">All Bookings & History</h2>
          {bookings.length === 0 ? (
            <p className="text-xs text-slate-500">No bookings recorded yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 border-y border-slate-200">
                  <tr>
                    <th className="py-2.5 px-3">Token</th>
                    <th className="py-2.5 px-3">Centre</th>
                    <th className="py-2.5 px-3">Date & Slot</th>
                    <th className="py-2.5 px-3">Crop</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {bookings.map((b) => (
                    <tr key={b.id}>
                      <td className="py-2.5 px-3 font-bold text-slate-900">
                        {b.queueToken?.tokenCode || '—'}
                      </td>
                      <td className="py-2.5 px-3">{b.centre?.name}</td>
                      <td className="py-2.5 px-3">
                        {b.bookingDate} ({b.slot?.startTime}–{b.slot?.endTime})
                      </td>
                      <td className="py-2.5 px-3">
                        {b.cropType} ({b.estimatedQuantityQuintals} qtl)
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`px-2 py-0.5 rounded-full border font-semibold ${getStatusBadgeClasses(
                            b.status
                          )}`}
                        >
                          {b.status}
                        </span>
                      </td>
                      <td className="py-2.5 px-3">
                        {b.status === 'CONFIRMED' && b.queueToken?.status === 'WAITING' ? (
                          <button
                            type="button"
                            onClick={() => handleCancelBooking(b.id)}
                            className="text-rose-600 hover:underline font-semibold"
                          >
                            Cancel
                          </button>
                        ) : (
                          <span className="text-slate-400">
                            {pastBookings.some((p) => p.id === b.id) ? 'Archived' : 'In Queue'}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
