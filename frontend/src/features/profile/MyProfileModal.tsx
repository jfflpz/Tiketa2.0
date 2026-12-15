// @spec F-02: Staff Profile Modal with Photo Upload, Initials Fallback & Object URL Revocation
import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X, Upload, Trash2, Loader2, AlertCircle, CheckCircle2, User, KeyRound, Mail } from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { StaffAvatar } from '../../components/common/StaffAvatar';
import { authApi, usersApi } from '../../api/client';
import { normalizeApiError } from '../../utils/errorUtils';

export interface MyProfileModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const MAX_FILE_SIZE = 2 * 1024 * 1024; // 2 MiB
const ALLOWED_TYPES = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'];

export const MyProfileModal: React.FC<MyProfileModalProps> = ({ isOpen, onClose }) => {
  const currentUser = useAppStore((state) => state.currentUser);
  const setCurrentUser = useAppStore((state) => state.setCurrentUser);
  const logoutToKiosk = useAppStore((state) => state.logoutToKiosk);
  const addToast = useAppStore((state) => state.addToast);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [showPasswordForm, setShowPasswordForm] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [isChangingPassword, setIsChangingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  const [showEmailForm, setShowEmailForm] = useState(false);
  const [emailStep, setEmailStep] = useState<'request' | 'verify'>('request');
  const [newEmailInput, setNewEmailInput] = useState('');
  const [emailPassword, setEmailPassword] = useState('');
  const [emailCode, setEmailCode] = useState('');
  const [pendingNewEmail, setPendingNewEmail] = useState('');
  const [isUpdatingEmail, setIsUpdatingEmail] = useState(false);
  const [emailError, setEmailError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const previewUrlRef = useRef<string | null>(null);

  // Keep previewUrlRef in sync for cleanup
  useEffect(() => {
    previewUrlRef.current = previewUrl;
  }, [previewUrl]);

  // Clean up object URLs on unmount
  useEffect(() => {
    return () => {
      if (previewUrlRef.current && previewUrlRef.current.startsWith('blob:')) {
        URL.revokeObjectURL(previewUrlRef.current);
      }
    };
  }, []);

  // Handle Escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen && !isSubmitting) {
        handleClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isSubmitting]);

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError(null);
    if (!currentPassword) {
      setPasswordError('Current password is required.');
      return;
    }
    if (newPassword.length < 12) {
      setPasswordError('New password must be at least 12 characters long.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPasswordError('New password and confirmation do not match.');
      return;
    }

    setIsChangingPassword(true);
    try {
      await authApi.changePassword({
        current_password: currentPassword,
        new_password: newPassword,
        confirm_password: confirmNewPassword,
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      addToast(
        'Password Updated',
        'Your session has been invalidated. Please sign in with your new password.',
        'success'
      );
      onClose();
      await logoutToKiosk({ rememberProfile: false });
    } catch (err) {
      setPasswordError(normalizeApiError(err, 'Failed to change password. Please verify your current password.'));
    } finally {
      setIsChangingPassword(false);
    }
  };

  const resetEmailForm = () => {
    setShowEmailForm(false);
    setEmailStep('request');
    setNewEmailInput('');
    setEmailPassword('');
    setEmailCode('');
    setPendingNewEmail('');
    setEmailError(null);
  };

  const handleRequestEmailCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setEmailError(null);
    const cleanEmail = newEmailInput.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setEmailError('Please enter a valid new email address.');
      return;
    }
    if (!emailPassword) {
      setEmailError('Current password is required.');
      return;
    }
    setIsUpdatingEmail(true);
    try {
      await authApi.requestEmailChange({
        current_password: emailPassword,
        new_email: cleanEmail,
      });
      setPendingNewEmail(cleanEmail);
      setEmailStep('verify');
      setEmailCode('');
      addToast('Verification Code Sent', `Check ${cleanEmail} for your 6-digit code.`, 'info');
    } catch (err) {
      setEmailError(normalizeApiError(err, 'Failed to send verification code.'));
    } finally {
      setIsUpdatingEmail(false);
    }
  };

  const handleConfirmEmailCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setEmailError(null);
    const cleanCode = emailCode.trim();
    if (!/^\d{6}$/.test(cleanCode)) {
      setEmailError('Enter the 6-digit verification code sent to your new email.');
      return;
    }
    setIsUpdatingEmail(true);
    try {
      const updated = await authApi.confirmEmailChange({ code: cleanCode });
      if (currentUser) {
        const nextEmail = updated.email || pendingNewEmail;
        setCurrentUser({ ...currentUser, email: nextEmail });
        useAppStore.setState((state) => ({
          itTeamMembers: state.itTeamMembers.map((m) =>
            m.id === currentUser.id ? { ...m, email: nextEmail } : m
          ),
        }));
      }
      resetEmailForm();
      addToast('Email Updated', 'Your verified email address has been updated.', 'success');
    } catch (err) {
      setEmailError(normalizeApiError(err, 'Invalid or expired verification code.'));
    } finally {
      setIsUpdatingEmail(false);
    }
  };

  if (!isOpen || !currentUser) return null;

  const handleClose = () => {
    if (previewUrl && previewUrl.startsWith('blob:')) {
      URL.revokeObjectURL(previewUrl);
    }
    setPreviewUrl(null);
    setSelectedFile(null);
    setErrorMsg(null);
    setSuccessMsg(null);
    onClose();
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setErrorMsg(null);
    setSuccessMsg(null);

    const file = e.target.files?.[0];
    if (!file) return;

    if (!ALLOWED_TYPES.includes(file.type)) {
      setErrorMsg('Invalid image format. Allowed formats: PNG, JPG, JPEG, WebP.');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    if (file.size > MAX_FILE_SIZE) {
      setErrorMsg('File exceeds 2 MiB limit. Please choose a smaller image.');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    if (previewUrl && previewUrl.startsWith('blob:')) {
      URL.revokeObjectURL(previewUrl);
    }

    const objectUrl = URL.createObjectURL(file);
    setSelectedFile(file);
    setPreviewUrl(objectUrl);
  };

  const handleUpload = async () => {
    if (!selectedFile) return;

    setIsSubmitting(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    try {
      const res = await usersApi.uploadSelfPhoto(selectedFile);
      const newAvatarUrl = res.avatar_url;

      if (currentUser) {
        setCurrentUser({
          ...currentUser,
          avatarUrl: newAvatarUrl,
        });

        // Also reflect immediately in IT Team Roster
        useAppStore.setState((state) => ({
          itTeamMembers: state.itTeamMembers.map((m) =>
            m.id === currentUser.id || m.email.toLowerCase() === currentUser.email.toLowerCase()
              ? { ...m, avatar: newAvatarUrl }
              : m
          ),
        }));
      }

      setSuccessMsg('Profile photo updated successfully.');
      addToast('Profile Updated', 'Your profile photo has been saved.', 'success');

      // Clear local file state and use saved URL
      if (previewUrl && previewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(previewUrl);
      }
      setSelectedFile(null);
      setPreviewUrl(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
    } catch (err) {
      const msg = normalizeApiError(err, 'Failed to upload profile photo. Please try again.');
      setErrorMsg(msg);
      // Retain draft/preview so user can retry or adjust
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRemovePhoto = async () => {
    setIsSubmitting(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    try {
      await usersApi.removeSelfPhoto();

      if (currentUser) {
        setCurrentUser({
          ...currentUser,
          avatarUrl: null,
        });

        // Revert in IT Team Roster
        useAppStore.setState((state) => ({
          itTeamMembers: state.itTeamMembers.map((m) =>
            m.id === currentUser.id || m.email.toLowerCase() === currentUser.email.toLowerCase()
              ? {
                  ...m,
                  avatar: `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(
                    m.username || currentUser.username || 'staff'
                  )}&backgroundColor=${m.systemRole === 'admin' ? 'fed7aa' : 'b6e3f4'}`,
                }
              : m
          ),
        }));
      }

      if (previewUrl && previewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(previewUrl);
      }
      setPreviewUrl(null);
      setSelectedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';

      setSuccessMsg('Profile photo removed.');
      addToast('Photo Removed', 'Reverted to your staff initials.', 'info');
    } catch (err) {
      const msg = normalizeApiError(err, 'Failed to remove photo.');
      setErrorMsg(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  const currentDisplayAvatarUrl = previewUrl || currentUser.avatarUrl || null;
  const username = currentUser.username || currentUser.email.split('@')[0];

  const modalContent = (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm overflow-y-auto animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="my-profile-modal-title"
    >
      <div
        className="fixed inset-0"
        onClick={() => !isSubmitting && handleClose()}
        aria-hidden="true"
      />

      <div className="relative z-10 w-full max-w-md bg-surface border border-line rounded-3xl shadow-2xl overflow-hidden my-auto animate-scale-up">
        {/* Header */}
        <div className="px-6 py-5 bg-canvas border-b border-line flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-zinc-900 text-white flex items-center justify-center">
              <User className="w-4 h-4 text-orange-400" />
            </div>
            <div>
              <h3 id="my-profile-modal-title" className="text-sm font-bold text-ink">
                My Staff Profile
              </h3>
              <p className="text-[11px] text-ink-subtle">
                Personal details and photo management
              </p>
            </div>
          </div>
          <button
            onClick={handleClose}
            disabled={isSubmitting}
            className="p-1.5 rounded-xl bg-surface border border-line text-ink-subtle hover:text-ink press-fx disabled:opacity-50"
            aria-label="Close profile modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {/* Feedback Messages */}
          {errorMsg && (
            <div
              role="alert"
              className="p-3 bg-red-50 border border-red-200 rounded-xl flex items-center gap-2 text-xs text-red-700 animate-shake"
            >
              <AlertCircle className="w-4 h-4 text-red-500 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {successMsg && (
            <div
              role="status"
              className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl flex items-center gap-2 text-xs text-emerald-800"
            >
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}

          {/* Avatar & Photo Actions */}
          <div className="flex items-center gap-4 p-4 bg-canvas rounded-2xl border border-line">
            <StaffAvatar
              name={currentUser.name}
              username={username}
              avatarUrl={currentDisplayAvatarUrl}
              size="xl"
              className="shadow-sm ring-2 ring-white"
            />
            <div className="space-y-2 flex-1 min-w-0">
              <div className="text-xs font-semibold text-ink">
                Profile Photo
              </div>
              <p className="text-[11px] text-ink-subtle">
                PNG, JPG, WebP up to 2 MiB.
              </p>

              <input
                ref={fileInputRef}
                id="profile-photo-input"
                type="file"
                accept="image/png, image/jpeg, image/jpg, image/webp"
                onChange={handleFileChange}
                disabled={isSubmitting}
                className="hidden"
                aria-label="Upload profile photo file"
              />

              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isSubmitting}
                  className="py-1.5 px-3 rounded-lg bg-surface border border-line text-ink hover:bg-zinc-100 text-xs font-semibold inline-flex items-center gap-1.5 press-fx disabled:opacity-50"
                >
                  <Upload className="w-3.5 h-3.5 text-orange-500" />
                  <span>{currentDisplayAvatarUrl ? 'Replace' : 'Upload'}</span>
                </button>

                {selectedFile && (
                  <button
                    type="button"
                    onClick={handleUpload}
                    disabled={isSubmitting}
                    className="py-1.5 px-3 rounded-lg bg-zinc-900 text-white hover:bg-zinc-800 text-xs font-semibold inline-flex items-center gap-1.5 press-fx disabled:opacity-50"
                  >
                    {isSubmitting ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <span>Save</span>
                    )}
                  </button>
                )}

                {currentUser.avatarUrl && !selectedFile && (
                  <button
                    type="button"
                    onClick={handleRemovePhoto}
                    disabled={isSubmitting}
                    className="py-1.5 px-2.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold inline-flex items-center gap-1 press-fx disabled:opacity-50"
                    title="Remove custom photo and use initials"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Remove</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Account Details */}
          <div className="space-y-3 bg-canvas p-4 rounded-2xl border border-line">
            <div className="flex items-center justify-between text-xs">
              <span className="text-ink-subtle">Full Name</span>
              <span className="font-bold text-ink">{currentUser.name}</span>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="text-ink-subtle">Username</span>
              <span className="font-mono text-zinc-700">@{username}</span>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="text-ink-subtle">Email Address</span>
              <span className="font-medium text-ink">{currentUser.email}</span>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="text-ink-subtle">Assigned Role</span>
              <span className="px-2 py-0.5 rounded-full bg-surface border border-line text-[10px] font-bold uppercase tracking-wider text-ink">
                {currentUser.role}
              </span>
            </div>
          </div>

          {/* Owner-Controlled Verified Email Change */}
          <div className="border border-line rounded-xl p-3 space-y-2.5 bg-canvas/50">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-ink flex items-center gap-1.5">
                <Mail className="w-3.5 h-3.5 text-orange-600" />
                <span>Verified Email</span>
              </span>
              <button
                type="button"
                onClick={() => {
                  if (showEmailForm) {
                    resetEmailForm();
                  } else {
                    setShowEmailForm(true);
                    setEmailError(null);
                  }
                }}
                className="text-[11px] font-semibold text-orange-600 hover:text-orange-700"
              >
                {showEmailForm ? 'Cancel' : 'Change Email'}
              </button>
            </div>

            {showEmailForm && emailStep === 'request' && (
              <form onSubmit={handleRequestEmailCode} className="space-y-2 pt-1">
                {emailError && (
                  <div role="alert" className="p-2 rounded-lg bg-rose-50 border border-rose-200 text-[11px] text-rose-700">
                    {emailError}
                  </div>
                )}
                <input
                  type="email"
                  value={newEmailInput}
                  onChange={(e) => setNewEmailInput(e.target.value)}
                  placeholder="New email address"
                  disabled={isUpdatingEmail}
                  className="w-full px-3 py-2 bg-surface border border-line rounded-lg text-xs"
                />
                <input
                  type="password"
                  value={emailPassword}
                  onChange={(e) => setEmailPassword(e.target.value)}
                  placeholder="Current password"
                  disabled={isUpdatingEmail}
                  className="w-full px-3 py-2 bg-surface border border-line rounded-lg text-xs"
                />
                <button
                  type="submit"
                  disabled={isUpdatingEmail}
                  className="w-full py-2 px-3 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-semibold disabled:opacity-50"
                >
                  {isUpdatingEmail ? 'Sending Code...' : 'Send Verification Code'}
                </button>
              </form>
            )}

            {showEmailForm && emailStep === 'verify' && (
              <form onSubmit={handleConfirmEmailCode} className="space-y-2 pt-1">
                {emailError && (
                  <div role="alert" className="p-2 rounded-lg bg-rose-50 border border-rose-200 text-[11px] text-rose-700">
                    {emailError}
                  </div>
                )}
                <p className="text-[11px] text-ink-subtle">
                  Enter the 6-digit code sent to <strong className="text-ink">{pendingNewEmail}</strong>.
                </p>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={emailCode}
                  onChange={(e) => setEmailCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="6-digit verification code"
                  disabled={isUpdatingEmail}
                  className="w-full px-3 py-2 bg-surface border border-line rounded-lg text-xs font-mono tracking-widest"
                />
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={isUpdatingEmail}
                    onClick={() => {
                      setEmailStep('request');
                      setEmailError(null);
                    }}
                    className="py-2 px-3 rounded-lg bg-zinc-100 hover:bg-zinc-200 text-zinc-700 text-xs font-semibold disabled:opacity-50"
                  >
                    Back
                  </button>
                  <button
                    type="submit"
                    disabled={isUpdatingEmail}
                    className="flex-1 py-2 px-3 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-xs font-semibold disabled:opacity-50"
                  >
                    {isUpdatingEmail ? 'Verifying...' : 'Verify & Update Email'}
                  </button>
                </div>
              </form>
            )}
          </div>

          {/* F-B3: Owner-Controlled Password Change */}
          <div className="border border-line rounded-xl p-3 space-y-2.5 bg-canvas/50">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-ink flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5 text-orange-600" />
                <span>Account Password</span>
              </span>
              <button
                type="button"
                onClick={() => {
                  setShowPasswordForm((prev) => !prev);
                  setPasswordError(null);
                }}
                className="text-[11px] font-semibold text-orange-600 hover:text-orange-700"
              >
                {showPasswordForm ? 'Cancel' : 'Change Password'}
              </button>
            </div>

            {showPasswordForm && (
              <form onSubmit={handlePasswordChange} className="space-y-2 pt-1">
                {passwordError && (
                  <div role="alert" className="p-2 rounded-lg bg-rose-50 border border-rose-200 text-[11px] text-rose-700">
                    {passwordError}
                  </div>
                )}
                <input
                  type="password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="Current password"
                  disabled={isChangingPassword}
                  className="w-full px-3 py-2 bg-surface border border-line rounded-lg text-xs"
                />
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="New password (min. 12 characters)"
                  disabled={isChangingPassword}
                  className="w-full px-3 py-2 bg-surface border border-line rounded-lg text-xs"
                />
                <input
                  type="password"
                  value={confirmNewPassword}
                  onChange={(e) => setConfirmNewPassword(e.target.value)}
                  placeholder="Confirm new password"
                  disabled={isChangingPassword}
                  className="w-full px-3 py-2 bg-surface border border-line rounded-lg text-xs"
                />
                <button
                  type="submit"
                  disabled={isChangingPassword}
                  className="w-full py-2 px-3 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-semibold disabled:opacity-50"
                >
                  {isChangingPassword ? 'Updating Password...' : 'Update Password & Re-Login'}
                </button>
              </form>
            )}
          </div>

          <div className="pt-1">
            <button
              type="button"
              onClick={handleClose}
              disabled={isSubmitting}
              className="w-full py-2.5 px-4 rounded-xl bg-zinc-100 hover:bg-zinc-200 text-zinc-700 text-xs font-semibold transition-colors press-fx"
            >
              Done
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
};
