/**
 * Date & time helpers using local calendar dates (YYYY-MM-DD) and 24-hour HH:mm strings
 * so slot dates and operating hours never shift unexpectedly across timezones.
 */

function getTodayDateString(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function getDateOffsetString(daysOffset = 0) {
  const d = new Date();
  d.setDate(d.getDate() + daysOffset);
  return getTodayDateString(d);
}

function parseTimeToMinutes(hhmm) {
  const [h, m] = String(hhmm || '09:00').split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return 9 * 60;
  return h * 60 + m;
}

function minutesToHHMM(totalMinutes) {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMinutes)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function formatDisplayTime(hhmm) {
  if (!hhmm || !hhmm.includes(':')) return hhmm || '—';
  const [h, m] = hhmm.split(':').map(Number);
  const period = h >= 12 ? 'PM' : 'AM';
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}:${String(m).padStart(2, '0')} ${period}`;
}

/**
 * Computes recommended arrival time string (e.g. "03:45 PM") based on:
 * - Current reference minute-of-day (or slot start time if slot is in the future)
 * - Estimated wait in minutes
 * - Configurable arrival buffer (arrive slightly before turn)
 * - Clamped within centre operating hours [openTime, closeTime]
 */
function computeRecommendedArrival({
  queueDate,
  slotStartTime,
  estimatedWaitMinutes,
  arrivalBufferMinutes = 15,
  openTime = '09:00',
  closeTime = '17:00',
  now = new Date(),
}) {
  const today = getTodayDateString(now);
  const openMin = parseTimeToMinutes(openTime);
  const closeMin = parseTimeToMinutes(closeTime);
  const slotStartMin = parseTimeToMinutes(slotStartTime || openTime);

  let baseMin;
  if (queueDate > today) {
    // Future date: base recommendation around slot start minus buffer
    baseMin = slotStartMin + Math.max(0, estimatedWaitMinutes - arrivalBufferMinutes);
  } else {
    const currentMin = now.getHours() * 60 + now.getMinutes();
    const effectiveNow = Math.max(currentMin, openMin);
    const targetTurnMin = effectiveNow + estimatedWaitMinutes;
    baseMin = Math.max(effectiveNow, targetTurnMin - arrivalBufferMinutes);
  }

  const clampedMin = Math.max(openMin, Math.min(closeMin, baseMin));
  const hhmm = minutesToHHMM(clampedMin);
  return {
    hhmm,
    display: formatDisplayTime(hhmm),
    clampedToClose: baseMin > closeMin,
  };
}

module.exports = {
  getTodayDateString,
  getDateOffsetString,
  parseTimeToMinutes,
  minutesToHHMM,
  formatDisplayTime,
  computeRecommendedArrival,
};
