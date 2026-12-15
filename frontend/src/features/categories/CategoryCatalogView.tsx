import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Tags,
  Plus,
  Pencil,
  History,
  Loader2,
  AlertCircle,
  X,
  CornerDownRight,
} from 'lucide-react';
import {
  categoriesApi,
  extractApiErrorMessage,
  type CategoryEventOut,
  type CategoryOut,
  type CategoryTreeNodeOut,
  type RiskLevel,
} from '../../api/client';
import { useAppStore } from '../../store/useAppStore';

const RISK_BADGE: Record<RiskLevel, string> = {
  Low: 'bg-zinc-100 text-zinc-700 border-zinc-200',
  Medium: 'bg-sky-50 text-sky-700 border-sky-200',
  High: 'bg-amber-50 text-amber-800 border-amber-200',
  Critical: 'bg-rose-50 text-rose-700 border-rose-200',
};

export const CategoryCatalogView: React.FC = () => {
  const currentUser = useAppStore((state) => state.currentUser);
  const addToast = useAppStore((state) => state.addToast);
  const isAdmin = currentUser?.role === 'admin' || currentUser?.role === 'supervisor';

  const [tree, setTree] = useState<CategoryTreeNodeOut[]>([]);
  const [includeInactive, setIncludeInactive] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Create / Edit modal state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState<CategoryOut | null>(null);

  useEffect(() => {
    if (!isModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsModalOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isModalOpen]);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [parentCode, setParentCode] = useState('');
  const [defaultRisk, setDefaultRisk] = useState<RiskLevel | ''>('');
  const [isActive, setIsActive] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Audit trail state
  const [auditCode, setAuditCode] = useState<string | null>(null);
  const [auditEvents, setAuditEvents] = useState<CategoryEventOut[]>([]);
  const [isLoadingAudit, setIsLoadingAudit] = useState(false);
  const activeAuditRef = useRef<string | null>(null);

  const loadTree = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const nodes = await categoriesApi.getTree(isAdmin && includeInactive);
      setTree(nodes);
    } catch (err) {
      setError(extractApiErrorMessage(err, 'Failed to load category catalog'));
    } finally {
      setIsLoading(false);
    }
  }, [isAdmin, includeInactive]);

  useEffect(() => {
    loadTree();
  }, [loadTree]);

  const openCreateModal = (presetParentCode = '') => {
    setEditingCategory(null);
    setCode('');
    setName('');
    setParentCode(presetParentCode);
    setDefaultRisk('');
    setIsActive(true);
    setFormError(null);
    setIsModalOpen(true);
  };

  const openEditModal = (cat: CategoryOut) => {
    setEditingCategory(cat);
    setCode(cat.code);
    setName(cat.name);
    setParentCode(cat.parent_code || '');
    setDefaultRisk(cat.default_risk || '');
    setIsActive(cat.is_active);
    setFormError(null);
    setIsModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || (!editingCategory && !code.trim())) {
      setFormError('Code and Name are required.');
      return;
    }
    setFormError(null);
    setIsSaving(true);
    try {
      if (editingCategory) {
        await categoriesApi.update(editingCategory.code, {
          name: name.trim(),
          parent_code: parentCode || null,
          default_risk: defaultRisk || null,
          is_active: isActive,
        });
        addToast('Category Updated', `${editingCategory.code} saved.`, 'success');
      } else {
        await categoriesApi.create({
          code: code.trim().toUpperCase(),
          name: name.trim(),
          parent_code: parentCode || null,
          default_risk: defaultRisk || null,
        });
        addToast('Category Created', `${code.trim().toUpperCase()} added.`, 'success');
      }
      setIsModalOpen(false);
      await loadTree();
    } catch (err) {
      setFormError(extractApiErrorMessage(err, 'Failed to save category'));
    } finally {
      setIsSaving(false);
    }
  };

  const handleOpenAudit = async (catCode: string) => {
    activeAuditRef.current = catCode;
    setAuditCode(catCode);
    setAuditEvents([]);
    setIsLoadingAudit(true);
    try {
      const events = await categoriesApi.getAudit(catCode, { offset: 0, limit: 50 });
      if (activeAuditRef.current !== catCode) return;
      setAuditEvents(events);
    } catch (err) {
      if (activeAuditRef.current !== catCode) return;
      addToast('Audit Load Failed', extractApiErrorMessage(err, 'Failed to load audit trail'), 'warning');
      setAuditEvents([]);
    } finally {
      if (activeAuditRef.current === catCode) {
        setIsLoadingAudit(false);
      }
    }
  };

  const renderCategoryRow = (cat: CategoryOut, isChild = false) => (
    <tr key={cat.code} className="hover:bg-canvas/70 transition-colors">
      <td className="py-2.5 px-3 font-mono font-bold text-ink">
        <div className={`flex items-center gap-1.5 ${isChild ? 'pl-5' : ''}`}>
          {isChild && <CornerDownRight className="w-3.5 h-3.5 text-ink-subtle shrink-0" />}
          <span>{cat.code}</span>
        </div>
      </td>
      <td className="py-2.5 px-3 font-semibold text-ink">{cat.name}</td>
      <td className="py-2.5 px-3">
        {cat.effective_risk ? (
          <div className="inline-flex items-center gap-1.5">
            <span
              className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${RISK_BADGE[cat.effective_risk]}`}
            >
              {cat.effective_risk}
            </span>
            <span className="text-[10px] text-ink-subtle font-mono">({cat.risk_source})</span>
          </div>
        ) : (
          <span className="text-[10px] text-ink-subtle font-mono">missing</span>
        )}
      </td>
      <td className="py-2.5 px-3">
        <span
          className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
            cat.is_active
              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
              : 'bg-zinc-100 text-zinc-600 border-zinc-200'
          }`}
        >
          {cat.is_active ? 'Active' : 'Inactive'}
        </span>
      </td>
      <td className="py-2.5 px-3 text-right">
        {isAdmin && (
          <div className="inline-flex items-center gap-1.5">
            {!isChild && (
              <button
                type="button"
                onClick={() => openCreateModal(cat.code)}
                className="px-2 py-1 rounded-lg border border-line bg-canvas hover:bg-surface text-[11px] font-semibold transition-colors press-fx"
              >
                + Subcategory
              </button>
            )}
            <button
              type="button"
              onClick={() => openEditModal(cat)}
              aria-label={`Edit ${cat.code}`}
              className="p-1.5 rounded-lg border border-line bg-canvas hover:bg-surface text-ink-subtle hover:text-ink transition-colors press-fx"
            >
              <Pencil className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={() => handleOpenAudit(cat.code)}
              aria-label={`Audit ${cat.code}`}
              className="px-2 py-1 rounded-lg border border-line bg-canvas hover:bg-surface text-[11px] font-semibold inline-flex items-center gap-1 transition-colors press-fx"
            >
              <History className="w-3 h-3" />
              <span>Audit</span>
            </button>
          </div>
        )}
      </td>
    </tr>
  );

  return (
    <div data-testid="category-catalog-view" className="space-y-5 pb-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 animate-fade-in">
        <div>
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold uppercase tracking-wider">
              Governance Catalog
            </span>
          </div>
          <h1 className="text-xl font-bold tracking-tight text-ink mt-1 flex items-center gap-2">
            <Tags className="w-5 h-5 text-amber-600" />
            <span>Category Catalog &amp; Default Risks</span>
          </h1>
          <p className="text-xs text-zinc-500 mt-0.5">
            Manage hierarchical task categories, inherited risk defaults, and category audit history.
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {isAdmin && (
            <>
              <label className="inline-flex items-center gap-1.5 text-xs text-ink cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeInactive}
                  onChange={(e) => setIncludeInactive(e.target.checked)}
                  className="rounded border-line"
                />
                <span>Include Inactive</span>
              </label>
              <button
                type="button"
                onClick={() => openCreateModal('')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-semibold shadow-sm press-fx"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Category</span>
              </button>
            </>
          )}
        </div>
      </div>

      <div className="bg-surface border border-line rounded-3xl p-4 shadow-card animate-card-in stagger-1">
        {isLoading ? (
          <div className="py-8 flex items-center justify-center gap-2 text-xs text-ink-subtle font-mono">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>Loading category tree...</span>
          </div>
        ) : error ? (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        ) : tree.length === 0 ? (
          <p className="py-8 text-center text-xs text-ink-subtle">No categories found.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-canvas text-ink-subtle text-[11px] font-semibold border-y border-line">
                  <th className="py-2.5 px-3">Code</th>
                  <th className="py-2.5 px-3">Name</th>
                  <th className="py-2.5 px-3">Effective Risk</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/60">
                {tree.map((parent) => (
                  <React.Fragment key={parent.code}>
                    {renderCategoryRow(parent, false)}
                    {parent.children.map((child) => renderCategoryRow(child, true))}
                  </React.Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Audit Trail Panel */}
      {auditCode && (
        <div
          data-testid="category-audit-panel"
          className="bg-surface border border-line rounded-3xl p-4 shadow-card space-y-3 animate-card-in"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold text-ink uppercase tracking-wider">
              Audit Trail — {auditCode}
            </h3>
            <button
              type="button"
              onClick={() => setAuditCode(null)}
              aria-label="Close audit trail"
              className="p-1 rounded-lg hover:bg-canvas text-ink-subtle"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          {isLoadingAudit ? (
            <div className="py-4 flex items-center gap-2 text-xs text-ink-subtle font-mono">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Loading audit events...</span>
            </div>
          ) : auditEvents.length === 0 ? (
            <p className="text-xs text-ink-subtle">No audit events recorded for {auditCode}.</p>
          ) : (
            <div className="space-y-2">
              {auditEvents.map((ev) => (
                <div
                  key={ev.id}
                  className="p-3 rounded-xl bg-canvas border border-line text-xs flex flex-wrap items-center justify-between gap-2"
                >
                  <div>
                    <span className="font-bold uppercase text-ink">{ev.event_type}</span>{' '}
                    <span className="text-ink-subtle">
                      by {ev.actor_name} ({ev.actor_role})
                    </span>
                    <div className="text-[11px] font-mono text-ink-subtle mt-0.5">
                      {JSON.stringify(ev.changes)}
                    </div>
                  </div>
                  <span className="text-[11px] font-mono text-ink-subtle">
                    {new Date(ev.created_at).toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Create / Edit Modal */}
      {isModalOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs animate-fade-in overflow-y-auto"
            role="dialog"
            aria-modal="true"
            aria-labelledby="category-modal-title"
            onClick={() => !isSaving && setIsModalOpen(false)}
          >
            <form
              onSubmit={handleSave}
              onClick={(e) => e.stopPropagation()}
              className="bg-surface border border-line rounded-3xl p-5 w-full max-w-md max-h-[90vh] overflow-y-auto shadow-xl space-y-3 my-auto"
            >
              <div className="flex items-center justify-between">
                <h3 id="category-modal-title" className="text-sm font-bold text-ink">
                  {editingCategory ? `Edit Category ${editingCategory.code}` : 'Create Category'}
                </h3>
                <button
                  type="button"
                  disabled={isSaving}
                  aria-label="Close category modal"
                  onClick={() => setIsModalOpen(false)}
                  className="p-1 rounded-lg hover:bg-canvas text-ink-subtle disabled:opacity-50"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-2.5 text-xs">
                <div>
                  <label htmlFor="cat-code-input" className="block font-semibold text-ink mb-1">Code *</label>
                  <input
                    id="cat-code-input"
                    type="text"
                    value={code}
                    disabled={Boolean(editingCategory)}
                    onChange={(e) => setCode(e.target.value.toUpperCase())}
                    placeholder="PRN-THERMAL"
                    className="w-full px-2.5 py-1.5 rounded-xl bg-canvas border border-line font-mono disabled:opacity-60"
                  />
                </div>
                <div>
                  <label htmlFor="cat-name-input" className="block font-semibold text-ink mb-1">Name *</label>
                  <input
                    id="cat-name-input"
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Thermal Receipt Printer"
                    className="w-full px-2.5 py-1.5 rounded-xl bg-canvas border border-line"
                  />
                </div>
                <div>
                  <label htmlFor="cat-parent-select" className="block font-semibold text-ink mb-1">Parent Category</label>
                  <select
                    id="cat-parent-select"
                    aria-label="Parent Category"
                    value={parentCode}
                    onChange={(e) => setParentCode(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-xl bg-canvas border border-line"
                  >
                    <option value="">None (Top-Level Category)</option>
                    {tree
                      .filter((p) => p.code !== editingCategory?.code)
                      .map((p) => (
                        <option key={p.code} value={p.code}>
                          {p.code} — {p.name}
                        </option>
                      ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="cat-risk-select" className="block font-semibold text-ink mb-1">Default Risk</label>
                  <select
                    id="cat-risk-select"
                    aria-label="Default Risk"
                    value={defaultRisk}
                    onChange={(e) => setDefaultRisk(e.target.value as RiskLevel | '')}
                    className="w-full px-2.5 py-1.5 rounded-xl bg-canvas border border-line"
                  >
                    <option value="">None (Inherit from Parent)</option>
                    <option value="Low">Low</option>
                    <option value="Medium">Medium</option>
                    <option value="High">High</option>
                    <option value="Critical">Critical</option>
                  </select>
                </div>
                {editingCategory && (
                  <label className="inline-flex items-center gap-2 cursor-pointer pt-1">
                    <input
                      type="checkbox"
                      checked={isActive}
                      onChange={(e) => setIsActive(e.target.checked)}
                      className="rounded border-line"
                    />
                    <span>Active Category</span>
                  </label>
                )}
              </div>

              {formError && <p className="text-xs text-rose-600 font-medium">{formError}</p>}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => setIsModalOpen(false)}
                  className="px-3.5 py-1.5 rounded-xl border border-line text-xs font-semibold disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="px-4 py-1.5 rounded-xl bg-zinc-900 dark:bg-orange-500 text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
                >
                  {isSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{editingCategory ? 'Save Changes' : 'Create Category'}</span>
                </button>
              </div>
            </form>
          </div>,
          document.body
        )}
    </div>
  );
};
