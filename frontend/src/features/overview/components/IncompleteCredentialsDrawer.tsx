import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, CheckCircle2, Loader2, Mail, Search, X } from 'lucide-react';
import {
    directoryApi,
    extractApiErrorMessage,
    type IncompleteEmailRecordOut,
} from '../../../api/client';
import { useAppStore } from '../../../store/useAppStore';

export interface IncompleteCredentialsDrawerProps {
    isOpen: boolean;
    onClose: () => void;
    onCompleted?: () => void;
}

export const IncompleteCredentialsDrawer: React.FC<IncompleteCredentialsDrawerProps> = ({
    isOpen,
    onClose,
    onCompleted,
}) => {
    const addToast = useAppStore((state) => state.addToast);

    const [kindFilter, setKindFilter] = useState<'all' | 'employee' | 'nonemployee'>('all');
    const [searchQuery, setSearchQuery] = useState('');
    const [records, setRecords] = useState<IncompleteEmailRecordOut[]>([]);
    const [isLoading, setIsLoading] = useState(false);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [emailDrafts, setEmailDrafts] = useState<Record<string, string>>({});
    const [rowErrors, setRowErrors] = useState<Record<string, string>>({});
    const [savingKey, setSavingKey] = useState<string | null>(null);

    const seqRef = useRef(0);

    const loadRecords = useCallback(async () => {
    if (!isOpen) return;
    const seq = ++seqRef.current;
    setIsLoading(true);
    setLoadError(null);
    try {
        const data = await directoryApi.listIncompleteEmails({
        kind: kindFilter,
        q: searchQuery.trim() || undefined,
        offset: 0,
        limit: 100,
        });
        if (seq !== seqRef.current) return;
        setRecords(Array.isArray(data) ? data : []);
    } catch (err: unknown) {
        if (seq !== seqRef.current) return;
        setLoadError(extractApiErrorMessage(err, 'Failed to load incomplete email records.'));
    } finally {
        if (seq === seqRef.current) {
        setIsLoading(false);
        }
    }
    }, [isOpen, kindFilter, searchQuery]);

    useEffect(() => {
    if (isOpen) {
        loadRecords();
    }
    }, [isOpen, loadRecords]);

    if (!isOpen) return null;
    if (typeof document === 'undefined') return null;

    const handleSaveEmail = async (rec: IncompleteEmailRecordOut) => {
    const rowKey = `${rec.kind}:${rec.record_id}`;
    const rawEmail = (emailDrafts[rowKey] || '').trim().toLowerCase();

    if (!rawEmail || !rawEmail.includes('@')) {
        setRowErrors((prev) => ({
        ...prev,
        [rowKey]: 'Enter a valid email address.',
        }));
        return;
    }

    setRowErrors((prev) => {
        const next = { ...prev };
        delete next[rowKey];
        return next;
    });
    setSavingKey(rowKey);

    try {
        await directoryApi.completeEmail({
        kind: rec.kind,
        record_id: rec.record_id,
        email: rawEmail,
        });
        setRecords((prev) =>
        prev.filter((item) => !(item.kind === rec.kind && item.record_id === rec.record_id))
        );
        setEmailDrafts((prev) => {
        const next = { ...prev };
        delete next[rowKey];
        return next;
        });
        addToast('Email Saved', `${rec.full_name} can now use email verification & closure links.`, 'success');
        onCompleted?.();
    } catch (err: unknown) {
        const msg = extractApiErrorMessage(err, 'Failed to save email.');
        setRowErrors((prev) => ({ ...prev, [rowKey]: msg }));
    } finally {
        setSavingKey(null);
    }
    };

    return createPortal(
    <div
        className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-sm animate-fade-in"
        role="dialog"
        aria-modal="true"
        aria-labelledby="incomplete-credentials-drawer-title"
    >
        <div className="bg-surface w-full max-w-2xl h-full shadow-2xl border-l border-line flex flex-col">
        <div className="p-5 border-b border-line flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-amber-100 dark:bg-amber-900/50 text-amber-700 dark:text-amber-300">
                <Mail className="w-5 h-5" />
            </div>
            <div>
                <h3 id="incomplete-credentials-drawer-title" className="text-base font-bold text-ink">
                Complete Missing Directory Emails
                </h3>
                <p className="text-xs text-ink-subtle">
                Fill blank emails from imported records so requesters can receive closure links &amp; match on /report.
                </p>
            </div>
            </div>
            <button
            type="button"
            onClick={onClose}
            aria-label="Close drawer"
            className="p-1.5 rounded-xl text-ink-faint hover:text-ink hover:bg-line-subtle transition-colors"
            >
            <X className="w-4 h-4" />
            </button>
        </div>

        <div className="px-5 py-3 border-b border-line bg-canvas flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-surface border border-line">
            {([
                { id: 'all', label: 'All' },
                { id: 'employee', label: 'Employees' },
                { id: 'nonemployee', label: 'Non-Employees (NE)' },
            ] as const).map((tab) => (
                <button
                key={tab.id}
                type="button"
                onClick={() => setKindFilter(tab.id)}
                className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-colors ${
                    kindFilter === tab.id
                    ? 'bg-orange-500 text-white'
                    : 'text-ink-subtle hover:text-ink'
                }`}
                >
                {tab.label}
                </button>
            ))}
            </div>

            <div className="relative flex-1 sm:max-w-xs">
            <Search className="w-3.5 h-3.5 text-ink-faint absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search name or ID / NE ref..."
                className="w-full pl-8 pr-3 py-1.5 bg-surface border border-line rounded-xl text-xs text-ink placeholder:text-ink-faint focus:outline-none
                focus:border-orange-500"
            />
            </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-3">
            {isLoading ? (
            <div className="py-12 text-center space-y-2">
                <Loader2 className="w-6 h-6 animate-spin text-orange-500 mx-auto" />
                <p className="text-xs font-semibold text-ink-subtle">Loading incomplete records...</p>
            </div>
            ) : loadError ? (
            <div className="p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 text-xs text-rose-700 dark:text-rose-300 flex items-center justify-between gap-2">
                <span className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                {loadError}
                </span>
                <button
                type="button"
                onClick={loadRecords}
                className="px-3 py-1 rounded-lg bg-rose-600 text-white font-bold"
                >
                Retry
                </button>
            </div>
            ) : records.length === 0 ? (
            <div className="py-12 text-center space-y-2">
                <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto" />
                <p className="text-sm font-bold text-ink">No missing emails found</p>
                <p className="text-xs text-ink-subtle">All matching directory profiles already have email addresses.</p>
            </div>
            ) : (
            records.map((rec) => {
                const rowKey = `${rec.kind}:${rec.record_id}`;
                const isSaving = savingKey === rowKey;
                return (
                <div
                    key={rowKey}
                    className="p-3.5 rounded-2xl border border-line bg-surface space-y-2.5 shadow-2xs"
                >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                        <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                            rec.kind === 'employee'
                            ? 'bg-zinc-900 dark:bg-zinc-800 text-white'
                            : 'bg-amber-100 dark:bg-amber-900/50 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-700/60'
                        }`}
                        >
                        {rec.kind === 'employee' ? 'Employee' : 'NE'}
                        </span>
                        <span className="font-mono text-xs font-bold text-ink">
                        {rec.identifier || 'No ID'}
                        </span>
                        <span className="text-xs font-bold text-ink">{rec.full_name}</span>
                    </div>
                    <span className="text-[11px] text-ink-subtle">
                        {[rec.company_name, rec.location_name, rec.department_name].filter(Boolean).join(' · ')}
                    </span>
                    </div>

                    <div className="flex items-center gap-2">
                    <input
                        type="email"
                        aria-label={`Email for ${rec.full_name}`}
                        placeholder="name@fivestarbus.com"
                        value={emailDrafts[rowKey] ?? ''}
                        onChange={(e) =>
                        setEmailDrafts((prev) => ({ ...prev, [rowKey]: e.target.value }))
                        }
                        disabled={isSaving}
                        className="flex-1 px-3 py-1.5 bg-canvas border border-line rounded-xl text-xs text-ink placeholder:text-ink-faint focus:outline-none
                        focus:border-orange-500"
                    />
                    <button
                        type="button"
                        disabled={isSaving}
                        onClick={() => handleSaveEmail(rec)}
                        className="px-3.5 py-1.5 rounded-xl bg-orange-600 hover:bg-orange-700 disabled:opacity-50 text-white text-xs font-bold
                        inline-flex items-center gap-1.5 transition-colors"
                    >
                        {isSaving && <Loader2 className="w-3 h-3 animate-spin" />}
                        <span>Save Email</span>
                    </button>
                    </div>

                    {rowErrors[rowKey] && (
                    <p className="text-[11px] text-rose-600 font-medium">{rowErrors[rowKey]}</p>
                    )}
                </div>
                );
            })
            )}
        </div>
        </div>
    </div>,
    document.body
    );
};