import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, ArrowUpRight, Loader2, UserCheck, X } from 'lucide-react';
import type {
    PromoteRequesterInput,
    PromoteRequesterOut,
    RequesterItem,
} from '../../../api/client';
import { useAppStore } from '../../../store/useAppStore';
import { formatPersonNameLastFirst } from '../../../utils/nameFormat';

export interface PromoteRequesterModalProps {
    isOpen: boolean;
    onClose: () => void;
    requester: RequesterItem | null;
    onSubmit: (
    requesterId: string,
    payload: PromoteRequesterInput
    ) => Promise<PromoteRequesterOut | null>;
}

export const PromoteRequesterModal: React.FC<PromoteRequesterModalProps> = ({
    isOpen,
    onClose,
    requester,
    onSubmit,
}) => {
    const serverDictionaries = useAppStore((state) => state.serverDictionaries);
    const fetchDictionaries = useAppStore((state) => state.fetchDictionaries);

    const [empId, setEmpId] = useState('');
    const [fullName, setFullName] = useState('');
    const [email, setEmail] = useState('');
    const [companyId, setCompanyId] = useState('');
    const [locationId, setLocationId] = useState('');
    const [deptId, setDeptId] = useState('');
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [formError, setFormError] = useState<string | null>(null);

    useEffect(() => {
    if (isOpen && !serverDictionaries) {
        fetchDictionaries();
    }
    }, [isOpen, serverDictionaries, fetchDictionaries]);

    useEffect(() => {
    if (isOpen && requester) {
        setEmpId('');
        setFullName(requester.full_name || '');
        setEmail(requester.email || '');
        setCompanyId(requester.company_id || '');
        setLocationId(requester.location_id || '');
        setDeptId(requester.department_id || '');
        setFormError(null);
    }
    }, [isOpen, requester]);

    const validDepartments = useMemo(() => {
    if (!serverDictionaries) return [];
    if (!locationId) return serverDictionaries.departments;
    const allowedDeptIds = new Set(
        serverDictionaries.location_departments
        .filter((ld) => ld.location_id === locationId)
        .map((ld) => ld.department_id)
    );
    const filtered = serverDictionaries.departments.filter((d) => allowedDeptIds.has(d.id));
    return filtered.length > 0 ? filtered : serverDictionaries.departments;
    }, [serverDictionaries, locationId]);

    useEffect(() => {
    if (validDepartments.length > 0 && !validDepartments.some((d) => d.id === deptId)) {
        setDeptId(validDepartments[0].id);
    }
    }, [validDepartments, deptId]);

    if (!isOpen || !requester) return null;
    if (typeof document === 'undefined') return null;

    const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const cleanEmpId = empId.trim();
    const cleanName = formatPersonNameLastFirst(fullName);
    const cleanEmail = email.trim().toLowerCase();

    if (!/^[0-9]{1,50}$/.test(cleanEmpId)) {
        setFormError('New HR Employee ID must contain 1-50 digits only.');
        return;
    }
    if (!cleanName || cleanName.length < 2) {
        setFormError('Full name must be at least 2 characters.');
        return;
    }
    if (cleanEmail && !cleanEmail.includes('@')) {
        setFormError('Please enter a valid email address or leave blank.');
        return;
    }

    setIsSubmitting(true);
    try {
        const payload: PromoteRequesterInput = {
        employee_id: cleanEmpId,
        full_name: cleanName,
        company_id: companyId || requester.company_id,
        location_id: locationId || requester.location_id,
        department_id: deptId || requester.department_id,
        };
        if (cleanEmail) {
        payload.email = cleanEmail;
        }

        const result = await onSubmit(requester.id, payload);
        if (result) {
        onClose();
        } else {
        setFormError('Promotion failed. Check that the HR Employee ID and email are unique.');
        }
    } catch (err: unknown) {
        setFormError(err instanceof Error ? err.message : 'Failed to promote requester.');
    } finally {
        setIsSubmitting(false);
    }
    };

    return createPortal(
    <div
        className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm overflow-y-auto animate-fade-in"
        role="dialog"
        aria-modal="true"
        aria-labelledby="promote-requester-modal-title"
    >
        <div className="bg-surface rounded-3xl w-full max-w-lg p-6 shadow-2xl border border-line space-y-5 animate-scale-in">
        <div className="flex items-start justify-between border-b border-line pb-3">
            <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-orange-100 dark:bg-orange-950/60 text-orange-600 dark:text-orange-400">
                <UserCheck className="w-5 h-5" />
            </div>
            <div>
                <h3 id="promote-requester-modal-title" className="text-base font-bold text-ink">
                Promote Non-Employee to Regular Employee
                </h3>
                <p className="text-xs text-ink-subtle">
                Link lifetime history from {requester.external_ref || 'NE'} to an HR Employee ID
                </p>
            </div>
            </div>
            <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="p-1.5 rounded-xl text-ink-faint hover:text-ink hover:bg-line-subtle transition-colors"
            aria-label="Close modal"
            >
            <X className="w-4 h-4" />
            </button>
        </div>

        <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-700/60 text-xs text-amber-900 dark:text-amber-100 space-y-1">
            <p className="font-bold">What regularization does:</p>
            <p>
            Keeps the existing requester profile UUID, preserves <code>{requester.external_ref || 'NE'}</code> as
            archive reference, backfills the new HR Employee ID onto past tickets, and switches kiosk login to the HR ID.
            </p>
        </div>

        {formError && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
            <span>{formError}</span>
            </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4 text-xs">
            <div>
            <label className="font-semibold text-ink-muted block mb-1">
                New HR Employee ID Number <span className="text-rose-500">*</span>
            </label>
            <input
                type="text"
                inputMode="numeric"
                required
                placeholder="e.g. 2048 or 001042"
                value={empId}
                onChange={(e) => setEmpId(e.target.value)}
                disabled={isSubmitting}
                className="w-full px-3 py-2 bg-canvas border border-line rounded-xl font-mono text-xs text-ink placeholder:text-ink-faint focus:outline-none
                focus:border-orange-500"
            />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
                <label className="font-semibold text-ink-muted block mb-1">Full Name</label>
                <input
                type="text"
                required
                placeholder="e.g. Reyes, Alex"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                onBlur={() => setFullName((prev) => formatPersonNameLastFirst(prev))}
                disabled={isSubmitting}
                className="w-full px-3 py-2 bg-canvas border border-line rounded-xl text-xs text-ink focus:outline-none
                focus:border-orange-500"
                />
            </div>

            <div>
                <label className="font-semibold text-ink-muted block mb-1">
                Email Address <span className="text-ink-faint font-normal">(Optional)</span>
                </label>
                <input
                type="email"
                placeholder="employee@fivestarbus.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={isSubmitting}
                className="w-full px-3 py-2 bg-canvas border border-line rounded-xl text-xs text-ink placeholder:text-ink-faint focus:outline-none
                focus:border-orange-500"
                />
            </div>
            </div>

            {serverDictionaries && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                <label className="font-semibold text-ink-muted block mb-1">Company</label>
                <select
                    value={companyId}
                    onChange={(e) => setCompanyId(e.target.value)}
                    disabled={isSubmitting}
                    className="w-full px-3 py-2 bg-canvas border border-line rounded-xl text-xs text-ink focus:outline-none
                    focus:border-orange-500"
                >
                    {serverDictionaries.companies.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                </select>
                </div>

                <div>
                <label className="font-semibold text-ink-muted block mb-1">Location</label>
                <select
                    value={locationId}
                    onChange={(e) => setLocationId(e.target.value)}
                    disabled={isSubmitting}
                    className="w-full px-3 py-2 bg-canvas border border-line rounded-xl text-xs text-ink focus:outline-none
                    focus:border-orange-500"
                >
                    {serverDictionaries.locations.map((l) => (
                    <option key={l.id} value={l.id}>{l.name}</option>
                    ))}
                </select>
                </div>

                <div>
                <label className="font-semibold text-ink-muted block mb-1">Department</label>
                <select
                    value={deptId}
                    onChange={(e) => setDeptId(e.target.value)}
                    disabled={isSubmitting}
                    className="w-full px-3 py-2 bg-canvas border border-line rounded-xl text-xs text-ink focus:outline-none
                    focus:border-orange-500"
                >
                    {validDepartments.map((d) => (
                    <option key={d.id} value={d.id}>{d.name}</option>
                    ))}
                </select>
                </div>
            </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-line">
            <button
                type="button"
                onClick={onClose}
                disabled={isSubmitting}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-ink-subtle hover:text-ink hover:bg-line-subtle transition-colors"
            >
                Cancel
            </button>
            <button
                type="submit"
                disabled={isSubmitting}
                className="px-4 py-2 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold inline-flex items-center gap-1.5
                shadow-sm transition-colors disabled:opacity-50"
            >
                {isSubmitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ArrowUpRight className="w-3.5 h-3.5" />}
                <span>{isSubmitting ? 'Promoting...' : 'Promote to Regular Employee'}</span>
            </button>
            </div>
        </form>
        </div>
    </div>,
    document.body
    );
};