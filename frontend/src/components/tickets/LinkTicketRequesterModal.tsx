import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, CheckCircle2, Link2, Loader2, Search, X } from 'lucide-react';
import {
  directoryApi,
  extractApiErrorMessage,
  ticketsApi,
  type LinkTicketRequesterOut,
} from '../../api/client';
import type { Ticket } from '../../types/ticket';
import { useAppStore } from '../../store/useAppStore';

interface LinkTargetCandidate {
  key: string;
  targetKind: 'employee' | 'requester';
  targetId: string;
  fullName: string;
  badge: string;
  identifier: string;
  email: string | null;
}

export interface LinkTicketRequesterModalProps {
  ticket: Ticket | null;
  onClose: () => void;
  onLinked?: (result: LinkTicketRequesterOut) => void;
}

export const LinkTicketRequesterModal: React.FC<LinkTicketRequesterModalProps> = ({
  ticket,
  onClose,
  onLinked,
}) => {
  const addToast = useAppStore((state) => state.addToast);

  const [query, setQuery] = useState('');
  const [candidates, setCandidates] = useState<LinkTargetCandidate[]>([]);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [batchMatchingScope, setBatchMatchingScope] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const seqRef = useRef(0);

  const runSearch = useCallback(async (searchText: string) => {
    const seq = ++seqRef.current;
    const trimmed = searchText.trim();
    setIsSearching(true);
    setErrorMsg(null);

    try {
      const lookUpEmployeeToo =
        Boolean(trimmed) && (/^[0-9]{1,50}$/.test(trimmed) || trimmed.includes('@'));

      const [reqResult, empResult] = await Promise.allSettled([
        directoryApi.listRequesters({ q: trimmed || undefined, limit: 20 }),
        lookUpEmployeeToo ? directoryApi.lookupEmployee(trimmed) : Promise.resolve(null),
      ]);

      if (seq !== seqRef.current) return;

      const list: LinkTargetCandidate[] = [];
      const seenEmpIds = new Set<string>();

      if (empResult.status === 'fulfilled' && empResult.value) {
        const emp = empResult.value;
        seenEmpIds.add(emp.id);
        list.push({
          key: `employee:${emp.id}`,
          targetKind: 'employee',
          targetId: emp.id,
          fullName: emp.full_name,
          badge: 'Employee',
          identifier: `HR #${emp.employee_id}`,
          email: emp.email ?? null,
        });
      }

      if (reqResult.status === 'fulfilled' && Array.isArray(reqResult.value)) {
        for (const req of reqResult.value) {
          if (req.employee_record_id && seenEmpIds.has(req.employee_record_id)) {
            continue;
          }
          list.push({
            key: `requester:${req.id}`,
            targetKind: 'requester',
            targetId: req.id,
            fullName: req.full_name,
            badge: req.requester_type === 'nonemployee' ? 'NE Non-Employee' : 'Employee Profile',
            identifier: req.external_ref || (req.requester_type === 'nonemployee' ? 'NE' : 'Linked'),
            email: req.email ?? null,
          });
        }
      }

      setCandidates(list);
      setSelectedKey((prev) =>
        prev && list.some((c) => c.key === prev) ? prev : (list[0]?.key ?? null)
      );
    } catch (err: unknown) {
      if (seq !== seqRef.current) return;
      setErrorMsg(extractApiErrorMessage(err, 'Failed to search requester directory.'));
    } finally {
      if (seq === seqRef.current) {
        setIsSearching(false);
      }
    }
  }, []);

  useEffect(() => {
    if (ticket) {
      const initial = ticket.requestor?.trim() || '';
      setQuery(initial);
      setSelectedKey(null);
      setBatchMatchingScope(false);
      setErrorMsg(null);
      runSearch(initial);
    }
  }, [ticket, runSearch]);

  if (!ticket) return null;
  if (typeof document === 'undefined') return null;

  const selectedCandidate = candidates.find((c) => c.key === selectedKey) ?? null;

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCandidate) {
      setErrorMsg('Select a verified employee or NE requester profile first.');
      return;
    }

    setIsSubmitting(true);
    setErrorMsg(null);
    try {
      const result = await ticketsApi.linkRequester({
        ticket_id: ticket.id,
        target_kind: selectedCandidate.targetKind,
        target_id: selectedCandidate.targetId,
        batch_matching_scope: batchMatchingScope,
      });
      addToast(
        'Requester Linked',
        `Linked ${result.linked_count} ticket(s) to ${result.requester_name}.`,
        'success'
      );
      onLinked?.(result);
      onClose();
    } catch (err: unknown) {
      setErrorMsg(extractApiErrorMessage(err, 'Failed to link requester to ticket.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm overflow-y-auto animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="link-requester-modal-title"
    >
      <div className="bg-surface rounded-3xl w-full max-w-lg p-6 shadow-2xl border border-line space-y-4">
        <div className="flex items-start justify-between border-b border-line pb-3">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-orange-100 dark:bg-orange-950/60 text-orange-600 dark:text-orange-400">
              <Link2 className="w-5 h-5" />
            </div>
            <div>
              <h3 id="link-requester-modal-title" className="text-base font-bold text-ink">
                Link Historical Ticket to Requester
              </h3>
              <p className="text-xs text-ink-subtle">
                {ticket.ticketCode} · Unlinked name: <strong>{ticket.requestor}</strong>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Close modal"
            className="p-1.5 rounded-xl text-ink-faint hover:text-ink hover:bg-line-subtle transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-3 rounded-2xl bg-canvas border border-line text-xs text-ink-subtle">
          Scope: <strong className="text-ink">{ticket.company}</strong> · {ticket.location} · {ticket.department}
        </div>

        <form onSubmit={handleConfirm} className="space-y-4 text-xs">
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-ink-faint absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search HR ID, NE-0001, name, or email..."
                className="w-full pl-8 pr-3 py-2 bg-canvas border border-line rounded-xl text-xs text-ink placeholder:text-ink-faint focus:outline-none focus:border-orange-500"
              />
            </div>
            <button
              type="button"
              onClick={() => runSearch(query)}
              disabled={isSearching}
              className="px-3.5 py-2 rounded-xl bg-zinc-900 dark:bg-zinc-800 hover:bg-zinc-800 text-white font-bold inline-flex items-center gap-1.5"
            >
              {isSearching && <Loader2 className="w-3 h-3 animate-spin" />}
              <span>Find</span>
            </button>
          </div>

          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="max-h-56 overflow-y-auto space-y-2 border border-line rounded-2xl p-2.5 bg-canvas">
            {isSearching ? (
              <div className="py-6 text-center text-ink-subtle flex items-center justify-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin text-orange-500" />
                <span>Searching directory...</span>
              </div>
            ) : candidates.length === 0 ? (
              <p className="py-6 text-center text-ink-subtle">
                No matching employee or NE requester found. Try numeric HR ID, NE ref, or name.
              </p>
            ) : (
              candidates.map((cand) => {
                const isSelected = cand.key === selectedKey;
                return (
                  <button
                    key={cand.key}
                    type="button"
                    onClick={() => setSelectedKey(cand.key)}
                    className={`w-full text-left p-2.5 rounded-xl border transition-colors flex items-center justify-between gap-2 ${
                      isSelected
                        ? 'bg-orange-50 dark:bg-orange-950/30 border-orange-500 text-ink'
                        : 'bg-surface border-line hover:border-orange-300'
                    }`}
                  >
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-ink">{cand.fullName}</span>
                        <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-zinc-900 dark:bg-zinc-800 text-white">
                          {cand.identifier}
                        </span>
                      </div>
                      <p className="text-[11px] text-ink-subtle">
                        {cand.badge} · {cand.email || 'Missing email'}
                      </p>
                    </div>
                    {isSelected && <CheckCircle2 className="w-4 h-4 text-orange-600 shrink-0" />}
                  </button>
                );
              })
            )}
          </div>

          <label className="flex items-start gap-2.5 p-3 rounded-2xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-700/60 cursor-pointer">
            <input
              type="checkbox"
              checked={batchMatchingScope}
              onChange={(e) => setBatchMatchingScope(e.target.checked)}
              className="mt-0.5 rounded border-amber-400 text-orange-600 focus:ring-orange-500"
            />
            <span className="text-xs text-amber-950 dark:text-amber-100">
              <strong>Also batch-link matching unlinked tickets</strong> with the same requester name (
              <code>{ticket.requestor}</code>), company, location, and department.
            </span>
          </label>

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
              disabled={isSubmitting || !selectedCandidate}
              className="px-4 py-2 rounded-xl bg-orange-600 hover:bg-orange-700 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5"
            >
              {isSubmitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Link2 className="w-3.5 h-3.5" />}
              <span>{isSubmitting ? 'Linking...' : 'Link Requester'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
};
