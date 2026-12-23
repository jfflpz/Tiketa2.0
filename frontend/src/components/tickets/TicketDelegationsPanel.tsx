import React, { useEffect, useRef, useState } from 'react';
import { Users, Plus, Trash2, ShieldCheck, Eye, Clock, Loader2 } from 'lucide-react';
import { directoryApi, type RequesterItem } from '../../api/client';
import { getOrCreateKioskSessionId } from '../../utils/session';
import { useAppStore } from '../../store/useAppStore';

export interface TicketDelegationsPanelProps {
  ticketId: string;
  canManage: boolean;
  compact?: boolean;
}

const EMPTY_DELEGATIONS: never[] = [];

export const TicketDelegationsPanel: React.FC<TicketDelegationsPanelProps> = ({
  ticketId,
  canManage,
  compact = false,
}) => {
  const delegations = useAppStore(
    (state) => state.ticketDelegations[ticketId] ?? EMPTY_DELEGATIONS
  );
  const currentUser = useAppStore((state) => state.currentUser);
  const employeeMatchToken = useAppStore((state) => state.employeeMatchToken);
  const fetchTicketDelegations = useAppStore((state) => state.fetchTicketDelegations);
  const grantTicketDelegation = useAppStore((state) => state.grantTicketDelegation);
  const revokeTicketDelegation = useAppStore((state) => state.revokeTicketDelegation);

  const [isLoading, setIsLoading] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [showGrantForm, setShowGrantForm] = useState(false);

  const [delegateEmpNum, setDelegateEmpNum] = useState('');
  const [delegatePreview, setDelegatePreview] = useState<{
    name: string;
    scope: string;
    kind: 'employee' | 'nonemployee';
    refValue?: string;
  } | null>(null);
  const [nonEmpMatches, setNonEmpMatches] = useState<RequesterItem[]>([]);
  const [selectedNonEmp, setSelectedNonEmp] = useState<RequesterItem | null>(null);
  const [isLookingUpDelegate, setIsLookingUpDelegate] = useState(false);
  const [delegateLookupError, setDelegateLookupError] = useState<string | null>(null);
  const lookupSeqRef = useRef(0);
  const [canTrack, setCanTrack] = useState(true);
  const [canConfirm, setCanConfirm] = useState(false);
  const [expiresAt, setExpiresAt] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    const seq = ++lookupSeqRef.current;
    setDelegatePreview(null);
    setNonEmpMatches([]);
    setDelegateLookupError(null);
    const raw = delegateEmpNum.trim();
    const cleanDigits = raw.replace(/^FS-/i, '');
    const isNumericEmployee = /^[0-9]{1,50}$/.test(cleanDigits);
    const isNonEmpSearch = Boolean(currentUser && raw.length >= 2 && !isNumericEmployee);
    if (!showGrantForm || (!isNumericEmployee && !isNonEmpSearch)) {
      setIsLookingUpDelegate(false);
      return;
    }
    if (!currentUser && !employeeMatchToken) {
      setIsLookingUpDelegate(false);
      return;
    }
    let cancelled = false;
    setIsLookingUpDelegate(true);
    const timer = window.setTimeout(async () => {
      try {
        if (isNonEmpSearch) {
          const rows = await directoryApi.listRequesters({
            requester_type: 'nonemployee',
            q: raw,
            limit: 10,
          });
          if (cancelled || seq !== lookupSeqRef.current) return;
          const activeWithRef = rows.filter((r) => r.is_active && r.external_ref);
          const exact = activeWithRef.find(
            (r) => (r.external_ref || '').toUpperCase() === raw.toUpperCase()
          );
          if (exact) {
            setSelectedNonEmp(exact);
            setDelegatePreview({
              name: exact.full_name,
              scope: `Non-Employee (${exact.external_ref})`,
              kind: 'nonemployee',
              refValue: exact.external_ref || undefined,
            });
          } else if (activeWithRef.length > 0) {
            setNonEmpMatches(activeWithRef);
          } else {
            setDelegateLookupError('No active recorded non-employee matches this reference or name.');
          }
          return;
        }

        setSelectedNonEmp(null);
        if (currentUser) {
          const emp = await directoryApi.lookupEmployee(cleanDigits);
          if (cancelled || seq !== lookupSeqRef.current) return;
          if (!emp.is_active) {
            setDelegateLookupError('Employee account is inactive.');
          } else {
            setDelegatePreview({
              name: emp.full_name,
              scope: `${emp.location_name} — ${emp.department_name}`,
              kind: 'employee',
            });
          }
        } else if (employeeMatchToken) {
          const preview = await directoryApi.previewCoworker(
            { employee_id: cleanDigits, match_token: employeeMatchToken },
            getOrCreateKioskSessionId()
          );
          if (cancelled || seq !== lookupSeqRef.current) return;
          setDelegatePreview({
            name: preview.employee.full_name,
            scope: `${preview.employee.location_name} — ${preview.employee.department_name}`,
            kind: 'employee',
          });
        }
      } catch {
        if (cancelled || seq !== lookupSeqRef.current) return;
        setDelegateLookupError(
          isNonEmpSearch
            ? 'Non-employee reference not found or inactive.'
            : 'Employee ID not found or inactive.'
        );
      } finally {
        if (!cancelled && seq === lookupSeqRef.current) {
          setIsLookingUpDelegate(false);
        }
      }
    }, 300);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [delegateEmpNum, showGrantForm, currentUser, employeeMatchToken]);

  useEffect(() => {
    if (!ticketId || ticketId.startsWith('t-') || ticketId.startsWith('tracked-')) return;
    let cancelled = false;
    setIsLoading(true);
    fetchTicketDelegations(ticketId).finally(() => {
      if (!cancelled) setIsLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [ticketId, fetchTicketDelegations]);

  const handleGrant = async (e: React.FormEvent) => {
    e.preventDefault();
    const empNum = delegateEmpNum.trim();
    if (!empNum && !selectedNonEmp) {
      setFormError('Delegate Employee ID or Non-Employee Ref is required.');
      return;
    }
    if (!canTrack && !canConfirm) {
      setFormError('Select at least one permission (Track or Confirm).');
      return;
    }
    setFormError(null);
    setIsSubmitting(true);
    try {
      const cleanNumeric = empNum.replace(/^FS-/i, '');
      const isNonEmp =
        Boolean(selectedNonEmp) || (!/^[0-9]{1,50}$/.test(cleanNumeric) && Boolean(empNum));
      const payload = isNonEmp
        ? {
            delegate_external_ref: (selectedNonEmp?.external_ref || empNum).toUpperCase(),
            ...(selectedNonEmp?.id ? { delegate_requester_id: selectedNonEmp.id } : {}),
            can_track: canTrack,
            can_confirm: canConfirm,
            expires_at: expiresAt ? new Date(expiresAt).toISOString() : null,
          }
        : {
            delegate_employee_number: empNum,
            can_track: canTrack,
            can_confirm: canConfirm,
            expires_at: expiresAt ? new Date(expiresAt).toISOString() : null,
          };
      const created = await grantTicketDelegation(ticketId, payload);
      if (created) {
        setDelegateEmpNum('');
        setSelectedNonEmp(null);
        setNonEmpMatches([]);
        setCanTrack(true);
        setCanConfirm(false);
        setExpiresAt('');
        setShowGrantForm(false);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRevoke = async (delegationId: string) => {
    setRevokingId(delegationId);
    try {
      await revokeTicketDelegation(ticketId, delegationId);
    } finally {
      setRevokingId(null);
    }
  };

  const activeCount = delegations.filter(
    (d) => !d.revoked_at && (!d.expires_at || new Date(d.expires_at) > new Date())
  ).length;

  return (
    <div
      data-testid="ticket-delegations-panel"
      className={`border border-line rounded-2xl bg-surface ${compact ? 'p-3.5' : 'p-4'} space-y-3`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-brand shrink-0" />
            <h4 className="text-xs font-bold text-ink uppercase tracking-wider">
              Authorized Representatives
            </h4>
            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded-full bg-canvas border border-line text-ink-subtle">
              {activeCount} active
            </span>
          </div>
          <p className="text-[10px] text-ink-subtle">
            Grants Track / Confirm access on this ticket. Separate from &ldquo;Reported By&rdquo;.
          </p>
        </div>

        {canManage && (
          <button
            type="button"
            onClick={() => {
              setShowGrantForm((prev) => !prev);
              setFormError(null);
            }}
            className="px-2.5 py-1 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white text-[11px] font-semibold inline-flex items-center gap-1 press-fx"
          >
            <Plus className="w-3 h-3" />
            <span>{showGrantForm ? 'Cancel' : 'Add Delegate'}</span>
          </button>
        )}
      </div>

      {canManage && showGrantForm && (
        <form
          onSubmit={handleGrant}
          className="bg-canvas border border-line rounded-xl p-3 space-y-2.5 animate-fade-in"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[11px] font-semibold text-ink mb-1">
                Delegate Employee ID or Non-Employee Ref
              </label>
              <input
                type="text"
                value={delegateEmpNum}
                onChange={(e) => {
                  setDelegateEmpNum(e.target.value);
                  setSelectedNonEmp(null);
                }}
                placeholder="e.g. FS-1042"
                disabled={isSubmitting}
                className="w-full px-3 py-1.5 rounded-xl bg-surface border border-line text-xs text-ink font-mono focus:outline-none focus:border-zinc-500"
              />
              <p className="mt-1 text-[10px] text-ink-subtle">
                Enter an Employee ID (e.g. FS-1042) or recorded Non-Employee Ref (e.g. NE-0001).
              </p>
              {isLookingUpDelegate && (
                <p className="mt-1 text-[11px] text-ink-subtle inline-flex items-center gap-1">
                  <Loader2 className="w-3 h-3 animate-spin" />
                  <span>Looking up owner...</span>
                </p>
              )}
              {!isLookingUpDelegate && delegatePreview && (
                <p
                  data-testid="delegate-owner-preview"
                  className="mt-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300"
                >
                  Owner: {delegatePreview.name} ({delegatePreview.scope})
                </p>
              )}
              {!isLookingUpDelegate && nonEmpMatches.length > 0 && (
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {nonEmpMatches.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        setSelectedNonEmp(m);
                        setDelegateEmpNum(m.external_ref || m.full_name);
                        setNonEmpMatches([]);
                        setDelegatePreview({
                          name: m.full_name,
                          scope: `Non-Employee (${m.external_ref})`,
                          kind: 'nonemployee',
                          refValue: m.external_ref || undefined,
                        });
                      }}
                      className="px-2 py-0.5 rounded-lg bg-surface border border-line hover:border-orange-400 text-[11px] text-ink font-medium"
                    >
                      {m.full_name} ({m.external_ref})
                    </button>
                  ))}
                </div>
              )}
              {!isLookingUpDelegate && delegateLookupError && (
                <p className="mt-1 text-[11px] font-medium text-rose-600">
                  {delegateLookupError}
                </p>
              )}
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-ink mb-1">
                Expires At (Optional)
              </label>
              <input
                type="datetime-local"
                value={expiresAt}
                onChange={(e) => setExpiresAt(e.target.value)}
                disabled={isSubmitting}
                className="w-full px-3 py-1.5 rounded-xl bg-surface border border-line text-xs text-ink focus:outline-none focus:border-zinc-500"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs text-ink">
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={canTrack}
                onChange={(e) => setCanTrack(e.target.checked)}
                disabled={isSubmitting}
                className="rounded border-line"
              />
              <span>Can Track Ticket</span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={canConfirm}
                onChange={(e) => setCanConfirm(e.target.checked)}
                disabled={isSubmitting}
                className="rounded border-line"
              />
              <span>Can Confirm / Reopen Closure</span>
            </label>
          </div>

          {formError && <p className="text-[11px] text-rose-600 font-medium">{formError}</p>}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5 press-fx"
            >
              {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>Grant Delegation</span>
            </button>
          </div>
        </form>
      )}

      {isLoading ? (
        <div className="flex items-center gap-2 text-xs text-ink-subtle py-1">
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
          <span>Loading delegations...</span>
        </div>
      ) : delegations.length === 0 ? (
        <p className="text-[11px] text-ink-subtle">
          No delegations configured for this ticket.
        </p>
      ) : (
        <div className="space-y-2">
          {delegations.map((d) => {
            const isRevoked = Boolean(d.revoked_at);
            const isExpired = Boolean(!isRevoked && d.expires_at && new Date(d.expires_at) <= new Date());
            return (
              <div
                key={d.id}
                className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl border text-xs ${
                  isRevoked || isExpired
                    ? 'bg-zinc-50 border-zinc-200 text-zinc-500'
                    : 'bg-canvas border-line text-ink'
                }`}
              >
                <div className="space-y-0.5">
                  <div className="font-semibold flex items-center gap-1.5">
                    <span>
                      {d.delegate_name ||
                        d.delegate_employee_number ||
                        d.delegate_external_ref ||
                        d.delegate_employee_id}
                    </span>
                    {(d.delegate_employee_number || d.delegate_external_ref) && d.delegate_name && (
                      <span className="font-mono text-[10px] text-ink-subtle">
                        ({d.delegate_employee_number || d.delegate_external_ref})
                      </span>
                    )}
                    {d.delegate_type === 'nonemployee' && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800 font-semibold">
                        Non-Employee
                      </span>
                    )}
                    {isRevoked && (
                      <span className="text-[10px] font-bold px-1.5 py-0.2 rounded bg-rose-100 text-rose-700">
                        Revoked
                      </span>
                    )}
                    {isExpired && (
                      <span className="text-[10px] font-bold px-1.5 py-0.2 rounded bg-amber-100 text-amber-700">
                        Expired
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-[10px] text-ink-subtle">
                    {d.can_track && (
                      <span className="inline-flex items-center gap-1">
                        <Eye className="w-3 h-3" /> Track
                      </span>
                    )}
                    {d.can_confirm && (
                      <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                        <ShieldCheck className="w-3 h-3" /> Confirm / Reopen
                      </span>
                    )}
                    {d.expires_at && (
                      <span className="inline-flex items-center gap-1 font-mono">
                        <Clock className="w-3 h-3" /> Exp: {new Date(d.expires_at).toLocaleString()}
                      </span>
                    )}
                  </div>
                </div>

                {canManage && !isRevoked && (
                  <button
                    type="button"
                    onClick={() => handleRevoke(d.id)}
                    disabled={revokingId === d.id}
                    className="px-2 py-1 rounded-lg border border-rose-200 text-rose-700 hover:bg-rose-50 text-[11px] font-semibold inline-flex items-center gap-1 press-fx disabled:opacity-50"
                  >
                    {revokingId === d.id ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <Trash2 className="w-3 h-3" />
                    )}
                    <span>Revoke</span>
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
