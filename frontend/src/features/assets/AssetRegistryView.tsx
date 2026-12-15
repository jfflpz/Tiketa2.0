import React, { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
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
  ShieldCheck,
  ShieldAlert,
  Wrench,
  Clock,
  DollarSign,
  MapPin,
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
  active:
    'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30',
  maintenance:
    'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30',
  retired:
    'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-500/15 dark:text-slate-300 dark:border-slate-500/30',
  disposed:
    'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30',
};

const STATUS_DOT: Record<AssetStatus, string> = {
  active: 'bg-emerald-500',
  maintenance: 'bg-amber-500',
  retired: 'bg-slate-400',
  disposed: 'bg-rose-500',
};

const STATUS_OPTIONS: Array<{ value: AssetStatus | 'all'; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'active', label: 'Active' },
  { value: 'maintenance', label: 'Maintenance' },
  { value: 'retired', label: 'Retired' },
  { value: 'disposed', label: 'Disposed' },
];

function getWarrantyBadge(warrantyExpiresAt?: string | null): {
  label: string;
  tone: 'ok' | 'soon' | 'expired';
} | null {
  if (!warrantyExpiresAt) return null;
  const expiry = new Date(`${warrantyExpiresAt}T00:00:00`);
  if (Number.isNaN(expiry.getTime())) return null;
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  const diffDays = Math.ceil((expiry.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
  if (diffDays < 0) return { label: `Expired (${warrantyExpiresAt})`, tone: 'expired' };
  if (diffDays <= 30) return { label: `${diffDays}d left`, tone: 'soon' };
  return { label: `Until ${warrantyExpiresAt}`, tone: 'ok' };
}

export const AssetRegistryView: React.FC = () => {
  const currentUser = useAppStore((state) => state.currentUser);
  const serverDictionaries = useAppStore((state) => state.serverDictionaries);
  const fetchDictionaries = useAppStore((state) => state.fetchDictionaries);
  const addToast = useAppStore((state) => state.addToast);

  const canManage =
    currentUser?.role === 'it' || currentUser?.role === 'supervisor' || currentUser?.role === 'admin';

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
  const [isSaving, setIsSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!isModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSaving) setIsModalOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isModalOpen, isSaving]);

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
    if (!historyAssetId) {
      setHistory(null);
      return;
    }
    const controller = new AbortController();
    setHistory(null);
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

  const inspectedRow = historyAssetId ? assets.find((a) => a.id === historyAssetId) ?? history?.asset ?? null : null;
  const currentPage = Math.floor(offset / limit) + 1;

  return (
    <div data-testid="asset-registry-view" className="space-y-4 pb-8 animate-fade-in">
      <h1 className="sr-only">Asset Registry</h1>

      {/* Control Bar: Status Pills + Search + Include Inactive + Primary Action */}
      <div className="bg-surface border border-line rounded-2xl p-3.5 shadow-card flex flex-col lg:flex-row lg:items-center justify-between gap-3 animate-card-in stagger-1">
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Segmented Status Filter Pills */}
          <div
            role="group"
            aria-label="Filter by asset status"
            className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-canvas border border-line"
          >
            {STATUS_OPTIONS.map((opt) => {
              const active = statusFilter === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => {
                    setStatusFilter(opt.value);
                    setOffset(0);
                  }}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all duration-150 press-fx inline-flex items-center gap-1.5 ${
                    active
                      ? 'bg-orange-500 text-white shadow-xs'
                      : 'text-ink-subtle hover:text-ink hover:bg-surface/70'
                  }`}
                >
                  {opt.value !== 'all' && !active && (
                    <span className={`w-1.5 h-1.5 rounded-full ${STATUS_DOT[opt.value]}`} />
                  )}
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>

          <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-canvas border border-line text-xs font-semibold text-ink cursor-pointer hover:border-line-dark transition-colors">
            <input
              type="checkbox"
              checked={includeInactive}
              onChange={(e) => {
                setIncludeInactive(e.target.checked);
                setOffset(0);
              }}
              className="rounded border-line-dark text-orange-500 focus:ring-orange-500"
            />
            <span>Include Inactive</span>
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 sm:w-64 min-w-[200px]">
            <Search className="w-3.5 h-3.5 text-ink-subtle absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              aria-label="Search assets by tag, serial, name, or model"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setOffset(0);
              }}
              placeholder="Search tag, serial, name, model..."
              className="w-full pl-8 pr-7 py-1.5 rounded-xl bg-canvas border border-line text-xs text-ink placeholder:text-ink-faint focus:outline-none focus:border-orange-500 transition-colors"
            />
            {query && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => {
                  setQuery('');
                  setOffset(0);
                }}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 rounded text-ink-subtle hover:text-ink"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          <span className="hidden xl:inline-flex items-center px-2.5 py-1.5 rounded-xl bg-canvas border border-line text-[11px] font-semibold text-ink-subtle tabular-nums">
            {assets.length} shown • Pg {currentPage}
          </span>

          {canManage && (
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs font-bold shadow-sm transition-colors press-fx shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Register Asset</span>
            </button>
          )}
        </div>
      </div>

      {/* Master-Detail Grid: Full width table, or 7/5 split when Service History is open */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <div
          className={`${
            historyAssetId ? 'xl:col-span-7' : 'xl:col-span-12'
          } bg-surface border border-line rounded-2xl p-4 shadow-card space-y-3 animate-card-in stagger-2 transition-all`}
        >
          <div className="flex items-center justify-between gap-2 pb-1">
            <div className="flex items-center gap-2">
              <span className="w-1 h-4 rounded-full bg-orange-500" />
              <h2 className="text-xs font-bold uppercase tracking-wider text-ink">
                Hardware Inventory Ledger
              </h2>
            </div>
            <span className="text-[11px] font-semibold text-ink-subtle tabular-nums">
              {assets.length} record{assets.length === 1 ? '' : 's'} on page {currentPage}
            </span>
          </div>

          {isLoading ? (
            <div className="py-12 flex items-center justify-center gap-2 text-xs text-ink-subtle font-mono">
              <Loader2 className="w-4 h-4 animate-spin text-orange-500" />
              <span>Loading assets...</span>
            </div>
          ) : error ? (
            <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          ) : assets.length === 0 ? (
            <div className="py-12 text-center space-y-2 bg-canvas/50 rounded-xl border border-dashed border-line">
              <HardDrive className="w-8 h-8 text-ink-faint mx-auto" />
              <p className="text-xs font-semibold text-ink">No assets matched your filters.</p>
              <p className="text-[11px] text-ink-subtle">
                Try clearing the search term, toggling status pills, or registering a new asset.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-canvas text-ink-subtle text-[11px] font-bold uppercase tracking-wider border-y border-line">
                    <th className="py-2.5 px-3">Asset Tag</th>
                    <th className="py-2.5 px-3">Name &amp; Model</th>
                    <th className="py-2.5 px-3">Type</th>
                    <th className="py-2.5 px-3">Location / Dept</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3">Acquired / Cost</th>
                    <th className="py-2.5 px-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {assets.map((a) => {
                    const isSelected = historyAssetId === a.id;
                    const warranty = getWarrantyBadge(a.warranty_expires_at);

                    return (
                      <tr
                        key={a.id}
                        onClick={() => {
                          setHistoryAssetId(a.id);
                          setHistoryOffset(0);
                        }}
                        className={`cursor-pointer transition-colors ${
                          isSelected
                            ? 'bg-orange-50/80 dark:bg-orange-500/10'
                            : 'hover:bg-canvas/70'
                        }`}
                      >
                        <td className="py-2.5 px-3 font-mono whitespace-nowrap">
                          <span
                            className={`inline-block font-bold px-2 py-0.5 rounded-lg border text-[11px] ${
                              isSelected
                                ? 'bg-orange-500 text-white border-orange-500'
                                : 'bg-canvas text-ink border-line'
                            }`}
                          >
                            {a.asset_tag}
                          </span>
                          {a.serial_number && (
                            <div className="text-[10px] font-normal text-ink-subtle mt-0.5">
                              SN: {a.serial_number}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 min-w-[160px]">
                          <div className="font-bold text-ink">{a.name}</div>
                          {(a.manufacturer || a.model) && (
                            <div className="text-[11px] text-ink-subtle">
                              {[a.manufacturer, a.model].filter(Boolean).join(' • ')}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3">
                          <span className="uppercase font-mono text-[10px] font-bold px-2 py-0.5 rounded-md bg-canvas border border-line text-ink-muted">
                            {a.asset_type}
                          </span>
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-semibold text-ink">
                            {a.location_name || a.location_id}
                          </div>
                          <div className="text-[11px] text-ink-subtle">
                            {a.department_name || a.department_id}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full border uppercase ${STATUS_BADGE[a.status]}`}
                          >
                            <span className={`w-1.5 h-1.5 rounded-full ${STATUS_DOT[a.status]}`} />
                            {a.status}
                          </span>
                          {warranty && (
                            <div
                              className={`text-[10px] font-semibold mt-0.5 flex items-center gap-1 ${
                                warranty.tone === 'expired'
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : warranty.tone === 'soon'
                                    ? 'text-amber-600 dark:text-amber-400'
                                    : 'text-emerald-600 dark:text-emerald-400'
                              }`}
                            >
                              {warranty.tone === 'ok' ? (
                                <ShieldCheck className="w-3 h-3 shrink-0" />
                              ) : (
                                <ShieldAlert className="w-3 h-3 shrink-0" />
                              )}
                              <span>{warranty.label}</span>
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums whitespace-nowrap">
                          <div className="text-ink font-medium">{a.acquired_at || '—'}</div>
                          {a.acquisition_cost != null && (
                            <div className="text-[10px] text-ink-subtle">
                              PHP {Number(a.acquisition_cost).toLocaleString()}
                            </div>
                          )}
                        </td>
                        <td
                          className="py-2.5 px-3 text-right whitespace-nowrap"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setHistoryAssetId(a.id);
                                setHistoryOffset(0);
                              }}
                              className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold inline-flex items-center gap-1 transition-colors press-fx ${
                                isSelected
                                  ? 'bg-orange-500 text-white border-orange-500'
                                  : 'border-line bg-canvas hover:bg-orange-50 hover:text-orange-600 hover:border-orange-300 dark:hover:bg-orange-500/15 text-ink'
                              }`}
                            >
                              <History className="w-3 h-3" />
                              <span>History</span>
                            </button>
                            {canManage && (
                              <button
                                type="button"
                                onClick={() => openEditModal(a)}
                                aria-label={`Edit ${a.asset_tag}`}
                                className="p-1.5 rounded-lg border border-line bg-canvas hover:bg-surface hover:border-orange-300 text-ink-subtle hover:text-orange-600 transition-colors press-fx"
                              >
                                <Pencil className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {(offset > 0 || assets.length === limit) && (
            <div className="flex items-center justify-between pt-2 border-t border-line text-xs">
              <span className="text-[11px] font-mono text-ink-subtle tabular-nums">
                Page {currentPage} • Showing {assets.length} asset{assets.length === 1 ? '' : 's'}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={offset === 0}
                  onClick={() => setOffset(Math.max(0, offset - limit))}
                  className="px-2.5 py-1 rounded-lg border border-line bg-canvas hover:bg-surface disabled:opacity-40 inline-flex items-center gap-1 font-semibold text-ink press-fx"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span>Prev</span>
                </button>
                <button
                  type="button"
                  disabled={assets.length < limit}
                  onClick={() => setOffset(offset + limit)}
                  className="px-2.5 py-1 rounded-lg border border-line bg-canvas hover:bg-surface disabled:opacity-40 inline-flex items-center gap-1 font-semibold text-ink press-fx"
                >
                  <span>Next</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Sticky Docked Service History Inspector */}
        {historyAssetId && (
          <div
            data-testid="asset-service-history-panel"
            className="xl:col-span-5 xl:sticky xl:top-4 bg-surface border border-line rounded-2xl p-4 shadow-card space-y-4 animate-drawer-in"
          >
            <div className="flex items-start justify-between gap-2 pb-3 border-b border-line">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="w-2 h-2 rounded-full bg-orange-500" />
                  <h3 className="text-xs font-bold text-ink uppercase tracking-wider">
                    Asset Service History {history ? `— ${history.asset.asset_tag} (${history.asset.name})` : ''}
                  </h3>
                </div>
                {inspectedRow && (
                  <p className="text-[11px] text-ink-subtle flex items-center gap-1.5 mt-1 truncate">
                    <MapPin className="w-3 h-3 text-orange-500 shrink-0" />
                    <span>
                      {inspectedRow.location_name || inspectedRow.location_id} •{' '}
                      {inspectedRow.department_name || inspectedRow.department_id}
                    </span>
                  </p>
                )}
              </div>

              <div className="flex items-center gap-1 shrink-0">
                {canManage && inspectedRow && (
                  <button
                    type="button"
                    onClick={() => openEditModal(inspectedRow)}
                    className="px-2.5 py-1 rounded-lg border border-line bg-canvas hover:border-orange-300 text-[11px] font-semibold text-ink-subtle hover:text-orange-600 transition-colors"
                  >
                    Edit
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setHistoryAssetId(null);
                    setHistory(null);
                  }}
                  aria-label="Close service history"
                  className="p-1 rounded-lg hover:bg-canvas text-ink-subtle hover:text-ink transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {history && (
              <>
                <div className="grid grid-cols-3 gap-2.5">
                  <div className="p-2.5 rounded-xl bg-canvas border border-line">
                    <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-ink-subtle">
                      <span>Tickets</span>
                      <Wrench className="w-3 h-3 text-orange-500" />
                    </div>
                    <div className="mt-1 text-base font-extrabold text-ink tabular-nums">
                      {history.total_tickets}
                    </div>
                    <div className="text-[10px] text-ink-subtle tabular-nums">
                      {history.completed_tickets} completed
                    </div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-canvas border border-line">
                    <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-ink-subtle">
                      <span>Labor Hrs</span>
                      <Clock className="w-3 h-3 text-sky-500" />
                    </div>
                    <div className="mt-1 text-base font-extrabold text-ink tabular-nums">
                      {history.total_labor_hours ?? '0'} hrs
                    </div>
                    <div className="text-[10px] text-ink-subtle">Recorded time</div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-canvas border border-line">
                    <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-ink-subtle">
                      <span>Known Cost</span>
                      <DollarSign className="w-3 h-3 text-emerald-500" />
                    </div>
                    <div className="mt-1 text-sm font-extrabold text-ink font-mono tabular-nums truncate">
                      PHP{' '}
                      {Number(history.total_known_service_cost ?? 0).toLocaleString(undefined, {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}
                    </div>
                    <div className="text-[10px] text-ink-subtle">Parts &amp; repairs</div>
                  </div>
                </div>
              </>
            )}

            {isLoadingHistory ? (
              <div className="py-8 flex items-center justify-center gap-2 text-xs text-ink-subtle font-mono">
                <Loader2 className="w-4 h-4 animate-spin text-orange-500" />
                <span>Loading service history...</span>
              </div>
            ) : historyError ? (
              <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 text-xs text-amber-800 dark:text-amber-300">
                {historyError}
              </div>
            ) : !history || history.items.length === 0 ? (
              <div className="py-8 text-center bg-canvas/50 rounded-xl border border-dashed border-line space-y-1">
                <History className="w-6 h-6 text-ink-faint mx-auto" />
                <p className="text-xs font-semibold text-ink">No tickets linked to this asset yet.</p>
              </div>
            ) : (
              <>
                <div className="overflow-x-auto border border-line rounded-xl">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-canvas text-ink-subtle text-[10px] font-bold uppercase tracking-wider border-b border-line">
                        <th className="py-2 px-2.5">Ticket</th>
                        <th className="py-2 px-2.5">Task</th>
                        <th className="py-2 px-2.5">Status</th>
                        <th className="py-2 px-2.5">Date</th>
                        <th className="py-2 px-2.5 text-right">Hours</th>
                        <th className="py-2 px-2.5 text-right">Cost</th>
                        <th className="py-2 px-2.5">Tech</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {history.items.map((item) => (
                        <tr key={item.ticket_id} className="hover:bg-canvas/70">
                          <td className="py-2 px-2.5 font-mono font-bold text-ink whitespace-nowrap">
                            {item.ticket_code}
                          </td>
                          <td className="py-2 px-2.5 font-medium text-ink">{item.task_code}</td>
                          <td className="py-2 px-2.5 font-mono text-[11px] font-bold">{item.status}</td>
                          <td className="py-2 px-2.5 font-mono text-[11px] text-ink-subtle whitespace-nowrap">
                            {item.date_started}
                          </td>
                          <td className="py-2 px-2.5 text-right font-mono tabular-nums">
                            {item.duration ?? '—'}
                          </td>
                          <td className="py-2 px-2.5 text-right font-mono font-semibold text-ink tabular-nums whitespace-nowrap">
                            {item.service_cost != null ? `PHP ${item.service_cost}` : '—'}
                          </td>
                          <td className="py-2 px-2.5 text-ink-subtle truncate max-w-[110px]">
                            {item.technician_name || 'Unassigned'}
                          </td>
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
                      className="px-2.5 py-1 rounded-lg border border-line bg-canvas disabled:opacity-40 font-semibold text-ink press-fx"
                    >
                      Prev
                    </button>
                    <button
                      type="button"
                      disabled={historyOffset + historyLimit >= history.total_tickets}
                      onClick={() => setHistoryOffset(historyOffset + historyLimit)}
                      className="px-2.5 py-1 rounded-lg border border-line bg-canvas disabled:opacity-40 font-semibold text-ink press-fx"
                    >
                      Next
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>

      {/* Register / Edit Asset Modal (portaled to document.body so parent transform animations don't clip fixed positioning) */}
      {isModalOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs animate-fade-in overflow-y-auto"
            role="dialog"
            aria-modal="true"
            aria-labelledby="asset-modal-title"
            onClick={() => !isSaving && setIsModalOpen(false)}
          >
            <form
              onSubmit={handleSaveAsset}
              onClick={(e) => e.stopPropagation()}
              className="bg-surface border border-line rounded-2xl w-full max-w-lg max-h-[90vh] flex flex-col shadow-2xl my-auto overflow-hidden"
            >
              <div className="flex items-center justify-between p-5 pb-3 border-b border-line shrink-0">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-orange-500/10 text-orange-600 flex items-center justify-center">
                    <HardDrive className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 id="asset-modal-title" className="text-sm font-bold text-ink">
                      {editingAsset ? `Edit Asset ${editingAsset.asset_tag}` : 'Register New Asset'}
                    </h3>
                    <p className="text-[11px] text-ink-subtle">
                      Hardware specifications, hub assignment &amp; warranty metadata
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => setIsModalOpen(false)}
                  aria-label="Close asset modal"
                  className="p-1.5 rounded-lg hover:bg-canvas text-ink-subtle hover:text-ink transition-colors disabled:opacity-50"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 overflow-y-auto min-h-0 flex-1 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div>
                    <label htmlFor="asset-tag-input" className="block font-semibold text-ink mb-1">Asset Tag *</label>
                    <input
                      id="asset-tag-input"
                      type="text"
                      value={assetTag}
                      onChange={(e) => setAssetTag(e.target.value)}
                      placeholder="FS-PC-001"
                      className="w-full px-3 py-1.5 rounded-xl bg-canvas border border-line text-ink font-mono focus:outline-none focus:border-orange-500"
                    />
                  </div>
                  <div>
                    <label htmlFor="asset-serial-input" className="block font-semibold text-ink mb-1">Serial Number</label>
                    <input
                      id="asset-serial-input"
                      type="text"
                      value={serialNumber}
                      onChange={(e) => setSerialNumber(e.target.value)}
                      placeholder="SN-12345"
                      className="w-full px-3 py-1.5 rounded-xl bg-canvas border border-line text-ink font-mono focus:outline-none focus:border-orange-500"
                    />
                  </div>
                  <div>
                    <label htmlFor="asset-name-input" className="block font-semibold text-ink mb-1">Asset Name *</label>
                    <input
                      id="asset-name-input"
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Pasay Counter 1 PC"
                      className="w-full px-3 py-1.5 rounded-xl bg-canvas border border-line text-ink focus:outline-none focus:border-orange-500"
                    />
                  </div>
                  <div>
                    <label htmlFor="asset-type-input" className="block font-semibold text-ink mb-1">Asset Type *</label>
                    <input
                      id="asset-type-input"
                      type="text"
                      value={assetType}
                      onChange={(e) => setAssetType(e.target.value)}
                      placeholder="desktop, printer, router"
                      className="w-full px-3 py-1.5 rounded-xl bg-canvas border border-line text-ink focus:outline-none focus:border-orange-500"
                    />
                  </div>
                  <div>
                    <label htmlFor="asset-manufacturer-input" className="block font-semibold text-ink mb-1">Manufacturer</label>
                    <input
                      id="asset-manufacturer-input"
                      type="text"
                      value={manufacturer}
                      onChange={(e) => setManufacturer(e.target.value)}
                      className="w-full px-3 py-1.5 rounded-xl bg-canvas border border-line text-ink focus:outline-none focus:border-orange-500"
                    />
                  </div>
                  <div>
                    <label htmlFor="asset-model-input" className="block font-semibold text-ink mb-1">Model</label>
                    <input
                      id="asset-model-input"
                      type="text"
                      value={model}
                      onChange={(e) => setModel(e.target.value)}
                      className="w-full px-3 py-1.5 rounded-xl bg-canvas border border-line text-ink focus:outline-none focus:border-orange-500"
                    />
                  </div>
                  <div>
                    <label htmlFor="asset-company-select" className="block font-semibold text-ink mb-1">Company *</label>
                    <select
                      id="asset-company-select"
                      value={companyId}
                      onChange={(e) => setCompanyId(e.target.value)}
                      className="w-full px-3 py-1.5 rounded-xl bg-canvas border border-line text-ink focus:outline-none focus:border-orange-500"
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
                    <label htmlFor="asset-location-select" className="block font-semibold text-ink mb-1">Location *</label>
                    <select
                      id="asset-location-select"
                      value={locationId}
                      onChange={(e) => setLocationId(e.target.value)}
                      className="w-full px-3 py-1.5 rounded-xl bg-canvas border border-line text-ink focus:outline-none focus:border-orange-500"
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
                    <label htmlFor="asset-dept-select" className="block font-semibold text-ink mb-1">Department *</label>
                    <select
                      id="asset-dept-select"
                      value={departmentId}
                      onChange={(e) => setDepartmentId(e.target.value)}
                      className="w-full px-3 py-1.5 rounded-xl bg-canvas border border-line text-ink focus:outline-none focus:border-orange-500"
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
                    <label htmlFor="asset-status-select" className="block font-semibold text-ink mb-1">Status</label>
                    <select
                      id="asset-status-select"
                      value={assetStatus}
                      onChange={(e) => setAssetStatus(e.target.value as AssetStatus)}
                      className="w-full px-3 py-1.5 rounded-xl bg-canvas border border-line text-ink focus:outline-none focus:border-orange-500"
                    >
                      <option value="active">Active</option>
                      <option value="maintenance">Maintenance</option>
                      <option value="retired">Retired</option>
                      <option value="disposed">Disposed</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="asset-acquired-input" className="block font-semibold text-ink mb-1">Acquired Date</label>
                    <input
                      id="asset-acquired-input"
                      type="date"
                      value={acquiredAt}
                      onChange={(e) => setAcquiredAt(e.target.value)}
                      className="w-full px-3 py-1.5 rounded-xl bg-canvas border border-line text-ink focus:outline-none focus:border-orange-500"
                    />
                  </div>
                  <div>
                    <label htmlFor="asset-cost-input" className="block font-semibold text-ink mb-1">Acquisition Cost (PHP)</label>
                    <input
                      id="asset-cost-input"
                      type="number"
                      min="0"
                      step="0.01"
                      value={acquisitionCost}
                      onChange={(e) => setAcquisitionCost(e.target.value)}
                      className="w-full px-3 py-1.5 rounded-xl bg-canvas border border-line text-ink focus:outline-none focus:border-orange-500"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label htmlFor="asset-warranty-input" className="block font-semibold text-ink mb-1">Warranty Expires</label>
                    <input
                      id="asset-warranty-input"
                      type="date"
                      value={warrantyExpiresAt}
                      onChange={(e) => setWarrantyExpiresAt(e.target.value)}
                      className="w-full px-3 py-1.5 rounded-xl bg-canvas border border-line text-ink focus:outline-none focus:border-orange-500"
                    />
                  </div>
                </div>

                {formError && (
                  <p className="text-xs text-rose-600 dark:text-rose-400 font-medium bg-rose-50 dark:bg-rose-500/10 px-3 py-2 rounded-xl border border-rose-200 dark:border-rose-500/30">
                    {formError}
                  </p>
                )}
              </div>

              <div className="flex justify-end gap-2 px-5 py-3.5 border-t border-line bg-canvas/60 shrink-0">
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => setIsModalOpen(false)}
                  className="px-3.5 py-2 rounded-xl border border-line bg-surface hover:bg-canvas text-xs font-semibold text-ink transition-colors press-fx disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="px-4 py-2 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50 shadow-sm transition-colors press-fx"
                >
                  {isSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{editingAsset ? 'Save Changes' : 'Register Asset'}</span>
                </button>
              </div>
            </form>
          </div>,
          document.body
        )}
    </div>
  );
};
