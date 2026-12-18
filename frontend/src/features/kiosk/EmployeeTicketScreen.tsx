import React, { useState, useEffect } from 'react';
import {
  Plus,
  ListFilter,
  Search,
  Loader2,
  AlertTriangle,
  Clock,
  ShieldAlert,
  WifiOff,
  ArrowLeft,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { useEmployeeIntake } from './hooks/useEmployeeIntake';
import { KioskTopBar } from './components/KioskTopBar';
import { KioskIntakeForm } from './components/KioskIntakeForm';
import { TicketSubmissionReceipt } from './components/TicketSubmissionReceipt';
import { EmployeeTicketsPanel } from './components/EmployeeTicketsPanel';
import { EmployeeTicketDetails } from './components/EmployeeTicketDetails';
import { KioskTrackLookupTab } from './components/KioskTrackLookupTab';
import { KioskVerifyCodeCard } from './components/KioskVerifyCodeCard';

export const EmployeeTicketScreen: React.FC = () => {
  const verifyTicketCode = useAppStore((state) => state.verifyTicketCode);
  const verifyToken = useAppStore((state) => state.verifyToken);
  const verificationStatus = useAppStore((state) => state.verificationStatus);
  const verificationErrorMessage = useAppStore((state) => state.verificationErrorMessage);
  const verifiedTicket = useAppStore((state) => state.verifiedTicket);
  const employeeTickets = useAppStore((state) => state.employeeTickets);
  const initiateVerificationFlow = useAppStore((state) => state.initiateVerificationFlow);
  const clearVerificationContext = useAppStore((state) => state.clearVerificationContext);
  const copyTicketShareLink = useAppStore((state) => state.copyTicketShareLink);
  const fetchMyEmployeeTickets = useAppStore((state) => state.fetchMyEmployeeTickets);
  const verifyTicketWithMatchSession = useAppStore((state) => state.verifyTicketWithMatchSession);
  const employeeMatchToken = useAppStore((state) => state.employeeMatchToken);
  const employeeProfile = useAppStore((state) => state.employeeProfile);

  const initialTrackCode = React.useMemo(() => {
    if (typeof window === 'undefined') return '';
    const params = new URLSearchParams(window.location.search);
    if (params.get('token')) return '';
    return params.get('track') || params.get('verifyTicket') || params.get('ticket') || '';
  }, []);

  const [tab, setTab] = useState<'create' | 'my_tickets' | 'lookup'>(
    initialTrackCode ? 'lookup' : 'create'
  );
  const [detailTicketId, setDetailTicketId] = useState<string | null>(null);
  const [copiedTicketId, setCopiedTicketId] = useState<string | null>(null);

  const intake = useEmployeeIntake();
  const isVerifiedInCreateTab = Boolean(intake.isMatched && employeeMatchToken);

  useEffect(() => {
    if (!isVerifiedInCreateTab && tab === 'my_tickets') {
      setTab('create');
      setDetailTicketId(null);
    }
  }, [isVerifiedInCreateTab, tab]);

  useEffect(() => {
    if (isVerifiedInCreateTab) {
      void fetchMyEmployeeTickets();
    }
  }, [isVerifiedInCreateTab, fetchMyEmployeeTickets]);

  useEffect(() => {
    if (verifyTicketCode && verificationStatus === 'idle') {
      initiateVerificationFlow(verifyTicketCode, verifyToken);
    }
  }, [verifyTicketCode, verifyToken, verificationStatus, initiateVerificationFlow]);

  const handleCopyLink = async (ticketCode: string, id: string) => {
    const res = await copyTicketShareLink(ticketCode, id, { mode: 'tracking' });
    if (res.success) {
      setCopiedTicketId(id);
      setTimeout(() => setCopiedTicketId(null), 2200);
    }
  };

  const selectedEmployeeTicket =
    (verifiedTicket &&
    (verifiedTicket.id === detailTicketId || verifiedTicket.ticketCode === detailTicketId)
      ? verifiedTicket
      : null) ||
    employeeTickets.find(
      (t) => t.id === detailTicketId || t.ticketCode === detailTicketId
    ) ||
    null;

  return (
    <div className="min-h-screen bg-canvas text-ink flex flex-col justify-between w-full max-w-full overflow-x-clip">
      <KioskTopBar />

      <main className="max-w-5xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8 flex-1 space-y-6">
        {verifyTicketCode ? (
          <div className="space-y-4">
            {verificationStatus === 'loading' && (
              <div className="bg-surface border border-line rounded-3xl p-10 text-center space-y-3 shadow-card max-w-md mx-auto animate-fade-in">
                <Loader2 className="w-8 h-8 animate-spin text-orange-500 mx-auto" />
                <h3 className="font-bold text-sm text-ink">Verifying Ticket Access</h3>
                <p className="text-xs text-ink-subtle">
                  Checking your link for ticket <strong>{verifyTicketCode}</strong>...
                </p>
              </div>
            )}

            {verificationStatus === 'not_found' && (
              <div className="bg-surface border border-line rounded-3xl p-8 text-center space-y-4 shadow-card max-w-md mx-auto animate-fade-in">
                <div className="w-12 h-12 rounded-2xl bg-amber-50 dark:bg-amber-500/15 border border-amber-200 dark:border-amber-500/30 text-amber-600 flex items-center justify-center mx-auto">
                  <AlertTriangle className="w-6 h-6" />
                </div>
                <div className="space-y-1">
                  <h3 className="font-bold text-sm text-ink">Ticket Not Found</h3>
                  <p className="text-xs text-ink-subtle leading-relaxed">
                    {verificationErrorMessage || `No ticket found with code "${verifyTicketCode}".`}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={clearVerificationContext}
                  className="w-full py-2.5 px-4 bg-zinc-900 hover:bg-zinc-800 text-white font-bold text-xs rounded-xl flex items-center justify-center gap-2 press-fx"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Return to Kiosk Intake</span>
                </button>
              </div>
            )}

            {verificationStatus === 'expired' && (
              <div className="bg-surface border border-line rounded-3xl p-8 text-center space-y-4 shadow-card max-w-md mx-auto animate-fade-in">
                <div className="w-12 h-12 rounded-2xl bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/30 text-rose-600 flex items-center justify-center mx-auto">
                  <Clock className="w-6 h-6" />
                </div>
                <div className="space-y-1">
                  <h3 className="font-bold text-sm text-ink">Verification Link Expired</h3>
                  <p className="text-xs text-ink-subtle leading-relaxed">
                    {verificationErrorMessage ||
                      'This verification link has expired (72-hour window). Please contact IT Support to reissue a fresh link.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={clearVerificationContext}
                  className="w-full py-2.5 px-4 bg-zinc-900 hover:bg-zinc-800 text-white font-bold text-xs rounded-xl flex items-center justify-center gap-2 press-fx"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Return to Kiosk Intake</span>
                </button>
              </div>
            )}

            {verificationStatus === 'forbidden' && (
              <div className="bg-surface border border-line rounded-3xl p-8 text-center space-y-4 shadow-card max-w-md mx-auto animate-fade-in">
                <div className="w-12 h-12 rounded-2xl bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/30 text-rose-600 flex items-center justify-center mx-auto">
                  <ShieldAlert className="w-6 h-6" />
                </div>
                <div className="space-y-1">
                  <h3 className="font-bold text-sm text-ink">Access Denied</h3>
                  <p className="text-xs text-ink-subtle leading-relaxed">
                    {verificationErrorMessage ||
                      'You are not authorized to view this ticket, or this ticket is unlinked to an employee.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={clearVerificationContext}
                  className="w-full py-2.5 px-4 bg-zinc-900 hover:bg-zinc-800 text-white font-bold text-xs rounded-xl flex items-center justify-center gap-2 press-fx"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Return to Kiosk Intake</span>
                </button>
              </div>
            )}

            {verificationStatus === 'network_error' && (
              <div className="bg-surface border border-line rounded-3xl p-8 text-center space-y-4 shadow-card max-w-md mx-auto animate-fade-in">
                <div className="w-12 h-12 rounded-2xl bg-canvas border border-line text-ink-subtle flex items-center justify-center mx-auto">
                  <WifiOff className="w-6 h-6" />
                </div>
                <div className="space-y-1">
                  <h3 className="font-bold text-sm text-ink">Network Connection Error</h3>
                  <p className="text-xs text-ink-subtle leading-relaxed">
                    {verificationErrorMessage ||
                      'Unable to communicate with the central server. Please check your network and try again.'}
                  </p>
                </div>
                <div className="flex flex-col sm:flex-row gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => initiateVerificationFlow(verifyTicketCode, verifyToken)}
                    className="flex-1 py-2.5 px-4 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl flex items-center justify-center gap-2 press-fx"
                  >
                    <RotateCcw className="w-4 h-4" />
                    <span>Retry Connection</span>
                  </button>
                  <button
                    type="button"
                    onClick={clearVerificationContext}
                    className="flex-1 py-2.5 px-4 bg-surface border border-line text-ink font-bold text-xs rounded-xl flex items-center justify-center gap-2 press-fx hover:bg-canvas"
                  >
                    <span>Back to Intake</span>
                  </button>
                </div>
              </div>
            )}

            {verificationStatus === 'needs_identity' && (
              <div className="space-y-4">
                <KioskVerifyCodeCard
                  ticketCode={verifyTicketCode}
                  onUnlocked={() => {}}
                />
                <div className="text-center">
                  <button
                    type="button"
                    onClick={clearVerificationContext}
                    className="text-xs text-ink-subtle hover:text-ink font-semibold inline-flex items-center gap-1.5"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>Cancel and return to Kiosk</span>
                  </button>
                </div>
              </div>
            )}

            {verificationStatus === 'verified' && verifiedTicket && (
              <EmployeeTicketDetails
                ticket={verifiedTicket}
                onBack={clearVerificationContext}
              />
            )}
          </div>
        ) : intake.submittedTicket ? (
          <TicketSubmissionReceipt
            ticket={intake.submittedTicket}
            onReset={intake.resetIntake}
            onViewTickets={() => {
              const targetId =
                intake.submittedTicket?.id ?? intake.submittedTicket?.ticketCode ?? null;
              setDetailTicketId(targetId);
              setTab('my_tickets');
              intake.resetIntake();
            }}
          />
        ) : (
          <>
            {/* Friendly Hero Greeting + Tab Bar */}
            <div className="bg-surface border border-line rounded-3xl p-5 sm:p-6 shadow-card flex flex-col lg:flex-row lg:items-center justify-between gap-5 animate-card-in stagger-1">
              <div className="space-y-1.5 text-center lg:text-left">
                <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-orange-50 dark:bg-orange-500/15 border border-orange-200 dark:border-orange-500/30 text-[11px] font-bold text-orange-700 dark:text-orange-300">
                  <Sparkles className="w-3 h-3" />
                  <span>Quick Help • Takes Under 30 Seconds</span>
                </div>
                <h1 className="text-xl sm:text-2xl font-extrabold text-ink tracking-tight">
                  How can IT Support assist you today?
                </h1>
                <p className="text-xs sm:text-sm text-ink-subtle max-w-xl leading-relaxed">
                  Having trouble with a printer, internet, POS, or computer? Let us know in 3 easy steps and we&apos;ll send help to your station.
                </p>
              </div>

              <div className="flex justify-center lg:justify-end shrink-0">
                <div className="inline-flex max-w-full overflow-x-auto items-center gap-1 p-1.5 bg-canvas border border-line rounded-2xl">
                  <button
                    type="button"
                    onClick={() => {
                      setTab('create');
                      setDetailTicketId(null);
                    }}
                    className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all press-fx flex items-center gap-1.5 whitespace-nowrap ${
                      tab === 'create'
                        ? 'bg-zinc-900 text-white shadow-xs'
                        : 'text-ink-subtle hover:text-ink'
                    }`}
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Create Ticket</span>
                  </button>

                  {isVerifiedInCreateTab && (
                    <button
                      type="button"
                      onClick={() => {
                        setTab('my_tickets');
                        fetchMyEmployeeTickets();
                      }}
                      className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all press-fx flex items-center gap-1.5 whitespace-nowrap ${
                        tab === 'my_tickets'
                          ? 'bg-zinc-900 text-white shadow-xs'
                          : 'text-ink-subtle hover:text-ink'
                      }`}
                    >
                      <ListFilter className="w-3.5 h-3.5" />
                      <span>My Tickets</span>
                      <span
                        className={`text-[10px] px-1.5 py-0.5 rounded-full font-mono tabular-nums ${
                          tab === 'my_tickets'
                            ? 'bg-white/20 text-white'
                            : 'bg-surface border border-line text-ink-subtle'
                        }`}
                      >
                        {employeeTickets.length}
                      </span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setTab('lookup');
                      setDetailTicketId(null);
                    }}
                    className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all press-fx flex items-center gap-1.5 whitespace-nowrap ${
                      tab === 'lookup'
                        ? 'bg-zinc-900 text-white shadow-xs'
                        : 'text-ink-subtle hover:text-ink'
                    }`}
                  >
                    <Search className="w-3.5 h-3.5" />
                    <span>Track Code</span>
                  </button>
                </div>
              </div>
            </div>

            {tab === 'create' && (
              <KioskIntakeForm
                employeeId={intake.employeeId}
                onEmployeeIdChange={intake.setEmployeeId}
                registeredEmail={intake.registeredEmail}
                onRegisteredEmailChange={intake.setRegisteredEmail}
                isMatching={intake.isMatching}
                isMatched={intake.isMatched}
                matchError={intake.matchError}
                cooldownSeconds={intake.cooldownSeconds}
                onContinueMatching={intake.handleContinueMatching}
                employeeProfile={intake.employeeProfile}
                locationState={intake.locationState}
                onCaptureLocation={intake.handleCaptureLocation}
                activeHubName={intake.activeHub.name}
                selectedTask={intake.selectedTask}
                onSelectTask={intake.setSelectedTask}
                siteLocation={intake.siteLocation}
                onSiteLocationChange={intake.setSiteLocation}
                description={intake.description}
                onDescriptionChange={intake.setDescription}
                isReportingOnBehalf={intake.isReportingOnBehalf}
                onToggleReportingOnBehalf={intake.setIsReportingOnBehalf}
                actualRequesterEmployeeId={intake.actualRequesterEmployeeId}
                onActualRequesterEmployeeIdChange={intake.setActualRequesterEmployeeId}
                coworkerProfile={intake.coworkerProfile}
                isCheckingCoworker={intake.isCheckingCoworker}
                coworkerError={intake.coworkerError}
                onPreviewCoworker={() => {
                  void intake.handlePreviewCoworker();
                }}
                isSubmitting={intake.isSubmitting}
                onSubmit={intake.handleSubmit}
                onGoToTrack={() => {
                  setTab('lookup');
                  setDetailTicketId(null);
                }}
              />
            )}

            {tab === 'my_tickets' && isVerifiedInCreateTab && (
              selectedEmployeeTicket ? (
                <EmployeeTicketDetails
                  ticket={selectedEmployeeTicket}
                  onBack={() => setDetailTicketId(null)}
                />
              ) : (
                <EmployeeTicketsPanel
                  tickets={employeeTickets}
                  currentEmployeeId={employeeProfile?.employeeId}
                  currentEmployeeName={employeeProfile?.fullName}
                  onSelectTicket={(id) => {
                    setDetailTicketId(id);
                    const found = employeeTickets.find((t) => t.id === id || t.ticketCode === id);
                    if (found) {
                      void verifyTicketWithMatchSession(found.ticketCode);
                    }
                  }}
                  onCopyLink={handleCopyLink}
                  copiedId={copiedTicketId}
                />
              )
            )}

            {tab === 'lookup' && (
              <KioskTrackLookupTab initialCode={initialTrackCode} />
            )}
          </>
        )}
      </main>

      <footer className="border-t border-line bg-surface/60 py-4 text-center text-xs text-ink-subtle">
        <p>© 2026 Central IT Operations System • Employee Self-Service Help Desk</p>
      </footer>
    </div>
  );
};
