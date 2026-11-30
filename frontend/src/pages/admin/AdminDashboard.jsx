import { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import {
  BarChart3,
  Building2,
  Users,
  AlertTriangle,
  ShieldCheck,
  Plus,
  RotateCcw,
  ExternalLink,
} from 'lucide-react';
import api from '../../api/client';
import Navbar from '../../components/Navbar';
import { formatTimestamp } from '../../utils/formatters';

export default function AdminDashboard() {
  const [stats, setStats] = useState(null);
  const [users, setUsers] = useState([]);
  const [feedback, setFeedback] = useState({ type: '', text: '' });
  const [syncing, setSyncing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState('');

  // Create Centre form
  const [newCentre, setNewCentre] = useState({
    name: '',
    code: '',
    village: '',
    district: '',
    state: '',
    openTime: '09:00',
    closeTime: '17:00',
    dailyCapacity: 40,
    defaultAvgMinutes: 5,
    arrivalBufferMinutes: 15,
  });

  // Create Staff form
  const [newStaff, setNewStaff] = useState({
    fullName: '',
    phone: '',
    password: '',
    role: 'OPERATOR',
    assignedCentreId: '',
  });

  // Edit capacity inline modal
  const [editingCentre, setEditingCentre] = useState(null);

  const loadAll = useCallback(async () => {
    setSyncing(true);
    try {
      const [statsRes, usersRes] = await Promise.all([
        api.get('/admin/stats'),
        api.get('/admin/users'),
      ]);
      setStats(statsRes.data);
      setUsers(usersRes.data.users || []);
      setLastSyncedAt(
        new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
      );
      setNewStaff((prev) => ({
        ...prev,
        assignedCentreId:
          prev.assignedCentreId || (statsRes.data.centreStats?.[0]?.id ? String(statsRes.data.centreStats[0].id) : ''),
      }));
    } catch (err) {
      console.error('Admin load error:', err);
    } finally {
      setSyncing(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleCreateCentre = async (e) => {
    e.preventDefault();
    setFeedback({ type: '', text: '' });
    try {
      const res = await api.post('/centres', newCentre);
      setFeedback({ type: 'success', text: res.data.message });
      setNewCentre({
        name: '',
        code: '',
        village: '',
        district: '',
        state: '',
        openTime: '09:00',
        closeTime: '17:00',
        dailyCapacity: 40,
        defaultAvgMinutes: 5,
        arrivalBufferMinutes: 15,
      });
      loadAll();
    } catch (err) {
      setFeedback({ type: 'error', text: err.response?.data?.message || 'Failed to create centre.' });
    }
  };

  const handleToggleCentreActive = async (centre) => {
    try {
      const res = await api.put(`/centres/${centre.id}`, { isActive: !centre.isActive });
      setFeedback({ type: 'success', text: res.data.message });
      loadAll();
    } catch (err) {
      setFeedback({ type: 'error', text: err.response?.data?.message || 'Failed to update centre.' });
    }
  };

  const handleSaveCentreEdit = async (e) => {
    e.preventDefault();
    if (!editingCentre) return;
    try {
      const res = await api.put(`/centres/${editingCentre.id}`, {
        dailyCapacity: Number(editingCentre.dailyCapacity),
        machineCapacity: Number(editingCentre.machineCapacity),
        labourCapacity: Number(editingCentre.labourCapacity),
        storageCapacity: Number(editingCentre.storageCapacity),
        transportCapacity: Number(editingCentre.transportCapacity),
        defaultAvgMinutes: Number(editingCentre.defaultAvgMinutes),
        arrivalBufferMinutes: Number(editingCentre.arrivalBufferMinutes),
        openTime: editingCentre.openTime,
        closeTime: editingCentre.closeTime,
      });
      setFeedback({ type: 'success', text: res.data.message });
      setEditingCentre(null);
      loadAll();
    } catch (err) {
      setFeedback({ type: 'error', text: err.response?.data?.message || 'Failed to save changes.' });
    }
  };

  const openEditCentre = async (centreId) => {
    const res = await api.get(`/centres/${centreId}`);
    const c = res.data.centre;
    setEditingCentre({
      id: c.id,
      name: c.name,
      openTime: c.openTime,
      closeTime: c.closeTime,
      dailyCapacity: c.dailyCapacity,
      machineCapacity: c.capacity.machineCapacity,
      labourCapacity: c.capacity.labourCapacity,
      storageCapacity: c.capacity.storageCapacity,
      transportCapacity: c.capacity.transportCapacity,
      defaultAvgMinutes: c.defaultAvgMinutes,
      arrivalBufferMinutes: c.arrivalBufferMinutes,
    });
  };

  const handleCreateStaff = async (e) => {
    e.preventDefault();
    setFeedback({ type: '', text: '' });
    try {
      const res = await api.post('/admin/users', {
        ...newStaff,
        assignedCentreId: newStaff.role === 'OPERATOR' ? Number(newStaff.assignedCentreId) : null,
      });
      setFeedback({ type: 'success', text: res.data.message });
      setNewStaff((prev) => ({ ...prev, fullName: '', phone: '', password: '' }));
      loadAll();
    } catch (err) {
      setFeedback({ type: 'error', text: err.response?.data?.message || 'Failed to create staff.' });
    }
  };

  const handleToggleUser = async (id) => {
    try {
      const res = await api.patch(`/admin/users/${id}/toggle`);
      setFeedback({ type: 'success', text: res.data.message });
      loadAll();
    } catch (err) {
      setFeedback({ type: 'error', text: err.response?.data?.message || 'Failed to update user.' });
    }
  };

  const handleResetDemo = async () => {
    setFeedback({ type: '', text: '' });
    try {
      const res = await api.post('/admin/demo/reset');
      setFeedback({ type: 'success', text: res.data.message });
      loadAll();
    } catch (err) {
      setFeedback({ type: 'error', text: err.response?.data?.message || 'Demo reset failed.' });
    }
  };

  const summary = stats?.summary || {};
  const centreStats = stats?.centreStats || [];
  const bookingStats = stats?.bookingStats || [];
  const maxBookingsInStatus = Math.max(1, ...bookingStats.map((b) => b.count));

  return (
    <div className="min-h-screen bg-slate-50">
      <Navbar onManualRefresh={loadAll} lastSyncedAt={lastSyncedAt} syncing={syncing} />

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Administrator Dashboard</h1>
            <p className="text-xs text-slate-500">
              System-wide procurement analytics, centre capacity controls, user access, and audit logs
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              to="/operator"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Open Operator Console
            </Link>
            <button
              type="button"
              onClick={handleResetDemo}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-semibold"
              title="Safely resets ONLY demo records (isDemo=true); keeps real users intact"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset Demo Data Safely
            </button>
          </div>
        </div>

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

        {/* KPI Cards */}
        <section className="grid grid-cols-2 sm:grid-cols-5 gap-4">
          {[
            { label: 'Total Farmers', value: summary.totalFarmers ?? 0 },
            { label: 'Total Centres', value: summary.totalCentres ?? 0 },
            { label: 'Total Bookings', value: summary.totalBookings ?? 0 },
            { label: 'Active Queues Today', value: summary.activeQueues ?? 0 },
            { label: 'Completed Procurements', value: summary.completedProcurements ?? 0 },
          ].map((kpi) => (
            <div key={kpi.label} className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
              <div className="text-xs text-slate-500">{kpi.label}</div>
              <div className="text-2xl font-extrabold text-slate-900 mt-1">{kpi.value}</div>
            </div>
          ))}
        </section>

        {/* Charts + Capacity Warnings */}
        <section className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-4">
            <div className="flex items-center gap-2">
              <BarChart3 className="w-5 h-5 text-emerald-600" />
              <h2 className="text-base font-bold text-slate-900">
                Centre-wise Capacity & Booking Analytics
              </h2>
            </div>

            <div className="space-y-4">
              {centreStats.map((cs) => {
                const effPct = Math.min(
                  100,
                  Math.round((cs.effectiveCapacity / Math.max(1, cs.dailyCapacity)) * 100)
                );
                return (
                  <div key={cs.id} className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-bold text-slate-900">
                        {cs.name} ({cs.code})
                      </span>
                      <span className="text-slate-600">
                        Waiting: <strong>{cs.todayWaiting}</strong> • Completed Today:{' '}
                        <strong>{cs.todayCompleted}</strong> • Avg Time:{' '}
                        <strong>{cs.avgProcessingMinutes} min</strong>
                      </span>
                    </div>
                    <div className="flex items-center gap-3 text-xs">
                      <span className="w-36 text-slate-500 shrink-0">
                        Effective Cap: {cs.effectiveCapacity}/{cs.dailyCapacity}
                      </span>
                      <div className="flex-1 h-2.5 bg-slate-200 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            cs.isConstrained ? 'bg-amber-500' : 'bg-emerald-600'
                          }`}
                          style={{ width: `${effPct}%` }}
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {bookingStats.length > 0 && (
              <div className="pt-2 border-t border-slate-100 space-y-2">
                <div className="text-xs font-bold text-slate-700">Booking Status Distribution</div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {bookingStats.map((bs) => (
                    <div key={bs.status} className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                      <div className="text-[11px] font-semibold text-slate-600">{bs.status}</div>
                      <div className="text-lg font-bold text-slate-900">{bs.count}</div>
                      <div className="w-full h-1.5 bg-slate-200 rounded-full mt-1">
                        <div
                          className="h-full bg-emerald-600 rounded-full"
                          style={{ width: `${Math.round((bs.count / maxBookingsInStatus) * 100)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Capacity Warnings */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-3">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-amber-600" />
              <h2 className="text-base font-bold text-slate-900">Capacity Warnings</h2>
            </div>
            {stats?.capacityWarnings?.length ? (
              <div className="space-y-2">
                {stats.capacityWarnings.map((w, idx) => (
                  <div key={idx} className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950">
                    <div className="font-bold">{w.centreName}</div>
                    <div>{w.warning}</div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-emerald-700 bg-emerald-50 p-3 rounded-xl border border-emerald-200">
                All procurement centres are operating at full baseline capacity.
              </p>
            )}
          </div>
        </section>

        {/* Centre Management */}
        <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-5">
          <div className="flex items-center gap-2">
            <Building2 className="w-5 h-5 text-emerald-600" />
            <h2 className="text-lg font-bold text-slate-900">Procurement Centre Management</h2>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600 border-y border-slate-200">
                <tr>
                  <th className="py-2.5 px-3">Centre</th>
                  <th className="py-2.5 px-3">Location</th>
                  <th className="py-2.5 px-3">Effective Cap</th>
                  <th className="py-2.5 px-3">Limiting Resource</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {centreStats.map((c) => (
                  <tr key={c.id}>
                    <td className="py-2.5 px-3 font-semibold text-slate-900">
                      {c.name} ({c.code})
                    </td>
                    <td className="py-2.5 px-3">
                      {c.district}, {c.state}
                    </td>
                    <td className="py-2.5 px-3 font-bold">
                      {c.effectiveCapacity}/{c.dailyCapacity}
                    </td>
                    <td className="py-2.5 px-3">{c.limitingResource}</td>
                    <td className="py-2.5 px-3">
                      <span
                        className={`px-2 py-0.5 rounded-full font-semibold ${
                          c.isActive
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {c.isActive ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 flex gap-3">
                      <button
                        type="button"
                        onClick={() => openEditCentre(c.id)}
                        className="text-emerald-700 font-semibold hover:underline"
                      >
                        Edit Capacity/Hours
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleCentreActive(c)}
                        className="text-slate-600 font-semibold hover:underline"
                      >
                        {c.isActive ? 'Deactivate' : 'Activate'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {editingCentre && (
            <form
              onSubmit={handleSaveCentreEdit}
              className="p-4 rounded-xl bg-emerald-50/50 border border-emerald-200 space-y-3"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900">
                  Edit Centre: {editingCentre.name}
                </h3>
                <button
                  type="button"
                  onClick={() => setEditingCentre(null)}
                  className="text-xs text-slate-500 hover:underline"
                >
                  Close
                </button>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                {[
                  ['openTime', 'Open Time', 'text'],
                  ['closeTime', 'Close Time', 'text'],
                  ['dailyCapacity', 'Daily Capacity', 'number'],
                  ['machineCapacity', 'Machine Cap', 'number'],
                  ['labourCapacity', 'Labour Cap', 'number'],
                  ['storageCapacity', 'Storage Cap', 'number'],
                  ['transportCapacity', 'Transport Cap', 'number'],
                  ['defaultAvgMinutes', 'Fallback Avg (min)', 'number'],
                ].map(([field, label, type]) => (
                  <div key={field}>
                    <label className="block font-semibold text-slate-700 mb-1">{label}</label>
                    <input
                      type={type}
                      value={editingCentre[field]}
                      onChange={(e) =>
                        setEditingCentre((prev) => ({ ...prev, [field]: e.target.value }))
                      }
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                    />
                  </div>
                ))}
              </div>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
              >
                Save Capacity & Recalculate ETAs
              </button>
            </form>
          )}

          {/* Create New Centre */}
          <form onSubmit={handleCreateCentre} className="pt-4 border-t border-slate-100 space-y-3">
            <div className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
              <Plus className="w-4 h-4 text-emerald-600" />
              Create New Procurement Centre
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
              <input
                placeholder="Centre Name *"
                required
                value={newCentre.name}
                onChange={(e) => setNewCentre((p) => ({ ...p, name: e.target.value }))}
                className="px-3 py-2 rounded-xl border border-slate-300"
              />
              <input
                placeholder="Code (e.g. KC-BPL-03) *"
                required
                value={newCentre.code}
                onChange={(e) => setNewCentre((p) => ({ ...p, code: e.target.value }))}
                className="px-3 py-2 rounded-xl border border-slate-300"
              />
              <input
                placeholder="Village *"
                required
                value={newCentre.village}
                onChange={(e) => setNewCentre((p) => ({ ...p, village: e.target.value }))}
                className="px-3 py-2 rounded-xl border border-slate-300"
              />
              <input
                placeholder="District *"
                required
                value={newCentre.district}
                onChange={(e) => setNewCentre((p) => ({ ...p, district: e.target.value }))}
                className="px-3 py-2 rounded-xl border border-slate-300"
              />
              <input
                placeholder="State *"
                required
                value={newCentre.state}
                onChange={(e) => setNewCentre((p) => ({ ...p, state: e.target.value }))}
                className="px-3 py-2 rounded-xl border border-slate-300"
              />
              <input
                type="number"
                placeholder="Daily Cap *"
                required
                min="1"
                value={newCentre.dailyCapacity}
                onChange={(e) => setNewCentre((p) => ({ ...p, dailyCapacity: e.target.value }))}
                className="px-3 py-2 rounded-xl border border-slate-300"
              />
            </div>
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
            >
              Add Procurement Centre
            </button>
          </form>
        </section>

        {/* User Management */}
        <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-5">
          <div className="flex items-center gap-2">
            <Users className="w-5 h-5 text-emerald-600" />
            <h2 className="text-lg font-bold text-slate-900">User & Operator Management</h2>
          </div>

          <form onSubmit={handleCreateStaff} className="grid grid-cols-1 sm:grid-cols-6 gap-3 text-xs">
            <input
              placeholder="Staff Full Name *"
              required
              value={newStaff.fullName}
              onChange={(e) => setNewStaff((p) => ({ ...p, fullName: e.target.value }))}
              className="px-3 py-2 rounded-xl border border-slate-300"
            />
            <input
              placeholder="Phone *"
              required
              value={newStaff.phone}
              onChange={(e) => setNewStaff((p) => ({ ...p, phone: e.target.value }))}
              className="px-3 py-2 rounded-xl border border-slate-300"
            />
            <input
              type="password"
              placeholder="Password *"
              required
              minLength={6}
              value={newStaff.password}
              onChange={(e) => setNewStaff((p) => ({ ...p, password: e.target.value }))}
              className="px-3 py-2 rounded-xl border border-slate-300"
            />
            <select
              value={newStaff.role}
              onChange={(e) => setNewStaff((p) => ({ ...p, role: e.target.value }))}
              className="px-3 py-2 rounded-xl border border-slate-300 bg-white"
            >
              <option value="OPERATOR">OPERATOR</option>
              <option value="ADMIN">ADMIN</option>
            </select>
            <select
              disabled={newStaff.role !== 'OPERATOR'}
              value={newStaff.assignedCentreId}
              onChange={(e) => setNewStaff((p) => ({ ...p, assignedCentreId: e.target.value }))}
              className="px-3 py-2 rounded-xl border border-slate-300 bg-white disabled:opacity-50"
            >
              {centreStats.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-semibold"
            >
              Create Staff
            </button>
          </form>

          <div className="overflow-x-auto max-h-72 overflow-y-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600 border-y border-slate-200 sticky top-0">
                <tr>
                  <th className="py-2 px-3">Name</th>
                  <th className="py-2 px-3">Phone</th>
                  <th className="py-2 px-3">Role</th>
                  <th className="py-2 px-3">Centre / Village</th>
                  <th className="py-2 px-3">Status</th>
                  <th className="py-2 px-3">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {users.map((u) => (
                  <tr key={u.id}>
                    <td className="py-2 px-3 font-semibold text-slate-900">
                      {u.fullName}{' '}
                      {u.isDemo && (
                        <span className="ml-1 text-[10px] px-1.5 py-0.5 rounded bg-purple-100 text-purple-800">
                          DEMO
                        </span>
                      )}
                    </td>
                    <td className="py-2 px-3">{u.phone}</td>
                    <td className="py-2 px-3 font-semibold">{u.role}</td>
                    <td className="py-2 px-3">
                      {u.assignedCentre?.name ||
                        (u.farmerProfile
                          ? `${u.farmerProfile.village}, ${u.farmerProfile.district}`
                          : 'System-wide')}
                    </td>
                    <td className="py-2 px-3">{u.isActive ? 'Active' : 'Inactive'}</td>
                    <td className="py-2 px-3">
                      <button
                        type="button"
                        onClick={() => handleToggleUser(u.id)}
                        className="text-emerald-700 font-semibold hover:underline"
                      >
                        {u.isActive ? 'Deactivate' : 'Activate'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Audit Logs */}
        <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-emerald-600" />
            <h2 className="text-base font-bold text-slate-900">System Audit Logs (Latest 30)</h2>
          </div>
          <div className="overflow-x-auto max-h-72 overflow-y-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600 border-y border-slate-200 sticky top-0">
                <tr>
                  <th className="py-2 px-3">Time</th>
                  <th className="py-2 px-3">Actor</th>
                  <th className="py-2 px-3">Action</th>
                  <th className="py-2 px-3">Entity</th>
                  <th className="py-2 px-3">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(stats?.recentAuditLogs || []).map((log) => (
                  <tr key={log.id}>
                    <td className="py-2 px-3 text-slate-500 whitespace-nowrap">
                      {formatTimestamp(log.createdAt)}
                    </td>
                    <td className="py-2 px-3">
                      {log.user?.fullName || 'System'} ({log.role})
                    </td>
                    <td className="py-2 px-3 font-semibold text-slate-800">{log.action}</td>
                    <td className="py-2 px-3">
                      {log.entityType} {log.entityId ? `#${log.entityId}` : ''}
                    </td>
                    <td className="py-2 px-3 text-slate-600 max-w-md truncate">
                      {log.details ? JSON.stringify(log.details) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </main>
    </div>
  );
}
