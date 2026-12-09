import React, { useCallback, useEffect, useState } from 'react';
import {
  HardDrive,
  Plus,
  Search,
  History,
  Pencil,
  Loader2,
  AlertCircle,
  X,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import {
  assetsApi,
  extractApiErrorMessage,
  type AssetCreateInput,
  type AssetOut,
  type AssetServiceHistoryOut,
  type AssetStatus,
} from '../../api/client';
import { useAppStore } from '../../store/useAppStore';

const STATUS_BADGE: Record<AssetStatus, string> = {
  active: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  maintenance: 'bg-amber-50 text-amber-800 border-amber-200',
  retired: 'bg-zinc-100 text-zinc-700 border-zinc-200',
  disposed: 'bg-rose-50 text-rose-700 border-rose-200',
};

export const AssetRegistryView: React.FC = () => {
  const currentUser = useAppStore((state) => state.currentUser);
  const serverDictionaries = useAppStore((state) => state.serverDictionaries);
  const fetchDictionaries = useAppStore((state) => state.fetchDictionaries);
  const addToast = useAppStore((state) => state.addToast);

  const canManage = currentUser?.role === 'it' || currentUser?.role === 'admin';

  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<AssetStatus | 'all'>('all');
  const [includeInactive, setIncludeInactive] = useState(false);
  const [offset, setOffset] = useState(0);
  const limit = 25;

  const [assets, setAssets] = useState<AssetOut[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Create / Edit modal state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingAsset, setEditingAsset] = useState<AssetOut | null>(null);

  useEffect(() => {
    if (!isModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsModalOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isModalOpen]);
  const [isSaving, setIsSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [assetTag, setAssetTag] = useState('');
  const [serialNumber, setSerialNumber] = useState('');
  const [name, setName] = useState('');
  const [assetType, setAssetType] = useState('desktop');
  const [manufacturer, setManufacturer] = useState('');
  const [model, setModel] = useState('');
  const [companyId, setCompanyId] = useState('');
  const [locationId, setLocationId] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [acquiredAt, setAcquiredAt] = useState('');
  const [acquisitionCost, setAcquisitionCost] = useState('');
  const [warrantyExpiresAt, setWarrantyExpiresAt] = useState('');
  const [assetStatus, setAssetStatus] = useState<AssetStatus>('active');

  // Service history panel state
  const [historyAssetId, setHistoryAssetId] = useState<string | null>(null);
  const [historyOffset, setHistoryOffset] = useState(0);
  const historyLimit = 10;
  const [history, setHistory] = useState<AssetServiceHistoryOut | null>(null);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);

  useEffect(() => {
    if (!serverDictionaries) {
      fetchDictionaries();
    }
  }, [serverDictionaries, fetchDictionaries]);

  const loadAssets = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const rows = await assetsApi.list({
        q: query.trim() || undefined,
        status: statusFilter === 'all' ? undefined : statusFilter,
        include_inactive: includeInactive,
        offset,
        limit,
      });
      setAssets(rows);
    } catch (err) {
      setError(extractApiErrorMessage(err, 'Failed to load assets'));
    } finally {
      setIsLoading(false);
    }
  }, [query, statusFilter, includeInactive, offset]);

  useEffect(() => {
    loadAssets();
  }, [loadAssets]);

  useEffect(() => {
    if (!historyAssetId) return;
    const controller = new AbortController();
    setIsLoadingHistory(true);
    setHistoryError(null);
    assetsApi
      .getHistory(historyAssetId, { offset: historyOffset, limit: historyLimit }, controller.signal)
      .then((res) => setHistory(res))
      .catch((err) => {
        if (controller.signal.aborted) return;
        setHistoryError(extractApiErrorMessage(err, 'Failed to load asset service history'));
        setHistory(null);
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoadingHistory(false);
      });
    return () => controller.abort();
  }, [historyAssetId, historyOffset]);

  const openCreateModal = () => {
    setEditingAsset(null);
    setAssetTag('');
    setSerialNumber('');
    setName('');
    setAssetType('desktop');
    setManufacturer('');
    setModel('');
    setCompanyId(serverDictionaries?.companies[0]?.id || '');
    setLocationId(serverDictionaries?.locations[0]?.id || '');
    setDepartmentId(serverDictionaries?.departments[0]?.id || '');
    setAcquiredAt('');
    setAcquisitionCost('');
    setWarrantyExpiresAt('');
    setAssetStatus('active');
    setFormError(null);
    setIsModalOpen(true);
  };

  const openEditModal = (a: AssetOut) => {
    setEditingAsset(a);
    setAssetTag(a.asset_tag);
    setSerialNumber(a.serial_number || '');
    setName(a.name);
    setAssetType(a.asset_type);
    setManufacturer(a.manufacturer || '');
    setModel(a.model || '');
    setCompanyId(a.company_id);
    setLocationId(a.location_id);
    setDepartmentId(a.department_id);
    setAcquiredAt(a.acquired_at || '');
    setAcquisitionCost(a.acquisition_cost != null ? String(a.acquisition_cost) : '');
    setWarrantyExpiresAt(a.warranty_expires_at || '');
    setAssetStatus(a.status);
    setFormError(null);
    setIsModalOpen(true);
  };

  const handleSaveAsset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assetTag.trim() || !name.trim() || !assetType.trim() || !companyId || !locationId || !departmentId) {
      setFormError('Asset Tag, Name, Type, Company, Location, and Department are required.');
      return;
    }
    setFormError(null);
    setIsSaving(true);
    try {
      const payload: AssetCreateInput = {
        asset_tag: assetTag.trim(),
        serial_number: serialNumber.trim() || null,
        name: name.trim(),
        asset_type: assetType.trim(),
        manufacturer: manufacturer.trim() || null,
        model: model.trim() || null,
        company_id: companyId,
        location_id: locationId,
        department_id: departmentId,
        acquired_at: acquiredAt || null,
        acquisition_cost: acquisitionCost.trim() ? Number(acquisitionCost) : null,
        warranty_expires_at: warrantyExpiresAt || null,
        status: assetStatus,
      };
      if (editingAsset) {
        await assetsApi.update(editingAsset.id, payload);
        addToast('Asset Updated', `${payload.asset_tag.toUpperCase()} saved.`, 'success');
      } else {
        await assetsApi.create(payload);
        addToast('Asset Registered', `${payload.asset_tag.toUpperCase()} created.`, 'success');
      }
      setIsModalOpen(false);
      await loadAssets();
    } catch (err) {
      setFormError(extractApiErrorMessage(err, 'Failed to save asset'));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div data-testid="asset-registry-view" className="space-y-5 pb-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-0.5 rounded-full bg-teal-100 text-teal-800 text-[10px] font-bold uppercase tracking-wider">
              Hardware Inventory
            </span>
          </div>
          <h1 className="text-xl font-bold tracking-tight text-ink mt-1 flex items-center gap-2">
            <HardDrive className="w-5 h-5 text-teal-600" />
            <span>Asset Registry</span>
          </h1>
          <p className="text-xs text-zinc-500 mt-0.5">
            Track individual IT hardware assets, warranties, and linked ticket service history.
          </p>
        </div>

        {canManage && (
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-semibold shadow-sm press-fx shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Register Asset</span>
          </button>
        )}
      </div>

      {/* Filters */}
      <div className="bg-surface border border-line rounded-2xl p-3 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-3.5 h-3.5 text-ink-subtle absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setOffset(0);
            }}
            placeholder="Search tag, serial, name, model..."
            className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-canvas border border-line text-xs text-ink focus:outline-none focus:border-zinc-500"
          />
        </div>

        <select
          aria-label="Filter by asset status"
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value as AssetStatus | 'all');
            setOffset(0);
          }}
          className="px-2.5 py-1.5 rounded-xl bg-canvas border border-line text-xs text-ink"
        >
          <option value="all">All Statuses</option>
          <option value="active">Active</option>
          <option value="maintenance">Maintenance</option>
          <option value="retired">Retired</option>
          <option value="disposed">Disposed</option>
        </select>

        <label className="inline-flex items-center gap-1.5 text-xs text-ink cursor-pointer">
          <input
            type="checkbox"
            checked={includeInactive}
            onChange={(e) => {
              setIncludeInactive(e.target.checked);
              setOffset(0);
            }}
            className="rounded border-line"
          />
          <span>Include Inactive</span>
        </label>
      </div>

      {/* Asset Table */}
      <div className="bg-surface border border-line rounded-3xl p-4 shadow-card space-y-3">
        {isLoading ? (
          <div className="py-8 flex items-center justify-center gap-2 text-xs text-ink-subtle font-mono">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>Loading assets...</span>
          </div>
        ) : error ? (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        ) : assets.length === 0 ? (
          <p className="py-8 text-center text-xs text-ink-subtle">No assets matched your filters.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-canvas text-ink-subtle text-[11px] font-semibold border-y border-line">
                  <th className="py-2.5 px-3">Asset Tag</th>
                  <th className="py-2.5 px-3">Name &amp; Model</th>
                  <th className="py-2.5 px-3">Type</th>
                  <th className="py-2.5 px-3">Location / Dept</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3">Acquired</th>
                  <th className="py-2.5 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/60">
                {assets.map((a) => (
                  <tr key={a.id} className="hover:bg-zinc-50/60">
                    <td className="py-2.5 px-3 font-mono font-bold text-ink">
                      <div>{a.asset_tag}</div>
                      {a.serial_number && (
                        <div className="text-[10px] font-normal text-ink-subtle">SN: {a.serial_number}</div>
                      )}
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="font-semibold text-ink">{a.name}</div>
                      {(a.manufacturer || a.model) && (
                        <div className="text-[10px] text-ink-subtle">
                          {[a.manufacturer, a.model].filter(Boolean).join(' • ')}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 uppercase font-mono text-[11px]">{a.asset_type}</td>
                    <td className="py-2.5 px-3">
                      {a.location_name || a.location_id} • {a.department_name || a.department_id}
                    </td>
                    <td className="py-2.5 px-3">
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full border uppercase ${STATUS_BADGE[a.status]}`}
                      >
                        {a.status}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 font-mono">{a.acquired_at || '—'}</td>
                    <td className="py-2.5 px-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setHistoryAssetId(a.id);
                            setHistoryOffset(0);
                          }}
                          className="px-2 py-1 rounded-lg border border-line bg-canvas hover:bg-surface text-[11px] font-semibold inline-flex items-center gap-1"
                        >
                          <History className="w-3 h-3" />
                          <span>History</span>
                        </button>
                        {canManage && (
                          <button
                            type="button"
                            onClick={() => openEditModal(a)}
                            aria-label={`Edit ${a.asset_tag}`}
                            className="p-1.5 rounded-lg border border-line bg-canvas hover:bg-surface text-ink-subtle hover:text-ink"
                          >
                            <Pencil className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {(offset > 0 || assets.length === limit) && (
          <div className="flex items-center justify-end gap-1.5 pt-1 text-xs">
            <button
              type="button"
              disabled={offset === 0}
              onClick={() => setOffset(Math.max(0, offset - limit))}
              className="px-2.5 py-1 rounded-lg border border-line bg-canvas disabled:opacity-40 inline-flex items-center gap-1"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span>Prev</span>
            </button>
            <button
              type="button"
              disabled={assets.length < limit}
              onClick={() => setOffset(offset + limit)}
              className="px-2.5 py-1 rounded-lg border border-line bg-canvas disabled:opacity-40 inline-flex items-center gap-1"
            >
              <span>Next</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Service History Panel */}
      {historyAssetId && (
        <div
          data-testid="asset-service-history-panel"
          className="bg-surface border border-line rounded-3xl p-4 shadow-card space-y-3 animate-fade-in"
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-bold text-ink uppercase tracking-wider">
                Asset Service History {history ? `— ${history.asset.asset_tag} (${history.asset.name})` : ''}
              </h3>
              {history && (
                <p className="text-[11px] text-ink-subtle font-mono mt-0.5">
                  Tickets: {history.total_tickets} ({history.completed_tickets} completed) • Labor:{' '}
                  {history.total_labor_hours ?? '0'} hrs • Known Cost: PHP{' '}
                  {history.total_known_service_cost ?? '0.00'}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => {
                setHistoryAssetId(null);
                setHistory(null);
              }}
              aria-label="Close service history"
              className="p-1 rounded-lg hover:bg-canvas text-ink-subtle"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {isLoadingHistory ? (
            <div className="py-4 flex items-center gap-2 text-xs text-ink-subtle font-mono">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Loading service history...</span>
            </div>
          ) : historyError ? (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800">
              {historyError}
            </div>
          ) : !history || history.items.length === 0 ? (
            <p className="text-xs text-ink-subtle">No tickets linked to this asset yet.</p>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-canvas text-ink-subtle text-[10px] font-semibold border-y border-line">
                      <th className="py-2 px-3">Ticket</th>
                      <th className="py-2 px-3">Task</th>
                      <th className="py-2 px-3">Status</th>
                      <th className="py-2 px-3">Date</th>
                      <th className="py-2 px-3 text-right">Hours</th>
                      <th className="py-2 px-3 text-right">Service Cost</th>
                      <th className="py-2 px-3">Technician</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line/60">
                    {history.items.map((item) => (
                      <tr key={item.ticket_id}>
                        <td className="py-2 px-3 font-mono font-bold text-ink">{item.ticket_code}</td>
                        <td className="py-2 px-3">{item.task_code}</td>
                        <td className="py-2 px-3 font-mono">{item.status}</td>
                        <td className="py-2 px-3 font-mono">{item.date_started}</td>
                        <td className="py-2 px-3 text-right font-mono">{item.duration ?? '—'}</td>
                        <td className="py-2 px-3 text-right font-mono">
                          {item.service_cost != null ? `PHP ${item.service_cost}` : '—'}
                        </td>
                        <td className="py-2 px-3">{item.technician_name || 'Unassigned'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {history.total_tickets > historyLimit && (
                <div className="flex items-center justify-end gap-1.5 text-xs">
                  <button
                    type="button"
                    disabled={historyOffset === 0}
                    onClick={() => setHistoryOffset(Math.max(0, historyOffset - historyLimit))}
                    className="px-2.5 py-1 rounded-lg border border-line bg-canvas disabled:opacity-40"
                  >
                    Prev
                  </button>
                  <button
                    type="button"
                    disabled={historyOffset + historyLimit >= history.total_tickets}
                    onClick={() => setHistoryOffset(historyOffset + historyLimit)}
                    className="px-2.5 py-1 rounded-lg border border-line bg-canvas disabled:opacity-40"
                  >
                    Next
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* Register / Edit Asset Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs animate-fade-in">
          <form
            onSubmit={handleSaveAsset}
            className="bg-surface border border-line rounded-3xl p-5 w-full max-w-lg shadow-xl space-y-3"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-ink">
                {editingAsset ? `Edit Asset ${editingAsset.asset_tag}` : 'Register New Asset'}
              </h3>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-1 rounded-lg hover:bg-canvas text-ink-subtle"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
              <div>
                <label className="block font-semibold text-ink mb-1">Asset Tag *</label>
                <input
                  type="text"
                  value={assetTag}
                  onChange={(e) => setAssetTag(e.target.value)}
                  placeholder="FS-PC-001"
                  className="w-full px-2.5 py-1.5 rounded-xl bg-canvas border border-line font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-ink mb-1">Serial Number</label>
                <input
                  type="text"
                  value={serialNumber}
                  onChange={(e) => setSerialNumber(e.target.value)}
                  placeholder="SN-12345"
                  className="w-full px-2.5 py-1.5 rounded-xl bg-canvas border border-line font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-ink mb-1">Asset Name *</label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Pasay Counter 1 PC"
                  className="w-full px-2.5 py-1.5 rounded-xl bg-canvas border border-line"
                />
              </div>
              <div>
                <label className="block font-semibold text-ink mb-1">Asset Type *</label>
                <input
                  type="text"
                  value={assetType}
                  onChange={(e) => setAssetType(e.target.value)}
                  placeholder="desktop, printer, router"
                  className="w-full px-2.5 py-1.5 rounded-xl bg-canvas border border-line"
                />
              </div>
              <div>
                <label className="block font-semibold text-ink mb-1">Manufacturer</label>
                <input
                  type="text"
                  value={manufacturer}
                  onChange={(e) => setManufacturer(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-xl bg-canvas border border-line"
                />
              </div>
              <div>
                <label className="block font-semibold text-ink mb-1">Model</label>
                <input
                  type="text"
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-xl bg-canvas border border-line"
                />
              </div>
              <div>
                <label className="block font-semibold text-ink mb-1">Company *</label>
                <select
                  value={companyId}
                  onChange={(e) => setCompanyId(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-xl bg-canvas border border-line"
                >
                  <option value="">Select...</option>
                  {serverDictionaries?.companies.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-ink mb-1">Location *</label>
                <select
                  value={locationId}
                  onChange={(e) => setLocationId(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-xl bg-canvas border border-line"
                >
                  <option value="">Select...</option>
                  {serverDictionaries?.locations.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-ink mb-1">Department *</label>
                <select
                  value={departmentId}
                  onChange={(e) => setDepartmentId(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-xl bg-canvas border border-line"
                >
                  <option value="">Select...</option>
                  {serverDictionaries?.departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-ink mb-1">Status</label>
                <select
                  value={assetStatus}
                  onChange={(e) => setAssetStatus(e.target.value as AssetStatus)}
                  className="w-full px-2.5 py-1.5 rounded-xl bg-canvas border border-line"
                >
                  <option value="active">Active</option>
                  <option value="maintenance">Maintenance</option>
                  <option value="retired">Retired</option>
                  <option value="disposed">Disposed</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-ink mb-1">Acquired Date</label>
                <input
                  type="date"
                  value={acquiredAt}
                  onChange={(e) => setAcquiredAt(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-xl bg-canvas border border-line"
                />
              </div>
              <div>
                <label className="block font-semibold text-ink mb-1">Acquisition Cost (PHP)</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={acquisitionCost}
                  onChange={(e) => setAcquisitionCost(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-xl bg-canvas border border-line"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-semibold text-ink mb-1">Warranty Expires</label>
                <input
                  type="date"
                  value={warrantyExpiresAt}
                  onChange={(e) => setWarrantyExpiresAt(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-xl bg-canvas border border-line"
                />
              </div>
            </div>

            {formError && <p className="text-xs text-rose-600 font-medium">{formError}</p>}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="px-3.5 py-1.5 rounded-xl border border-line text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="px-4 py-1.5 rounded-xl bg-zinc-900 text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                {isSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{editingAsset ? 'Save Changes' : 'Register Asset'}</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
