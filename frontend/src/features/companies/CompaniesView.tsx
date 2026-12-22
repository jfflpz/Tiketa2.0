import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Building2,
  Plus,
  Edit2,
  Trash2,
  RotateCcw,
  Search,
  RefreshCw,
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  X,
} from 'lucide-react';
import { adminApi, type DictionaryItem } from '../../api/client';
import { useAppStore } from '../../store/useAppStore';

const CODE_REGEX = /^[A-Z0-9_-]+$/;

export const CompaniesView: React.FC = () => {
  const fetchDictionaries = useAppStore((state) => state.fetchDictionaries);
  const addToast = useAppStore((state) => state.addToast);

  const [companies, setCompanies] = useState<DictionaryItem[]>([]);

  const [search, setSearch] = useState('');
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflictMessage, setConflictMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const [newCode, setNewCode] = useState('');
  const [newName, setNewName] = useState('');

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editCode, setEditCode] = useState('');
  const [editName, setEditName] = useState('');

  const [deactivatingId, setDeactivatingId] = useState<string | null>(null);

  const loadCompanies = useCallback(async () => {
    const data = await adminApi.getDictionaries(true);
    setCompanies(data.companies ?? []);
  }, []);

  useEffect(() => {
    void loadCompanies().catch(() => {
      setError('Failed to load companies.');
    });
  }, [loadCompanies]);

  const filteredCompanies = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return companies;
    return companies.filter(
      (c) => c.code.toLowerCase().includes(q) || c.name.toLowerCase().includes(q)
    );
  }, [companies, search]);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    setError(null);
    setConflictMessage(null);
    try {
      await Promise.all([loadCompanies(), fetchDictionaries(true)]);
    } catch {
      setError('Failed to refresh companies.');
    } finally {
      setIsRefreshing(false);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCode = newCode.trim().toUpperCase();
    const cleanName = newName.trim();
    if (!cleanCode || !CODE_REGEX.test(cleanCode)) {
      setError('Company code is required and may only contain letters, numbers, hyphens, or underscores.');
      return;
    }
    if (!cleanName) {
      setError('Company name is required.');
      return;
    }

    setIsSubmitting(true);
    setError(null);
    setConflictMessage(null);
    setSuccessMessage(null);

    try {
      await adminApi.createCompany({ code: cleanCode, name: cleanName });
      setNewCode('');
      setNewName('');
      const msg = `Company '${cleanName}' (${cleanCode}) created successfully.`;
      setSuccessMessage(msg);
      addToast('Company Created', msg, 'success');
      await Promise.all([loadCompanies(), fetchDictionaries(true)]);
    } catch (err: unknown) {
      const axiosErr = err as { response?: { status?: number; data?: { detail?: string } }; message?: string };
      if (axiosErr.response?.status === 409) {
        setConflictMessage(axiosErr.response?.data?.detail || 'Conflict (409): Company code or name already exists.');
      } else {
        setError(axiosErr.response?.data?.detail || axiosErr.message || 'Failed to create company.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleUpdate = async (id: string) => {
    const cleanCode = editCode.trim().toUpperCase();
    const cleanName = editName.trim();
    if (!cleanCode || !CODE_REGEX.test(cleanCode)) {
      setError('Company code is required and may only contain letters, numbers, hyphens, or underscores.');
      return;
    }
    if (!cleanName) {
      setError('Company name cannot be blank.');
      return;
    }

    setIsSubmitting(true);
    setError(null);
    setConflictMessage(null);
    setSuccessMessage(null);

    try {
      await adminApi.updateCompany(id, { code: cleanCode, name: cleanName });
      setEditingId(null);
      setSuccessMessage('Company updated successfully.');
      addToast('Company Updated', `${cleanCode} — ${cleanName}`, 'success');
      await Promise.all([loadCompanies(), fetchDictionaries(true)]);
    } catch (err: unknown) {
      const axiosErr = err as { response?: { status?: number; data?: { detail?: string } }; message?: string };
      if (axiosErr.response?.status === 409) {
        setConflictMessage(axiosErr.response?.data?.detail || 'Conflict (409): Company code or name already in use.');
      } else {
        setError(axiosErr.response?.data?.detail || axiosErr.message || 'Failed to update company.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleToggleActive = async (comp: DictionaryItem, targetActive: boolean) => {
    if (!comp.id) return;
    setIsSubmitting(true);
    setError(null);
    setConflictMessage(null);
    setSuccessMessage(null);

    try {
      await adminApi.updateCompany(comp.id, { is_active: targetActive });
      setDeactivatingId(null);
      const msg = `Company '${comp.name}' has been ${targetActive ? 'reactivated' : 'deactivated'} successfully.`;
      setSuccessMessage(msg);
      addToast(targetActive ? 'Company Reactivated' : 'Company Deactivated', msg, 'success');
      await Promise.all([loadCompanies(), fetchDictionaries(true)]);
    } catch (err: unknown) {
      const axiosErr = err as { response?: { status?: number; data?: { detail?: string } }; message?: string };
      if (axiosErr.response?.status === 409) {
        setConflictMessage(
          axiosErr.response?.data?.detail ||
            `Conflict (409): Company '${comp.name}' has active assigned tickets or employees.`
        );
      } else {
        setError(axiosErr.response?.data?.detail || axiosErr.message || 'Failed to change company status.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-4 pb-8 animate-fade-in">
      {/* Header */}
      <div className="bg-surface border border-line rounded-2xl p-4 shadow-card flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="w-1 h-5 rounded-full bg-orange-500 shrink-0" />
          <Building2 className="w-4 h-4 text-orange-500 shrink-0" />
          <div>
            <h1 className="text-sm font-bold text-ink tracking-tight">Companies Management</h1>
            <p className="text-[11px] text-ink-subtle">
              Create, rename, update code names, or deactivate affiliated companies ({companies.length} total).
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="relative flex-1 sm:w-60 min-w-[180px]">
            <Search className="w-3.5 h-3.5 text-ink-subtle absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              aria-label="Search companies"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search code or company name..."
              className="w-full pl-8 pr-7 py-1.5 bg-canvas border border-line rounded-xl text-xs text-ink placeholder:text-ink-faint focus:outline-none focus:border-orange-500 transition-colors"
            />
            {search && (
              <button
                type="button"
                aria-label="Clear company search"
                onClick={() => setSearch('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 rounded text-ink-subtle hover:text-ink"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => void handleRefresh()}
            disabled={isRefreshing}
            className="py-1.5 px-3 rounded-xl bg-canvas hover:bg-orange-50 dark:hover:bg-orange-500/15 text-ink hover:text-orange-600 border border-line text-xs font-semibold inline-flex items-center gap-1.5 transition-colors press-fx"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-orange-500' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Feedback Alerts */}
      {conflictMessage && (
        <div className="p-3.5 bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 rounded-2xl flex items-start gap-2.5 text-xs text-rose-800 dark:text-rose-200">
          <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
          <div>
            <strong className="block font-bold">Operation Blocked:</strong>
            <span>{conflictMessage}</span>
          </div>
        </div>
      )}

      {error && (
        <div className="p-3.5 bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 rounded-2xl flex items-center gap-2.5 text-xs text-amber-800 dark:text-amber-200">
          <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {successMessage && (
        <div className="p-3.5 bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 rounded-2xl flex items-center gap-2.5 text-xs text-emerald-800 dark:text-emerald-200">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{successMessage}</span>
        </div>
      )}

      {/* Create Form */}
      <form onSubmit={handleCreate} className="bg-surface border border-line rounded-2xl p-4 shadow-card space-y-3">
        <div className="flex items-center gap-2 text-xs font-bold text-ink">
          <Plus className="w-4 h-4 text-orange-500" />
          <span>Add New Company</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label htmlFor="new-company-code" className="block text-[11px] font-semibold text-ink-subtle mb-1">
              Company Code *
            </label>
            <input
              id="new-company-code"
              type="text"
              value={newCode}
              onChange={(e) => setNewCode(e.target.value.toUpperCase())}
              placeholder="e.g. ATTI"
              disabled={isSubmitting}
              className="w-full px-3 py-2 bg-canvas border border-line rounded-xl text-xs font-mono uppercase text-ink placeholder:text-ink-faint focus:outline-none focus:border-orange-500"
            />
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="new-company-name" className="block text-[11px] font-semibold text-ink-subtle mb-1">
              Company Full Name *
            </label>
            <input
              id="new-company-name"
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="e.g. Asian Transport and Tourism Institute Inc."
              disabled={isSubmitting}
              className="w-full px-3 py-2 bg-canvas border border-line rounded-xl text-xs text-ink placeholder:text-ink-faint focus:outline-none focus:border-orange-500"
            />
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={isSubmitting || !newCode.trim() || !newName.trim()}
            className="px-4 py-2 bg-orange-500 hover:bg-orange-600 text-white text-xs font-bold rounded-xl transition-colors inline-flex items-center gap-1.5 disabled:opacity-50 press-fx"
          >
            {isSubmitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
            <span>Create Company</span>
          </button>
        </div>
      </form>

      {/* Companies Table */}
      <div className="bg-surface border border-line rounded-2xl shadow-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="bg-canvas text-ink-subtle border-b border-line">
              <tr>
                <th className="py-3 px-4 font-bold uppercase tracking-wider text-[11px]">Code</th>
                <th className="py-3 px-4 font-bold uppercase tracking-wider text-[11px]">Company Name</th>
                <th className="py-3 px-4 font-bold uppercase tracking-wider text-[11px]">Status</th>
                <th className="py-3 px-4 font-bold uppercase tracking-wider text-[11px] text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {filteredCompanies.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-10 text-center text-xs text-ink-subtle">
                    No companies matched your search.
                  </td>
                </tr>
              ) : (
                filteredCompanies.map((comp: DictionaryItem) => {
                  const isEditing = editingId === comp.id;
                  const isDeactivating = deactivatingId === comp.id;
                  const isActive = comp.is_active !== false;

                  return (
                    <tr key={comp.id || comp.code} className="hover:bg-orange-50/40 dark:hover:bg-orange-500/10 transition-colors">
                      <td className="py-3 px-4 font-mono font-bold text-ink whitespace-nowrap">
                        {isEditing ? (
                          <input
                            type="text"
                            aria-label="Edit company code"
                            value={editCode}
                            onChange={(e) => setEditCode(e.target.value.toUpperCase())}
                            disabled={isSubmitting}
                            className="w-28 px-2.5 py-1.5 bg-canvas border border-orange-400 rounded-lg text-xs font-mono uppercase text-ink focus:outline-none"
                          />
                        ) : (
                          <span className="px-2 py-0.5 rounded bg-canvas text-ink border border-line">
                            {comp.code}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        {isEditing ? (
                          <input
                            type="text"
                            aria-label="Edit company name"
                            value={editName}
                            onChange={(e) => setEditName(e.target.value)}
                            disabled={isSubmitting}
                            className="w-full max-w-md px-2.5 py-1.5 bg-canvas border border-orange-400 rounded-lg text-xs text-ink focus:outline-none"
                          />
                        ) : (
                          <span className="font-semibold text-ink">{comp.name}</span>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        {isActive ? (
                          <span className="px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/30 text-[10px] font-bold">
                            Active
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full bg-canvas text-ink-subtle border border-line text-[10px] font-bold">
                            Inactive
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right">
                        {isEditing ? (
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              disabled={isSubmitting}
                              onClick={() => comp.id && void handleUpdate(comp.id)}
                              className="px-2.5 py-1 bg-orange-500 hover:bg-orange-600 text-white rounded-lg font-bold text-[11px] transition-colors disabled:opacity-50"
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingId(null)}
                              className="px-2.5 py-1 bg-canvas border border-line text-ink-subtle hover:text-ink rounded-lg font-semibold text-[11px] transition-colors"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : isDeactivating ? (
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              disabled={isSubmitting}
                              onClick={() => void handleToggleActive(comp, false)}
                              className="px-2.5 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded-lg font-bold text-[11px] transition-colors disabled:opacity-50"
                              title="Confirm deactivate company"
                            >
                              Confirm
                            </button>
                            <button
                              type="button"
                              disabled={isSubmitting}
                              onClick={() => setDeactivatingId(null)}
                              className="px-2.5 py-1 bg-canvas border border-line text-ink-subtle hover:text-ink rounded-lg font-semibold text-[11px] transition-colors"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                if (!comp.id) return;
                                setDeactivatingId(null);
                                setEditingId(comp.id);
                                setEditCode(comp.code);
                                setEditName(comp.name);
                                setError(null);
                                setConflictMessage(null);
                              }}
                              className="p-1.5 rounded-lg text-ink-subtle hover:text-orange-600 hover:bg-orange-50 dark:hover:bg-orange-500/15 transition-colors"
                              title="Edit company code and name"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>

                            {isActive ? (
                              <button
                                type="button"
                                onClick={() => {
                                  if (!comp.id) return;
                                  setEditingId(null);
                                  setDeactivatingId(comp.id);
                                  setError(null);
                                  setConflictMessage(null);
                                }}
                                className="p-1.5 rounded-lg text-ink-subtle hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/15 transition-colors"
                                title="Deactivate company"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={isSubmitting}
                                onClick={() => void handleToggleActive(comp, true)}
                                className="p-1.5 rounded-lg text-ink-subtle hover:text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-500/15 transition-colors disabled:opacity-50"
                                title="Reactivate company"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
