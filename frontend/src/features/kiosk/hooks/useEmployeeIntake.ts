import { useState, useEffect, useCallback, useRef } from 'react';
import axios from 'axios';
import { useAppStore } from '../../../store/useAppStore';
import type { TaskCategoryCode, Ticket } from '../../../types/ticket';
import { LOCATIONS } from '../../../constants/domain';

export interface LocationObservationState {
  status: 'idle' | 'requesting' | 'captured' | 'denied' | 'unavailable';
  observationId: string | null;
  placeName?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  accuracy: number | null;
  capturedAt: string | null;
  message: string | null;
}

export function formatRemainingTime(totalSeconds: number): string {
  const safeSec = Math.max(0, Math.ceil(totalSeconds));
  const m = Math.floor(safeSec / 60);
  const s = safeSec % 60;
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

export function useEmployeeIntake() {
  const activeOfficeLocationCode = useAppStore((state) => state.activeOfficeLocationCode);
  const matchEmployeeApi = useAppStore((state) => state.matchEmployeeApi);
  const previewCoworkerApi = useAppStore((state) => state.previewCoworkerApi);
  const recordLocationObservationApi = useAppStore((state) => state.recordLocationObservationApi);
  const submitTicketApi = useAppStore((state) => state.submitTicketApi);
  const setEmployeeMatch = useAppStore((state) => state.setEmployeeMatch);

  // Form Fields
  const [employeeId, setEmployeeId] = useState('');
  const [registeredEmail, setRegisteredEmail] = useState('');
  const [selectedTask, setSelectedTask] = useState<TaskCategoryCode>('PRN-TS');
  const [siteLocation, setSiteLocation] = useState('');
  const [description, setDescription] = useState('');
  const [isReportingOnBehalf, setIsReportingOnBehalf] = useState(false);
  const [actualRequesterEmployeeId, setActualRequesterEmployeeId] = useState('');
  const [isCheckingCoworker, setIsCheckingCoworker] = useState(false);
  const [coworkerError, setCoworkerError] = useState<string | null>(null);
  const [coworkerProfile, setCoworkerProfile] = useState<{
    employeeId: string;
    fullName: string;
    company: string;
    location: string;
    department: string;
  } | null>(null);
  const [submittedTicket, setSubmittedTicket] = useState<Ticket | null>(null);

  // Verification & Cooldown State
  const [isMatching, setIsMatching] = useState(false);
  const [isMatched, setIsMatched] = useState(false);
  const [matchToken, setMatchToken] = useState<string | null>(null);
  const [matchError, setMatchError] = useState<string | null>(null);
  const [cooldownSeconds, setCooldownSeconds] = useState<number>(0);

  // Matched Profile (authoritative from server)
  const [employeeProfile, setEmployeeProfile] = useState<{
    fullName: string;
    company: string;
    location: string;
    department: string;
  } | null>(null);

  // Optional Geolocation State
  const [locationState, setLocationState] = useState<LocationObservationState>({
    status: 'idle',
    observationId: null,
    placeName: null,
    latitude: null,
    longitude: null,
    accuracy: null,
    capturedAt: null,
    message: null,
  });

  const [isSubmitting, setIsSubmitting] = useState(false);

  const activeHub =
    LOCATIONS.find((l) => l.code === activeOfficeLocationCode) ?? LOCATIONS[5];

  // Cooldown countdown timer
  const cooldownIntervalRef = useRef<number | null>(null);

  useEffect(() => {
    if (cooldownSeconds > 0) {
      cooldownIntervalRef.current = window.setInterval(() => {
        setCooldownSeconds((prev) => {
          if (prev <= 1) {
            if (cooldownIntervalRef.current) clearInterval(cooldownIntervalRef.current);
            setMatchError(null);
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
    } else {
      if (cooldownIntervalRef.current) {
        clearInterval(cooldownIntervalRef.current);
      }
    }

    return () => {
      if (cooldownIntervalRef.current) {
        clearInterval(cooldownIntervalRef.current);
      }
    };
  }, [cooldownSeconds]);

  // Invalidate match if user modifies employeeId or email after a match
  const handleEmployeeIdChange = (val: string) => {
    const upper = val.trimStart().toUpperCase();
    let sanitized: string;
    if (upper === 'N' || upper === 'NE' || upper.startsWith('NE-')) {
      const tail =
        upper.length > 2
          ? '-' + upper.slice(upper.startsWith('NE-') ? 3 : 2).replace(/\D/g, '')
          : '';
      sanitized = (upper.slice(0, upper.length === 1 ? 1 : 2) + tail).slice(0, 50);
    } else if (/^NE[0-9]/.test(upper)) {
      sanitized = ('NE-' + upper.slice(2).replace(/\D/g, '')).slice(0, 50);
    } else {
      // Preserve leading zeros; strip non-numeric prefixes like FS-
      sanitized = upper.replace(/\D/g, '').slice(0, 50);
    }
    setEmployeeId(sanitized);
    if (isMatched) {
      setIsMatched(false);
      setMatchToken(null);
      setEmployeeProfile(null);
      setEmployeeMatch(null, null);
      setCoworkerProfile(null);
      setCoworkerError(null);
    }
    setMatchError(null);
  };

  const handleEmailChange = (val: string) => {
    setRegisteredEmail(val);
    if (isMatched) {
      setIsMatched(false);
      setMatchToken(null);
      setEmployeeProfile(null);
      setEmployeeMatch(null, null);
      setCoworkerProfile(null);
      setCoworkerError(null);
    }
    setMatchError(null);
  };

  const handlePreviewCoworker = async (overrideId?: string) => {
    const cleanCoworkerId = (overrideId ?? actualRequesterEmployeeId).trim();
    if (!matchToken) return null;
    if (!cleanCoworkerId) {
      setCoworkerError("Please enter your coworker's Employee ID first.");
      setCoworkerProfile(null);
      return null;
    }
    if (cleanCoworkerId === employeeId.trim()) {
      setCoworkerError('That is your own Employee ID. Switch to "For Myself" or enter a coworker ID.');
      setCoworkerProfile(null);
      return null;
    }

    setIsCheckingCoworker(true);
    setCoworkerError(null);
    try {
      const res = await previewCoworkerApi(cleanCoworkerId, matchToken);
      if (res && res.employee) {
        const profile = {
          employeeId: res.employee_id || cleanCoworkerId,
          fullName: res.employee.full_name,
          company: res.employee.company_name,
          location: res.employee.location_name,
          department: res.employee.department_name,
        };
        setCoworkerProfile(profile);
        setCoworkerError(null);
        return profile;
      }
      return null;
    } catch (err: unknown) {
      setCoworkerProfile(null);
      if (axios.isAxiosError(err)) {
        if (err.response?.status === 404) {
          setCoworkerError('No active employee found with that Employee ID.');
        } else if (err.response?.status === 429) {
          setCoworkerError('Too many coworker lookup requests. Please wait a moment.');
        } else {
          setCoworkerError('Unable to verify coworker details. Please try again.');
        }
      } else {
        setCoworkerError('Unable to verify coworker details.');
      }
      return null;
    } finally {
      setIsCheckingCoworker(false);
    }
  };

  // Trigger matching on deliberate "Continue" click
  const handleContinueMatching = async () => {
    if (cooldownSeconds > 0 || isMatching) return;

    const cleanId = employeeId.trim();
    const cleanEmail = registeredEmail.trim();

    if (!cleanId || !cleanEmail) {
      setMatchError('Please enter both your Employee ID and registered email.');
      return;
    }

    setIsMatching(true);
    setMatchError(null);

    try {
      const result = await matchEmployeeApi(cleanId, cleanEmail);
      if (result && result.match_token) {
        setIsMatched(true);
        setMatchToken(result.match_token);
        const profile = {
          fullName: result.employee.full_name,
          company: result.employee.company_name,
          location: result.employee.location_name,
          department: result.employee.department_name,
        };
        setEmployeeProfile(profile);
        setEmployeeMatch(result.match_token, profile);
        setMatchError(null);
      }
    } catch (err: unknown) {
      setIsMatched(false);
      setMatchToken(null);
      setEmployeeProfile(null);
      setEmployeeMatch(null, null);

      if (axios.isAxiosError(err)) {
        if (err.response?.status === 429) {
          const retryHeader = err.response.headers?.['retry-after'];
          const retryBody = err.response.data?.retry_after;
          const retrySec = Number(retryHeader || retryBody || 900);
          setCooldownSeconds(retrySec > 0 ? retrySec : 900);
          setMatchError('Too many failed matching attempts.');
        } else if ([400, 401, 403, 404].includes(err.response?.status ?? 0)) {
          // Never reveal whether Employee ID or email failed individually
          setMatchError('Employee ID and email do not match an active employee record.');
        } else {
          setMatchError('Unable to match employee record at this time. Please retry.');
        }
      } else {
        setMatchError('A network or server error occurred. Please check your connection.');
      }
    } finally {
      setIsMatching(false);
    }
  };

  // Optional Geolocation capture
  const handleCaptureLocation = useCallback(() => {
    if (typeof window === 'undefined' || !navigator.geolocation) {
      setLocationState({
        status: 'unavailable',
        observationId: null,
        accuracy: null,
        capturedAt: null,
        message: 'Geolocation is not supported by this browser.',
      });
      return;
    }

    setLocationState((prev) => ({
      ...prev,
      status: 'requesting',
      message: 'Requesting device coordinates...',
    }));

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const { latitude, longitude, accuracy } = pos.coords;
        const capturedTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

        // Resolve human-readable city/terminal name
        let placeName = '';
        try {
          const geoRes = await fetch(
            `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${latitude}&longitude=${longitude}&localityLanguage=en`
          );
          if (geoRes.ok) {
            const data = await geoRes.json();
            const locality = data.locality || data.city || '';
            const province = data.principalSubdivision || '';
            placeName = locality && province ? `${locality}, ${province}` : locality || province || 'Philippines';
          }
        } catch {
          // Fallback if offline
        }

        try {
          const obs = await recordLocationObservationApi({
            latitude,
            longitude,
            accuracy: Math.round(accuracy),
          });
          setLocationState({
            status: 'captured',
            observationId: obs ? obs.observation_id : null,
            placeName,
            latitude,
            longitude,
            accuracy: Math.round(accuracy),
            capturedAt: capturedTime,
            message: null,
          });
        } catch {
          setLocationState({
            status: 'captured',
            observationId: null,
            placeName,
            latitude,
            longitude,
            accuracy: Math.round(accuracy),
            capturedAt: capturedTime,
            message: null,
          });
        }
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          setLocationState({
            status: 'denied',
            observationId: null,
            accuracy: null,
            capturedAt: null,
            message: 'Location permission denied. Reporting remains fully available.',
          });
        } else {
          setLocationState({
            status: 'unavailable',
            observationId: null,
            accuracy: null,
            capturedAt: null,
            message: 'Location signal unavailable. Reporting remains fully available.',
          });
        }
      },
      {
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 60000,
      }
    );
  }, [recordLocationObservationApi]);

  // Submit ticket
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isMatched || !matchToken || isSubmitting) return;
    if (isReportingOnBehalf && !actualRequesterEmployeeId.trim()) return;

    // Minimum 10 characters description fallback so Pydantic (min_length=10) never fails with 422
    const cleanDesc = description.trim();
    const finalDescription =
      cleanDesc.length >= 10
        ? cleanDesc
        : cleanDesc.length > 0
        ? `${cleanDesc} - Reported via IT Kiosk`
        : `Reported issue from ${employeeProfile?.location || activeHub.name} terminal workstation.`;

    setIsSubmitting(true);
    const cleanBehalfId = isReportingOnBehalf ? actualRequesterEmployeeId.trim() : '';
    let resolvedCoworker = coworkerProfile;
    if (isReportingOnBehalf && cleanBehalfId && (!resolvedCoworker || resolvedCoworker.employeeId !== cleanBehalfId)) {
      resolvedCoworker = await handlePreviewCoworker(cleanBehalfId);
      if (!resolvedCoworker) {
        setIsSubmitting(false);
        return;
      }
    }

    const created = await submitTicketApi({
      employeeId: employeeId.trim(),
      actualRequesterEmployeeId: cleanBehalfId || undefined,
      actualRequesterProfile: resolvedCoworker,
      taskCode: selectedTask,
      description: finalDescription,
      siteLocation: siteLocation.trim() || undefined,
      matchToken,
      observationId: locationState.observationId,
      companyName: employeeProfile?.company ?? 'Pangasinan Five Star Bus Co.',
      locationName: employeeProfile?.location ?? activeHub.name,
      departmentName: employeeProfile?.department ?? 'Operations',
      requestorName: employeeProfile?.fullName ?? 'Terminal Staff',
    });

    setIsSubmitting(false);
    if (created) {
      setSubmittedTicket(created);
      setSiteLocation('');
      setDescription('');
    }
  };

  const resetIntake = () => {
    setSubmittedTicket(null);
    setSiteLocation('');
    setDescription('');
    setIsReportingOnBehalf(false);
    setActualRequesterEmployeeId('');
    setCoworkerProfile(null);
    setCoworkerError(null);
  };

  return {
    employeeId,
    setEmployeeId: handleEmployeeIdChange,
    registeredEmail,
    setRegisteredEmail: handleEmailChange,
    selectedTask,
    setSelectedTask,
    siteLocation,
    setSiteLocation,
    description,
    setDescription,
    isReportingOnBehalf,
    setIsReportingOnBehalf: (val: boolean) => {
      setIsReportingOnBehalf(val);
      if (!val) {
        setActualRequesterEmployeeId('');
        setCoworkerProfile(null);
        setCoworkerError(null);
      }
    },
    actualRequesterEmployeeId,
    setActualRequesterEmployeeId: (val: string) => {
      setActualRequesterEmployeeId(val.replace(/\D/g, '').slice(0, 50));
      setCoworkerProfile(null);
      setCoworkerError(null);
    },
    coworkerProfile,
    isCheckingCoworker,
    coworkerError,
    handlePreviewCoworker,
    submittedTicket,
    isMatching,
    isMatched,
    matchToken,
    matchError,
    cooldownSeconds,
    employeeProfile,
    locationState,
    handleCaptureLocation,
    handleContinueMatching,
    isSubmitting,
    activeHub,
    handleSubmit,
    resetIntake,
  };
}
