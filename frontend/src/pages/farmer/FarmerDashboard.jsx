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
import { useLanguage } from '../../context/LanguageContext';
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
  const { language, t } = useLanguage();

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
    { label: t('farmer.today', { date: formatDateOffset(0) }), value: formatDateOffset(0) },
    { label: t('farmer.tomorrow', { date: formatDateOffset(1) }), value: formatDateOffset(1) },
    { label: t('farmer.dayAfter', { date: formatDateOffset(2) }), value: formatDateOffset(2) },
  ];

  const loadDashboardData = useCallback(async () => {
    setSyncing(true);
    try {
      const [centresRes, bookingsRes, notifRes] = await Promise.all([
        api.get(`/centres?date=${selectedDate}`),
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
    } catch (err) {
      console.error('Failed to sync farmer dashboard:', err);
    } finally {
      setSyncing(false);
    }
  }, [selectedDate]);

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
      setFeedback({ type: 'error', text: t('farmer.selectSlotError') });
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
        text: err.response?.data?.message || t('farmer.bookingFailed'),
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
        text: err.response?.data?.message || t('farmer.cancelFailed'),
      });
    }
  };

  const handleMarkRead = async (id) => {
    try {
      await api.patch(`/notifications/${id}/read`);
      await loadDashboardData();
    } catch (err) {
      setFeedback({ type: 'error', text: err.response?.data?.message || 'Could not mark notification as read.' });
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await api.patch('/notifications/read-all');
      await loadDashboardData();
    } catch (err) {
      setFeedback({ type: 'error', text: err.response?.data?.message || 'Could not mark notifications as read.' });
    }
  };

  const activeBookings = bookings
    .filter((b) => ['CONFIRMED', 'IN_PROGRESS'].includes(b.status))
    .sort((a, b) => String(a.bookingDate).localeCompare(String(b.bookingDate)));
  const primaryActive = activeBookings[0] || null;
  const pastBookings = bookings.filter((b) => ['COMPLETED', 'CANCELLED'].includes(b.status));
  const selectedCentreObj = centres.find((c) => String(c.id) === String(selectedCentreId)) || null;
  const selectedSlotObj = slots.find((s) => String(s.id) === String(selectedSlotId)) || null;
  const currentStep = !selectedCentreObj ? 1 : !selectedSlotObj ? 3 : 4;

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
              {t('farmer.welcome', { name: user?.fullName })}
            </h1>
            <p className="text-emerald-100 text-sm mt-1">
              {t('farmer.welcomeSubtitle')}
            </p>
            <div className="mt-4 flex flex-wrap gap-3 text-xs">
              <span className="px-3 py-1 rounded-full bg-white/15 backdrop-blur-sm">
                {t('farmer.activeBookings')} <strong>{activeBookings.length}</strong>
              </span>
              <span className="px-3 py-1 rounded-full bg-white/15 backdrop-blur-sm">
                {t('farmer.availableCentres')} <strong>{centres.length}</strong>
              </span>
              <span className="px-3 py-1 rounded-full bg-white/15 backdrop-blur-sm">
                {t('farmer.unreadAlerts')} <strong>{unreadCount}</strong>
              </span>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-500 mb-3">
              <User className="w-4 h-4 text-emerald-600" />
              <span>{t('farmer.profileTitle')}</span>
            </div>
            <div className="space-y-1.5 text-sm">
              <div className="font-semibold text-slate-900">{user?.fullName}</div>
              <div className="text-xs text-slate-600">
                {t('farmer.phoneUnverified', { phone: user?.phone })}
              </div>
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
                  {t('farmer.farmerId', { code: user.farmerProfile.farmerIdCode })}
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
                    {t('farmer.liveQueueTitle')}
                  </h2>
                  <span
                    className={`text-xs font-semibold px-2.5 py-0.5 rounded-full border ${getStatusBadgeClasses(
                      primaryActive.queueToken?.status
                    )}`}
                  >
                    {t(`status.${primaryActive.queueToken?.status}`)}
                  </span>
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  {primaryActive.centre.name} • {primaryActive.bookingDate} ({primaryActive.slot.startTime}–
                  {primaryActive.slot.endTime}) • {primaryActive.cropType} ({primaryActive.estimatedQuantityQuintals} {t('farmer.qtl')})
                </p>
              </div>

              {primaryActive.status === 'CONFIRMED' && primaryActive.queueToken?.status === 'WAITING' && (
                <button
                  type="button"
                  onClick={() => handleCancelBooking(primaryActive.id)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 self-start"
                >
                  <XCircle className="w-4 h-4" />
                  {t('farmer.cancelBooking')}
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
                      ? t('farmer.centreClosedAlert')
                      : t('farmer.capacityAlert', { resource: primaryActive.liveQueue.limitingResource })}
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
                <div className="text-xs text-slate-500">{t('farmer.nowServing')}</div>
                <div className="text-xl font-bold text-slate-900 mt-1">
                  {primaryActive.liveQueue.nowServingToken}
                </div>
              </div>
              <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200">
                <div className="text-xs text-emerald-700 font-medium">{t('farmer.yourToken')}</div>
                <div className="text-2xl font-extrabold text-emerald-800 mt-1">
                  {primaryActive.queueToken?.tokenCode}
                </div>
              </div>
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
                <div className="text-xs text-slate-500">{t('farmer.farmersAhead')}</div>
                <div className="text-xl font-bold text-slate-900 mt-1">
                  {primaryActive.liveQueue.farmersAhead}
                </div>
              </div>
              <div className="p-4 rounded-xl bg-sky-50 border border-sky-200">
                <div className="text-xs text-sky-700 font-medium">{t('farmer.estimatedWait')}</div>
                <div className="text-xl font-bold text-sky-900 mt-1">
                  {primaryActive.liveQueue.isPaused
                    ? t('farmer.paused')
                    : formatWaitDuration(primaryActive.liveQueue.estimatedWaitMinutes, language)}
                </div>
              </div>
              <div className="col-span-2 sm:col-span-1 p-4 rounded-xl bg-amber-50 border border-amber-200">
                <div className="text-xs text-amber-800 font-medium">{t('farmer.recommendedArrival')}</div>
                <div className="text-lg font-bold text-amber-950 mt-1">
                  {primaryActive.liveQueue.recommendedArrivalTime}
                </div>
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 flex items-start gap-2">
              <Calculator className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <div>
                <strong>{t('farmer.howEtaCalculated')}</strong> {primaryActive.liveQueue.formulaText}
              </div>
            </div>

            <div>
              <h3 className="text-sm font-semibold text-slate-900 mb-3">
                {t('farmer.liveProgressTitle')}
              </h3>
              <StageTracker trackingEvents={primaryActive.trackingEvents} />
            </div>
          </section>
        ) : (
          <section className="bg-white rounded-2xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-600">
            {t('farmer.noActiveBooking')}
          </section>
        )}

        {/* Main Workspace Grid: Slot Booking + Notifications */}
        <section className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Smart Slot Booking (4-Step Flow) */}
          <div id="slot-booking" className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CalendarCheck className="w-5 h-5 text-emerald-600" />
                <h2 className="text-lg font-bold text-slate-900">{t('farmer.smartSlotBooking')}</h2>
              </div>
              {selectedCentreObj && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedCentreId('');
                    setSelectedSlotId('');
                    setSlots([]);
                  }}
                  className="text-xs font-semibold text-emerald-700 hover:underline"
                >
                  {t('farmer.changeCentreBtn')}
                </button>
              )}
            </div>

            {/* Step Progress Bar */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
              {[
                { num: 1, label: t('farmer.step1Label') },
                { num: 2, label: t('farmer.step2Label') },
                { num: 3, label: t('farmer.step3Label') },
                { num: 4, label: t('farmer.step4Label') },
              ].map((st) => {
                const isDone = currentStep > st.num || (st.num === 2 && Boolean(selectedCentreObj));
                const isActive = currentStep === st.num;
                return (
                  <div
                    key={st.num}
                    className={`px-3 py-2 rounded-xl border font-semibold text-center ${
                      isActive
                        ? 'bg-emerald-600 border-emerald-600 text-white'
                        : isDone
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                        : 'bg-slate-50 border-slate-200 text-slate-500'
                    }`}
                  >
                    {st.label}
                  </div>
                );
              })}
            </div>

            {/* Step 1: Select Procurement Centre Cards */}
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-bold text-slate-800 uppercase tracking-wide">
                  {t('farmer.selectCentre')}
                </label>
                <span className="text-xs text-slate-500">{t('farmer.selectCentrePrompt')}</span>
              </div>

              {centres.length === 0 ? (
                <p className="text-xs text-slate-500">{t('farmer.loadingCentres')}</p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {centres.map((c) => {
                    const isSelected = String(c.id) === String(selectedCentreId);
                    const disabledCentre = !c.isActive || c.isTemporarilyClosed;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => {
                          setSelectedCentreId(String(c.id));
                          setSelectedSlotId('');
                        }}
                        className={`p-4 rounded-xl border text-left transition space-y-2.5 ${
                          isSelected
                            ? 'bg-emerald-50/70 border-emerald-500 ring-2 ring-emerald-500'
                            : disabledCentre
                            ? 'bg-slate-50 border-slate-200 opacity-80 hover:border-slate-300'
                            : 'bg-white border-slate-200 hover:border-emerald-400'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="font-bold text-slate-900 text-sm leading-snug">{c.name}</div>
                            <div className="text-[11px] text-slate-500">
                              {c.district}, {c.state} • {c.code}
                            </div>
                          </div>
                          {isSelected && (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-600 text-white shrink-0">
                              {t('farmer.selectedBadge')}
                            </span>
                          )}
                        </div>

                        <div className="grid grid-cols-3 gap-1.5 text-[11px]">
                          <div className="bg-amber-50 border border-amber-200 rounded-lg p-1.5 text-center">
                            <span className="text-amber-800 block">{t('farmer.waiting')}</span>
                            <strong className="text-sm text-amber-950">{c.liveStats?.waitingCount ?? 0}</strong>
                          </div>
                          <div className="bg-sky-50 border border-sky-200 rounded-lg p-1.5 text-center">
                            <span className="text-sky-800 block">{t('farmer.currentlyProcessing')}</span>
                            <strong className="text-sm text-sky-950">{c.liveStats?.processingCount ?? 0}</strong>
                          </div>
                          <div className="bg-slate-50 border border-slate-200 rounded-lg p-1.5 text-center">
                            <span className="text-slate-600 block">{t('farmer.availSlotsLabel')}</span>
                            <strong className="text-sm text-slate-900">
                              {c.liveStats?.availableSlotsCount ?? 0}
                            </strong>
                          </div>
                        </div>

                        <div className="flex items-center justify-between text-[11px] pt-0.5">
                          <span
                            className={`font-semibold px-2 py-0.5 rounded-full border ${
                              c.isTemporarilyClosed
                                ? 'bg-rose-50 text-rose-700 border-rose-200'
                                : c.isActive
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : 'bg-slate-100 text-slate-600 border-slate-200'
                            }`}
                          >
                            {c.isTemporarilyClosed
                              ? t('farmer.tempClosed')
                              : c.isActive
                              ? t('farmer.activeStatus')
                              : t('farmer.inactiveStatus')}
                          </span>
                          <span className="text-slate-600 font-medium">
                            {t('farmer.effCapShort')}: {c.capacity?.effectiveCapacity}/{c.dailyCapacity}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {selectedCentreObj && (
              <form onSubmit={handleBookSlot} className="space-y-5 pt-2 border-t border-slate-200">
                {/* Step 2: Selected Centre Queue Information */}
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-slate-900">
                      {t('farmer.queueInfoTitle', { name: selectedCentreObj.name })}
                    </h3>
                    <span className="text-xs text-slate-600">
                      {t('farmer.hours')} <strong>{selectedCentreObj.openTime}–{selectedCentreObj.closeTime}</strong>
                    </span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                    <div className="bg-white p-2.5 rounded-lg border border-slate-200">
                      <span className="text-slate-500 block">{t('farmer.waiting')}</span>
                      <strong className="text-base text-amber-700">
                        {selectedCentreObj.liveStats?.waitingCount ?? 0}
                      </strong>
                    </div>
                    <div className="bg-white p-2.5 rounded-lg border border-slate-200">
                      <span className="text-slate-500 block">{t('farmer.currentlyProcessing')}</span>
                      <strong className="text-base text-emerald-700">
                        {selectedCentreObj.liveStats?.processingCount ?? 0}
                      </strong>
                    </div>
                    <div className="bg-white p-2.5 rounded-lg border border-slate-200">
                      <span className="text-slate-500 block">{t('farmer.estWaitNewBooking')}</span>
                      <strong className="text-base text-sky-800">
                        {selectedCentreObj.isTemporarilyClosed ||
                        selectedCentreObj.liveStats?.adjustedAvgMinutes === null
                          ? t('farmer.paused')
                          : formatWaitDuration(selectedCentreObj.liveStats?.estimatedNewWaitMinutes ?? 0, language)}
                      </strong>
                    </div>
                    <div className="bg-white p-2.5 rounded-lg border border-slate-200">
                      <span className="text-slate-500 block">{t('farmer.effectiveCap')}</span>
                      <strong className="text-base text-slate-900">
                        {selectedCentreObj.capacity?.effectiveCapacity}/{selectedCentreObj.dailyCapacity}
                      </strong>
                    </div>
                  </div>

                  {selectedCentreObj.capacity?.isConstrained && (
                    <div className="text-xs text-amber-800 font-semibold">
                      {t('farmer.bottleneck')} {selectedCentreObj.capacity.limitingResourceLabel}
                    </div>
                  )}

                  <p className="text-[11px] text-slate-600">
                    {t('farmer.queueInfoDisclaimer')}
                  </p>
                </div>

                {/* Step 3: Date & Available Slots for Selected Centre */}
                <div className="space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                    <label className="text-xs font-bold text-slate-800 uppercase tracking-wide">
                      {t('farmer.chooseSlotForCentre', { name: selectedCentreObj.name })}
                    </label>
                    <select
                      value={selectedDate}
                      onChange={(e) => setSelectedDate(e.target.value)}
                      className="px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-semibold bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    >
                      {dateChoices.map((d) => (
                        <option key={d.value} value={d.value}>
                          {d.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  {loadingSlots ? (
                    <p className="text-xs text-slate-500">{t('farmer.loadingSlots')}</p>
                  ) : slots.length === 0 ? (
                    <p className="text-xs text-slate-500">{t('farmer.noSlots')}</p>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                      {slots.map((slot) => {
                        const full = slot.availableSpots <= 0 || !slot.isActive;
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
                              {!slot.isActive
                                ? t('farmer.inactiveSlot')
                                : slot.availableSpots <= 0
                                ? t('farmer.slotFull')
                                : t('farmer.bookedRatio', {
                                    booked: slot.bookedCount,
                                    max: slot.maxBookings,
                                    avail: slot.availableSpots,
                                  })}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Step 4: Crop Details & Confirmation Summary */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">{t('farmer.cropType')}</label>
                    <input
                      value={cropType}
                      onChange={(e) => setCropType(e.target.value)}
                      required
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {t('farmer.estQuantity')}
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

                {selectedSlotObj && (
                  <div className="p-4 rounded-xl bg-emerald-50/70 border border-emerald-200 space-y-2 text-xs">
                    <div className="font-bold text-emerald-900 text-sm">
                      {t('farmer.confirmSummaryTitle')}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-slate-700">
                      <div>
                        <span className="text-slate-500">{t('farmer.summaryCentre')}:</span>{' '}
                        <strong>{selectedCentreObj.name} ({selectedCentreObj.code})</strong>
                      </div>
                      <div>
                        <span className="text-slate-500">{t('farmer.summaryDate')}:</span>{' '}
                        <strong>{selectedDate}</strong>
                      </div>
                      <div>
                        <span className="text-slate-500">{t('farmer.summarySlot')}:</span>{' '}
                        <strong>{selectedSlotObj.startTime}–{selectedSlotObj.endTime}</strong>
                      </div>
                      <div>
                        <span className="text-slate-500">{t('farmer.summaryFarmer')}:</span>{' '}
                        <strong>{user?.fullName} ({user?.phone})</strong>
                      </div>
                      <div className="sm:col-span-2">
                        <span className="text-slate-500">{t('farmer.summaryQueue')}:</span>{' '}
                        <strong>
                          {t('farmer.summaryQueueValue', {
                            waiting: selectedCentreObj.liveStats?.waitingCount ?? 0,
                            processing: selectedCentreObj.liveStats?.processingCount ?? 0,
                          })}
                        </strong>
                      </div>
                    </div>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submittingBooking || !selectedSlotId}
                  className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-sm transition disabled:opacity-50"
                >
                  {submittingBooking ? t('farmer.bookingSubmitting') : t('farmer.confirmBooking')}
                </button>
              </form>
            )}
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
            <h2 className="text-lg font-bold text-slate-900">{t('farmer.centresOverviewTitle')}</h2>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {centres.map((c) => (
              <div key={c.id} className="p-4 rounded-xl border border-slate-200 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="font-semibold text-slate-900 text-sm">{c.name}</h3>
                    <p className="text-xs text-slate-500">
                      {c.village}, {c.district}, {c.state} • {t('farmer.codeLabel')} {c.code}
                    </p>
                  </div>
                  <span
                    className={`text-[11px] font-bold px-2 py-0.5 rounded-full border shrink-0 ${
                      c.isTemporarilyClosed
                        ? 'bg-rose-50 text-rose-700 border-rose-200'
                        : c.capacity?.isConstrained
                        ? 'bg-amber-50 text-amber-800 border-amber-200'
                        : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    }`}
                  >
                    {c.isTemporarilyClosed
                      ? t('farmer.tempClosed')
                      : c.capacity?.isConstrained
                      ? `${t('farmer.bottleneck')} ${c.capacity.limitingResourceLabel}`
                      : t('farmer.normalCapacity')}
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2 pt-1 text-xs">
                  <div className="bg-slate-50 p-2 rounded-lg">
                    <span className="text-slate-500 block">{t('farmer.nowServing')}</span>
                    <strong className="text-slate-900">
                      {c.liveStats?.currentlyServingToken || t('farmer.none')}
                    </strong>
                  </div>
                  <div className="bg-slate-50 p-2 rounded-lg">
                    <span className="text-slate-500 block">{t('farmer.waiting')}</span>
                    <strong className="text-slate-900">{c.liveStats?.waitingCount ?? 0}</strong>
                  </div>
                  <div className="bg-slate-50 p-2 rounded-lg">
                    <span className="text-slate-500 block">{t('farmer.effCapShort')}</span>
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
          <h2 className="text-lg font-bold text-slate-900">{t('farmer.bookingHistoryTitle')}</h2>
          {bookings.length === 0 ? (
            <p className="text-xs text-slate-500">{t('farmer.noBookings')}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 border-y border-slate-200">
                  <tr>
                    <th className="py-2.5 px-3">{t('farmer.colToken')}</th>
                    <th className="py-2.5 px-3">{t('farmer.colCentre')}</th>
                    <th className="py-2.5 px-3">{t('farmer.colDateSlot')}</th>
                    <th className="py-2.5 px-3">{t('farmer.colCrop')}</th>
                    <th className="py-2.5 px-3">{t('farmer.colStatus')}</th>
                    <th className="py-2.5 px-3">{t('farmer.colAction')}</th>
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
                        {b.cropType} ({b.estimatedQuantityQuintals} {t('farmer.qtl')})
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`px-2 py-0.5 rounded-full border font-semibold ${getStatusBadgeClasses(
                            b.status
                          )}`}
                        >
                          {t(`status.${b.status}`)}
                        </span>
                      </td>
                      <td className="py-2.5 px-3">
                        {b.status === 'CONFIRMED' && b.queueToken?.status === 'WAITING' ? (
                          <button
                            type="button"
                            onClick={() => handleCancelBooking(b.id)}
                            className="text-rose-600 hover:underline font-semibold"
                          >
                            {t('farmer.cancelShort')}
                          </button>
                        ) : (
                          <span className="text-slate-400">
                            {pastBookings.some((p) => p.id === b.id) ? t('farmer.archived') : t('farmer.inQueue')}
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
