function getCleanRoleTitle(role?: string): string {
  switch (role) {
    case 'admin':
      return 'Administrator';
    case 'supervisor':
      return 'Supervisor';
    case 'intern':
      return 'IT Intern';
    case 'it':
    default:
      return 'IT Support';
  }
}
// @spec F-02: Header Profile Popover with Deterministic Initials & Self-Photo Profile Modal
import React, { useState, useRef, useEffect } from 'react';
import { ChevronDown, User, Check, Loader2 } from 'lucide-react';
import { useAppStore, type AuthenticatedUser } from '../../../store/useAppStore';
import type { AvailabilityStatus } from '../../../types/team';
import { AVAILABILITY_OPTIONS, getAvailabilityMeta } from '../../../utils/availability';
import { StaffAvatar } from '../../common/StaffAvatar';
import { MyProfileModal } from '../../../features/profile/MyProfileModal';

export interface HeaderProfilePopoverProps {
  currentUser: AuthenticatedUser | null;
  onSignOut?: () => void;
}

export const HeaderProfilePopover: React.FC<HeaderProfilePopoverProps> = ({
  currentUser,
}) => {
  const [profileOpen, setProfileOpen] = useState(false);
  const [isProfileModalOpen, setIsProfileModalOpen] = useState(false);
  const profileRef = useRef<HTMLDivElement>(null);
  const updateStaffAvailabilityApi = useAppStore((state) => state.updateStaffAvailabilityApi);

  const currentAvail = currentUser?.availabilityStatus || 'available';
  const [availStatus, setAvailStatus] = useState<AvailabilityStatus>(currentAvail);
  const [availNote, setAvailNote] = useState<string>(currentUser?.availabilityNote || '');
  const [isSavingAvail, setIsSavingAvail] = useState(false);

  useEffect(() => {
    setAvailStatus(currentUser?.availabilityStatus || 'available');
    setAvailNote(currentUser?.availabilityNote || '');
  }, [currentUser?.availabilityStatus, currentUser?.availabilityNote, profileOpen]);

  const availMeta = getAvailabilityMeta(currentAvail);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) {
        setProfileOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setProfileOpen(false);
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const username = currentUser?.username || (currentUser?.email ? currentUser.email.split('@')[0] : '');
  const canManagePhoto = currentUser && currentUser.role !== 'intern';

  return (
    <>
      <div className="relative" ref={profileRef}>
        <button
          type="button"
          onClick={() => setProfileOpen(!profileOpen)}
          className="flex items-center gap-2.5 p-1 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800/80 active:scale-95 transition-all text-left"
          title="User Profile & Availability"
          aria-label="User Profile"
        >
          <StaffAvatar
            name={currentUser?.name}
            username={username}
            avatarUrl={currentUser?.avatarUrl}
            size="sm"
            className="border-orange-200 dark:border-orange-500/40"
          />
          <div className="hidden sm:block leading-tight">
            <p className="text-xs font-bold text-ink">
              {currentUser?.name || 'Staff User'}
            </p>
            <p className="text-[11px] text-ink-subtle flex items-center gap-1.5">
              <span>{getCleanRoleTitle(currentUser?.role)}</span>
              <span className={`inline-flex items-center gap-1 px-1.5 py-0.2 rounded-full text-[9px] font-bold border ${availMeta.badgeClass}`}>
                <span className={`w-1.5 h-1.5 rounded-full ${availMeta.dotClass}`} />
                {availMeta.label}
              </span>
            </p>
          </div>
          <ChevronDown className="w-3.5 h-3.5 text-zinc-400 hidden sm:block" />
        </button>

        {profileOpen && (
          <div className="absolute right-0 top-full mt-2 w-72 max-w-[calc(100vw-24px)] bg-surface rounded-2xl shadow-2xl border border-line p-3.5 z-50 animate-fade-in space-y-3">
            <div className="flex items-center gap-3 p-2.5 rounded-xl bg-canvas border border-line">
              <StaffAvatar
                name={currentUser?.name}
                username={username}
                avatarUrl={currentUser?.avatarUrl}
                size="md"
                className="border-orange-200"
              />
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold text-ink truncate">
                  {currentUser?.name || 'Staff User'}
                </p>
                <p className="text-[11px] text-ink-subtle truncate">
                  {currentUser?.email || (username ? `@${username}` : '')}
                </p>
                <span className="inline-block mt-1 text-[10px] font-bold px-2 py-0.5 rounded-md bg-orange-50 dark:bg-orange-950/50 border border-orange-200/80 text-orange-600 dark:text-orange-400 uppercase tracking-wider">
                  {getCleanRoleTitle(currentUser?.role)}
                </span>
              </div>
            </div>

            {currentUser && (
              <div className="space-y-2 pb-3 border-b border-line-subtle">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-ink-faint">
                    My Availability
                  </span>
                  <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${availMeta.badgeClass}`}>
                    <span className={`w-1.5 h-1.5 rounded-full ${availMeta.dotClass}`} />
                    {availMeta.label}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {AVAILABILITY_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      disabled={isSavingAvail}
                      onClick={() => setAvailStatus(opt.value)}
                      className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition-all duration-150 text-left flex items-center gap-1.5 press-fx ${
                        availStatus === opt.value
                          ? opt.activeChipClass
                          : 'bg-canvas text-ink-subtle border-line hover:text-ink hover:border-line-dark'
                      }`}
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                          availStatus === opt.value ? 'bg-white' : opt.dotClass
                        }`}
                      />
                      <span className="truncate">{opt.label}</span>
                    </button>
                  ))}
                </div>
                <input
                  type="text"
                  maxLength={250}
                  value={availNote}
                  onChange={(e) => setAvailNote(e.target.value)}
                  placeholder="Optional status note..."
                  disabled={isSavingAvail}
                  className="w-full px-3 py-1.5 rounded-xl bg-canvas border border-line text-[11px] text-ink placeholder:text-ink-faint focus:outline-none focus:border-orange-500"
                />
                <button
                  type="button"
                  disabled={isSavingAvail}
                  onClick={async () => {
                    if (!currentUser?.id) return;
                    setIsSavingAvail(true);
                    try {
                      await updateStaffAvailabilityApi(currentUser.id, {
                        availability_status: availStatus,
                        availability_note: availNote.trim() ? availNote.trim() : null,
                        expected_updated_at: currentUser.availabilityUpdatedAt ?? null,
                      });
                    } finally {
                      setIsSavingAvail(false);
                    }
                  }}
                  className="w-full flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-orange-500 hover:bg-orange-600 disabled:opacity-50 text-white text-xs font-bold shadow-2xs transition-colors press-fx"
                >
                  {isSavingAvail ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Check className="w-3.5 h-3.5" />
                  )}
                  <span>Save Availability</span>
                </button>
              </div>
            )}

            {canManagePhoto && (
              <button
                type="button"
                onClick={() => {
                  setProfileOpen(false);
                  setIsProfileModalOpen(true);
                }}
                className="w-full flex items-center justify-between py-2 px-3 rounded-xl bg-canvas hover:bg-orange-50 dark:hover:bg-zinc-800 border border-line hover:border-orange-200 text-ink text-xs font-bold transition-colors press-fx"
              >
                <span className="flex items-center gap-2">
                  <User className="w-3.5 h-3.5 text-orange-500" />
                  <span>My Profile</span>
                </span>
                <span className="text-[10px] text-ink-faint">Edit</span>
              </button>
            )}
          </div>
        )}
      </div>

      {isProfileModalOpen && (
        <MyProfileModal
          isOpen={isProfileModalOpen}
          onClose={() => setIsProfileModalOpen(false)}
        />
      )}
    </>
  );
};
