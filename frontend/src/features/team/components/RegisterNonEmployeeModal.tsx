import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { X, UserPlus, AlertCircle, Building2, Briefcase, Loader2 } from 'lucide-react';
import { useAppStore } from '../../../store/useAppStore';
import { directoryApi, type NonEmployeeRequesterCreateInput } from '../../../api/client';
import { normalizeApiError } from '../../../utils/errorUtils';
import { formatPersonNameLastFirst } from '../../../utils/nameFormat';
import { DuplicateNameWarning } from '../../../components/common/DuplicateNameWarning';

interface RegisterNonEmployeeModalProps {
  isOpen: boolean;
  onClose: () => void;
  onRegistered?: (fullName: string, externalRef?: string | null) => void;
}

export const RegisterNonEmployeeModal: React.FC<RegisterNonEmployeeModalProps> = ({
  isOpen,
  onClose,
  onRegistered,
}) => {
  const serverDictionaries = useAppStore((state) => state.serverDictionaries);
  const fetchDictionaries = useAppStore((state) => state.fetchDictionaries);

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [companyId, setCompanyId] = useState('');
  const [locationId, setLocationId] = useState('');
  const [deptId, setDeptId] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (isOpen && !serverDictionaries) {
      void fetchDictionaries();
    }
  }, [isOpen, serverDictionaries, fetchDictionaries]);

  const validDepartments = useMemo(() => {
    if (!serverDictionaries) return [];
    const allowedIds = serverDictionaries.location_departments
      .filter((ld) => ld.location_id === locationId)
      .map((ld) => ld.department_id);
    if (allowedIds.length === 0) return serverDictionaries.departments;
    return serverDictionaries.departments.filter((d) => allowedIds.includes(d.id));
  }, [serverDictionaries, locationId]);

  useEffect(() => {
    if (isOpen && serverDictionaries) {
      if (!companyId && serverDictionaries.companies.length > 0) {
        setCompanyId(serverDictionaries.companies[0].id);
      }
      if (!locationId && serverDictionaries.locations.length > 0) {
        setLocationId(serverDictionaries.locations[0].id);
      }
    }
  }, [isOpen, serverDictionaries, companyId, locationId]);

  useEffect(() => {
    if (validDepartments.length > 0 && !validDepartments.some((d) => d.id === deptId)) {
      setDeptId(validDepartments[0].id);
    }
  }, [validDepartments, deptId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const cleanName = formatPersonNameLastFirst(fullName);
    const cleanEmail = email.trim().toLowerCase();

    if (!cleanName) {
      setFormError('Full name is required.');
      return;
    }
    if (!companyId || !locationId || !deptId) {
      setFormError('Please wait for organization dictionaries to load.');
      return;
    }

    const payload: NonEmployeeRequesterCreateInput = {
      full_name: cleanName,
      email: cleanEmail || null,
      company_id: companyId,
      location_id: locationId,
      department_id: deptId,
    };

    setIsSubmitting(true);
    try {
      const created = await directoryApi.registerNonEmployeeRequester(payload);
      setFullName('');
      setEmail('');
      setFormError(null);
      onRegistered?.(created.full_name, created.external_ref);
      onClose();
    } catch (err) {
      setFormError(normalizeApiError(err, 'Could not register non-employee requester.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isOpen || typeof document === 'undefined') return null;

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-fade-in">
      <div className="fixed inset-0" onClick={isSubmitting ? undefined : onClose} aria-hidden="true" />
      <div className="relative z-10 w-full max-w-md bg-white border border-[#ECEEF2] rounded-3xl shadow-2xl overflow-hidden p-6 space-y-4 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between border-b border-[#ECEEF2] pb-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-orange-500/15 text-orange-500 flex items-center justify-center shadow-xs">
              <UserPlus className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-ink">Register Non-Employee (NE)</h3>
              <p className="text-[11px] text-zinc-400">Creates a part-time or contractor requester with an NE-ID.</p>
            </div>
          </div>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-700 hover:bg-zinc-100 transition-colors disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {formError && (
          <div className="p-3 bg-rose-50 border border-rose-200 rounded-2xl flex items-start gap-2.5 text-xs text-rose-800">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <div className="flex-1 font-medium">{formError}</div>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5 text-xs">
          <div>
            <label className="font-semibold text-zinc-700 block mb-1">
              Full Name <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              required
              placeholder="e.g. Bautista, Elena R."
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              onBlur={() => setFullName((prev) => formatPersonNameLastFirst(prev))}
              className="w-full px-3 py-2 bg-[#F8F9FA] border border-[#ECEEF2] rounded-xl text-xs text-ink focus:outline-none focus:border-orange-500"
            />
          </div>

          <DuplicateNameWarning fullName={fullName} locationId={locationId} departmentId={deptId} />

          <div>
            <label className="font-semibold text-zinc-700 block mb-1">
              Email Address <span className="text-zinc-400 font-normal">(Optional)</span>
            </label>
            <input
              type="email"
              placeholder="e.bautista@fivestarbus.com (leave blank if missing)"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full px-3 py-2 bg-[#F8F9FA] border border-[#ECEEF2] rounded-xl text-xs text-ink focus:outline-none focus:border-orange-500"
            />
          </div>

          <div>
            <label className="font-semibold text-zinc-700 block mb-1 flex items-center gap-1">
              <Building2 className="w-3.5 h-3.5 text-zinc-400" />
              Company
            </label>
            <select
              value={companyId}
              onChange={(e) => setCompanyId(e.target.value)}
              className="w-full px-2.5 py-2 bg-[#F8F9FA] border border-[#ECEEF2] rounded-xl text-xs text-ink focus:outline-none focus:border-orange-500"
            >
              {serverDictionaries?.companies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.code})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="font-semibold text-zinc-700 block mb-1">Location</label>
              <select
                value={locationId}
                onChange={(e) => setLocationId(e.target.value)}
                className="w-full px-2.5 py-2 bg-[#F8F9FA] border border-[#ECEEF2] rounded-xl text-xs text-ink focus:outline-none focus:border-orange-500"
              >
                {serverDictionaries?.locations.map((loc) => (
                  <option key={loc.id} value={loc.id}>
                    {loc.name} ({loc.code})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="font-semibold text-zinc-700 block mb-1 flex items-center gap-1">
                <Briefcase className="w-3.5 h-3.5 text-zinc-400" />
                Department
              </label>
              <select
                value={deptId}
                onChange={(e) => setDeptId(e.target.value)}
                className="w-full px-2.5 py-2 bg-[#F8F9FA] border border-[#ECEEF2] rounded-xl text-xs text-ink focus:outline-none focus:border-orange-500"
              >
                {validDepartments.map((dept) => (
                  <option key={dept.id} value={dept.id}>
                    {dept.name} ({dept.code})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="pt-3 border-t border-[#ECEEF2] flex items-center justify-end gap-2">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-200 font-semibold disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-4 py-2 rounded-xl bg-orange-500 hover:bg-orange-600 text-white font-bold transition-colors press-fx inline-flex items-center gap-2 disabled:opacity-60"
            >
              {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{isSubmitting ? 'Registering...' : 'Register Non-Employee'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
};
