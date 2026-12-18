import React, { useState, useEffect, useRef, useMemo } from 'react';
import { MoreHorizontal, Pencil, Trash2, ShieldAlert } from 'lucide-react';
import { StaffAvatar } from '../../../components/common/StaffAvatar';
import type { AvailabilityStatus, TeamMember } from '../../../types/team';
import { AVAILABILITY_OPTIONS, getAvailabilityMeta } from '../../../utils/availability';

export interface ITStaffTableProps {
  staff: TeamMember[];
  currentUserEmail?: string;
  onEditMember: (member: TeamMember) => void;
  onDeleteMember: (id: string, name: string) => void;
}

const ROLE_LABELS: Record<string, string> = {
  admin: 'System Administrator',
  supervisor: 'IT Supervisor',
  it: 'IT Support',
  intern: 'IT Intern',
};

const getRoleLabel = (member: TeamMember): string =>
  (member.systemRole && ROLE_LABELS[member.systemRole]) || member.role || 'IT Specialist';

export const ITStaffTable: React.FC<ITStaffTableProps> = ({
  staff,
  currentUserEmail,
  onEditMember,
  onDeleteMember,
}) => {
  const [availabilityFilter, setAvailabilityFilter] = useState<'ALL' | AvailabilityStatus>('ALL');
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const menuContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!openMenuId) return;
    const handleOutside = (e: MouseEvent) => {
      if (menuContainerRef.current && !menuContainerRef.current.contains(e.target as Node)) {
        setOpenMenuId(null);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenuId(null);
    };
    window.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      window.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [openMenuId]);

  const statusCounts = useMemo(() => {
    const counts: Record<AvailabilityStatus, number> = {
      available: 0,
      busy: 0,
      on_leave: 0,
      off_duty: 0,
    };
    for (const m of staff) {
      if (m.is_active === false) continue;
      const key = m.availabilityStatus ?? 'available';
      counts[key] = (counts[key] ?? 0) + 1;
    }
    return counts;
  }, [staff]);

  const filteredStaff = useMemo(() => {
    if (availabilityFilter === 'ALL') return staff;
    return staff.filter((m) => {
      const effectiveStatus = m.availabilityStatus ?? 'available';
      return m.is_active !== false && effectiveStatus === availabilityFilter;
    });
  }, [staff, availabilityFilter]);

  if (staff.length === 0) {
    return (
      <div className="bg-surface border border-line rounded-2xl p-12 text-center space-y-3 shadow-card animate-fade-in">
        <ShieldAlert className="w-10 h-10 text-ink-faint mx-auto" />
        <h3 className="text-sm font-bold text-ink">No Staff Accounts Found</h3>
        <p className="text-xs text-ink-subtle max-w-sm mx-auto">
          No authorized IT staff or administrator accounts are registered in the database, or an error occurred loading them.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Clean Team Members Header & Availability Filter Strip (aligned with reference UI) */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-ink tracking-tight">Team Members</h2>
          <p className="text-xs text-ink-subtle font-medium tabular-nums">
            {filteredStaff.length} {filteredStaff.length === 1 ? 'specialist' : 'specialists'}
          </p>
        </div>

        <div
          role="group"
          aria-label="Filter specialists by availability"
          className="flex flex-wrap items-center gap-1.5"
        >
          <button
            type="button"
            onClick={() => setAvailabilityFilter('ALL')}
            className={`px-3 py-1.5 rounded-xl border text-xs font-semibold transition-all duration-150 press-fx tabular-nums ${
              availabilityFilter === 'ALL'
                ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-orange-500 dark:border-orange-500 shadow-xs'
                : 'bg-surface text-ink-subtle border-line hover:text-ink'
            }`}
          >
            All ({staff.length})
          </button>
          {AVAILABILITY_OPTIONS.map((opt) => {
            const active = availabilityFilter === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => setAvailabilityFilter(opt.value)}
                className={`px-3 py-1.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition-all duration-150 press-fx tabular-nums ${
                  active
                    ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-orange-500 dark:border-orange-500 shadow-xs'
                    : 'bg-surface text-ink-subtle border-line hover:text-ink'
                }`}
              >
                <span className={`w-2 h-2 rounded-full ${opt.dotClass}`} />
                <span>
                  {opt.label} ({statusCounts[opt.value]})
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {filteredStaff.length === 0 ? (
        <div className="bg-surface border border-line rounded-2xl p-10 text-center space-y-1.5 shadow-card">
          <p className="text-xs font-bold text-ink">No specialists match this status filter.</p>
          <p className="text-[11px] text-ink-subtle">Select "All" to view the full IT roster.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {filteredStaff.map((member, idx) => {
            const isCurrentUser = currentUserEmail?.toLowerCase() === member.email.toLowerCase();
            const isDeactivated = member.is_active === false;
            const meta = getAvailabilityMeta(member.availabilityStatus);
            const isMenuOpen = openMenuId === member.id;
            const staggerClass = `stagger-${Math.min(6, (idx % 6) + 1)}`;

            return (
              <div
                key={member.id}
                role="button"
                tabIndex={0}
                onClick={(e) => {
                  e.stopPropagation();
                  onEditMember(member);
                }}
                onKeyDown={(e) => {
                  if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault();
                    e.stopPropagation();
                    onEditMember(member);
                  }
                }}
                className={`bg-surface border rounded-2xl p-5 shadow-card hover:border-line-dark hover:shadow-lg cursor-pointer transition-all flex flex-col justify-between gap-4 group relative card-hover-lift focus:outline-none focus:ring-2 focus:ring-orange-500/40 animate-card-in ${staggerClass} ${
                  isMenuOpen ? 'z-30' : ''
                } ${isDeactivated ? 'border-line opacity-65 bg-canvas/50' : 'border-line'}`}
                title="Click card to view details and edit specialist"
              >
                {/* Top Row: Large Circular Avatar + Kebab Menu */}
                <div className="space-y-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="ring-2 ring-canvas rounded-full">
                      <StaffAvatar
                        name={member.name}
                        username={member.username}
                        avatarUrl={member.avatar}
                        size="lg"
                      />
                    </div>

                    <div
                      className="relative"
                      ref={isMenuOpen ? menuContainerRef : undefined}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        aria-label={`Actions for ${member.name}`}
                        onClick={() => setOpenMenuId(isMenuOpen ? null : member.id)}
                        className="p-1.5 rounded-lg text-ink-subtle hover:text-ink hover:bg-canvas transition-colors"
                      >
                        <MoreHorizontal className="w-4 h-4" />
                      </button>

                      {isMenuOpen && (
                        <div className="absolute right-0 mt-1 w-44 rounded-xl bg-surface border border-line shadow-xl py-1 z-30 animate-fade-in">
                          <button
                            type="button"
                            onClick={() => {
                              setOpenMenuId(null);
                              onEditMember(member);
                            }}
                            className="w-full px-3 py-1.5 text-left text-xs font-semibold text-ink hover:bg-canvas inline-flex items-center gap-2"
                          >
                            <Pencil className="w-3.5 h-3.5 text-orange-500" />
                            <span>Edit Staff Account</span>
                          </button>

                          {!isCurrentUser && !isDeactivated && (
                            <button
                              type="button"
                              onClick={() => {
                                setOpenMenuId(null);
                                if (
                                  window.confirm(
                                    `Are you sure you want to deactivate staff account @${member.username || member.name}?\n\nHistorical logs, ticket assignments, and performance audit records are preserved.`
                                  )
                                ) {
                                  onDeleteMember(member.id, member.name);
                                }
                              }}
                              className="w-full px-3 py-1.5 text-left text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10 inline-flex items-center gap-2"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Deactivate Account</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Identity Block: Bold Name + Role/Title */}
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <h3 className="text-[15px] font-bold text-ink truncate group-hover:text-orange-600 transition-colors">
                        {member.name}
                      </h3>
                      {isCurrentUser && (
                        <span className="px-1.5 py-0.5 rounded bg-orange-100 dark:bg-orange-500/20 text-orange-700 dark:text-orange-300 text-[9px] font-extrabold uppercase shrink-0">
                          You
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-ink-subtle truncate mt-0.5">
                      {member.staffTitle || getRoleLabel(member)}
                      {member.username ? ` · @${member.username}` : ''}
                    </p>
                  </div>

                  {/* Compact 2-Pill Context Row (Dept + Station Hub) */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="px-2.5 py-1 rounded-lg bg-canvas border border-line/70 text-[11px] font-medium text-ink-muted truncate max-w-[135px]">
                      {member.department || 'IT'}
                    </span>
                    <span className="px-2.5 py-1 rounded-lg bg-canvas border border-line/70 text-[11px] font-medium text-ink-muted truncate max-w-[145px]">
                      {member.primaryLocation}
                    </span>
                  </div>

                  {/* Availability Note & Attribution (when present) */}
                  {!isDeactivated && (member.availabilityNote || member.availabilityUpdatedByName) && (
                    <div className="px-2.5 py-1.5 rounded-xl bg-canvas/80 border border-line text-[10px] text-ink-subtle space-y-0.5">
                      {member.availabilityNote && (
                        <p className="font-semibold text-ink truncate" title={member.availabilityNote}>
                          {member.availabilityNote}
                        </p>
                      )}
                      {member.availabilityUpdatedByName && (
                        <p className="text-ink-faint truncate">
                          Updated by {member.availabilityUpdatedByName}
                        </p>
                      )}
                    </div>
                  )}
                </div>

                {/* Bottom Status Dot Row + Compact Bench Count */}
                <div className="pt-3 border-t border-line/80 flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-2 text-xs font-semibold text-ink">
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        isDeactivated ? 'bg-slate-400' : meta.dotClass
                      }`}
                    />
                    <span>{isDeactivated ? 'Deactivated' : meta.label}</span>
                  </span>

                  <span className="text-[11px] font-mono text-ink-subtle tabular-nums shrink-0">
                    {member.activeTickets} active · {member.ticketsClosed} closed
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
