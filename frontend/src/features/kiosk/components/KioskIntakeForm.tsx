import React from 'react';
import {
  Printer,
  Wifi,
  AppWindow,
  HardDrive,
  Server,
  Wrench,
  CheckCircle2,
  AlertCircle,
  MapPin,
  ArrowRight,
  Loader2,
  Lock,
  Clock,
  Compass,
  UserCheck,
  Users,
  Search,
  Sparkles,
  Check,
} from 'lucide-react';
import type { TaskCategoryCode } from '../../../types/ticket';
import { categoriesApi, type CategoryTreeNodeOut } from '../../../api/client';
import {
  formatRemainingTime,
  type LocationObservationState,
} from '../hooks/useEmployeeIntake';

export interface KioskIntakeFormProps {
  employeeId: string;
  onEmployeeIdChange: (val: string) => void;
  registeredEmail: string;
  onRegisteredEmailChange: (val: string) => void;
  isMatching: boolean;
  isMatched: boolean;
  matchError: string | null;
  cooldownSeconds: number;
  onContinueMatching: () => void;
  employeeProfile: {
    fullName: string;
    company: string;
    location: string;
    department: string;
  } | null;
  locationState: LocationObservationState;
  onCaptureLocation: () => void;
  activeHubName: string;
  selectedTask: TaskCategoryCode;
  onSelectTask: (code: TaskCategoryCode) => void;
  siteLocation?: string;
  onSiteLocationChange?: (val: string) => void;
  description: string;
  onDescriptionChange: (desc: string) => void;
  isReportingOnBehalf?: boolean;
  onToggleReportingOnBehalf?: (val: boolean) => void;
  actualRequesterEmployeeId?: string;
  onActualRequesterEmployeeIdChange?: (val: string) => void;
  coworkerProfile?: {
    employeeId: string;
    fullName: string;
    company: string;
    location: string;
    department: string;
  } | null;
  isCheckingCoworker?: boolean;
  coworkerError?: string | null;
  onPreviewCoworker?: () => void;
  isSubmitting: boolean;
  onSubmit: (e: React.FormEvent) => void;
  onGoToTrack?: () => void;
}

export const ISSUE_OPTIONS: {
  code: TaskCategoryCode;
  title: string;
  subtitle: string;
  iconName: string;
  accentBg: string;
}[] = [
  {
    code: 'PRN-TS',
    title: 'Printer Issue',
    subtitle: 'Paper jam, blank receipt, or blinking red light',
    iconName: 'printer',
    accentBg: 'bg-rose-50 dark:bg-rose-500/15 border-rose-200/70 dark:border-rose-500/30',
  },
  {
    code: 'NET-CFG',
    title: 'No Internet / Wi-Fi',
    subtitle: 'Slow connection, offline booth, or GPS sync',
    iconName: 'wifi',
    accentBg: 'bg-sky-50 dark:bg-sky-500/15 border-sky-200/70 dark:border-sky-500/30',
  },
  {
    code: 'SW-ASST',
    title: 'POS / Software Help',
    subtitle: 'Ticketing app error, Excel lock, or login trouble',
    iconName: 'software',
    accentBg: 'bg-emerald-50 dark:bg-emerald-500/15 border-emerald-200/70 dark:border-emerald-500/30',
  },
  {
    code: 'PC-HW-REP',
    title: 'Computer / Monitor',
    subtitle: 'PC won’t turn on, no display, keyboard or mouse',
    iconName: 'hardware',
    accentBg: 'bg-amber-50 dark:bg-amber-500/15 border-amber-200/70 dark:border-amber-500/30',
  },
  {
    code: 'SRV-ASSESS',
    title: 'Server / CCTV / UPS',
    subtitle: 'Battery backup alarm beeping or camera offline',
    iconName: 'server',
    accentBg: 'bg-purple-50 dark:bg-purple-500/15 border-purple-200/70 dark:border-purple-500/30',
  },
  {
    code: 'PC-PMS',
    title: 'Routine Checkup (PMS)',
    subtitle: 'Scheduled cleaning, tuning, or new setup',
    iconName: 'pms',
    accentBg: 'bg-orange-50 dark:bg-orange-500/15 border-orange-200/70 dark:border-orange-500/30',
  },
];

const QUICK_ISSUE_EXAMPLES = [
  'Receipt printer paper jammed at counter',
  'Internet connection is down / offline',
  'POS application froze or showing an error',
  'Desktop monitor has no power or display',
];

export const KioskIntakeForm: React.FC<KioskIntakeFormProps> = ({
  employeeId,
  onEmployeeIdChange,
  registeredEmail,
  onRegisteredEmailChange,
  isMatching,
  isMatched,
  matchError,
  cooldownSeconds,
  onContinueMatching,
  employeeProfile,
  locationState,
  onCaptureLocation,
  selectedTask,
  onSelectTask,
  siteLocation = '',
  onSiteLocationChange,
  description,
  onDescriptionChange,
  isReportingOnBehalf = false,
  onToggleReportingOnBehalf,
  actualRequesterEmployeeId = '',
  onActualRequesterEmployeeIdChange,
  coworkerProfile = null,
  isCheckingCoworker = false,
  coworkerError = null,
  onPreviewCoworker,
  isSubmitting,
  onSubmit,
  onGoToTrack,
}) => {
  const isCooldown = cooldownSeconds > 0;
  const [publicTree, setPublicTree] = React.useState<CategoryTreeNodeOut[]>([]);

  React.useEffect(() => {
    let cancelled = false;
    categoriesApi
      .listPublic()
      .then((nodes) => {
        if (!cancelled && Array.isArray(nodes)) setPublicTree(nodes);
      })
      .catch(() => {
        // Fallback silently to static ISSUE_OPTIONS when offline/unmocked
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const activeParentNode = React.useMemo(
    () =>
      publicTree.find(
        (p) => p.code === selectedTask || p.children.some((c) => c.code === selectedTask)
      ) || null,
    [publicTree, selectedTask]
  );

  const selectedIssueOption = React.useMemo(
    () =>
      ISSUE_OPTIONS.find(
        (opt) =>
          opt.code === selectedTask ||
          Boolean(
            publicTree
              .find((p) => p.code === opt.code)
              ?.children.some((c) => c.code === selectedTask)
          )
      ) || ISSUE_OPTIONS[0],
    [publicTree, selectedTask]
  );

  const renderIcon = (name: string) => {
    switch (name) {
      case 'printer':
        return <Printer className="w-5 h-5 text-rose-500" />;
      case 'wifi':
        return <Wifi className="w-5 h-5 text-sky-500" />;
      case 'software':
        return <AppWindow className="w-5 h-5 text-emerald-600" />;
      case 'hardware':
        return <HardDrive className="w-5 h-5 text-amber-500" />;
      case 'server':
        return <Server className="w-5 h-5 text-purple-600" />;
      case 'pms':
        return <Wrench className="w-5 h-5 text-orange-500" />;
      default:
        return <Wrench className="w-5 h-5 text-ink-subtle" />;
    }
  };

  return (
    <form onSubmit={onSubmit} className="space-y-5">
      {/* Simple 3-Step Visual Progress Bar */}
      <div className="bg-surface border border-line rounded-2xl p-3 shadow-card grid grid-cols-3 gap-2 text-xs animate-card-in stagger-1">
        <div
          className={`flex items-center gap-2 px-3 py-2 rounded-xl border transition-colors ${
            isMatched
              ? 'bg-emerald-50 dark:bg-emerald-500/15 border-emerald-200 dark:border-emerald-500/30 text-emerald-800 dark:text-emerald-300'
              : 'bg-orange-50 dark:bg-orange-500/15 border-orange-200 dark:border-orange-500/30 text-orange-800 dark:text-orange-300'
          }`}
        >
          <span
            className={`w-5 h-5 rounded-full text-[11px] font-extrabold flex items-center justify-center shrink-0 ${
              isMatched ? 'bg-emerald-600 text-white' : 'bg-orange-500 text-white'
            }`}
          >
            {isMatched ? <Check className="w-3 h-3" /> : '1'}
          </span>
          <span className="font-bold truncate">Verify Employee ID</span>
        </div>

        <div
          className={`flex items-center gap-2 px-3 py-2 rounded-xl border transition-colors ${
            isMatched
              ? 'bg-orange-50/70 dark:bg-orange-500/10 border-orange-200/80 dark:border-orange-500/30 text-ink'
              : 'bg-canvas border-line text-ink-subtle'
          }`}
        >
          <span
            className={`w-5 h-5 rounded-full text-[11px] font-extrabold flex items-center justify-center shrink-0 ${
              isMatched ? 'bg-orange-500 text-white' : 'bg-line text-ink-subtle'
            }`}
          >
            2
          </span>
          <span className="font-bold truncate">Pick Your Problem</span>
        </div>

        <div
          className={`flex items-center gap-2 px-3 py-2 rounded-xl border transition-colors ${
            isMatched && description.trim().length > 0
              ? 'bg-emerald-50/70 dark:bg-emerald-500/10 border-emerald-200 dark:border-emerald-500/30 text-ink'
              : 'bg-canvas border-line text-ink-subtle'
          }`}
        >
          <span
            className={`w-5 h-5 rounded-full text-[11px] font-extrabold flex items-center justify-center shrink-0 ${
              isMatched ? 'bg-zinc-900 dark:bg-surface text-white dark:text-ink' : 'bg-line text-ink-subtle'
            }`}
          >
            3
          </span>
          <span className="font-bold truncate">Add Details &amp; Send</span>
        </div>
      </div>

      {/* Main 2-Column Interactive Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* LEFT/MAIN FLOW (8 Cols) */}
        <div className="lg:col-span-8 space-y-5">
          {/* Step 1: Identify Yourself */}
          <div className="bg-surface border border-line rounded-3xl p-5 sm:p-6 shadow-card space-y-4 animate-card-in stagger-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span
                  className={`w-7 h-7 rounded-full text-xs font-extrabold flex items-center justify-center shrink-0 ${
                    isMatched
                      ? 'bg-emerald-600 text-white'
                      : 'bg-orange-500 text-white'
                  }`}
                >
                  {isMatched ? <Check className="w-3.5 h-3.5" /> : '1'}
                </span>
                <div>
                  <h3 className="font-bold text-sm sm:text-base text-ink">
                    Who needs IT help?
                  </h3>
                  <p className="text-xs text-ink-subtle">
                    Enter your Employee ID and work email so we know which station to visit.
                  </p>
                </div>
              </div>

              {isMatched && employeeProfile && (
                <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/30">
                  Official Station: {employeeProfile.location}
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
              <div className="space-y-1.5">
                <label htmlFor="kiosk-emp-id" className="block text-xs font-bold text-ink">
                  Employee ID No.
                </label>
                <input
                  id="kiosk-emp-id"
                  type="text"
                  value={employeeId}
                  onChange={(e) => onEmployeeIdChange(e.target.value)}
                  placeholder="e.g. 1042"
                  disabled={isMatching || isCooldown}
                  className="w-full px-4 py-3 bg-canvas border border-line rounded-2xl text-sm font-bold text-ink tracking-wider focus:outline-none
                  focus:border-orange-500 focus:ring-2 focus:ring-orange-500/15 disabled:opacity-60 transition-all"
                />
                <span className="block text-[11px] text-ink-subtle">
                  Type your numeric ID (keep any starting zeros) or Non-Employee Ref (e.g. NE-0001)
                </span>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="kiosk-reg-email" className="block text-xs font-bold text-ink">
                  Registered Email
                </label>
                <input
                  id="kiosk-reg-email"
                  type="email"
                  value={registeredEmail}
                  onChange={(e) => onRegisteredEmailChange(e.target.value)}
                  placeholder="e.g. employee@fivestarbus.com"
                  disabled={isMatching || isCooldown}
                  className="w-full px-4 py-3 bg-canvas border border-line rounded-2xl text-sm font-medium text-ink focus:outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-500/15 disabled:opacity-60 transition-all"
                />
                <span className="block text-[11px] text-ink-subtle">
                  Use the email registered under your company profile
                </span>
              </div>
            </div>

            {!isMatched && (
              <div className="pt-1 flex flex-col sm:flex-row sm:items-center gap-3">
                <button
                  type="button"
                  onClick={onContinueMatching}
                  disabled={
                    isMatching ||
                    isCooldown ||
                    !employeeId.trim() ||
                    !registeredEmail.trim()
                  }
                  className={`w-full sm:w-auto px-6 py-3 rounded-2xl font-bold text-xs flex items-center justify-center gap-2 transition-all press-fx shadow-sm ${
                    isCooldown
                      ? 'bg-amber-100 text-amber-800 border border-amber-300 cursor-not-allowed'
                      : 'bg-orange-500 hover:bg-orange-600 text-white disabled:opacity-45'
                  }`}
                >
                  {isMatching ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Checking Your Details...</span>
                    </>
                  ) : isCooldown ? (
                    <>
                      <Clock className="w-4 h-4 text-amber-700 animate-pulse" />
                      <span>Please try again in {formatRemainingTime(cooldownSeconds)}</span>
                    </>
                  ) : (
                    <>
                      <span>Continue</span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>

                {isCooldown && (
                  <span
                    role="status"
                    aria-live="polite"
                    className="text-xs text-amber-700 dark:text-amber-300 flex items-center gap-1.5 font-medium"
                  >
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>Too many tries — button unlocks automatically after the timer.</span>
                  </span>
                )}
              </div>
            )}

            {matchError && !isCooldown && (
              <div
                role="alert"
                className="p-3.5 bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 rounded-2xl text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2 font-medium animate-fade-in"
              >
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>{matchError}</span>
              </div>
            )}

            {/* Matched Employee Card */}
            {isMatched && employeeProfile && (
              <div className="p-4 bg-emerald-50/80 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 rounded-2xl space-y-3 animate-fade-in">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span className="text-xs font-bold text-emerald-950 dark:text-emerald-200">
                      Employee details matched.
                    </span>
                  </div>
                  <span className="text-[10px] font-bold text-emerald-800 dark:text-emerald-300 bg-surface border border-emerald-200 dark:border-emerald-500/30 px-2.5 py-0.5 rounded-full">
                    Verified
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                  <div className="bg-surface p-2.5 rounded-xl border border-emerald-100 dark:border-emerald-500/20">
                    <span className="block text-[10px] uppercase font-semibold text-emerald-800 dark:text-emerald-400">
                      Full Name
                    </span>
                    <strong className="text-ink block truncate mt-0.5">{employeeProfile.fullName}</strong>
                  </div>
                  <div className="bg-surface p-2.5 rounded-xl border border-emerald-100 dark:border-emerald-500/20">
                    <span className="block text-[10px] uppercase font-semibold text-emerald-800 dark:text-emerald-400">
                      Company
                    </span>
                    <strong className="text-ink block truncate mt-0.5">{employeeProfile.company}</strong>
                  </div>
                  <div className="bg-surface p-2.5 rounded-xl border border-emerald-100 dark:border-emerald-500/20">
                    <span className="block text-[10px] uppercase font-semibold text-emerald-800 dark:text-emerald-400">
                      Station
                    </span>
                    <strong className="text-ink block truncate mt-0.5">{employeeProfile.location}</strong>
                  </div>
                  <div className="bg-surface p-2.5 rounded-xl border border-emerald-100 dark:border-emerald-500/20">
                    <span className="block text-[10px] uppercase font-semibold text-emerald-800 dark:text-emerald-400">
                      Department
                    </span>
                    <strong className="text-ink block truncate mt-0.5">{employeeProfile.department}</strong>
                  </div>
                </div>

                <div className="p-3 bg-surface border border-emerald-200 dark:border-emerald-500/30 rounded-xl flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-xs text-emerald-950 dark:text-emerald-200">
                    <MapPin className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span className="font-bold">Confirmed Official Station:</span>
                    <span className="font-mono font-bold text-xs px-2 py-0.5 rounded bg-emerald-100 dark:bg-emerald-500/20 text-emerald-900 dark:text-emerald-200 border border-emerald-300 dark:border-emerald-500/40">
                      {employeeProfile.location}
                    </span>
                  </div>
                </div>

                {onToggleReportingOnBehalf && onActualRequesterEmployeeIdChange && (
                  <div className="pt-3 border-t border-emerald-200/80 dark:border-emerald-500/20 space-y-2.5">
                    <span className="block text-[11px] font-bold uppercase tracking-wider text-emerald-900 dark:text-emerald-300">
                      Who is having the problem?
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 bg-surface p-1 rounded-xl border border-emerald-200 dark:border-emerald-500/30">
                      <button
                        type="button"
                        onClick={() => onToggleReportingOnBehalf(false)}
                        className={`py-2 px-3 rounded-lg text-xs font-bold transition-all press-fx inline-flex items-center justify-center gap-1.5 ${
                          !isReportingOnBehalf
                            ? 'bg-zinc-900 text-white shadow-sm'
                            : 'text-emerald-900 dark:text-emerald-200 hover:bg-emerald-50 dark:hover:bg-emerald-500/15'
                        }`}
                      >
                        <UserCheck className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">For Myself ({employeeProfile.fullName})</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onToggleReportingOnBehalf(true)}
                        className={`py-2 px-3 rounded-lg text-xs font-bold transition-all press-fx inline-flex items-center justify-center gap-1.5 ${
                          isReportingOnBehalf
                            ? 'bg-orange-500 text-white shadow-sm'
                            : 'text-emerald-900 dark:text-emerald-200 hover:bg-emerald-50 dark:hover:bg-emerald-500/15'
                        }`}
                      >
                        <Users className="w-3.5 h-3.5 shrink-0" />
                        <span>Reporting on Behalf of Another Employee</span>
                      </button>
                    </div>

                    {isReportingOnBehalf && (
                      <div className="p-3.5 bg-surface border border-emerald-200 dark:border-emerald-500/30 rounded-xl space-y-2.5">
                        <label htmlFor="kiosk-actual-emp-id" className="block text-xs font-bold text-ink">
                          Coworker&apos;s Employee ID
                        </label>
                        <div className="flex flex-col sm:flex-row gap-2">
                          <input
                            id="kiosk-actual-emp-id"
                            type="text"
                            inputMode="numeric"
                            pattern="[0-9]{1,50}"
                            maxLength={50}
                            value={actualRequesterEmployeeId}
                            onChange={(e) =>
                              onActualRequesterEmployeeIdChange?.(
                                e.target.value.replace(/\D/g, '').slice(0, 50)
                              )
                            }
                            placeholder="Enter affected employee ID (e.g. 2099)"
                            className="flex-1 px-3 py-2 bg-canvas border border-line rounded-xl text-xs font-semibold text-ink focus:outline-none focus:border-orange-500"
                          />
                          {onPreviewCoworker && (
                            <button
                              type="button"
                              disabled={isCheckingCoworker || !actualRequesterEmployeeId.trim()}
                              onClick={onPreviewCoworker}
                              className="px-3.5 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors press-fx shrink-0"
                            >
                              {isCheckingCoworker ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Search className="w-3.5 h-3.5" />
                              )}
                              <span>{isCheckingCoworker ? 'Checking...' : 'Verify Coworker'}</span>
                            </button>
                          )}
                        </div>

                        {coworkerError && (
                          <div
                            role="alert"
                            className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2 font-medium"
                          >
                            <AlertCircle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                            <span>{coworkerError}</span>
                          </div>
                        )}

                        {coworkerProfile ? (
                          <div className="p-3 bg-emerald-50/70 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 rounded-xl space-y-2 animate-fade-in">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[11px] font-bold text-emerald-900 dark:text-emerald-200 inline-flex items-center gap-1.5">
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                                Coworker Verified (ID {coworkerProfile.employeeId})
                              </span>
                              <span className="text-[10px] font-bold text-emerald-800 bg-surface border border-emerald-200 px-2 py-0.5 rounded-full">
                                Disclosed on Ticket
                              </span>
                            </div>
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                              <div className="bg-surface p-2 rounded-lg border border-emerald-100">
                                <span className="block text-[9px] uppercase font-semibold text-emerald-800">
                                  Full Name
                                </span>
                                <strong className="text-ink block truncate mt-0.5">{coworkerProfile.fullName}</strong>
                              </div>
                              <div className="bg-surface p-2 rounded-lg border border-emerald-100">
                                <span className="block text-[9px] uppercase font-semibold text-emerald-800">
                                  Company
                                </span>
                                <strong className="text-ink block truncate mt-0.5">{coworkerProfile.company}</strong>
                              </div>
                              <div className="bg-surface p-2 rounded-lg border border-emerald-100">
                                <span className="block text-[9px] uppercase font-semibold text-emerald-800">
                                  Station
                                </span>
                                <strong className="text-ink block truncate mt-0.5">{coworkerProfile.location}</strong>
                              </div>
                              <div className="bg-surface p-2 rounded-lg border border-emerald-100">
                                <span className="block text-[9px] uppercase font-semibold text-emerald-800">
                                  Department
                                </span>
                                <strong className="text-ink block truncate mt-0.5">{coworkerProfile.department}</strong>
                              </div>
                            </div>
                            <p className="text-[11px] text-emerald-900 dark:text-emerald-300">
                              Ticket will route to <strong>{coworkerProfile.location}</strong> ({coworkerProfile.department}) and show{' '}
                              <strong>{employeeProfile.fullName}</strong> as reporter on behalf of{' '}
                              <strong>{coworkerProfile.fullName}</strong>.
                            </p>
                          </div>
                        ) : (
                          <p className="text-[11px] text-ink-subtle">
                            Enter your coworker&apos;s ID and click <strong>Verify Coworker</strong> to confirm their name, company, and department before submitting.
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Friendly Optional Spot Capture */}
            <div className="pt-2 border-t border-line/70">
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 p-3.5 bg-canvas/80 border border-line rounded-2xl">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-ink">
                    <Compass className="w-3.5 h-3.5 text-orange-500" />
                    <span>Share Your Exact Spot (Optional)</span>
                  </div>
                  <p className="text-[11px] text-ink-subtle">
                    Helps our technician find your booth faster. Safe to skip if unavailable.
                  </p>
                </div>

                <div className="shrink-0">
                  {locationState.status === 'captured' ? (
                    <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-500/15 px-3 py-1.5 rounded-xl border border-emerald-200 dark:border-emerald-500/30">
                      <MapPin className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        {locationState.placeName || 'Location Captured'}
                        {locationState.accuracy ? ` (±${locationState.accuracy}m)` : ''}
                      </span>
                    </div>
                  ) : locationState.status === 'requesting' ? (
                    <div className="flex items-center gap-1.5 text-xs font-medium text-ink-subtle bg-surface px-3 py-1.5 rounded-xl border border-line">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-orange-500" />
                      <span>Detecting Location...</span>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={onCaptureLocation}
                      className="px-3.5 py-2 bg-surface hover:bg-orange-50 dark:hover:bg-orange-500/15 hover:border-orange-300 border border-line rounded-xl text-xs font-bold text-ink flex items-center gap-1.5 transition-colors press-fx"
                    >
                      <MapPin className="w-3.5 h-3.5 text-orange-500" />
                      <span>Capture Location</span>
                    </button>
                  )}
                </div>
              </div>

              {locationState.status === 'captured' && locationState.placeName && (
                <p className="text-[11px] text-emerald-700 dark:text-emerald-400 mt-1.5 px-1 flex items-center gap-1 font-medium">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    Location detected: <strong>{locationState.placeName}</strong>
                    {locationState.capturedAt ? ` • captured at ${locationState.capturedAt}` : ''}
                  </span>
                </p>
              )}

              {locationState.message && locationState.status !== 'captured' && (
                <p className="text-[11px] text-ink-subtle mt-1.5 px-1">{locationState.message}</p>
              )}
            </div>
          </div>

          {/* Step 2: 6 Large Friendly Visual Problem Cards */}
          <div
            className={`bg-surface border border-line rounded-3xl p-5 sm:p-6 shadow-card space-y-4 transition-all animate-card-in stagger-3 ${
              !isMatched ? 'opacity-75 pointer-events-none' : 'opacity-100'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="w-7 h-7 rounded-full bg-zinc-900 dark:bg-orange-500 text-white text-xs font-extrabold flex items-center justify-center shrink-0">
                  2
                </span>
                <div>
                  <h3 className="font-bold text-sm sm:text-base text-ink">
                    What seems to be the problem?
                  </h3>
                  <p className="text-xs text-ink-subtle">
                    Tap the picture card that looks closest to your issue.
                  </p>
                </div>
              </div>

              {!isMatched && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-canvas border border-line text-[11px] font-semibold text-ink-subtle">
                  <Lock className="w-3 h-3 text-orange-500" />
                  <span>Finish Step 1 above to unlock</span>
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {ISSUE_OPTIONS.map((item) => {
                const isSelected =
                  selectedTask === item.code ||
                  Boolean(
                    publicTree
                      .find((p) => p.code === item.code)
                      ?.children.some((c) => c.code === selectedTask)
                  );
                return (
                  <button
                    key={item.code}
                    type="button"
                    disabled={!isMatched}
                    onClick={() => onSelectTask(item.code)}
                    className={`p-4 rounded-2xl border text-left flex flex-col justify-between transition-all press-fx min-h-[120px] ${
                      isSelected
                        ? 'bg-orange-50/70 dark:bg-orange-500/15 text-ink border-orange-500 shadow-md ring-2 ring-orange-500/20'
                        : 'bg-canvas/70 hover:bg-surface border-line text-ink hover:border-line-dark'
                    }`}
                  >
                    <div className="flex items-center justify-between w-full mb-3">
                      <div
                        className={`w-10 h-10 rounded-xl border flex items-center justify-center ${
                          isSelected ? 'bg-surface border-orange-200 shadow-xs' : item.accentBg
                        }`}
                      >
                        {renderIcon(item.iconName)}
                      </div>
                      {isSelected && (
                        <CheckCircle2 className="w-5 h-5 text-orange-500 shrink-0" />
                      )}
                    </div>
                    <div>
                      <h4 className="font-bold text-sm leading-snug text-ink">{item.title}</h4>
                      <p className="text-[11px] mt-1 leading-relaxed text-ink-subtle">
                        {item.subtitle}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>

            {activeParentNode && activeParentNode.children.length > 0 && (
              <div className="pt-3 border-t border-line space-y-2">
                <span className="block text-xs font-bold text-ink">
                  Want to be more specific? (Optional)
                </span>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={!isMatched}
                    onClick={() => onSelectTask(activeParentNode.code as TaskCategoryCode)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                      selectedTask === activeParentNode.code
                        ? 'bg-orange-500 text-white border-orange-500'
                        : 'bg-canvas text-ink border-line hover:border-line-dark'
                    }`}
                  >
                    General ({activeParentNode.name})
                  </button>
                  {activeParentNode.children.map((sub) => (
                    <button
                      key={sub.code}
                      type="button"
                      disabled={!isMatched}
                      onClick={() => onSelectTask(sub.code as TaskCategoryCode)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                        selectedTask === sub.code
                          ? 'bg-orange-500 text-white border-orange-500'
                          : 'bg-canvas text-ink border-line hover:border-line-dark'
                      }`}
                    >
                      {sub.name}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Step 3: Tell Us More + Quick Example Chips + Submit */}
          <div
            className={`bg-surface border border-line rounded-3xl p-5 sm:p-6 shadow-card space-y-4 transition-all animate-card-in stagger-4 ${
              !isMatched ? 'opacity-75 pointer-events-none' : 'opacity-100'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="w-7 h-7 rounded-full bg-zinc-900 dark:bg-orange-500 text-white text-xs font-extrabold flex items-center justify-center shrink-0">
                  3
                </span>
                <div>
                  <h3 className="font-bold text-sm sm:text-base text-ink">
                    Tell us what happened (Optional)
                  </h3>
                  <p className="text-xs text-ink-subtle">
                    Tap a quick example below or type your booth number and what you see.
                  </p>
                </div>
              </div>
            </div>

            {/* Tap-to-Fill Quick Example Chips for Non-Technical Staff */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-semibold text-ink-subtle mr-1">Quick examples:</span>
              {QUICK_ISSUE_EXAMPLES.map((example) => (
                <button
                  key={example}
                  type="button"
                  disabled={!isMatched}
                  onClick={() =>
                    onDescriptionChange(
                      description.trim() ? `${description.trim()} — ${example}` : example
                    )
                  }
                  className="px-2.5 py-1 rounded-lg bg-canvas hover:bg-orange-50 dark:hover:bg-orange-500/15 border border-line hover:border-orange-300 text-[11px] font-semibold text-ink transition-colors press-fx"
                >
                  + {example}
                </button>
              ))}
            </div>

            {onSiteLocationChange && (
              <div className="space-y-1">
                <label className="block text-xs font-semibold text-ink">
                  Specific Site / Booth / Area (Optional)
                  <input
                    type="text"
                    maxLength={150}
                    aria-label="Specific Site / Booth / Area (Optional)"
                    value={siteLocation}
                    onChange={(e) => onSiteLocationChange(e.target.value)}
                    disabled={!isMatched}
                    placeholder="e.g. Dispatch Window 2, Accounting Room, Booth 4"
                    className="w-full mt-1 px-4 py-2.5 bg-canvas border border-line rounded-2xl text-sm text-ink placeholder:text-ink-faint focus:outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-500/15 transition-all"
                  />
                </label>
              </div>
            )}

            <div className="space-y-1.5">
              <textarea
                aria-label="Issue description and notes"
                value={description}
                onChange={(e) => onDescriptionChange(e.target.value)}
                disabled={!isMatched}
                placeholder="Briefly describe what happened (e.g. Booth 2 receipt cutter jammed during shift change)..."
                rows={3}
                className="w-full px-4 py-3 bg-canvas border border-line rounded-2xl text-sm text-ink placeholder:text-ink-faint focus:outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-500/15 transition-all"
              />
              <div className="flex justify-between items-center text-[11px] text-ink-subtle px-1">
                <span>
                  {description.trim().length === 0
                    ? 'Tip: Leave this blank if you are in a rush — we will attach the issue type automatically.'
                    : description.trim().length < 10
                      ? `${description.trim().length}/10 characters (we'll complete short notes automatically)`
                      : `${description.trim().length} characters`}
                </span>
              </div>
            </div>

            <button
              type="submit"
              disabled={
                isSubmitting ||
                !isMatched ||
                (isReportingOnBehalf && !actualRequesterEmployeeId.trim())
              }
              className={`w-full py-4 px-6 rounded-2xl font-bold text-sm flex items-center justify-center gap-2 shadow-md transition-all press-fx ${
                isMatched
                  ? 'bg-orange-500 hover:bg-orange-600 text-white disabled:opacity-45'
                  : 'bg-zinc-900 text-white disabled:opacity-50'
              }`}
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Sending Request to IT Support...</span>
                </>
              ) : !isMatched ? (
                <>
                  <Lock className="w-4 h-4" />
                  <span>Match Employee Details to Submit</span>
                </>
              ) : (
                <>
                  <span>Submit Help Request</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </div>
        </div>

        {/* RIGHT HELPFUL RAIL (4 Cols): Live Request Summary + What Happens Next */}
        <aside className="lg:col-span-4 lg:sticky lg:top-20 space-y-4 animate-card-in stagger-3">
          <div className="bg-surface border border-line rounded-3xl p-5 shadow-card space-y-4">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-line">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-orange-500" />
                <h4 className="text-xs font-bold uppercase tracking-wider text-ink">
                  Your Request Summary
                </h4>
              </div>
              <span
                className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                  isMatched
                    ? 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/30'
                    : 'bg-canvas text-ink-subtle border border-line'
                }`}
              >
                {isMatched ? 'Ready' : 'Step 1 Pending'}
              </span>
            </div>

            <div className="space-y-3 text-xs">
              <div className="p-3 rounded-2xl bg-canvas border border-line space-y-1">
                <span className="text-[10px] font-bold uppercase tracking-wider text-ink-subtle block">
                  Station &amp; Requester
                </span>
                {isMatched && employeeProfile ? (
                  <>
                    <div className="font-bold text-ink">Requester: {employeeProfile.fullName}</div>
                    <div className="text-[11px] text-ink-subtle">
                      {employeeProfile.location} • {employeeProfile.department}
                    </div>
                    {siteLocation.trim() && (
                      <div className="text-[11px] text-ink-muted font-medium">
                        Site: {siteLocation.trim()}
                      </div>
                    )}
                  </>
                ) : (
                  <div className="text-ink-subtle">Enter your Employee ID &amp; email on the left</div>
                )}
              </div>

              <div className="p-3 rounded-2xl bg-canvas border border-line flex items-center gap-3">
                <div className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${selectedIssueOption.accentBg}`}>
                  {renderIcon(selectedIssueOption.iconName)}
                </div>
                <div className="min-w-0">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-ink-subtle block">
                    Selected Issue
                  </span>
                  <div className="font-bold text-ink truncate">{selectedIssueOption.title}</div>
                </div>
              </div>
            </div>

            <div className="pt-3 border-t border-line space-y-2.5">
              <span className="text-[11px] font-bold uppercase tracking-wider text-ink-subtle block">
                What happens after you submit?
              </span>
              <ol className="space-y-2 text-xs text-ink-muted">
                <li className="flex items-start gap-2">
                  <span className="w-5 h-5 rounded-full bg-orange-50 dark:bg-orange-500/15 text-orange-600 dark:text-orange-300 font-bold text-[10px] flex items-center justify-center shrink-0 mt-0.5">
                    1
                  </span>
                  <span>You get an instant ticket tracking code right away.</span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="w-5 h-5 rounded-full bg-orange-50 dark:bg-orange-500/15 text-orange-600 dark:text-orange-300 font-bold text-[10px] flex items-center justify-center shrink-0 mt-0.5">
                    2
                  </span>
                  <span>Our IT technician assigned to your hub is notified immediately.</span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="w-5 h-5 rounded-full bg-orange-50 dark:bg-orange-500/15 text-orange-600 dark:text-orange-300 font-bold text-[10px] flex items-center justify-center shrink-0 mt-0.5">
                    3
                  </span>
                  <span>Check progress or message IT anytime using <strong>My Tickets</strong> or <strong>Track Code</strong>.</span>
                </li>
              </ol>
            </div>

            {onGoToTrack && (
              <button
                type="button"
                onClick={onGoToTrack}
                className="w-full py-2.5 px-3 rounded-xl bg-canvas hover:bg-orange-50 dark:hover:bg-orange-500/15 border border-line hover:border-orange-300 text-xs font-bold text-ink flex items-center justify-center gap-1.5 transition-colors press-fx"
              >
                <Search className="w-3.5 h-3.5 text-orange-500" />
                <span>Already have a ticket code? Track it</span>
              </button>
            )}
          </div>
        </aside>
      </div>
    </form>
  );
};
