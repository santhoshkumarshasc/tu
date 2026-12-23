import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import {
  auth,
  db,
  handleFirestoreError,
  isFirestorePermissionDenied,
  OperationType,
} from '../firebase';
import {
  ADMIN_PERMISSION_META,
  ALL_ADMIN_PERMISSIONS,
  isBootstrappedAdminEmail,
  DEFAULT_ADMIN_INVITE_CONFIG,
  DEFAULT_DISCORD_CONFIG,
  DEFAULT_LAUNCH_COUNTDOWN,
  DEFAULT_POLL_DESIGN,
  DEFAULT_PROGRAMS,
  DEFAULT_RECRUITMENT_CONFIG,
  DEFAULT_REVIEWER_PERMISSIONS,
  DEFAULT_SITE_CUSTOMIZATION,
  DEFAULT_SMP_COMMANDS,
  DEFAULT_SMP_CONFIG,
  DEFAULT_SMP_RULES,
  resolveAdminPermissions,
  statusToTemplateKey,
  type ActivityReportEntry,
  type AdminInviteConfig,
  type AdminInviteRecord,
  type AdminInviteStatus,
  type AdminPermissions,
  type CommunityPoll,
  type DiscordBotGatewayState,
  type DiscordBotPresenceConfig,
  type DiscordBotSavedStatus,
  type AdminRecord,
  type CustomAdminAccount,
  type ApplicationDirectMessage,
  type ApplicationProgram,
  type ApplicationQuestion,
  type ApplicationStatus,
  type ApplicationStatusLookup,
  type DiscordNotificationConfig,
  type EmailDeliveryLog,
  type EmailTemplateKey,
  type ModeratorApplication,
  type ModeratorApplicationInput,
  type PlayerProfile,
  type PollDesignConfig,
  type PollOption,
  type PollStatus,
  type PreferredContactMethod,
  type RecruitmentConfig,
  type SiteCustomization,
} from '../types';
import {
  adminInviteConfigSchema,
  adminPermissionsSchema,
  adminReviewUpdateSchema,
  applicationSubmissionSchema,
  communityPollSchema,
  createAdminInviteSchema,
  customAdminAccountSchema,
  directMessageSchema,
  discordConfigSchema,
  getFirstZodError,
  normalizeDiscordBotToken,
  normalizeYouTubeChannelUrl,
  normalizeYouTubeHandle,
  recruitmentConfigSchema,
  trackingLookupSchema,
  updateAdminMemberPermissionsSchema,
} from '../validation/schemas';
import {
  isDataImageUrl,
  loadCustomPortalMedia,
  saveCustomPortalMedia,
} from '../utils/imageUpload';
import { resolveFestivalConfig } from '../utils/festivalUtils';
import {
  buildBackupVaultSummary,
  canonicalSerialize,
  computeBrowserSha256,
  estimateUtf8Bytes,
  MAX_FIRESTORE_SAFE_BYTES,
  sanitizeBackupId,
  sanitizeBackupNote,
  stripUndefinedDeep,
  type BackupVaultSummary,
} from '../utils/firebaseStorageTools';

export function toDate(val: unknown): Date | null {
  if (!val) return null;
  if (val instanceof Timestamp) return val.toDate();
  if (val instanceof Date) return val;
  return null;
}

export function makeSafeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 9);
  return `${prefix}_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '_');
}

export function generateApplicationId(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  let suffix = '';
  for (let i = 0; i < 6; i += 1) {
    suffix += alphabet[bytes[i] % alphabet.length];
  }
  const year = new Date().getFullYear();
  return `YTMOD-${year}-${suffix}`;
}

export async function computeLookupHash(applicationId: string, email: string): Promise<string> {
  const normalized = `${applicationId.trim().toUpperCase()}:${email.trim().toLowerCase()}`;
  const data = new TextEncoder().encode(normalized);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

const PORTAL_CONFIG_CACHE_KEY = 'tu_portal_config_cache_v1';

export function loadCachedRecruitmentConfig(): RecruitmentConfig | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(PORTAL_CONFIG_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      data?: Record<string, unknown>;
      updatedAtMs?: number | null;
    };
    if (!parsed || typeof parsed !== 'object' || !parsed.data || typeof parsed.data !== 'object') {
      return null;
    }
    const hydrated = mapRecruitmentConfigDoc(parsed.data);
    return {
      ...hydrated,
      updatedAt:
        typeof parsed.updatedAtMs === 'number' && Number.isFinite(parsed.updatedAtMs)
          ? new Date(parsed.updatedAtMs)
          : hydrated.updatedAt,
    };
  } catch {
    return null;
  }
}

export function saveCachedRecruitmentConfig(rawData: Record<string, unknown>): void {
  if (typeof window === 'undefined') return;
  try {
    const updatedAtDate = toDate(rawData.updatedAt);
    const { updatedAt: _ignored, ...serializable } = rawData;
    window.localStorage.setItem(
      PORTAL_CONFIG_CACHE_KEY,
      JSON.stringify({
        data: serializable,
        updatedAtMs: updatedAtDate ? updatedAtDate.getTime() : null,
      })
    );
  } catch {
    // Ignore quota or restricted storage errors
  }
}

export async function getAdminSessionInfo(user: User | null): Promise<{
  isAdmin: boolean;
  permissions: AdminPermissions | null;
  source?: 'owner' | 'admins' | 'custom_admins' | null;
}> {
  if (!user || !user.emailVerified) {
    return { isAdmin: false, permissions: null, source: null };
  }
  if (isBootstrappedAdminEmail(user.email)) {
    return { isAdmin: true, permissions: { ...ALL_ADMIN_PERMISSIONS }, source: 'owner' };
  }

  const normalizedEmail = (user.email || '').trim().toLowerCase();
  const [adminResult, customResult] = await Promise.allSettled([
    getDoc(doc(db, 'admins', user.uid)),
    normalizedEmail
      ? getDoc(doc(db, 'custom_admins', normalizedEmail))
      : Promise.resolve(null),
  ]);

  if (adminResult.status === 'fulfilled' && adminResult.value && adminResult.value.exists()) {
    const data = adminResult.value.data();
    return {
      isAdmin: true,
      source: 'admins',
      permissions: resolveAdminPermissions(
        data.permissions as Partial<AdminPermissions> | undefined,
        true
      ),
    };
  }

  if (customResult.status === 'fulfilled' && customResult.value && customResult.value.exists()) {
    const data = customResult.value.data();
    if (data.status === 'active') {
      return {
        isAdmin: true,
        source: 'custom_admins',
        permissions: resolveAdminPermissions(
          data.permissions as Partial<AdminPermissions> | undefined,
          true
        ),
      };
    }
  }

  return { isAdmin: false, permissions: null, source: null };
}

export async function checkIsAdmin(user: User | null): Promise<boolean> {
  const session = await getAdminSessionInfo(user);
  return session.isAdmin;
}

export async function writeActivityLog(params: {
  category: ActivityReportEntry['category'];
  action: string;
  targetId: string;
  summary: string;
}): Promise<void> {
  const user = auth.currentUser;
  if (!user) return;
  const logId = makeSafeId('act');
  const path = `activity_logs/${logId}`;
  try {
    await setDoc(doc(db, 'activity_logs', logId), {
      id: logId,
      actorUid: user.uid,
      actorName: (user.displayName || user.email || 'Channel Owner').slice(0, 100),
      actorEmail: (user.email || '').slice(0, 200),
      category: params.category,
      action: params.action.slice(0, 100),
      targetId: params.targetId.slice(0, 128),
      summary: params.summary.slice(0, 400),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function fetchRecruitmentConfigOnce(): Promise<RecruitmentConfig> {
  try {
    const snap = await getDoc(doc(db, 'recruitment_config', 'global'));
    if (!snap.exists()) {
      return { ...DEFAULT_RECRUITMENT_CONFIG, updatedAt: null };
    }
    return mapRecruitmentConfigDoc(snap.data());
  } catch {
    return { ...DEFAULT_RECRUITMENT_CONFIG, updatedAt: null };
  }
}

export async function saveRecruitmentConfig(params: {
  channelName: string;
  channelTagline: string;
  availability: RecruitmentConfig['availability'];
  availabilityBanner: string;
  requirements: string[];
  questions: ApplicationQuestion[];
  siteCustomization: SiteCustomization;
  programs: ApplicationProgram[];
  scope?: 'customization' | 'programs' | 'all';
}): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error('Channel owner authentication required.');
  const parsed = recruitmentConfigSchema.safeParse(params);
  if (!parsed.success) {
    throw new Error(getFirstZodError(parsed));
  }

  const sanitizeQuestion = (q: ApplicationQuestion, idx: number): ApplicationQuestion => {
    const type = q.type || 'textarea';
    const options =
      type === 'select'
        ? (q.options || []).map((o) => o.trim()).filter(Boolean).slice(0, 15)
        : [];
    return {
      id: q.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64) || `q_${idx + 1}`,
      prompt: q.prompt,
      placeholder: q.placeholder || '',
      required: Boolean(q.required),
      type,
      ...(options.length > 0 ? { options } : {}),
    };
  };

  const cleanQuestions = parsed.data.questions.map(sanitizeQuestion);

  const cleanPrograms = parsed.data.programs.map((prog, pIdx) => ({
    id: prog.id.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 64) || `program-${pIdx + 1}`,
    title: prog.title,
    badge: prog.badge || '',
    description: prog.description,
    availability: prog.availability,
    accentColor: prog.accentColor || '',
    ctaLabel: prog.ctaLabel || '',
    minimumAge: typeof prog.minimumAge === 'number' ? prog.minimumAge : 13,
    applyInstructions: prog.applyInstructions || '',
    successMessage: prog.successMessage || '',
    sectionHeadings: {
      personalTitle: prog.sectionHeadings?.personalTitle || '',
      youtubeTitle: prog.sectionHeadings?.youtubeTitle || '',
      experienceTitle: prog.sectionHeadings?.experienceTitle || '',
      questionsTitle: prog.sectionHeadings?.questionsTitle || '',
    },
    requirements: prog.requirements,
    questions: prog.questions.map(sanitizeQuestion),
  }));

  const path = 'recruitment_config/global';
  const scope = params.scope || 'all';
  const isNotFound = (err: unknown) => {
    const code = (err as { code?: string })?.code;
    return code === 'not-found';
  };
  const fullPayload = {
    id: 'global',
    channelName: parsed.data.channelName,
    channelTagline: parsed.data.channelTagline,
    availability: parsed.data.availability,
    availabilityBanner: parsed.data.availabilityBanner,
    requirements: parsed.data.requirements,
    questions: cleanQuestions,
    siteCustomization: parsed.data.siteCustomization,
    programs: cleanPrograms,
    updatedBy: user.uid,
    updatedAt: serverTimestamp(),
  };

  try {
    const configRef = doc(db, 'recruitment_config', 'global');

    if (scope === 'customization') {
      try {
        await updateDoc(configRef, {
          id: 'global',
          channelName: parsed.data.channelName,
          channelTagline: parsed.data.channelTagline,
          siteCustomization: parsed.data.siteCustomization,
          updatedBy: user.uid,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        if (!isNotFound(err)) throw err;
        await setDoc(configRef, fullPayload);
      }
      void writeActivityLog({
        category: 'config',
        action: 'Site Customizer Updated',
        targetId: 'global',
        summary: `Updated portal branding, theme, and copy for ${parsed.data.channelName}.`,
      }).catch(() => {});
    } else if (scope === 'programs') {
      try {
        await updateDoc(configRef, {
          id: 'global',
          availability: parsed.data.availability,
          availabilityBanner: parsed.data.availabilityBanner,
          requirements: parsed.data.requirements,
          questions: cleanQuestions,
          programs: cleanPrograms,
          updatedBy: user.uid,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        if (!isNotFound(err)) throw err;
        await setDoc(configRef, fullPayload);
      }
      void writeActivityLog({
        category: 'config',
        action: 'Programs & Questions Updated',
        targetId: 'global',
        summary: `Updated ${cleanPrograms.length} application program(s), availability "${parsed.data.availability}", and ${cleanQuestions.length} default questions.`,
      }).catch(() => {});
    } else {
      await setDoc(configRef, fullPayload);
      void writeActivityLog({
        category: 'config',
        action: 'Website & Recruitment Updated',
        targetId: 'global',
        summary: `Updated site customization, ${cleanPrograms.length} application program(s), availability "${parsed.data.availability}", and ${cleanQuestions.length} default questions.`,
      }).catch(() => {});
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function submitModeratorApplication(
  input: ModeratorApplicationInput,
  channelName: string
): Promise<{
  applicationId: string;
  email: string;
  emailOutcome: {
    deliveryStatus: 'sent' | 'preview_only' | 'failed';
    provider: string;
    message: string;
  };
}> {
  const applicantUser = auth.currentUser;
  if (!applicantUser) {
    throw new Error('Please sign in with Google before submitting your application.');
  }
  if (!applicantUser.emailVerified) {
    throw new Error('Your Google account email must be verified before submitting an application.');
  }

  const parsed = applicationSubmissionSchema.safeParse({
    ...input,
    youtubeChannelUrl: normalizeYouTubeChannelUrl(input.youtubeChannelUrl),
    youtubeHandle: normalizeYouTubeHandle(input.youtubeHandle),
  });
  if (!parsed.success) {
    throw new Error(getFirstZodError(parsed));
  }

  const cleanData = parsed.data;
  const applicationId = generateApplicationId();
  const normalizedEmail = cleanData.email.trim().toLowerCase();
  const lookupHash = await computeLookupHash(applicationId, normalizedEmail);
  const programId = (cleanData.programId || 'yt-moderator').trim().slice(0, 64);
  const programTitle = (cleanData.programTitle || 'YouTube Livestream Moderator').trim().slice(0, 120);

  const cleanAnswers: Record<string, string> = {};
  for (const [k, v] of Object.entries(cleanData.answers)) {
    if (Object.keys(cleanAnswers).length >= 20) break;
    const cleanKey = k.trim().slice(0, 240);
    if (cleanKey) {
      cleanAnswers[cleanKey] = String(v ?? '').trim().slice(0, 1500);
    }
  }
  if (Object.keys(cleanAnswers).length === 0) {
    throw new Error('Please answer the application questions.');
  }

  const cleanDiscordHandle = (cleanData.discordHandle || '').trim().slice(0, 64);
  const cleanDiscordUserId = (cleanData.discordUserId || '').trim().slice(0, 32);
  const cleanPreferredContact = (cleanData.preferredContact || 'Portal DM') as PreferredContactMethod;

  const commitSubmission = async (opts: {
    includeDiscordUserId: boolean;
    includeContactPrefs: boolean;
  }) => {
    const answersForWrite: Record<string, string> = { ...cleanAnswers };
    if (!opts.includeDiscordUserId && cleanDiscordUserId && Object.keys(answersForWrite).length < 20) {
      answersForWrite['Discord User ID'] = cleanDiscordUserId;
    }
    if (!opts.includeContactPrefs) {
      if (cleanDiscordHandle && Object.keys(answersForWrite).length < 20) {
        answersForWrite['Discord Username'] = cleanDiscordHandle;
      }
      if (cleanPreferredContact && Object.keys(answersForWrite).length < 20) {
        answersForWrite['Preferred Contact'] = cleanPreferredContact;
      }
    }

    const batch = writeBatch(db);
    const appRef = doc(db, 'applications', applicationId);
    const lookupRef = doc(db, 'application_status_lookup', lookupHash);

    const appPayload: Record<string, unknown> = {
      id: applicationId,
      lookupHash,
      applicantUid: applicantUser.uid,
      programId,
      programTitle,
      fullName: cleanData.fullName,
      email: normalizedEmail,
      age: cleanData.age,
      country: cleanData.country,
      ...(opts.includeContactPrefs ? { preferredContact: cleanPreferredContact } : {}),
      ...(opts.includeContactPrefs && cleanDiscordHandle
        ? { discordHandle: cleanDiscordHandle }
        : {}),
      ...(opts.includeContactPrefs && opts.includeDiscordUserId && cleanDiscordUserId
        ? { discordUserId: cleanDiscordUserId }
        : {}),
      youtubeChannelName: cleanData.youtubeChannelName,
      youtubeChannelUrl: cleanData.youtubeChannelUrl,
      youtubeHandle: cleanData.youtubeHandle,
      subscriberCount: cleanData.subscriberCount || '',
      channelCreationYear: cleanData.channelCreationYear || '',
      previouslyModerator: cleanData.previouslyModerator,
      watchingDuration: cleanData.watchingDuration,
      livestreamFrequency: cleanData.livestreamFrequency,
      chatActivity: cleanData.chatActivity,
      moderatedOtherChannels: cleanData.moderatedOtherChannels,
      answers: answersForWrite,
      acceptedPrivacyPolicy: true,
      confirmedAccuracy: true,
      status: 'Submitted' as ApplicationStatus,
      privateAdminNotes: '',
      publicApplicantNotes: '',
      reviewedBy: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    batch.set(appRef, appPayload);

    batch.set(lookupRef, {
      lookupHash,
      applicationId,
      programId,
      programTitle,
      applicantName: cleanData.fullName,
      youtubeHandle: cleanData.youtubeHandle,
      status: 'Submitted' as ApplicationStatus,
      publicApplicantNotes: '',
      submittedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
  };

  try {
    await commitSubmission({
      includeDiscordUserId: Boolean(cleanDiscordUserId),
      includeContactPrefs: true,
    });
  } catch (error) {
    if (!isFirestorePermissionDenied(error)) {
      handleFirestoreError(error, OperationType.CREATE, `applications/${applicationId}`);
    }

    const latestConfig = await fetchRecruitmentConfigOnce();
    if (latestConfig.availability !== 'open') {
      throw new Error(
        latestConfig.availabilityBanner ||
          'Applications are currently paused or closed by the channel owner.'
      );
    }

    let lastErr: unknown = error;
    if (cleanDiscordUserId) {
      try {
        await commitSubmission({
          includeDiscordUserId: false,
          includeContactPrefs: true,
        });
        lastErr = null;
      } catch (retryErr) {
        lastErr = retryErr;
      }
    }

    if (lastErr && isFirestorePermissionDenied(lastErr)) {
      try {
        await commitSubmission({
          includeDiscordUserId: false,
          includeContactPrefs: false,
        });
        lastErr = null;
      } catch (legacyRetryErr) {
        lastErr = legacyRetryErr;
      }
    }

    if (lastErr) {
      handleFirestoreError(lastErr, OperationType.CREATE, `applications/${applicationId}`);
    }
  }

  let emailOutcome: {
    deliveryStatus: 'sent' | 'preview_only' | 'failed';
    provider: string;
    message: string;
  } = {
    deliveryStatus: 'preview_only',
    provider: 'template_preview',
    message: 'Application saved. Portal notification notice generated.',
  };

  try {
    const resp = await fetch('/api/emails/submitted', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        applicationId,
        applicantName: cleanData.fullName,
        applicantEmail: normalizedEmail,
        youtubeHandle: cleanData.youtubeHandle,
        channelName,
      }),
    });
    const resData = await resp.json();
    const deliveryStatus = (resData.deliveryStatus || 'preview_only') as
      | 'sent'
      | 'preview_only'
      | 'failed';
    const provider = String(resData.provider || 'portal_notification');
    const errorMessage = String(resData.errorMessage || '');

    emailOutcome = {
      deliveryStatus,
      provider,
      message: 'Application saved. Confirmation HTML notice generated.',
    };

    const emailLogId = `email_sub_${applicationId}`;
    await setDoc(doc(db, 'email_logs', emailLogId), {
      id: emailLogId,
      applicationId,
      recipientName: cleanData.fullName.slice(0, 100),
      recipientEmail: normalizedEmail.slice(0, 200),
      templateKey: 'submitted' as EmailTemplateKey,
      subject: String(resData.subject || `[${channelName}] Application Received — ${applicationId}`).slice(
        0,
        200
      ),
      deliveryStatus,
      provider: provider.slice(0, 40),
      errorMessage: errorMessage.slice(0, 300),
      triggeredBy: 'applicant_submission',
      createdAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal: application already committed atomically
  }

  // Fire non-fatal Discord alert if user email is verified
  if (applicantUser.emailVerified) {
    try {
      const token = await applicantUser.getIdToken();
      await fetch('/api/discord/submitted', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          event: 'submitted',
          channelName,
          applicationId,
          programTitle,
          applicantName: cleanData.fullName,
          youtubeHandle: cleanData.youtubeHandle,
          discordUserId: (cleanData.discordUserId || '').trim() || undefined,
        }),
      });
    } catch {
      // Non-fatal
    }
  }

  return {
    applicationId,
    email: normalizedEmail,
    emailOutcome,
  };
}

export async function fetchMyApplications(uid: string): Promise<ModeratorApplication[]> {
  try {
    const q = query(
      collection(db, 'applications'),
      where('applicantUid', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(25)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => mapApplicationDoc(d.data()));
  } catch {
    // Fallback without orderBy in case composite index is still building
    try {
      const fallbackQ = query(
        collection(db, 'applications'),
        where('applicantUid', '==', uid),
        limit(25)
      );
      const snap = await getDocs(fallbackQ);
      return snap.docs
        .map((d) => mapApplicationDoc(d.data()))
        .sort((a, b) => (b.createdAt?.getTime() || 0) - (a.createdAt?.getTime() || 0));
    } catch {
      return [];
    }
  }
}

export async function trackApplicationStatus(
  applicationId: string,
  email: string
): Promise<ApplicationStatusLookup | null> {
  const parsed = trackingLookupSchema.safeParse({ applicationId, email });
  if (!parsed.success) {
    throw new Error(getFirstZodError(parsed));
  }

  const lookupHash = await computeLookupHash(parsed.data.applicationId, parsed.data.email);
  const path = `application_status_lookup/${lookupHash}`;
  try {
    const snap = await getDoc(doc(db, 'application_status_lookup', lookupHash));
    if (!snap.exists()) return null;
    return mapLookupDoc(snap.data());
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function updateApplicationReview(params: {
  application: ModeratorApplication;
  status: ApplicationStatus;
  privateAdminNotes: string;
  publicApplicantNotes: string;
  discordUserId?: string;
  channelName: string;
  sendStatusEmail?: boolean;
  sendDiscordStatusDm?: boolean;
}): Promise<{
  emailDispatched: boolean;
  deliveryStatus?: 'sent' | 'preview_only' | 'failed';
  emailMessage?: string;
  discordDmSent?: boolean;
  discordDmMessage?: string;
  discordDmError?: string;
  resolvedDiscordUserId?: string;
}> {
  const user = auth.currentUser;
  if (!user) throw new Error('Channel owner authentication required.');

  const cleanDiscordUserId =
    params.discordUserId !== undefined
      ? params.discordUserId.trim().slice(0, 32)
      : (params.application.discordUserId || '').trim().slice(0, 32);

  const parsed = adminReviewUpdateSchema.safeParse({
    status: params.status,
    privateAdminNotes: params.privateAdminNotes,
    publicApplicantNotes: params.publicApplicantNotes,
    discordUserId: cleanDiscordUserId,
  });
  if (!parsed.success) {
    throw new Error(getFirstZodError(parsed));
  }

  const statusChanged = params.application.status !== params.status;
  const shouldSendEmail = Boolean(params.sendStatusEmail ?? statusChanged);

  const existingDiscordUserId = (params.application.discordUserId || '').trim();
  const shouldIncludeDiscordUserId =
    params.discordUserId !== undefined && cleanDiscordUserId !== existingDiscordUserId;

  const cleanLookupHash = (params.application.lookupHash || '').trim();
  let lookupExists = true;
  if (/^[a-f0-9]{64}$/.test(cleanLookupHash)) {
    try {
      const lookupSnap = await getDoc(doc(db, 'application_status_lookup', cleanLookupHash));
      lookupExists = lookupSnap.exists();
    } catch {
      lookupExists = true;
    }
  }

  const commitReviewBatch = async (includeDiscordUserId: boolean) => {
    const batch = writeBatch(db);
    batch.update(doc(db, 'applications', params.application.id), {
      status: params.status,
      privateAdminNotes: params.privateAdminNotes.trim().slice(0, 2000),
      publicApplicantNotes: params.publicApplicantNotes.trim().slice(0, 1000),
      ...(includeDiscordUserId ? { discordUserId: cleanDiscordUserId } : {}),
      reviewedBy: user.uid,
      updatedAt: serverTimestamp(),
    });

    if (/^[a-f0-9]{64}$/.test(cleanLookupHash)) {
      const lookupRef = doc(db, 'application_status_lookup', cleanLookupHash);
      const cleanPublicNote = params.publicApplicantNotes.trim().slice(0, 1000);
      if (lookupExists) {
        batch.update(lookupRef, {
          status: params.status,
          publicApplicantNotes: cleanPublicNote,
          updatedAt: serverTimestamp(),
        });
      } else {
        const safeName = (params.application.fullName || 'Applicant').trim();
        const safeHandle = (params.application.youtubeHandle || '@applicant').trim();
        batch.set(lookupRef, {
          lookupHash: cleanLookupHash,
          applicationId: params.application.id,
          programId: (params.application.programId || 'yt-moderator').slice(0, 64),
          programTitle: (params.application.programTitle || 'YouTube Livestream Moderator').slice(0, 120),
          applicantName: (safeName.length >= 2 ? safeName : 'Applicant').slice(0, 100),
          youtubeHandle: (safeHandle.length >= 2 ? safeHandle : '@applicant').slice(0, 80),
          status: params.status,
          publicApplicantNotes: cleanPublicNote,
          submittedAt: params.application.createdAt
            ? Timestamp.fromDate(params.application.createdAt)
            : serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }

    await batch.commit();
  };

  try {
    await commitReviewBatch(shouldIncludeDiscordUserId);
  } catch (error) {
    if (shouldIncludeDiscordUserId && isFirestorePermissionDenied(error)) {
      try {
        await commitReviewBatch(false);
      } catch (retryErr) {
        handleFirestoreError(retryErr, OperationType.UPDATE, `applications/${params.application.id}`);
      }
    } else {
      handleFirestoreError(error, OperationType.UPDATE, `applications/${params.application.id}`);
    }
  }

  await writeActivityLog({
    category: 'application',
    action: `Status Updated to ${params.status}`,
    targetId: params.application.id,
    summary: `Updated ${params.application.fullName} (${params.application.youtubeHandle}) from ${params.application.status} to ${params.status}.`,
  });

  if (statusChanged) {
    void triggerDiscordStatusNotification({
      channelName: params.channelName,
      applicationId: params.application.id,
      programTitle: params.application.programTitle,
      applicantName: params.application.fullName,
      youtubeHandle: params.application.youtubeHandle,
      status: params.status,
      publicApplicantNotes: params.publicApplicantNotes.trim(),
    });
  }

  let discordDmSent = false;
  let discordDmMessage: string | undefined;
  let discordDmError: string | undefined;
  let resolvedDiscordUserId: string | undefined;

  if (params.sendDiscordStatusDm) {
    try {
      const dmRes = await sendApplicantStatusViaDiscordDm({
        applicationId: params.application.id,
        channelName: params.channelName,
        programTitle: params.application.programTitle,
        applicantName: params.application.fullName,
        youtubeHandle: params.application.youtubeHandle,
        status: params.status,
        publicApplicantNotes: params.publicApplicantNotes.trim(),
        recipientUserId: cleanDiscordUserId || undefined,
        discordHandle: params.application.discordHandle,
        saveResolvedUserId: true,
      });
      discordDmSent = dmRes.ok;
      discordDmMessage = dmRes.message;
      resolvedDiscordUserId = dmRes.recipientUserId;
    } catch (dmErr) {
      discordDmSent = false;
      discordDmError =
        dmErr instanceof Error ? dmErr.message : 'Unable to send applicant Discord DM.';
    }
  }

  if (!shouldSendEmail) {
    return {
      emailDispatched: false,
      discordDmSent,
      discordDmMessage,
      discordDmError,
      resolvedDiscordUserId,
    };
  }

  try {
    const token = await user.getIdToken();
    const resp = await fetch('/api/emails/status-update', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        applicationId: params.application.id,
        applicantName: params.application.fullName,
        applicantEmail: params.application.email,
        youtubeHandle: params.application.youtubeHandle,
        channelName: params.channelName,
        status: params.status,
        publicApplicantNotes: params.publicApplicantNotes.trim(),
      }),
    });

    const data = await resp.json();
    const deliveryStatus = (data.deliveryStatus || 'preview_only') as
      | 'sent'
      | 'preview_only'
      | 'failed';
    const provider = String(data.provider || 'portal_notification');
    const errorMessage = String(data.errorMessage || '');
    const emailLogId = makeSafeId('email');

    await setDoc(doc(db, 'email_logs', emailLogId), {
      id: emailLogId,
      applicationId: params.application.id,
      recipientName: params.application.fullName.slice(0, 100),
      recipientEmail: params.application.email.slice(0, 200),
      templateKey: statusToTemplateKey(params.status),
      subject: String(
        data.subject || `[${params.channelName}] ${params.status} — ${params.application.id}`
      ).slice(0, 200),
      deliveryStatus,
      provider: provider.slice(0, 40),
      errorMessage: errorMessage.slice(0, 300),
      triggeredBy: user.uid,
      createdAt: serverTimestamp(),
    });

    await writeActivityLog({
      category: 'email',
      action: `Status Notice (${params.status})`,
      targetId: params.application.id,
      summary: `Generated ${params.status} portal notice for ${params.application.email}.`,
    });

    return {
      emailDispatched: true,
      deliveryStatus,
      emailMessage: `Status notification recorded and HTML notice generated for ${params.application.email}.`,
      discordDmSent,
      discordDmMessage,
      discordDmError,
      resolvedDiscordUserId,
    };
  } catch (err) {
    return {
      emailDispatched: false,
      deliveryStatus: 'failed',
      emailMessage: err instanceof Error ? err.message : 'Status notice logging failed.',
      discordDmSent,
      discordDmMessage,
      discordDmError,
      resolvedDiscordUserId,
    };
  }
}

export async function bulkUpdateApplicationsStatus(params: {
  applications: ModeratorApplication[];
  status: ApplicationStatus;
  publicApplicantNotes?: string;
}): Promise<number> {
  const user = auth.currentUser;
  if (!user) throw new Error('Channel owner authentication required.');
  if (params.applications.length === 0) return 0;

  // Chunk into batches of 200 apps (400 writes < 500 Firestore batch limit)
  const chunkSize = 200;
  for (let i = 0; i < params.applications.length; i += chunkSize) {
    const chunk = params.applications.slice(i, i + chunkSize);
    const lookupExistsFlags = await Promise.all(
      chunk.map(async (app) => {
        const hash = (app.lookupHash || '').trim();
        if (!/^[a-f0-9]{64}$/.test(hash)) return false;
        try {
          const snap = await getDoc(doc(db, 'application_status_lookup', hash));
          return snap.exists();
        } catch {
          return false;
        }
      })
    );

    const batch = writeBatch(db);
    for (let idx = 0; idx < chunk.length; idx += 1) {
      const app = chunk[idx];
      const note =
        params.publicApplicantNotes !== undefined
          ? params.publicApplicantNotes.trim().slice(0, 1000)
          : (app.publicApplicantNotes || '').slice(0, 1000);
      batch.update(doc(db, 'applications', app.id), {
        status: params.status,
        publicApplicantNotes: note,
        reviewedBy: user.uid,
        updatedAt: serverTimestamp(),
      });
      if (lookupExistsFlags[idx]) {
        batch.update(doc(db, 'application_status_lookup', app.lookupHash.trim()), {
          status: params.status,
          publicApplicantNotes: note,
          updatedAt: serverTimestamp(),
        });
      }
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, 'applications/bulk');
    }
  }

  await writeActivityLog({
    category: 'application',
    action: `Bulk Status -> ${params.status}`,
    targetId: `${params.applications.length}_apps`,
    summary: `Batch updated ${params.applications.length} application(s) to "${params.status}".`,
  });

  return params.applications.length;
}

export async function bulkDeleteApplications(
  applications: ModeratorApplication[]
): Promise<number> {
  const user = auth.currentUser;
  if (!user) throw new Error('Channel owner authentication required.');
  if (applications.length === 0) return 0;

  const chunkSize = 200;
  for (let i = 0; i < applications.length; i += chunkSize) {
    const chunk = applications.slice(i, i + chunkSize);
    const batch = writeBatch(db);
    for (const app of chunk) {
      batch.delete(doc(db, 'applications', app.id));
      const hash = (app.lookupHash || '').trim();
      if (/^[a-f0-9]{64}$/.test(hash)) {
        batch.delete(doc(db, 'application_status_lookup', hash));
      }
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, 'applications/bulk');
    }
  }

  await writeActivityLog({
    category: 'application',
    action: 'Bulk Delete Applications',
    targetId: `${applications.length}_apps`,
    summary: `Permanently deleted ${applications.length} application record(s).`,
  });

  return applications.length;
}

export async function deleteApplicationRecord(application: ModeratorApplication): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error('Channel owner authentication required.');
  const batch = writeBatch(db);
  batch.delete(doc(db, 'applications', application.id));
  const hash = (application.lookupHash || '').trim();
  if (/^[a-f0-9]{64}$/.test(hash)) {
    batch.delete(doc(db, 'application_status_lookup', hash));
  }
  try {
    await batch.commit();
    await writeActivityLog({
      category: 'application',
      action: 'Application Deleted',
      targetId: application.id,
      summary: `Deleted application ${application.id} (${application.fullName}).`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `applications/${application.id}`);
  }
}

export async function logManualEmailShare(params: {
  applicationId: string;
  recipientName: string;
  recipientEmail: string;
  templateKey: EmailTemplateKey;
  subject: string;
  provider?: string;
}): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error('Administrator authentication required.');
  const rawAppId = params.applicationId.trim().toUpperCase();
  const safeAppId = /^YTMOD-[0-9]{4}-[A-Z0-9]{6}$/.test(rawAppId)
    ? rawAppId
    : generateApplicationId();
  const cleanName = (params.recipientName.trim() || 'Applicant').slice(0, 100);
  const rawEmail = params.recipientEmail.trim();
  const cleanEmail = (rawEmail.length >= 3 && rawEmail.includes('@') ? rawEmail : 'applicant@example.com').slice(0, 200);
  const cleanSubject = (params.subject.trim() || `Manual Notice — ${safeAppId}`).slice(0, 200);
  const cleanProvider = (params.provider?.trim() || 'manual_html_share').slice(0, 40);
  const emailLogId = makeSafeId('email_manual');

  try {
    await setDoc(doc(db, 'email_logs', emailLogId), {
      id: emailLogId,
      applicationId: safeAppId,
      recipientName: cleanName,
      recipientEmail: cleanEmail,
      templateKey: params.templateKey,
      subject: cleanSubject,
      deliveryStatus: 'sent' as const,
      provider: cleanProvider,
      errorMessage: '',
      triggeredBy: user.uid,
      createdAt: serverTimestamp(),
    });
    await writeActivityLog({
      category: 'email',
      action: `Manual HTML Mail (${params.templateKey})`,
      targetId: safeAppId,
      summary: `Prepared and shared manual HTML mail (${cleanProvider}) for ${cleanEmail}.`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `email_logs/${emailLogId}`);
  }
}

export async function deleteEmailLogEntry(logId: string): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error('Administrator authentication required.');
  try {
    await deleteDoc(doc(db, 'email_logs', logId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `email_logs/${logId}`);
  }
}

export async function clearEmailLogs(logs: EmailDeliveryLog[]): Promise<number> {
  const user = auth.currentUser;
  if (!user) throw new Error('Administrator authentication required.');
  if (logs.length === 0) return 0;

  const CHUNK_SIZE = 400;
  for (let i = 0; i < logs.length; i += CHUNK_SIZE) {
    const slice = logs.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const entry of slice) {
      batch.delete(doc(db, 'email_logs', entry.id));
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, 'email_logs/clear');
    }
  }
  return logs.length;
}

export async function deleteActivityLogEntry(logId: string): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error('Administrator authentication required.');
  try {
    await deleteDoc(doc(db, 'activity_logs', logId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `activity_logs/${logId}`);
  }
}

export async function clearActivityLogs(logs: ActivityReportEntry[]): Promise<number> {
  const user = auth.currentUser;
  if (!user) throw new Error('Administrator authentication required.');
  if (logs.length === 0) return 0;

  const CHUNK_SIZE = 400;
  for (let i = 0; i < logs.length; i += CHUNK_SIZE) {
    const slice = logs.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const entry of slice) {
      batch.delete(doc(db, 'activity_logs', entry.id));
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, 'activity_logs/clear');
    }
  }
  return logs.length;
}

export async function addDelegatedAdmin(params: {
  userId: string;
  email: string;
  roleLabel?: string;
  permissions?: AdminPermissions;
}): Promise<void> {
  const caller = auth.currentUser;
  if (!caller) throw new Error('Channel owner authentication required.');
  const uid = params.userId.trim();
  const email = params.email.trim().toLowerCase();
  const roleLabel = (params.roleLabel || 'Moderator Reviewer').trim().slice(0, 60) || 'Moderator Reviewer';
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(uid)) {
    throw new Error('Firebase UID must contain only letters, numbers, dashes, or underscores.');
  }
  if (!email.includes('@')) {
    throw new Error('Enter a valid email address for the team member.');
  }
  const permCheck = adminPermissionsSchema.safeParse(
    params.permissions || DEFAULT_REVIEWER_PERMISSIONS
  );
  if (!permCheck.success) {
    throw new Error(getFirstZodError(permCheck));
  }

  const grantedList = ADMIN_PERMISSION_META.filter((m) => permCheck.data[m.key]).map((m) => m.label);

  try {
    await setDoc(doc(db, 'admins', uid), {
      userId: uid,
      email,
      grantedBy: caller.uid,
      roleLabel,
      permissions: permCheck.data,
      createdAt: serverTimestamp(),
    });
    await writeActivityLog({
      category: 'admin',
      action: 'Managing Team Member Added',
      targetId: uid,
      summary: `Granted ${roleLabel} access to ${email} (${grantedList.join(', ')}).`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `admins/${uid}`);
  }
}

export async function updateDelegatedAdminMember(params: {
  userId: string;
  email: string;
  roleLabel: string;
  permissions: AdminPermissions;
}): Promise<void> {
  const caller = auth.currentUser;
  if (!caller) throw new Error('Channel owner authentication required.');
  if (caller.uid === params.userId) {
    throw new Error('You cannot modify your own active managing team permissions.');
  }
  const parsed = updateAdminMemberPermissionsSchema.safeParse(params);
  if (!parsed.success) {
    throw new Error(getFirstZodError(parsed));
  }
  const grantedList = ADMIN_PERMISSION_META.filter((m) => parsed.data.permissions[m.key]).map(
    (m) => m.label
  );

  try {
    await updateDoc(doc(db, 'admins', parsed.data.userId), {
      roleLabel: parsed.data.roleLabel,
      permissions: parsed.data.permissions,
    });
    await writeActivityLog({
      category: 'admin',
      action: 'Team Member Permissions Updated',
      targetId: parsed.data.userId,
      summary: `Updated ${params.email} to ${parsed.data.roleLabel} (${grantedList.join(', ')}).`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `admins/${parsed.data.userId}`);
  }
}

export async function removeDelegatedAdmin(userId: string, email: string): Promise<void> {
  const caller = auth.currentUser;
  if (!caller) throw new Error('Channel owner authentication required.');
  if (caller.uid === userId) throw new Error('You cannot revoke your own active session.');
  try {
    await deleteDoc(doc(db, 'admins', userId));
    await writeActivityLog({
      category: 'admin',
      action: 'Reviewer Admin Access Revoked',
      targetId: userId,
      summary: `Removed delegated admin access for ${email}.`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `admins/${userId}`);
  }
}

export function mapCustomAdminDoc(data: Record<string, unknown>): CustomAdminAccount {
  return {
    email: String(data.email || '').toLowerCase(),
    displayName: String(data.displayName || ''),
    roleLabel: String(data.roleLabel || 'Custom Admin'),
    status: data.status === 'disabled' ? 'disabled' : 'active',
    notes: String(data.notes || ''),
    permissions: resolveAdminPermissions(
      data.permissions as Partial<AdminPermissions> | undefined,
      true
    ),
    createdBy: String(data.createdBy || ''),
    createdByEmail: String(data.createdByEmail || ''),
    createdAt: toDate(data.createdAt),
    updatedAt: toDate(data.updatedAt),
  };
}

export async function createCustomAdminAccount(params: {
  email: string;
  displayName?: string;
  roleLabel: string;
  status?: 'active' | 'disabled';
  notes?: string;
  permissions: AdminPermissions;
}): Promise<void> {
  const caller = auth.currentUser;
  if (!caller) throw new Error('Admin authentication required.');
  const parsed = customAdminAccountSchema.safeParse(params);
  if (!parsed.success) {
    throw new Error(getFirstZodError(parsed));
  }

  const emailId = parsed.data.email;
  const path = `custom_admins/${emailId}`;
  try {
    const ref = doc(db, 'custom_admins', emailId);
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      throw new Error(`A custom admin account for ${emailId} already exists.`);
    }
    await setDoc(ref, {
      email: emailId,
      displayName: parsed.data.displayName,
      roleLabel: parsed.data.roleLabel,
      status: parsed.data.status,
      notes: parsed.data.notes,
      permissions: parsed.data.permissions,
      createdBy: caller.uid,
      createdByEmail: (caller.email || '').toLowerCase(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const grantedList = ADMIN_PERMISSION_META.filter((m) => parsed.data.permissions[m.key]).map(
      (m) => m.label
    );
    await writeActivityLog({
      category: 'admin',
      action: 'Custom Admin Account Created',
      targetId: emailId,
      summary: `Created ${parsed.data.status} custom admin account for ${emailId} (${parsed.data.roleLabel}) with ${grantedList.length}/7 permissions.`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateCustomAdminAccount(params: {
  email: string;
  displayName: string;
  roleLabel: string;
  status: 'active' | 'disabled';
  notes: string;
  permissions: AdminPermissions;
}): Promise<void> {
  const caller = auth.currentUser;
  if (!caller) throw new Error('Admin authentication required.');
  const parsed = customAdminAccountSchema.safeParse(params);
  if (!parsed.success) {
    throw new Error(getFirstZodError(parsed));
  }

  const emailId = parsed.data.email;
  const path = `custom_admins/${emailId}`;
  try {
    await updateDoc(doc(db, 'custom_admins', emailId), {
      email: emailId,
      displayName: parsed.data.displayName,
      roleLabel: parsed.data.roleLabel,
      status: parsed.data.status,
      notes: parsed.data.notes,
      permissions: parsed.data.permissions,
      updatedAt: serverTimestamp(),
    });
    await writeActivityLog({
      category: 'admin',
      action: 'Custom Admin Account Updated',
      targetId: emailId,
      summary: `Updated ${emailId} (${parsed.data.roleLabel}) · Status: ${parsed.data.status}.`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteCustomAdminAccount(email: string): Promise<void> {
  const caller = auth.currentUser;
  if (!caller) throw new Error('Admin authentication required.');
  const emailId = email.trim().toLowerCase();
  if ((caller.email || '').toLowerCase() === emailId) {
    throw new Error('You cannot delete your own active admin account.');
  }
  const path = `custom_admins/${emailId}`;
  try {
    await deleteDoc(doc(db, 'custom_admins', emailId));
    await writeActivityLog({
      category: 'admin',
      action: 'Custom Admin Account Deleted',
      targetId: emailId,
      summary: `Deleted custom admin account for ${emailId}.`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function generateSecureInviteId(): string {
  const alphabet = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  const bytes = new Uint8Array(28);
  crypto.getRandomValues(bytes);
  let suffix = '';
  for (let i = 0; i < 28; i += 1) {
    suffix += alphabet[bytes[i] % alphabet.length];
  }
  return `inv_${suffix}`;
}

export interface DiscordRelayStatusInfo {
  ok: boolean;
  envConfigured: boolean;
  dmBotEnvConfigured: boolean;
  firestoreWebhookConfigured: boolean;
  firestoreBotTokenConfigured: boolean;
  dmBotConfigured: boolean;
  botTokenSource?: 'input' | 'admin_runtime' | 'firestore' | 'host_env' | 'unset';
  webhookSource?: 'input' | 'admin_runtime' | 'firestore' | 'host_env' | 'unset';
  relayWarm: boolean;
  dmRelayWarm: boolean;
  firestoreEnabled: boolean;
  botGateway?: DiscordBotGatewayState;
}

async function safeParseApiJson<T extends Record<string, unknown>>(
  resp: Response,
  fallbackError: string
): Promise<T> {
  const rawText = await resp.text();
  if (!rawText.trim()) {
    if (!resp.ok) {
      throw new Error(`${fallbackError} (HTTP ${resp.status}).`);
    }
    return {} as T;
  }
  try {
    return JSON.parse(rawText) as T;
  } catch {
    const snippet = rawText.replace(/\s+/g, ' ').trim().slice(0, 140);
    throw new Error(
      `${fallbackError}: Server returned a non-JSON response (HTTP ${resp.status}${
        snippet ? ` — ${snippet}` : ''
      }).`
    );
  }
}

export async function syncCustomDiscordMediaToServer(params?: {
  avatarUrl?: string;
  embedImageUrl?: string;
  embedThumbnailUrl?: string;
}): Promise<void> {
  const caller = auth.currentUser;
  if (!caller) return;
  const storedMedia = loadCustomPortalMedia();
  const payload = {
    avatarUrl: params?.avatarUrl ?? storedMedia.discordAvatarUrl,
    embedImageUrl: params?.embedImageUrl ?? storedMedia.discordEmbedBannerUrl,
    embedThumbnailUrl: params?.embedThumbnailUrl ?? storedMedia.discordEmbedThumbnailUrl,
  };
  try {
    const token = await caller.getIdToken();
    await fetch('/api/discord/media-sync', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(payload),
    });
  } catch {
    // non-fatal background sync
  }
}

export async function warmDiscordServerRelay(): Promise<DiscordRelayStatusInfo | null> {
  const caller = auth.currentUser;
  if (!caller) return null;
  try {
    const token = await caller.getIdToken();
    const resp = await fetch('/api/discord/status', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!resp.ok) return null;
    const status = await safeParseApiJson<Record<string, unknown>>(
      resp,
      'Discord relay status check failed'
    );
    void syncCustomDiscordMediaToServer();
    return status as unknown as DiscordRelayStatusInfo;
  } catch {
    return null;
  }
}

export async function fetchDiscordBotGatewayStatus(): Promise<DiscordBotGatewayState | null> {
  const caller = auth.currentUser;
  if (!caller) return null;
  try {
    const token = await caller.getIdToken();
    const resp = await fetch('/api/discord/bot-status', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!resp.ok) return null;
    const data = await safeParseApiJson<{ ok?: boolean; botGateway?: DiscordBotGatewayState }>(
      resp,
      'Discord bot status check failed'
    );
    return data.botGateway ?? null;
  } catch {
    return null;
  }
}

export async function bringDiscordBotOnline(options?: {
  botToken?: string;
  forceReconnect?: boolean;
}): Promise<DiscordBotGatewayState> {
  const caller = auth.currentUser;
  if (!caller) throw new Error('Administrator authentication required.');
  const token = await caller.getIdToken();
  const cleanBotToken = normalizeDiscordBotToken(options?.botToken || '');
  const resp = await fetch('/api/discord/bot-online', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      ...(cleanBotToken ? { botToken: cleanBotToken } : {}),
      ...(options?.forceReconnect ? { forceReconnect: true } : {}),
    }),
  });
  const data = await safeParseApiJson<{
    ok?: boolean;
    error?: string;
    botGateway?: DiscordBotGatewayState;
  }>(resp, 'Failed to bring Discord bot online');
  if (!resp.ok || !data.ok) {
    throw new Error(data.error || 'Could not bring Discord bot online.');
  }
  if (!data.botGateway) {
    throw new Error('Server did not return Discord bot gateway status.');
  }
  return data.botGateway;
}

export async function takeDiscordBotOffline(
  disableAutoConnect = true
): Promise<DiscordBotGatewayState> {
  const caller = auth.currentUser;
  if (!caller) throw new Error('Administrator authentication required.');
  const token = await caller.getIdToken();
  const resp = await fetch('/api/discord/bot-offline', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ disableAutoConnect }),
  });
  const data = await safeParseApiJson<{
    ok?: boolean;
    error?: string;
    botGateway?: DiscordBotGatewayState;
  }>(resp, 'Failed to take Discord bot offline');
  if (!resp.ok || !data.ok || !data.botGateway) {
    throw new Error(data.error || 'Could not disconnect Discord bot.');
  }
  return data.botGateway;
}

export async function updateDiscordBotPresence(
  payload: Partial<DiscordBotPresenceConfig> & { botToken?: string }
): Promise<{
  botGateway: DiscordBotGatewayState;
  liveUpdated: boolean;
  persistedToFirestore?: boolean;
  persistenceWarning?: string;
}> {
  const caller = auth.currentUser;
  if (!caller) throw new Error('Administrator authentication required.');
  const token = await caller.getIdToken();
  const cleanBotToken = normalizeDiscordBotToken(payload.botToken || '');
  const resp = await fetch('/api/discord/bot-status', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      autoConnect: payload.autoConnect,
      status: payload.status,
      activityType: payload.activityType,
      activityText: payload.activityText,
      streamUrl: payload.streamUrl,
      ...(cleanBotToken ? { botToken: cleanBotToken } : {}),
    }),
  });
  const data = await safeParseApiJson<{
    ok?: boolean;
    liveUpdated?: boolean;
    persistedToFirestore?: boolean;
    persistenceWarning?: string;
    error?: string;
    botGateway?: DiscordBotGatewayState;
  }>(resp, 'Failed to update Discord bot status');
  if (!resp.ok || !data.ok || !data.botGateway) {
    throw new Error(data.error || 'Could not update Discord bot status.');
  }
  return {
    botGateway: data.botGateway,
    liveUpdated: Boolean(data.liveUpdated),
    persistedToFirestore: data.persistedToFirestore,
    persistenceWarning: data.persistenceWarning,
  };
}

export async function deleteDiscordBotPreviousStatus(
  index?: number
): Promise<DiscordBotGatewayState> {
  const caller = auth.currentUser;
  if (!caller) throw new Error('Administrator authentication required.');
  const token = await caller.getIdToken();
  const qs = typeof index === 'number' ? `?index=${encodeURIComponent(String(index))}` : '';
  const resp = await fetch(`/api/discord/bot-status/history${qs}`, {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
  const data = await safeParseApiJson<{
    ok?: boolean;
    error?: string;
    botGateway?: DiscordBotGatewayState;
  }>(resp, 'Failed to remove saved bot status');
  if (!resp.ok || !data.ok || !data.botGateway) {
    throw new Error(data.error || 'Could not remove saved bot status.');
  }
  return data.botGateway;
}

export async function saveDiscordConfig(params: {
  enabled: boolean;
  webhookUrl: string;
  botUsername: string;
  avatarUrl: string;
  embedImageUrl?: string;
  embedThumbnailUrl?: string;
  mentionRoleId: string;
  embedColor: string;
  notifyOnSubmitted: boolean;
  notifyOnStatusChange: boolean;
  notifyOnAdminInvite: boolean;
  dmEnabled?: boolean;
  dmRecipientUserIds?: string;
  botToken?: string;
  notifyApplicantStatusDm?: boolean;
}): Promise<void> {
  const caller = auth.currentUser;
  if (!caller) throw new Error('Channel owner authentication required.');
  const normalizedBotToken = normalizeDiscordBotToken(params.botToken || '');

  // If avatarUrl is a local uploaded Data URL, store it in custom portal media & server relay
  // while keeping Firestore admin_integrations/discord.avatarUrl within the 400-char rule limit.
  const rawAvatar = (params.avatarUrl || '').trim();
  const isLocalAvatar = isDataImageUrl(rawAvatar);
  const firestoreAvatarUrl = isLocalAvatar ? '' : rawAvatar;

  saveCustomPortalMedia({
    discordAvatarUrl: rawAvatar,
    ...(params.embedImageUrl !== undefined
      ? { discordEmbedBannerUrl: params.embedImageUrl.trim() }
      : {}),
    ...(params.embedThumbnailUrl !== undefined
      ? { discordEmbedThumbnailUrl: params.embedThumbnailUrl.trim() }
      : {}),
  });

  const parsed = discordConfigSchema.safeParse({
    ...params,
    avatarUrl: firestoreAvatarUrl,
    botToken: normalizedBotToken,
  });
  if (!parsed.success) {
    throw new Error(getFirstZodError(parsed));
  }

  const path = 'admin_integrations/discord';
  try {
    const discordRef = doc(db, 'admin_integrations', 'discord');
    const existingSnap = await getDoc(discordRef);
    const basePayload = {
      id: 'discord' as const,
      enabled: parsed.data.enabled,
      webhookUrl: parsed.data.webhookUrl,
      botUsername: parsed.data.botUsername,
      avatarUrl: parsed.data.avatarUrl,
      mentionRoleId: parsed.data.mentionRoleId,
      embedColor: parsed.data.embedColor,
      notifyOnSubmitted: parsed.data.notifyOnSubmitted,
      notifyOnStatusChange: parsed.data.notifyOnStatusChange,
      notifyOnAdminInvite: parsed.data.notifyOnAdminInvite,
      dmEnabled: Boolean(parsed.data.dmEnabled),
      dmRecipientUserIds: parsed.data.dmRecipientUserIds || '',
      botToken: normalizedBotToken,
      notifyApplicantStatusDm: Boolean(parsed.data.notifyApplicantStatusDm ?? true),
      updatedBy: caller.uid,
      updatedAt: serverTimestamp(),
    };
    if (existingSnap.exists()) {
      await updateDoc(discordRef, basePayload);
    } else {
      await setDoc(discordRef, basePayload);
    }

    void writeActivityLog({
      category: 'config',
      action: 'Discord Notification Settings Updated',
      targetId: 'discord',
      summary: `Discord webhook ${parsed.data.enabled ? 'enabled' : 'disabled'} · Discord DM ${
        parsed.data.dmEnabled ? 'enabled' : 'disabled'
      } · Bot token ${normalizedBotToken ? 'configured' : 'unset'} (${parsed.data.botUsername}).`,
    }).catch(() => {});

    void syncCustomDiscordMediaToServer({
      avatarUrl: rawAvatar,
      embedImageUrl: params.embedImageUrl,
      embedThumbnailUrl: params.embedThumbnailUrl,
    })
      .catch(() => {})
      .finally(() => {
        void warmDiscordServerRelay().catch(() => {});
      });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

function dataUrlToBlob(dataUrl: string): { blob: Blob; filename: string } | null {
  const match = dataUrl.trim().match(/^data:(image\/(png|jpeg|jpg|webp|gif));base64,([A-Za-z0-9+/=]+)$/i);
  if (!match) return null;
  const mimeType = match[1].toLowerCase();
  const ext = match[2].toLowerCase() === 'jpeg' ? 'jpg' : match[2].toLowerCase();
  try {
    const binStr = atob(match[3]);
    const bytes = new Uint8Array(binStr.length);
    for (let i = 0; i < binStr.length; i++) {
      bytes[i] = binStr.charCodeAt(i);
    }
    return {
      blob: new Blob([bytes], { type: mimeType }),
      filename: `custom-${Date.now()}.${ext}`,
    };
  } catch {
    return null;
  }
}

export async function sendTestDiscordNotification(params: {
  webhookUrl?: string;
  botUsername?: string;
  avatarUrl?: string;
  embedImageUrl?: string;
  embedThumbnailUrl?: string;
  mentionRoleId?: string;
  embedColor?: string;
  channelName: string;
}): Promise<{ ok: boolean; message?: string; error?: string }> {
  const caller = auth.currentUser;
  if (!caller) throw new Error('Channel owner authentication required.');
  const storedMedia = loadCustomPortalMedia();
  const payload = {
    ...params,
    avatarUrl: params.avatarUrl ?? (storedMedia.discordAvatarUrl || undefined),
    embedImageUrl: params.embedImageUrl ?? (storedMedia.discordEmbedBannerUrl || undefined),
    embedThumbnailUrl:
      params.embedThumbnailUrl ?? (storedMedia.discordEmbedThumbnailUrl || undefined),
  };

  try {
    const token = await caller.getIdToken();
    const resp = await fetch('/api/discord/test', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(payload),
    });
    if (resp.status < 500) {
      const data = await safeParseApiJson<{ ok?: boolean; message?: string; error?: string }>(
        resp,
        'Discord test ping failed'
      );
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || 'Discord test ping failed.');
      }
      return { ok: true, message: data.message || 'Test ping sent to Discord.' };
    }
  } catch (err) {
    if (err instanceof Error && !err.message.includes('500') && !err.message.includes('Failed to fetch')) {
      throw err;
    }
  }

  // Fallback: direct browser delivery to Discord Webhook when serverless endpoint is unavailable
  let targetUrl = (payload.webhookUrl || '').trim();
  if (!targetUrl) {
    const snap = await getDoc(doc(db, 'admin_integrations', 'discord'));
    if (snap.exists()) {
      targetUrl = String(snap.data().webhookUrl || '').trim();
    }
  }
  if (!targetUrl) {
    throw new Error('Please enter a Discord Webhook URL first.');
  }

  const colorHex = (payload.embedColor || '#FF0000').replace('#', '');
  const colorInt = Number.parseInt(colorHex, 16) || 0xff0000;
  const roleMention = (payload.mentionRoleId || '').trim()
    ? `<@&${(payload.mentionRoleId || '').trim().replace(/[<@&>]/g, '')}> `
    : '';

  const embedObj: Record<string, unknown> = {
    title: '✅ Discord Integration Connected',
    description: `Webhook alerts are active for **${payload.channelName}**. You will receive real-time embeds whenever candidates submit applications or reply to messages.`,
    color: colorInt,
    fields: [
      { name: 'Portal', value: payload.channelName, inline: true },
      { name: 'Status', value: 'Active & Verified', inline: true },
    ],
    footer: { text: `${payload.channelName} • Staff Application Portal` },
    timestamp: new Date().toISOString(),
  };

  const formFiles: Array<{ blob: Blob; filename: string }> = [];
  if (payload.embedImageUrl) {
    const parsed = dataUrlToBlob(payload.embedImageUrl);
    if (parsed) {
      const fname = `banner-${parsed.filename}`;
      formFiles.push({ blob: parsed.blob, filename: fname });
      embedObj.image = { url: `attachment://${fname}` };
    } else if (/^https?:\/\//i.test(payload.embedImageUrl)) {
      embedObj.image = { url: payload.embedImageUrl.trim() };
    }
  }
  if (payload.embedThumbnailUrl) {
    const parsed = dataUrlToBlob(payload.embedThumbnailUrl);
    if (parsed) {
      const fname = `thumb-${parsed.filename}`;
      formFiles.push({ blob: parsed.blob, filename: fname });
      embedObj.thumbnail = { url: `attachment://${fname}` };
    } else if (/^https?:\/\//i.test(payload.embedThumbnailUrl)) {
      embedObj.thumbnail = { url: payload.embedThumbnailUrl.trim() };
    }
  }

  const webhookBody: Record<string, unknown> = {
    username: (payload.botUsername || '').trim() || `${payload.channelName} Recruitment Bot`,
    content: `${roleMention}🔔 **Webhook connection verified!**`.trim(),
    embeds: [embedObj],
  };
  if (payload.avatarUrl && /^https?:\/\//i.test(payload.avatarUrl)) {
    webhookBody.avatar_url = payload.avatarUrl.trim();
  }

  let discordRes: Response;
  if (formFiles.length > 0) {
    const formData = new FormData();
    formData.append('payload_json', JSON.stringify(webhookBody));
    formFiles.forEach((f, idx) => {
      formData.append(`files[${idx}]`, f.blob, f.filename);
    });
    discordRes = await fetch(targetUrl, { method: 'POST', body: formData });
  } else {
    discordRes = await fetch(targetUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(webhookBody),
    });
  }

  if (!discordRes.ok) {
    const errTxt = await discordRes.text().catch(() => '');
    throw new Error(`Discord rejected webhook (${discordRes.status}): ${errTxt.slice(0, 160)}`);
  }
  return { ok: true, message: 'Test ping sent to Discord.' };
}

export async function sendTestDiscordDmNotification(params: {
  botToken?: string;
  dmRecipientUserIds?: string;
  embedImageUrl?: string;
  embedThumbnailUrl?: string;
  channelName: string;
}): Promise<{ ok: boolean; message?: string; error?: string }> {
  const caller = auth.currentUser;
  if (!caller) throw new Error('Channel owner authentication required.');
  const storedMedia = loadCustomPortalMedia();
  const payload = {
    ...params,
    embedImageUrl: params.embedImageUrl ?? (storedMedia.discordEmbedBannerUrl || undefined),
    embedThumbnailUrl:
      params.embedThumbnailUrl ?? (storedMedia.discordEmbedThumbnailUrl || undefined),
  };

  const token = await caller.getIdToken();
  const resp = await fetch('/api/discord/dm-test', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
  const data = await safeParseApiJson<{ ok?: boolean; message?: string; error?: string }>(
    resp,
    'Discord DM test failed'
  );
  if (!resp.ok || !data.ok) {
    throw new Error(data.error || 'Discord DM test failed.');
  }
  return { ok: true, message: data.message || 'Test DM delivered on Discord.' };
}

export async function sendCustomDiscordDm(params: {
  recipientUserIds: string;
  mode: 'embed' | 'plain';
  title?: string;
  message: string;
  embedColor?: string;
  footerText?: string;
  includeBanner?: boolean;
  embedImageUrl?: string;
  embedThumbnailUrl?: string;
  botToken?: string;
  channelName: string;
}): Promise<{ ok: true; sentCount: number; failedIds: string[]; message: string }> {
  const caller = auth.currentUser;
  if (!caller) throw new Error('Verified administrator authentication required.');
  const storedMedia = loadCustomPortalMedia();
  const token = await caller.getIdToken();
  const resolvedImageUrl =
    params.embedImageUrl?.trim() ||
    (params.includeBanner ? storedMedia.discordEmbedBannerUrl || undefined : undefined);
  const resolvedThumbnailUrl =
    params.embedThumbnailUrl?.trim() ||
    (params.includeBanner ? storedMedia.discordEmbedThumbnailUrl || undefined : undefined);

  const resp = await fetch('/api/discord/send-custom-dm', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      ...params,
      embedImageUrl: resolvedImageUrl,
      embedThumbnailUrl: resolvedThumbnailUrl,
    }),
  });
  const data = await safeParseApiJson<{
    ok?: boolean;
    sentCount?: number;
    failedIds?: string[];
    message?: string;
    error?: string;
  }>(resp, 'Custom Discord DM failed');
  if (!resp.ok || !data.ok) {
    throw new Error(data.error || 'Failed to send custom Discord DM.');
  }
  return {
    ok: true,
    sentCount: typeof data.sentCount === 'number' ? data.sentCount : 1,
    failedIds: Array.isArray(data.failedIds) ? data.failedIds : [],
    message: data.message || 'Custom Discord DM delivered!',
  };
}

export interface DiscordChannelGuildOption {
  id: string;
  name: string;
}

export interface DiscordGuildChannelOption {
  id: string;
  name: string;
  type: number;
  guildId: string;
}

export async function fetchDiscordGuildChannels(params?: {
  guildId?: string;
  botToken?: string;
}): Promise<{
  guilds: DiscordChannelGuildOption[];
  activeGuildId: string;
  channels: DiscordGuildChannelOption[];
}> {
  const caller = auth.currentUser;
  if (!caller) throw new Error('Verified administrator authentication required.');
  const token = await caller.getIdToken();
  const resp = await fetch('/api/discord/guild-channels', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      ...(params?.guildId?.trim() ? { guildId: params.guildId.trim() } : {}),
      ...(params?.botToken?.trim() ? { botToken: params.botToken.trim() } : {}),
    }),
  });
  const data = await safeParseApiJson<{
    ok?: boolean;
    guilds?: DiscordChannelGuildOption[];
    activeGuildId?: string;
    channels?: DiscordGuildChannelOption[];
    error?: string;
  }>(resp, 'Unable to load Discord server channels');
  if (!resp.ok || !data.ok) {
    throw new Error(data.error || 'Could not load Discord server channels.');
  }
  return {
    guilds: Array.isArray(data.guilds) ? data.guilds : [],
    activeGuildId: typeof data.activeGuildId === 'string' ? data.activeGuildId : '',
    channels: Array.isArray(data.channels) ? data.channels : [],
  };
}

export async function sendCustomDiscordChannelMessage(params: {
  channelIds: string;
  mode: 'embed_and_text' | 'embed' | 'plain';
  textContent?: string;
  mentionType?: 'none' | 'everyone' | 'here' | 'role';
  mentionRoleId?: string;
  title?: string;
  description?: string;
  embedColor?: string;
  fields?: Array<{ name: string; value: string; inline?: boolean }>;
  footerText?: string;
  includeBanner?: boolean;
  embedImageUrl?: string;
  embedThumbnailUrl?: string;
  botToken?: string;
  channelName: string;
}): Promise<{ ok: true; sentCount: number; failedIds: string[]; message: string }> {
  const caller = auth.currentUser;
  if (!caller) throw new Error('Verified administrator authentication required.');
  const storedMedia = loadCustomPortalMedia();
  const token = await caller.getIdToken();
  const resolvedImageUrl =
    params.embedImageUrl?.trim() ||
    (params.includeBanner ? storedMedia.discordEmbedBannerUrl || undefined : undefined);
  const resolvedThumbnailUrl =
    params.embedThumbnailUrl?.trim() ||
    (params.includeBanner ? storedMedia.discordEmbedThumbnailUrl || undefined : undefined);

  const resp = await fetch('/api/discord/send-channel-message', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      ...params,
      embedImageUrl: resolvedImageUrl,
      embedThumbnailUrl: resolvedThumbnailUrl,
    }),
  });
  const data = await safeParseApiJson<{
    ok?: boolean;
    sentCount?: number;
    failedIds?: string[];
    message?: string;
    error?: string;
  }>(resp, 'Custom Discord channel message failed');
  if (!resp.ok || !data.ok) {
    throw new Error(data.error || 'Failed to post Discord channel message.');
  }
  return {
    ok: true,
    sentCount: typeof data.sentCount === 'number' ? data.sentCount : 1,
    failedIds: Array.isArray(data.failedIds) ? data.failedIds : [],
    message: data.message || 'Message posted to Discord channel!',
  };
}

export async function sendTestVerifiedChannelNotification(params: {
  channelId: string;
  mode: 'embed_and_text' | 'embed' | 'plain';
  textTemplate: string;
  embedTitle: string;
  embedColor: string;
  channelName: string;
}): Promise<{ ok: true; message: string }> {
  const caller = auth.currentUser;
  if (!caller) throw new Error('Verified administrator authentication required.');
  const token = await caller.getIdToken();
  const resp = await fetch('/api/discord/test-verified-channel', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(params),
  });
  const data = await safeParseApiJson<{ ok?: boolean; message?: string; error?: string }>(
    resp,
    'Verified channel notification test failed'
  );
  if (!resp.ok || !data.ok) {
    throw new Error(data.error || 'Failed to post test verified notification to Discord channel.');
  }
  return { ok: true, message: data.message || 'Test verified notification posted!' };
}

export interface SyncedDiscordBotProfile {
  id: string;
  username: string;
  displayName: string;
  tag: string;
  avatarUrl: string;
  verified: boolean;
  guildCount: number;
  guilds: Array<{ id: string; name: string; iconUrl: string }>;
  tokenSource: 'input' | 'saved_admin' | 'server_env';
}

function decodeBotTokenSnowflake(rawToken: string): string | null {
  const cleaned = rawToken.trim().replace(/^Bot\s+/i, '').trim();
  const parts = cleaned.split('.');
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) return null;
  try {
    const padded = parts[0].replace(/-/g, '+').replace(/_/g, '/');
    const decoded = atob(padded).trim();
    if (/^\d{15,22}$/.test(decoded)) {
      return decoded;
    }
    return null;
  } catch {
    return null;
  }
}

export async function syncDiscordBotInfo(botToken?: string): Promise<SyncedDiscordBotProfile> {
  const caller = auth.currentUser;
  if (!caller) throw new Error('Administrator authentication required.');
  const token = await caller.getIdToken();

  try {
    const resp = await fetch('/api/discord/bot-info', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(botToken !== undefined ? { botToken } : {}),
    });

    if (resp.status < 500) {
      const data = await safeParseApiJson<{
        ok?: boolean;
        botProfile?: SyncedDiscordBotProfile;
        error?: string;
      }>(resp, 'Unable to sync Discord bot information');
      if (!resp.ok || !data.ok || !data.botProfile) {
        throw new Error(data.error || 'Unable to sync Discord bot information.');
      }
      return data.botProfile;
    }
  } catch (err) {
    if (
      err instanceof Error &&
      !err.message.includes('500') &&
      !err.message.includes('FUNCTION_INVOCATION_FAILED') &&
      !err.message.includes('Failed to fetch')
    ) {
      throw err;
    }
  }

  // Fallback when serverless endpoint returns 5xx: resolve token from input or saved Firestore config
  let activeBotToken = (botToken || '').trim().replace(/^Bot\s+/i, '').trim();
  let tokenSource: 'input' | 'saved_admin' = 'input';

  if (!activeBotToken) {
    const snap = await getDoc(doc(db, 'admin_integrations', 'discord'));
    if (snap.exists()) {
      activeBotToken = String(snap.data().botToken || '')
        .trim()
        .replace(/^Bot\s+/i, '')
        .trim();
      tokenSource = 'saved_admin';
    }
  }

  if (!activeBotToken) {
    throw new Error('No Discord Bot Token provided or saved. Enter a Bot Token first.');
  }

  // Try direct Discord REST API first, or fall back to decoding the Bot Snowflake ID from the token
  try {
    const meRes = await fetch('https://discord.com/api/v10/users/@me', {
      headers: { Authorization: `Bot ${activeBotToken}` },
    });
    if (meRes.status === 401) {
      throw new Error('Discord rejected the Bot Token (401 Unauthorized). Verify the token in Discord Developer Portal.');
    }
    if (meRes.ok) {
      const meData = (await meRes.json()) as {
        id: string;
        username: string;
        discriminator?: string;
        global_name?: string | null;
        avatar?: string | null;
        verified?: boolean;
      };
      let guilds: Array<{ id: string; name: string; iconUrl: string }> = [];
      try {
        const guildsRes = await fetch('https://discord.com/api/v10/users/@me/guilds?limit=25', {
          headers: { Authorization: `Bot ${activeBotToken}` },
        });
        if (guildsRes.ok) {
          const rawGuilds = (await guildsRes.json()) as Array<{
            id: string;
            name: string;
            icon?: string | null;
          }>;
          if (Array.isArray(rawGuilds)) {
            guilds = rawGuilds.map((g) => ({
              id: g.id,
              name: g.name,
              iconUrl: g.icon ? `https://cdn.discordapp.com/icons/${g.id}/${g.icon}.png?size=64` : '',
            }));
          }
        }
      } catch {
        // Ignore guild fetch errors
      }
      const avatarUrl = meData.avatar
        ? `https://cdn.discordapp.com/avatars/${meData.id}/${meData.avatar}.png?size=128`
        : 'https://cdn.discordapp.com/embed/avatars/0.png';
      const discriminator =
        meData.discriminator && meData.discriminator !== '0' ? `#${meData.discriminator}` : '';
      return {
        id: meData.id,
        username: meData.username,
        displayName: meData.global_name || meData.username,
        tag: `${meData.username}${discriminator}`,
        avatarUrl,
        verified: Boolean(meData.verified),
        guildCount: guilds.length,
        guilds,
        tokenSource,
      };
    }
  } catch (directErr) {
    if (directErr instanceof Error && directErr.message.includes('401 Unauthorized')) {
      throw directErr;
    }
  }

  const decodedSnowflake = decodeBotTokenSnowflake(activeBotToken);
  if (!decodedSnowflake) {
    throw new Error(
      'Invalid Discord Bot Token format. Please paste a valid 3-part token from the Discord Developer Portal.'
    );
  }

  let savedName = 'Discord Bot';
  let savedAvatar = '';
  try {
    const discordSnap = await getDoc(doc(db, 'admin_integrations', 'discord'));
    if (discordSnap.exists()) {
      savedName = String(discordSnap.data().botUsername || '').trim() || savedName;
      savedAvatar = String(discordSnap.data().avatarUrl || '').trim();
    }
  } catch {
    // Ignore read error
  }

  const defaultAvatarIndex = Number(BigInt(decodedSnowflake) >> 22n) % 6;
  return {
    id: decodedSnowflake,
    username: savedName,
    displayName: savedName,
    tag: savedName,
    avatarUrl:
      savedAvatar && /^https?:\/\//i.test(savedAvatar)
        ? savedAvatar
        : `https://cdn.discordapp.com/embed/avatars/${defaultAvatarIndex}.png`,
    verified: true,
    guildCount: 0,
    guilds: [],
    tokenSource,
  };
}

export async function canAccessApplicationDm(applicationId: string): Promise<boolean> {
  const caller = auth.currentUser;
  if (!caller || !caller.emailVerified) return false;
  try {
    const snap = await getDoc(doc(db, 'applications', applicationId));
    return snap.exists();
  } catch {
    return false;
  }
}

export async function sendApplicationDirectMessage(params: {
  applicationId: string;
  body: string;
  role: 'admin' | 'applicant';
  channelName: string;
  applicantName?: string;
}): Promise<void> {
  const caller = auth.currentUser;
  if (!caller || !caller.emailVerified) {
    throw new Error('Please sign in with a verified Google account to send messages.');
  }
  const parsed = directMessageSchema.safeParse({ body: params.body });
  if (!parsed.success) {
    throw new Error(getFirstZodError(parsed));
  }

  const messageId = makeSafeId('dm');
  const path = `applications/${params.applicationId}/messages/${messageId}`;
  try {
    await setDoc(doc(db, 'applications', params.applicationId, 'messages', messageId), {
      id: messageId,
      applicationId: params.applicationId,
      senderUid: caller.uid,
      senderRole: params.role,
      senderName: (
        caller.displayName ||
        caller.email ||
        (params.role === 'admin' ? 'Channel Team' : 'Applicant')
      ).slice(0, 100),
      senderEmail: (caller.email || '').slice(0, 200),
      body: parsed.data.body,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  if (params.role === 'admin') {
    await writeActivityLog({
      category: 'application',
      action: 'Sent Direct Message',
      targetId: params.applicationId,
      summary: `Sent DM on ${params.applicationId}${params.applicantName ? ` (${params.applicantName})` : ''}.`,
    });
  } else {
    try {
      const token = await caller.getIdToken();
      await fetch('/api/discord/dm-alert', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          event: 'direct_message',
          channelName: params.channelName,
          applicationId: params.applicationId,
          applicantName: params.applicantName || caller.displayName || caller.email || 'Applicant',
          messagePreview: parsed.data.body.slice(0, 300),
          senderRole: 'applicant',
        }),
      });
    } catch {
      // Non-fatal alert
    }
  }
}

export async function sendApplicantStatusViaDiscordDm(params: {
  applicationId: string;
  channelName: string;
  programTitle?: string;
  applicantName: string;
  youtubeHandle?: string;
  status: ApplicationStatus;
  publicApplicantNotes?: string;
  recipientUserId?: string;
  discordHandle?: string;
  saveResolvedUserId?: boolean;
}): Promise<{
  ok: boolean;
  recipientUserId: string;
  resolvedFromHandle: boolean;
  message: string;
}> {
  const caller = auth.currentUser;
  if (!caller) throw new Error('Administrator authentication required.');

  const cleanRecipientId = (params.recipientUserId || '').trim();
  if (cleanRecipientId && !/^\d{15,24}$/.test(cleanRecipientId)) {
    throw new Error('Applicant Discord User ID must be a 15–24 digit numeric Snowflake ID.');
  }

  const storedMedia = loadCustomPortalMedia();
  const token = await caller.getIdToken();
  const resp = await fetch('/api/discord/send-applicant-status-dm', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      applicationId: params.applicationId,
      channelName: params.channelName,
      programTitle: params.programTitle,
      applicantName: params.applicantName,
      youtubeHandle: params.youtubeHandle,
      status: params.status,
      publicApplicantNotes: params.publicApplicantNotes,
      recipientUserId: cleanRecipientId || undefined,
      discordHandle: params.discordHandle?.trim() || undefined,
      embedImageUrl: storedMedia.discordEmbedBannerUrl || undefined,
      embedThumbnailUrl: storedMedia.discordEmbedThumbnailUrl || undefined,
    }),
  });

  const data = await safeParseApiJson<{
    ok?: boolean;
    recipientUserId?: string;
    resolvedFromHandle?: boolean;
    message?: string;
    error?: string;
  }>(resp, 'Failed to send application status via Discord DM');

  if (!resp.ok || !data.ok || !data.recipientUserId) {
    throw new Error(data.error || 'Failed to send application status via Discord DM.');
  }

  if (
    params.saveResolvedUserId &&
    data.recipientUserId &&
    data.recipientUserId !== cleanRecipientId
  ) {
    try {
      await updateDoc(doc(db, 'applications', params.applicationId), {
        discordUserId: data.recipientUserId,
        reviewedBy: caller.uid,
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Non-fatal if saving auto-resolved ID fails
    }
  }

  await writeActivityLog({
    category: 'application',
    action: `Applicant Status Discord DM (${params.status})`,
    targetId: params.applicationId,
    summary: `Sent "${params.status}" status update via Discord DM to ${params.applicantName} (User ID ${data.recipientUserId}).`,
  });

  return {
    ok: true,
    recipientUserId: data.recipientUserId,
    resolvedFromHandle: Boolean(data.resolvedFromHandle),
    message:
      data.message ||
      `Application status (${params.status}) delivered via Discord DM to ${data.recipientUserId}.`,
  };
}

export async function triggerDiscordStatusNotification(params: {
  channelName: string;
  applicationId: string;
  programTitle?: string;
  applicantName: string;
  youtubeHandle: string;
  status: ApplicationStatus;
  publicApplicantNotes?: string;
}): Promise<void> {
  const caller = auth.currentUser;
  if (!caller) return;
  try {
    const storedMedia = loadCustomPortalMedia();
    const token = await caller.getIdToken();
    await fetch('/api/discord/notify', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        event: 'status_change',
        channelName: params.channelName,
        applicationId: params.applicationId,
        programTitle: params.programTitle,
        applicantName: params.applicantName,
        youtubeHandle: params.youtubeHandle,
        status: params.status,
        publicApplicantNotes: params.publicApplicantNotes,
        embedImageUrl: storedMedia.discordEmbedBannerUrl || undefined,
        embedThumbnailUrl: storedMedia.discordEmbedThumbnailUrl || undefined,
      }),
    });
  } catch {
    // Non-fatal
  }
}

export async function triggerDiscordAdminInviteNotification(params: {
  channelName: string;
  invitedEmail: string;
  roleLabel: string;
}): Promise<void> {
  const caller = auth.currentUser;
  if (!caller) return;
  try {
    const storedMedia = loadCustomPortalMedia();
    const token = await caller.getIdToken();
    await fetch('/api/discord/notify', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        event: 'admin_invite',
        channelName: params.channelName,
        invitedEmail: params.invitedEmail,
        roleLabel: params.roleLabel,
        embedImageUrl: storedMedia.discordEmbedBannerUrl || undefined,
        embedThumbnailUrl: storedMedia.discordEmbedThumbnailUrl || undefined,
      }),
    });
  } catch {
    // Non-fatal
  }
}

export async function saveAdminInviteConfig(params: {
  invitesEnabled: boolean;
  defaultExpiryHours: number;
  defaultRoleLabel: string;
  requireExactEmailMatch: boolean;
  customWelcomeNote: string;
}): Promise<void> {
  const caller = auth.currentUser;
  if (!caller) throw new Error('Channel owner authentication required.');
  const parsed = adminInviteConfigSchema.safeParse(params);
  if (!parsed.success) {
    throw new Error(getFirstZodError(parsed));
  }

  const path = 'admin_integrations/invite_config';
  try {
    await setDoc(doc(db, 'admin_integrations', 'invite_config'), {
      id: 'invite_config',
      invitesEnabled: parsed.data.invitesEnabled,
      defaultExpiryHours: parsed.data.defaultExpiryHours,
      defaultRoleLabel: parsed.data.defaultRoleLabel,
      requireExactEmailMatch: parsed.data.requireExactEmailMatch,
      customWelcomeNote: parsed.data.customWelcomeNote,
      updatedBy: caller.uid,
      updatedAt: serverTimestamp(),
    });

    void writeActivityLog({
      category: 'admin',
      action: 'Admin Invite Settings Updated',
      targetId: 'invite_config',
      summary: `Admin invite links ${parsed.data.invitesEnabled ? 'enabled' : 'paused'} · Default role: ${parsed.data.defaultRoleLabel} (${parsed.data.defaultExpiryHours}h).`,
    }).catch(() => {});
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function sendAdminInviteViaDiscordDm(params: {
  inviteId: string;
  recipientUserId: string;
  channelName: string;
  updateInviteTarget?: boolean;
}): Promise<{ ok: boolean; message: string }> {
  const caller = auth.currentUser;
  if (!caller) throw new Error('Channel owner authentication required.');
  const cleanUserId = params.recipientUserId.trim();
  if (!/^\d{15,24}$/.test(cleanUserId)) {
    throw new Error('Teammate Discord User ID must be a 15–24 digit numeric Snowflake ID.');
  }

  const token = await caller.getIdToken();
  const resp = await fetch('/api/discord/send-team-invite-dm', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      inviteId: params.inviteId,
      recipientUserId: cleanUserId,
      channelName: params.channelName,
    }),
  });
  const data = await safeParseApiJson<{ ok?: boolean; message?: string; error?: string }>(
    resp,
    'Failed to send team invite via Discord DM'
  );
  if (!resp.ok || !data.ok) {
    throw new Error(data.error || 'Failed to send team invite via Discord DM.');
  }

  if (params.updateInviteTarget) {
    try {
      await updateDoc(doc(db, 'admin_invites', params.inviteId), {
        targetDiscordUserId: cleanUserId,
      });
    } catch {
      // Non-fatal if invite metadata update is skipped
    }
  }

  await writeActivityLog({
    category: 'admin',
    action: 'Admin Invite Sent via Discord DM',
    targetId: params.inviteId,
    summary: `Dispatched private one-time team invite link via Discord DM to User ID ${cleanUserId}.`,
  });

  return {
    ok: true,
    message: data.message || `Team invitation sent via Discord DM to User ID ${cleanUserId}.`,
  };
}

export async function createAdminInvite(params: {
  invitedEmail: string;
  roleLabel: string;
  expiryHours: number;
  welcomeNote: string;
  channelName: string;
  targetDiscordUserId?: string;
  permissions?: AdminPermissions;
  sendViaDiscordDm?: boolean;
}): Promise<{ inviteId: string; inviteUrl: string; dmSent: boolean; dmError?: string }> {
  const caller = auth.currentUser;
  if (!caller) throw new Error('Channel owner authentication required.');
  const parsed = createAdminInviteSchema.safeParse({
    invitedEmail: params.invitedEmail,
    roleLabel: params.roleLabel,
    expiryHours: params.expiryHours,
    welcomeNote: params.welcomeNote,
    targetDiscordUserId: params.targetDiscordUserId || '',
    permissions: params.permissions || DEFAULT_REVIEWER_PERMISSIONS,
  });
  if (!parsed.success) {
    throw new Error(getFirstZodError(parsed));
  }

  const inviteId = generateSecureInviteId();
  const normalizedEmail = parsed.data.invitedEmail.trim().toLowerCase();
  const targetDiscordUserId = (parsed.data.targetDiscordUserId || '').trim();
  const cleanPermissions = resolveAdminPermissions(
    parsed.data.permissions || DEFAULT_REVIEWER_PERMISSIONS,
    false
  );
  const expiresAt = Timestamp.fromDate(
    new Date(Date.now() + parsed.data.expiryHours * 3600_000)
  );
  const path = `admin_invites/${inviteId}`;

  try {
    await setDoc(doc(db, 'admin_invites', inviteId), {
      id: inviteId,
      invitedEmail: normalizedEmail,
      invitedBy: caller.uid,
      invitedByEmail: (caller.email || '').slice(0, 200),
      roleLabel: parsed.data.roleLabel,
      welcomeNote: parsed.data.welcomeNote,
      ...(targetDiscordUserId ? { targetDiscordUserId } : {}),
      permissions: cleanPermissions,
      status: 'pending' as AdminInviteStatus,
      acceptedByUid: '',
      expiresAt,
      acceptedAt: null,
      createdAt: serverTimestamp(),
    });

    const grantedCount = ADMIN_PERMISSION_META.filter((m) => cleanPermissions[m.key]).length;
    await writeActivityLog({
      category: 'admin',
      action: 'Admin Invite Created',
      targetId: inviteId,
      summary: `Created ${parsed.data.roleLabel} invite (${grantedCount}/7 permissions) for ${normalizedEmail} (expires in ${parsed.data.expiryHours}h).`,
    });

    void triggerDiscordAdminInviteNotification({
      channelName: params.channelName,
      invitedEmail: normalizedEmail,
      roleLabel: parsed.data.roleLabel,
    });

    let dmSent = false;
    let dmError: string | undefined;
    if (params.sendViaDiscordDm && targetDiscordUserId) {
      try {
        await sendAdminInviteViaDiscordDm({
          inviteId,
          recipientUserId: targetDiscordUserId,
          channelName: params.channelName,
          updateInviteTarget: false,
        });
        dmSent = true;
      } catch (err) {
        dmError = err instanceof Error ? err.message : 'Unable to deliver Discord DM.';
      }
    }

    return {
      inviteId,
      inviteUrl: `${window.location.origin}/admin?invite=${encodeURIComponent(inviteId)}`,
      dmSent,
      dmError,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function revokeAdminInvite(invite: AdminInviteRecord): Promise<void> {
  const caller = auth.currentUser;
  if (!caller) throw new Error('Channel owner authentication required.');
  const path = `admin_invites/${invite.id}`;
  try {
    await updateDoc(doc(db, 'admin_invites', invite.id), {
      status: 'revoked' as AdminInviteStatus,
    });
    await writeActivityLog({
      category: 'admin',
      action: 'Admin Invite Revoked',
      targetId: invite.id,
      summary: `Revoked pending admin invite for ${invite.invitedEmail}.`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteAdminInvite(inviteId: string, invitedEmail: string): Promise<void> {
  const caller = auth.currentUser;
  if (!caller) throw new Error('Channel owner authentication required.');
  const path = `admin_invites/${inviteId}`;
  try {
    await deleteDoc(doc(db, 'admin_invites', inviteId));
    await writeActivityLog({
      category: 'admin',
      action: 'Admin Invite Deleted',
      targetId: inviteId,
      summary: `Deleted invite record for ${invitedEmail}.`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchAdminInviteForAcceptance(
  inviteId: string
): Promise<AdminInviteRecord | null> {
  const cleanId = inviteId.trim();
  if (!/^[a-zA-Z0-9_-]{24,64}$/.test(cleanId)) {
    throw new Error('This invitation link format is invalid.');
  }
  try {
    const snap = await getDoc(doc(db, 'admin_invites', cleanId));
    if (!snap.exists()) return null;
    return mapAdminInviteDoc(snap.data());
  } catch (error) {
    const message = error instanceof Error ? error.message.toLowerCase() : '';
    if (message.includes('permission') || message.includes('insufficient')) {
      throw new Error(
        'This invite link is locked to a specific invited email address. Sign in with the matching Google account.'
      );
    }
    throw error;
  }
}

export async function acceptAdminInvite(invite: AdminInviteRecord): Promise<void> {
  const caller = auth.currentUser;
  if (!caller || !caller.emailVerified || !caller.email) {
    throw new Error('Please sign in with a verified Google account first.');
  }
  const callerEmail = caller.email.trim().toLowerCase();
  if (callerEmail !== invite.invitedEmail.trim().toLowerCase()) {
    throw new Error(
      `This invite was issued for ${invite.invitedEmail}, but you are signed in as ${callerEmail}.`
    );
  }
  if (invite.status !== 'pending') {
    throw new Error(`This invitation is already ${invite.status}.`);
  }
  if (invite.expiresAt && invite.expiresAt.getTime() <= Date.now()) {
    throw new Error('This invitation link has expired. Ask the channel owner for a new invite.');
  }

  const batch = writeBatch(db);
  batch.update(doc(db, 'admin_invites', invite.id), {
    status: 'accepted' as AdminInviteStatus,
    acceptedByUid: caller.uid,
    acceptedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'admins', caller.uid), {
    userId: caller.uid,
    email: callerEmail,
    grantedBy: invite.invitedBy,
    roleLabel: invite.roleLabel || 'Moderator Reviewer',
    inviteId: invite.id,
    ...(invite.permissions
      ? { permissions: resolveAdminPermissions(invite.permissions, true) }
      : {}),
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `admin_invites/${invite.id}`);
  }
}

function stripLegacyPojavText(value: string): string {
  if (!/pojav/i.test(value)) return value;
  return value
    .replace(/\bpojav\s*launcher\b/gi, 'Minecraft')
    .replace(/\bpojavlauncher\b/gi, 'Minecraft')
    .replace(/\bpojav\b/gi, 'Java')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function sanitizeConfigStrings<T>(input: T): T {
  if (typeof input === 'string') {
    return stripLegacyPojavText(input) as unknown as T;
  }
  if (Array.isArray(input)) {
    return input.map((item) => sanitizeConfigStrings(item)) as unknown as T;
  }
  if (input && typeof input === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
      out[k] = sanitizeConfigStrings(v);
    }
    return out as T;
  }
  return input;
}

function mergeSiteCustomization(raw: unknown): SiteCustomization {
  if (!raw || typeof raw !== 'object') return DEFAULT_SITE_CUSTOMIZATION;
  const obj = sanitizeConfigStrings(raw as Record<string, unknown>);
  const resolvedFestival = resolveFestivalConfig(obj as Partial<SiteCustomization>);
  return {
    ...DEFAULT_SITE_CUSTOMIZATION,
    ...(obj as Partial<SiteCustomization>),
    showBackgroundGrid: Boolean(obj.showBackgroundGrid),
    showVerifyNav: Boolean(obj.showVerifyNav),
    enableButtonShine:
      typeof obj.enableButtonShine === 'boolean'
        ? obj.enableButtonShine
        : DEFAULT_SITE_CUSTOMIZATION.enableButtonShine,
    buttonShineSpeed:
      obj.buttonShineSpeed === 'slow' ||
      obj.buttonShineSpeed === 'fast' ||
      obj.buttonShineSpeed === 'normal'
        ? obj.buttonShineSpeed
        : DEFAULT_SITE_CUSTOMIZATION.buttonShineSpeed,
    festivalDecorationsEnabled: resolvedFestival.enabled,
    festivalTheme: resolvedFestival.theme,
    festivalBannerText: resolvedFestival.bannerText,
    festivalConfig: resolvedFestival,
    chatScenarios: Array.isArray(obj.chatScenarios)
      ? (obj.chatScenarios as SiteCustomization['chatScenarios'])
      : DEFAULT_SITE_CUSTOMIZATION.chatScenarios,
    aboutResponsibilities: Array.isArray(obj.aboutResponsibilities)
      ? (obj.aboutResponsibilities as SiteCustomization['aboutResponsibilities'])
      : DEFAULT_SITE_CUSTOMIZATION.aboutResponsibilities,
    processSteps: Array.isArray(obj.processSteps)
      ? (obj.processSteps as SiteCustomization['processSteps'])
      : DEFAULT_SITE_CUSTOMIZATION.processSteps,
    smpConfig: {
      ...DEFAULT_SMP_CONFIG,
      ...(obj.smpConfig && typeof obj.smpConfig === 'object'
        ? (obj.smpConfig as Partial<SiteCustomization['smpConfig']>)
        : {}),
    },
    smpWarps: Array.isArray(obj.smpWarps)
      ? (obj.smpWarps as SiteCustomization['smpWarps'])
      : [],
    smpEvents: Array.isArray(obj.smpEvents)
      ? (obj.smpEvents as SiteCustomization['smpEvents'])
      : [],
    smpCommands: Array.isArray(obj.smpCommands)
      ? (obj.smpCommands as SiteCustomization['smpCommands'])
      : DEFAULT_SMP_COMMANDS,
    smpRules: Array.isArray(obj.smpRules)
      ? (obj.smpRules as SiteCustomization['smpRules'])
      : DEFAULT_SMP_RULES,
    shieldBannerPillars: Array.isArray(obj.shieldBannerPillars)
      ? (obj.shieldBannerPillars as string[])
      : DEFAULT_SITE_CUSTOMIZATION.shieldBannerPillars,
    launchCountdown: {
      ...DEFAULT_LAUNCH_COUNTDOWN,
      ...(obj.launchCountdown && typeof obj.launchCountdown === 'object'
        ? (obj.launchCountdown as Partial<NonNullable<SiteCustomization['launchCountdown']>>)
        : {}),
    },
    leaderboardSeasonLabel:
      typeof obj.leaderboardSeasonLabel === 'string'
        ? obj.leaderboardSeasonLabel
        : DEFAULT_SITE_CUSTOMIZATION.leaderboardSeasonLabel,
    leaderboardEntries: Array.isArray(obj.leaderboardEntries)
      ? (obj.leaderboardEntries as SiteCustomization['leaderboardEntries'])
      : DEFAULT_SITE_CUSTOMIZATION.leaderboardEntries,
    teamMembers: Array.isArray(obj.teamMembers)
      ? (obj.teamMembers as SiteCustomization['teamMembers'])
      : DEFAULT_SITE_CUSTOMIZATION.teamMembers,
  };
}

export function mapRecruitmentConfigDoc(rawData: Record<string, unknown>): RecruitmentConfig {
  const data = sanitizeConfigStrings(rawData);
  const hasChannelName = typeof data.channelName === 'string';
  const rawName = hasChannelName ? String(data.channelName).trim() : '';
  const isLegacyDefault =
    Object.keys(data).length === 0 ||
    rawName === 'TubeGuard Studio' ||
    rawName === 'SodaCraftTamil';
  if (isLegacyDefault) {
    return {
      ...DEFAULT_RECRUITMENT_CONFIG,
      updatedBy: String(data.updatedBy || DEFAULT_RECRUITMENT_CONFIG.updatedBy),
      updatedAt: toDate(data.updatedAt),
    };
  }
  const resolvedName = hasChannelName
    ? String(data.channelName)
    : DEFAULT_RECRUITMENT_CONFIG.channelName;

  const mapQuestion = (q: ApplicationQuestion, idx: number): ApplicationQuestion => ({
    id: String(q?.id || `q_${idx + 1}`),
    prompt: String(q?.prompt || ''),
    placeholder: q?.placeholder ? String(q.placeholder) : '',
    required: Boolean(q?.required ?? true),
    type: q?.type || 'textarea',
    options: Array.isArray(q?.options) ? q.options.map(String).filter(Boolean) : undefined,
  });

  const requirements = Array.isArray(data.requirements)
    ? data.requirements.map((item) => String(item))
    : DEFAULT_RECRUITMENT_CONFIG.requirements;

  const questions = Array.isArray(data.questions)
    ? (data.questions as ApplicationQuestion[]).map(mapQuestion)
    : DEFAULT_RECRUITMENT_CONFIG.questions;

  const programs: ApplicationProgram[] = Array.isArray(data.programs)
    ? (data.programs as ApplicationProgram[]).map((p, idx) => ({
        id: typeof p.id === 'string' && p.id ? p.id : `program-${idx + 1}`,
        title: typeof p.title === 'string' ? p.title : 'Moderator Application',
        badge: String(p.badge || ''),
        description: String(p.description || ''),
        availability: (p.availability as ApplicationProgram['availability']) || 'open',
        accentColor: p.accentColor ? String(p.accentColor) : '',
        ctaLabel: p.ctaLabel ? String(p.ctaLabel) : '',
        minimumAge:
          typeof p.minimumAge === 'number' && p.minimumAge >= 0 && p.minimumAge <= 25
            ? p.minimumAge
            : 13,
        applyInstructions: p.applyInstructions ? String(p.applyInstructions) : '',
        successMessage: p.successMessage ? String(p.successMessage) : '',
        sectionHeadings: p.sectionHeadings
          ? {
              personalTitle: String(p.sectionHeadings.personalTitle || ''),
              youtubeTitle: String(p.sectionHeadings.youtubeTitle || ''),
              experienceTitle: String(p.sectionHeadings.experienceTitle || ''),
              questionsTitle: String(p.sectionHeadings.questionsTitle || ''),
            }
          : undefined,
        requirements: Array.isArray(p.requirements) ? p.requirements.map(String) : requirements,
        questions: Array.isArray(p.questions)
          ? (p.questions as ApplicationQuestion[]).map(mapQuestion)
          : questions,
      }))
    : [
        {
          ...DEFAULT_PROGRAMS[0],
          availability: (data.availability as RecruitmentConfig['availability']) || 'open',
          requirements,
          questions,
        },
      ];

  return {
    id: String(data.id || 'global'),
    channelName: resolvedName,
    channelTagline:
      typeof data.channelTagline === 'string'
        ? data.channelTagline
        : DEFAULT_RECRUITMENT_CONFIG.channelTagline,
    availability: (data.availability as RecruitmentConfig['availability']) || 'open',
    availabilityBanner:
      typeof data.availabilityBanner === 'string'
        ? data.availabilityBanner
        : DEFAULT_RECRUITMENT_CONFIG.availabilityBanner,
    requirements,
    questions,
    siteCustomization: mergeSiteCustomization(data.siteCustomization),
    programs,
    updatedBy: String(data.updatedBy || 'system'),
    updatedAt: toDate(data.updatedAt),
  };
}

export function mapApplicationDoc(data: Record<string, unknown>): ModeratorApplication {
  return {
    id: String(data.id || ''),
    lookupHash: String(data.lookupHash || ''),
    applicantUid: data.applicantUid ? String(data.applicantUid) : undefined,
    programId: String(data.programId || 'yt-moderator'),
    programTitle: String(data.programTitle || 'YouTube Livestream Moderator'),
    fullName: String(data.fullName || ''),
    email: String(data.email || ''),
    age: Number(data.age || 18),
    country: String(data.country || ''),
    discordHandle: data.discordHandle ? String(data.discordHandle) : '',
    discordUserId: data.discordUserId ? String(data.discordUserId) : '',
    preferredContact: (data.preferredContact as PreferredContactMethod) || 'Portal DM',
    youtubeChannelName: String(data.youtubeChannelName || ''),
    youtubeChannelUrl: String(data.youtubeChannelUrl || ''),
    youtubeHandle: String(data.youtubeHandle || ''),
    subscriberCount: String(data.subscriberCount || ''),
    channelCreationYear: String(data.channelCreationYear || ''),
    previouslyModerator: data.previouslyModerator === 'Yes' ? 'Yes' : 'No',
    watchingDuration: String(data.watchingDuration || ''),
    livestreamFrequency: String(data.livestreamFrequency || ''),
    chatActivity: String(data.chatActivity || ''),
    moderatedOtherChannels: String(data.moderatedOtherChannels || ''),
    answers: (data.answers as Record<string, string>) || {},
    acceptedPrivacyPolicy: Boolean(data.acceptedPrivacyPolicy),
    confirmedAccuracy: Boolean(data.confirmedAccuracy),
    status: (data.status as ApplicationStatus) || 'Submitted',
    privateAdminNotes: String(data.privateAdminNotes || ''),
    publicApplicantNotes: String(data.publicApplicantNotes || ''),
    reviewedBy: String(data.reviewedBy || ''),
    createdAt: toDate(data.createdAt),
    updatedAt: toDate(data.updatedAt),
  };
}

export function mapLookupDoc(data: Record<string, unknown>): ApplicationStatusLookup {
  return {
    lookupHash: String(data.lookupHash || ''),
    applicationId: String(data.applicationId || ''),
    programId: data.programId ? String(data.programId) : 'yt-moderator',
    programTitle: data.programTitle ? String(data.programTitle) : 'YouTube Livestream Moderator',
    applicantName: String(data.applicantName || ''),
    youtubeHandle: String(data.youtubeHandle || ''),
    status: (data.status as ApplicationStatus) || 'Submitted',
    publicApplicantNotes: String(data.publicApplicantNotes || ''),
    submittedAt: toDate(data.submittedAt),
    updatedAt: toDate(data.updatedAt),
  };
}

export function mapEmailLogDoc(data: Record<string, unknown>): EmailDeliveryLog {
  return {
    id: String(data.id || ''),
    applicationId: String(data.applicationId || ''),
    recipientName: String(data.recipientName || ''),
    recipientEmail: String(data.recipientEmail || ''),
    templateKey: (data.templateKey as EmailTemplateKey) || 'submitted',
    subject: String(data.subject || ''),
    deliveryStatus: (data.deliveryStatus as EmailDeliveryLog['deliveryStatus']) || 'preview_only',
    provider: String(data.provider || ''),
    errorMessage: String(data.errorMessage || ''),
    triggeredBy: String(data.triggeredBy || ''),
    createdAt: toDate(data.createdAt),
  };
}

export function mapActivityLogDoc(data: Record<string, unknown>): ActivityReportEntry {
  return {
    id: String(data.id || ''),
    actorUid: String(data.actorUid || ''),
    actorName: String(data.actorName || ''),
    actorEmail: String(data.actorEmail || ''),
    category: (data.category as ActivityReportEntry['category']) || 'application',
    action: String(data.action || ''),
    targetId: String(data.targetId || ''),
    summary: String(data.summary || ''),
    createdAt: toDate(data.createdAt),
  };
}

export function mapAdminDoc(data: Record<string, unknown>): AdminRecord {
  return {
    userId: String(data.userId || ''),
    email: String(data.email || ''),
    grantedBy: String(data.grantedBy || ''),
    roleLabel: data.roleLabel ? String(data.roleLabel) : undefined,
    inviteId: data.inviteId ? String(data.inviteId) : undefined,
    permissions: data.permissions
      ? resolveAdminPermissions(data.permissions as Partial<AdminPermissions>, true)
      : undefined,
    createdAt: toDate(data.createdAt),
  };
}

export function mapDiscordConfigDoc(data: Record<string, unknown>): DiscordNotificationConfig {
  const rawPresence =
    data.botPresence && typeof data.botPresence === 'object'
      ? (data.botPresence as Record<string, unknown>)
      : null;
  const botPresence = rawPresence
    ? {
        autoConnect: Boolean(rawPresence.autoConnect ?? true),
        status: (['online', 'idle', 'dnd', 'invisible'].includes(String(rawPresence.status || ''))
          ? String(rawPresence.status)
          : 'online') as DiscordBotPresenceConfig['status'],
        activityType: (['playing', 'streaming', 'listening', 'watching', 'competing', 'custom'].includes(
          String(rawPresence.activityType || '')
        )
          ? String(rawPresence.activityType)
          : 'playing') as DiscordBotPresenceConfig['activityType'],
        activityText: String(rawPresence.activityText || ''),
        streamUrl: String(rawPresence.streamUrl || ''),
        ...(typeof rawPresence.updatedAt === 'string' ? { updatedAt: rawPresence.updatedAt } : {}),
      }
    : undefined;

  const previousBotStatuses: DiscordBotSavedStatus[] = Array.isArray(data.previousBotStatuses)
    ? data.previousBotStatuses
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
        .slice(0, 8)
        .map((item) => ({
          status: (['online', 'idle', 'dnd', 'invisible'].includes(String(item.status || ''))
            ? String(item.status)
            : 'online') as DiscordBotPresenceConfig['status'],
          activityType: (['playing', 'streaming', 'listening', 'watching', 'competing', 'custom'].includes(
            String(item.activityType || '')
          )
            ? String(item.activityType)
            : 'playing') as DiscordBotPresenceConfig['activityType'],
          activityText: String(item.activityText || ''),
          streamUrl: String(item.streamUrl || ''),
          savedAt: String(item.savedAt || ''),
        }))
    : [];

  return {
    id: 'discord',
    enabled: Boolean(data.enabled ?? DEFAULT_DISCORD_CONFIG.enabled),
    webhookUrl: String(data.webhookUrl || ''),
    botUsername:
      typeof data.botUsername === 'string'
        ? data.botUsername
        : DEFAULT_DISCORD_CONFIG.botUsername,
    avatarUrl: String(data.avatarUrl || ''),
    mentionRoleId: String(data.mentionRoleId || ''),
    embedColor:
      typeof data.embedColor === 'string' ? data.embedColor : DEFAULT_DISCORD_CONFIG.embedColor,
    notifyOnSubmitted: Boolean(
      data.notifyOnSubmitted ?? DEFAULT_DISCORD_CONFIG.notifyOnSubmitted
    ),
    notifyOnStatusChange: Boolean(
      data.notifyOnStatusChange ?? DEFAULT_DISCORD_CONFIG.notifyOnStatusChange
    ),
    notifyOnAdminInvite: Boolean(
      data.notifyOnAdminInvite ?? DEFAULT_DISCORD_CONFIG.notifyOnAdminInvite
    ),
    dmEnabled: Boolean(data.dmEnabled ?? DEFAULT_DISCORD_CONFIG.dmEnabled),
    dmRecipientUserIds: String(data.dmRecipientUserIds || ''),
    botToken: String(data.botToken || ''),
    notifyApplicantStatusDm: Boolean(
      data.notifyApplicantStatusDm ?? DEFAULT_DISCORD_CONFIG.notifyApplicantStatusDm
    ),
    ...(botPresence ? { botPresence } : {}),
    previousBotStatuses,
    updatedBy: String(data.updatedBy || 'system'),
    updatedAt: toDate(data.updatedAt),
  };
}

export function mapDirectMessageDoc(data: Record<string, unknown>): ApplicationDirectMessage {
  return {
    id: String(data.id || ''),
    applicationId: String(data.applicationId || ''),
    senderUid: String(data.senderUid || ''),
    senderRole: data.senderRole === 'admin' ? 'admin' : 'applicant',
    senderName: String(data.senderName || ''),
    senderEmail: String(data.senderEmail || ''),
    body: String(data.body || ''),
    createdAt: toDate(data.createdAt),
  };
}

export function mapAdminInviteConfigDoc(data: Record<string, unknown>): AdminInviteConfig {
  return {
    id: 'invite_config',
    invitesEnabled: Boolean(data.invitesEnabled ?? DEFAULT_ADMIN_INVITE_CONFIG.invitesEnabled),
    defaultExpiryHours:
      typeof data.defaultExpiryHours === 'number'
        ? data.defaultExpiryHours
        : DEFAULT_ADMIN_INVITE_CONFIG.defaultExpiryHours,
    defaultRoleLabel:
      typeof data.defaultRoleLabel === 'string'
        ? data.defaultRoleLabel
        : DEFAULT_ADMIN_INVITE_CONFIG.defaultRoleLabel,
    requireExactEmailMatch: Boolean(
      data.requireExactEmailMatch ?? DEFAULT_ADMIN_INVITE_CONFIG.requireExactEmailMatch
    ),
    customWelcomeNote: String(
      data.customWelcomeNote ?? DEFAULT_ADMIN_INVITE_CONFIG.customWelcomeNote
    ),
    updatedBy: String(data.updatedBy || 'system'),
    updatedAt: toDate(data.updatedAt),
  };
}

export function mapAdminInviteDoc(data: Record<string, unknown>): AdminInviteRecord {
  return {
    id: String(data.id || ''),
    invitedEmail: String(data.invitedEmail || ''),
    invitedBy: String(data.invitedBy || ''),
    invitedByEmail: String(data.invitedByEmail || ''),
    roleLabel: String(data.roleLabel || 'Moderator Reviewer'),
    welcomeNote: String(data.welcomeNote || ''),
    targetDiscordUserId: data.targetDiscordUserId ? String(data.targetDiscordUserId) : undefined,
    permissions: data.permissions
      ? resolveAdminPermissions(data.permissions as Partial<AdminPermissions>, false)
      : undefined,
    status: (data.status as AdminInviteStatus) || 'pending',
    acceptedByUid: String(data.acceptedByUid || ''),
    expiresAt: toDate(data.expiresAt),
    acceptedAt: toDate(data.acceptedAt),
    createdAt: toDate(data.createdAt),
  };
}

function normalizePollDesign(raw: unknown): PollDesignConfig {
  const src = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const hexOr = (val: unknown, fallback: string) =>
    typeof val === 'string' && /^#[0-9A-Fa-f]{6}$/.test(val.trim()) ? val.trim().toUpperCase() : fallback;
  return {
    cardStyle: (['poster', 'glass', 'neon_frame', 'minimal'].includes(String(src.cardStyle || ''))
      ? String(src.cardStyle)
      : DEFAULT_POLL_DESIGN.cardStyle) as PollDesignConfig['cardStyle'],
    optionRadius: (['sharp', 'rounded', 'pill'].includes(String(src.optionRadius || ''))
      ? String(src.optionRadius)
      : DEFAULT_POLL_DESIGN.optionRadius) as PollDesignConfig['optionRadius'],
    backgroundType: (['solid', 'gradient', 'mesh', 'pattern', 'image'].includes(
      String(src.backgroundType || '')
    )
      ? String(src.backgroundType)
      : DEFAULT_POLL_DESIGN.backgroundType) as PollDesignConfig['backgroundType'],
    bgColor1: hexOr(src.bgColor1, DEFAULT_POLL_DESIGN.bgColor1),
    bgColor2: hexOr(src.bgColor2, DEFAULT_POLL_DESIGN.bgColor2),
    bgPattern: (['none', 'grid', 'diagonal', 'dots'].includes(String(src.bgPattern || ''))
      ? String(src.bgPattern)
      : DEFAULT_POLL_DESIGN.bgPattern) as PollDesignConfig['bgPattern'],
    bgImageUrl: typeof src.bgImageUrl === 'string' ? src.bgImageUrl : '',
    bannerImageUrl: typeof src.bannerImageUrl === 'string' ? src.bannerImageUrl : '',
    bgOverlayOpacity:
      typeof src.bgOverlayOpacity === 'number' && Number.isFinite(src.bgOverlayOpacity)
        ? Math.min(90, Math.max(20, Math.round(src.bgOverlayOpacity)))
        : DEFAULT_POLL_DESIGN.bgOverlayOpacity,
    accentColor: hexOr(src.accentColor, DEFAULT_POLL_DESIGN.accentColor),
    textTone: (['auto', 'light', 'dark'].includes(String(src.textTone || ''))
      ? String(src.textTone)
      : DEFAULT_POLL_DESIGN.textTone) as PollDesignConfig['textTone'],
    buttonAnimation: ([
      'sheen_sweep',
      'pulse_glow',
      'slide_fill',
      'bounce_pop',
      'lift_3d',
    ].includes(String(src.buttonAnimation || ''))
      ? String(src.buttonAnimation)
      : DEFAULT_POLL_DESIGN.buttonAnimation) as PollDesignConfig['buttonAnimation'],
    animationSpeed: (['slow', 'normal', 'fast'].includes(String(src.animationSpeed || ''))
      ? String(src.animationSpeed)
      : DEFAULT_POLL_DESIGN.animationSpeed) as PollDesignConfig['animationSpeed'],
  };
}

export function mapPollDoc(data: Record<string, unknown>, docId?: string): CommunityPoll {
  const options: PollOption[] = Array.isArray(data.options)
    ? data.options
        .filter((o): o is Record<string, unknown> => Boolean(o && typeof o === 'object'))
        .slice(0, 6)
        .map((o, idx) => ({
          id: String(o.id || `opt_${idx + 1}`).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 32),
          label: String(o.label || `Option ${idx + 1}`),
          subtitle: typeof o.subtitle === 'string' ? o.subtitle : '',
          emoji: typeof o.emoji === 'string' ? o.emoji : '',
          imageUrl: typeof o.imageUrl === 'string' ? o.imageUrl : '',
          color:
            typeof o.color === 'string' && /^#[0-9A-Fa-f]{6}$/.test(o.color.trim())
              ? o.color.trim().toUpperCase()
              : '#22C55E',
        }))
    : [];

  const rawCounts =
    data.optionCounts && typeof data.optionCounts === 'object'
      ? (data.optionCounts as Record<string, unknown>)
      : {};
  const optionCounts: Record<string, number> = {};
  for (const opt of options) {
    const val = Number(rawCounts[opt.id] ?? 0);
    optionCounts[opt.id] = Number.isFinite(val) && val >= 0 ? Math.floor(val) : 0;
  }
  const computedTotal = Object.values(optionCounts).reduce((acc, n) => acc + n, 0);
  const rawTotal = Number(data.totalVotes);
  const totalVotes = Number.isFinite(rawTotal) && rawTotal >= 0 ? Math.floor(rawTotal) : computedTotal;

  return {
    id: String(data.id || docId || ''),
    customSlug: typeof data.customSlug === 'string' ? data.customSlug.trim().toLowerCase() : '',
    category: String(data.category || ''),
    question: String(data.question || ''),
    description: String(data.description || ''),
    actionLinkLabel: typeof data.actionLinkLabel === 'string' ? data.actionLinkLabel : '',
    actionLinkUrl: typeof data.actionLinkUrl === 'string' ? data.actionLinkUrl : '',
    options,
    optionCounts,
    totalVotes,
    status: (['active', 'closed', 'draft'].includes(String(data.status || ''))
      ? String(data.status)
      : 'active') as PollStatus,
    pinned: Boolean(data.pinned),
    allowChangeVote: data.allowChangeVote !== false,
    resultsVisibility:
      data.resultsVisibility === 'after_vote' ? 'after_vote' : 'always',
    closesAt: toDate(data.closesAt),
    protectedFromDelete:
      typeof data.protectedFromDelete === 'boolean' ? data.protectedFromDelete : true,
    archived: Boolean(data.archived),
    liveUpdateNote: typeof data.liveUpdateNote === 'string' ? data.liveUpdateNote : '',
    tags: Array.isArray(data.tags)
      ? data.tags.filter((t): t is string => typeof t === 'string' && t.trim().length > 0).slice(0, 6)
      : [],
    revision:
      typeof data.revision === 'number' && Number.isFinite(data.revision) && data.revision >= 0
        ? Math.floor(data.revision)
        : 0,
    design: normalizePollDesign(data.design),
    createdBy: String(data.createdBy || ''),
    updatedBy: String(data.updatedBy || ''),
    createdAt: toDate(data.createdAt),
    updatedAt: toDate(data.updatedAt),
  };
}

export interface SaveCommunityPollInput {
  customSlug?: string;
  category: string;
  question: string;
  description: string;
  actionLinkLabel?: string;
  actionLinkUrl?: string;
  options: PollOption[];
  status: PollStatus;
  pinned: boolean;
  allowChangeVote: boolean;
  resultsVisibility: 'always' | 'after_vote';
  closesAt: Date | null;
  protectedFromDelete?: boolean;
  archived?: boolean;
  liveUpdateNote?: string;
  tags?: string[];
  design: PollDesignConfig;
}

export async function createCommunityPoll(input: SaveCommunityPollInput): Promise<CommunityPoll> {
  const caller = auth.currentUser;
  if (!caller || !caller.emailVerified) {
    throw new Error('Verified administrator sign-in is required to create polls.');
  }
  const cleanTags = Array.isArray(input.tags)
    ? Array.from(new Set(input.tags.map((t) => t.trim().slice(0, 24)).filter(Boolean))).slice(0, 6)
    : [];
  const parsed = communityPollSchema.safeParse({
    ...input,
    customSlug: (input.customSlug || '').trim().toLowerCase(),
    actionLinkLabel: (input.actionLinkLabel || '').trim(),
    actionLinkUrl: (input.actionLinkUrl || '').trim(),
    protectedFromDelete: input.protectedFromDelete !== false,
    archived: Boolean(input.archived),
    liveUpdateNote: (input.liveUpdateNote || '').trim(),
    tags: cleanTags,
    design: normalizePollDesign(input.design),
  });
  if (!parsed.success) {
    throw new Error(getFirstZodError(parsed));
  }

  const pollId = makeSafeId('poll');
  const cleanOptions = parsed.data.options.map((opt, idx) => ({
    id: opt.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 32) || `opt_${idx + 1}`,
    label: opt.label.trim().slice(0, 140),
    subtitle: (opt.subtitle || '').trim().slice(0, 200),
    emoji: (opt.emoji || '').trim().slice(0, 24),
    imageUrl: (opt.imageUrl || '').trim(),
    color: opt.color.trim().toUpperCase(),
  }));

  const optionCounts: Record<string, number> = {};
  for (const opt of cleanOptions) {
    optionCounts[opt.id] = 0;
  }

  const payload = {
    id: pollId,
    customSlug: (parsed.data.customSlug || '').trim().toLowerCase().slice(0, 48),
    category: parsed.data.category.trim().slice(0, 40),
    question: parsed.data.question.trim().slice(0, 240),
    description: parsed.data.description.trim().slice(0, 600),
    actionLinkLabel: (parsed.data.actionLinkLabel || '').trim().slice(0, 40),
    actionLinkUrl: (parsed.data.actionLinkUrl || '').trim().slice(0, 300),
    options: cleanOptions,
    optionCounts,
    totalVotes: 0,
    status: parsed.data.status,
    pinned: parsed.data.pinned,
    allowChangeVote: parsed.data.allowChangeVote,
    resultsVisibility: parsed.data.resultsVisibility,
    closesAt: parsed.data.closesAt ? Timestamp.fromDate(parsed.data.closesAt) : null,
    protectedFromDelete: parsed.data.protectedFromDelete !== false,
    archived: Boolean(parsed.data.archived),
    liveUpdateNote: (parsed.data.liveUpdateNote || '').trim().slice(0, 160),
    tags: parsed.data.tags || [],
    revision: 1,
    design: {
      ...parsed.data.design,
      bannerImageUrl: (parsed.data.design.bannerImageUrl || '').trim(),
    },
    createdBy: caller.uid,
    updatedBy: caller.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'polls', pollId), payload);
    if (payload.status === 'active') {
      try {
        const token = await caller.getIdToken();
        await fetch(`/api/admin/polls/${encodeURIComponent(pollId)}/session`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            action: 'start',
            closesAtMs: parsed.data.closesAt ? parsed.data.closesAt.getTime() : null,
          }),
        });
      } catch {
        // Ephemeral session initializes cleanly on first vote or sync
      }
    }
    void writeActivityLog({
      category: 'config',
      action: 'Community Poll Created',
      targetId: pollId,
      summary: `Created poll "${payload.question.slice(0, 90)}" (${payload.status}, delete-protected: ${payload.protectedFromDelete ? 'on' : 'off'}).`,
    }).catch(() => {});
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `polls/${pollId}`);
  }

  return {
    id: pollId,
    customSlug: payload.customSlug,
    category: payload.category,
    question: payload.question,
    description: payload.description,
    actionLinkLabel: payload.actionLinkLabel,
    actionLinkUrl: payload.actionLinkUrl,
    options: cleanOptions,
    optionCounts,
    totalVotes: 0,
    status: payload.status,
    pinned: payload.pinned,
    allowChangeVote: payload.allowChangeVote,
    resultsVisibility: payload.resultsVisibility,
    closesAt: parsed.data.closesAt,
    protectedFromDelete: payload.protectedFromDelete,
    archived: payload.archived,
    liveUpdateNote: payload.liveUpdateNote,
    tags: payload.tags,
    revision: 1,
    design: payload.design,
    createdBy: caller.uid,
    updatedBy: caller.uid,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}

export async function updateCommunityPoll(
  pollId: string,
  input: SaveCommunityPollInput
): Promise<{ revision: number; totalVotesPreserved: number }> {
  const caller = auth.currentUser;
  if (!caller || !caller.emailVerified) {
    throw new Error('Verified administrator sign-in is required to update polls.');
  }
  const cleanTags = Array.isArray(input.tags)
    ? Array.from(new Set(input.tags.map((t) => t.trim().slice(0, 24)).filter(Boolean))).slice(0, 6)
    : [];
  const parsed = communityPollSchema.safeParse({
    ...input,
    customSlug: (input.customSlug || '').trim().toLowerCase(),
    actionLinkLabel: (input.actionLinkLabel || '').trim(),
    actionLinkUrl: (input.actionLinkUrl || '').trim(),
    protectedFromDelete: input.protectedFromDelete,
    archived: Boolean(input.archived),
    liveUpdateNote: (input.liveUpdateNote || '').trim(),
    tags: cleanTags,
    design: normalizePollDesign(input.design),
  });
  if (!parsed.success) {
    throw new Error(getFirstZodError(parsed));
  }

  let nextRevision = 1;
  let totalVotesPreserved = 0;
  const pollRef = doc(db, 'polls', pollId);
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(pollRef);
      if (!snap.exists()) {
        throw new Error('Poll no longer exists.');
      }
      const existingData = snap.data() as Record<string, unknown>;
      const existingCounts =
        existingData.optionCounts && typeof existingData.optionCounts === 'object'
          ? (existingData.optionCounts as Record<string, unknown>)
          : {};
      const existingRev =
        typeof existingData.revision === 'number' && Number.isFinite(existingData.revision)
          ? Math.max(0, Math.floor(existingData.revision))
          : 0;
      nextRevision = existingRev + 1;

      const cleanOptions = parsed.data.options.map((opt, idx) => ({
        id: opt.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 32) || `opt_${idx + 1}`,
        label: opt.label.trim().slice(0, 140),
        subtitle: (opt.subtitle || '').trim().slice(0, 200),
        emoji: (opt.emoji || '').trim().slice(0, 24),
        imageUrl: (opt.imageUrl || '').trim(),
        color: opt.color.trim().toUpperCase(),
      }));

      const nextCounts: Record<string, number> = {};
      let nextTotal = 0;
      for (const opt of cleanOptions) {
        const countVal = Number(existingCounts[opt.id] ?? 0);
        const safeCount = Number.isFinite(countVal) && countVal >= 0 ? Math.floor(countVal) : 0;
        nextCounts[opt.id] = safeCount;
        nextTotal += safeCount;
      }
      totalVotesPreserved = nextTotal;

      const nextProtected =
        typeof input.protectedFromDelete === 'boolean'
          ? input.protectedFromDelete
          : typeof existingData.protectedFromDelete === 'boolean'
          ? existingData.protectedFromDelete
          : true;

      tx.update(pollRef, {
        customSlug: (parsed.data.customSlug || '').trim().toLowerCase().slice(0, 48),
        category: parsed.data.category.trim().slice(0, 40),
        question: parsed.data.question.trim().slice(0, 240),
        description: parsed.data.description.trim().slice(0, 600),
        actionLinkLabel: (parsed.data.actionLinkLabel || '').trim().slice(0, 40),
        actionLinkUrl: (parsed.data.actionLinkUrl || '').trim().slice(0, 300),
        options: cleanOptions,
        optionCounts: {},
        totalVotes: 0,
        status: parsed.data.status,
        pinned: parsed.data.pinned,
        allowChangeVote: parsed.data.allowChangeVote,
        resultsVisibility: parsed.data.resultsVisibility,
        closesAt: parsed.data.closesAt ? Timestamp.fromDate(parsed.data.closesAt) : null,
        protectedFromDelete: nextProtected,
        archived: Boolean(parsed.data.archived),
        liveUpdateNote: (parsed.data.liveUpdateNote || '').trim().slice(0, 160),
        tags: parsed.data.tags || [],
        revision: nextRevision,
        design: {
          ...parsed.data.design,
          bannerImageUrl: (parsed.data.design.bannerImageUrl || '').trim(),
        },
        updatedBy: caller.uid,
        updatedAt: serverTimestamp(),
      });
    });

    if (parsed.data.status !== 'active' || parsed.data.archived) {
      try {
        const token = await caller.getIdToken();
        await fetch(`/api/admin/polls/${encodeURIComponent(pollId)}/session`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ action: 'end' }),
        });
      } catch {
        // Best-effort ephemeral session cleanup
      }
    }

    void writeActivityLog({
      category: 'config',
      action: 'Community Poll Updated',
      targetId: pollId,
      summary: `Updated live poll "${parsed.data.question.slice(0, 90)}" (rev ${nextRevision}).`,
    }).catch(() => {});
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `polls/${pollId}`);
  }
  return { revision: nextRevision, totalVotesPreserved };
}

export async function setCommunityPollStatus(pollId: string, status: PollStatus): Promise<void> {
  const caller = auth.currentUser;
  if (!caller || !caller.emailVerified) {
    throw new Error('Verified administrator sign-in is required.');
  }
  try {
    await updateDoc(doc(db, 'polls', pollId), {
      status,
      updatedBy: caller.uid,
      updatedAt: serverTimestamp(),
    });
    try {
      const token = await caller.getIdToken();
      await fetch(`/api/admin/polls/${encodeURIComponent(pollId)}/session`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          action: status === 'active' ? 'start' : 'end',
        }),
      });
    } catch {
      // Best-effort ephemeral session sync
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `polls/${pollId}`);
  }
}

export async function toggleCommunityPollPinned(pollId: string, pinned: boolean): Promise<void> {
  const caller = auth.currentUser;
  if (!caller || !caller.emailVerified) {
    throw new Error('Verified administrator sign-in is required.');
  }
  try {
    await updateDoc(doc(db, 'polls', pollId), {
      pinned,
      updatedBy: caller.uid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `polls/${pollId}`);
  }
}

export async function toggleCommunityPollDeleteProtection(
  pollId: string,
  protectedFromDelete: boolean
): Promise<void> {
  const caller = auth.currentUser;
  if (!caller || !caller.emailVerified) {
    throw new Error('Verified administrator sign-in is required.');
  }
  try {
    await updateDoc(doc(db, 'polls', pollId), {
      protectedFromDelete,
      updatedBy: caller.uid,
      updatedAt: serverTimestamp(),
    });
    void writeActivityLog({
      category: 'config',
      action: protectedFromDelete ? 'Poll Delete Protection Enabled' : 'Poll Delete Protection Unlocked',
      targetId: pollId,
      summary: `${protectedFromDelete ? 'Locked' : 'Unlocked'} delete protection for poll ${pollId}.`,
    }).catch(() => {});
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `polls/${pollId}`);
  }
}

export async function protectAllCommunityPolls(polls: CommunityPoll[]): Promise<number> {
  const caller = auth.currentUser;
  if (!caller || !caller.emailVerified) {
    throw new Error('Verified administrator sign-in is required.');
  }
  const unprotected = polls.filter((p) => p.protectedFromDelete !== true);
  if (unprotected.length === 0) return 0;
  try {
    for (let i = 0; i < unprotected.length; i += 400) {
      const batch = writeBatch(db);
      for (const poll of unprotected.slice(i, i + 400)) {
        batch.update(doc(db, 'polls', poll.id), {
          protectedFromDelete: true,
          updatedBy: caller.uid,
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }
    void writeActivityLog({
      category: 'config',
      action: 'All Polls Protected',
      targetId: 'polls',
      summary: `Enabled never-auto-delete protection on ${unprotected.length} poll(s).`,
    }).catch(() => {});
    return unprotected.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'polls');
  }
}

export async function toggleCommunityPollArchived(pollId: string, archived: boolean): Promise<void> {
  const caller = auth.currentUser;
  if (!caller || !caller.emailVerified) {
    throw new Error('Verified administrator sign-in is required.');
  }
  try {
    await updateDoc(doc(db, 'polls', pollId), {
      archived,
      ...(archived ? { pinned: false, status: 'closed' as PollStatus } : {}),
      updatedBy: caller.uid,
      updatedAt: serverTimestamp(),
    });
    void writeActivityLog({
      category: 'config',
      action: archived ? 'Community Poll Archived' : 'Community Poll Restored',
      targetId: pollId,
      summary: `${archived ? 'Archived' : 'Restored'} poll ${pollId} without deleting votes.`,
    }).catch(() => {});
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `polls/${pollId}`);
  }
}

export async function extendCommunityPollCloseTime(
  pollId: string,
  nextClosesAt: Date | null,
  reopenIfClosed = true
): Promise<void> {
  const caller = auth.currentUser;
  if (!caller || !caller.emailVerified) {
    throw new Error('Verified administrator sign-in is required.');
  }
  try {
    await updateDoc(doc(db, 'polls', pollId), {
      closesAt: nextClosesAt ? Timestamp.fromDate(nextClosesAt) : null,
      ...(reopenIfClosed ? { status: 'active' as PollStatus, archived: false } : {}),
      updatedBy: caller.uid,
      updatedAt: serverTimestamp(),
    });
    void writeActivityLog({
      category: 'config',
      action: 'Community Poll Deadline Updated',
      targetId: pollId,
      summary: nextClosesAt
        ? `Extended poll ${pollId} deadline to ${nextClosesAt.toISOString()}.`
        : `Removed expiry deadline on poll ${pollId} (never expires).`,
    }).catch(() => {});
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `polls/${pollId}`);
  }
}

export async function resetCommunityPollVotes(pollId: string): Promise<void> {
  const caller = auth.currentUser;
  if (!caller || !caller.emailVerified) {
    throw new Error('Verified administrator sign-in is required.');
  }
  try {
    const token = await caller.getIdToken();
    const resp = await fetch(`/api/polls/${encodeURIComponent(pollId)}/reset`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });
    if (!resp.ok) {
      throw new Error('Failed to reset temporary poll votes.');
    }

    await updateDoc(doc(db, 'polls', pollId), {
      optionCounts: {},
      totalVotes: 0,
      updatedBy: caller.uid,
      updatedAt: serverTimestamp(),
    });

    void writeActivityLog({
      category: 'config',
      action: 'Community Poll Votes Reset',
      targetId: pollId,
      summary: `Cleared temporary votes for poll ${pollId}.`,
    }).catch(() => {});
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `polls/${pollId}`);
  }
}

export async function adjustAdminPollOptionVotes(
  pollId: string,
  optionId: string,
  delta: number,
  validOptionIds?: string[]
): Promise<{
  pollId: string;
  optionId: string;
  appliedDelta: number;
  optionCounts: Record<string, number>;
  totalVotes: number;
}> {
  const caller = auth.currentUser;
  if (!caller || !caller.emailVerified) {
    throw new Error('Verified administrator sign-in is required.');
  }

  const token = await caller.getIdToken();
  const resp = await fetch(`/api/admin/polls/${encodeURIComponent(pollId)}/adjust-votes`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      optionId,
      delta,
      ...(Array.isArray(validOptionIds) && validOptionIds.length > 0 ? { validOptionIds } : {}),
    }),
  });

  let data: {
    ok?: boolean;
    error?: string;
    pollId?: string;
    optionId?: string;
    appliedDelta?: number;
    optionCounts?: Record<string, number>;
    totalVotes?: number;
  } = {};
  try {
    data = (await resp.json()) as typeof data;
  } catch {
    // ignore malformed JSON
  }

  if (!resp.ok || !data.ok) {
    throw new Error(data.error || 'Unable to update poll option votes.');
  }

  return {
    pollId: data.pollId || pollId,
    optionId: data.optionId || optionId,
    appliedDelta: typeof data.appliedDelta === 'number' ? data.appliedDelta : delta,
    optionCounts:
      data.optionCounts && typeof data.optionCounts === 'object' ? data.optionCounts : {},
    totalVotes:
      typeof data.totalVotes === 'number' && Number.isFinite(data.totalVotes) ? data.totalVotes : 0,
  };
}

export async function deleteCommunityPoll(pollId: string): Promise<void> {
  const caller = auth.currentUser;
  if (!caller || !caller.emailVerified) {
    throw new Error('Verified administrator sign-in is required.');
  }
  try {
    const pollRef = doc(db, 'polls', pollId);
    const snap = await getDoc(pollRef);
    if (snap.exists()) {
      const data = snap.data() as Record<string, unknown>;
      if (data.protectedFromDelete !== false) {
        throw new Error(
          'This poll is protected from deletion (Never Auto-Delete is ON). Unlock protection first before deleting.'
        );
      }
    }

    await deleteDoc(pollRef);
    try {
      const token = await caller.getIdToken();
      await fetch(`/api/polls/${encodeURIComponent(pollId)}/reset`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
    } catch {
      // Best-effort ephemeral session cleanup
    }
    void writeActivityLog({
      category: 'config',
      action: 'Community Poll Deleted',
      targetId: pollId,
      summary: `Deleted poll ${pollId}.`,
    }).catch(() => {});
  } catch (error) {
    if (error instanceof Error && error.message.includes('protected from deletion')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.DELETE, `polls/${pollId}`);
  }
}

export interface PollServerTally {
  optionCounts: Record<string, number>;
  totalVotes: number;
}

export function mergePollWithTallies(
  poll: CommunityPoll,
  serverTally?: PollServerTally | null
): CommunityPoll {
  // Single source of truth: ONLY live ephemeral server tallies (zero permanent DB vote accumulation)
  const mergedCounts: Record<string, number> = {};
  let mergedTotal = 0;
  for (const opt of poll.options) {
    const liveCount = serverTally
      ? Math.max(0, Math.floor(Number(serverTally.optionCounts[opt.id] ?? 0) || 0))
      : 0;
    mergedCounts[opt.id] = liveCount;
    mergedTotal += liveCount;
  }
  return {
    ...poll,
    optionCounts: mergedCounts,
    totalVotes: mergedTotal,
  };
}

export async function fetchPublicPollState(): Promise<{
  tallies: Record<string, PollServerTally>;
  myVotes: Record<string, string>;
}> {
  try {
    const headers: Record<string, string> = {};
    const currentUser = auth.currentUser;
    if (currentUser) {
      try {
        headers.Authorization = `Bearer ${await currentUser.getIdToken()}`;
      } catch {
        // Proceed with cookie + IP identity if token refresh fails
      }
    }
    const resp = await fetch('/api/polls/state', {
      cache: 'no-store',
      headers,
    });
    if (!resp.ok) {
      return { tallies: {}, myVotes: {} };
    }
    const json = (await resp.json()) as {
      ok?: boolean;
      tallies?: Record<string, PollServerTally>;
      myVotes?: Record<string, string>;
    };
    return {
      tallies: json.tallies && typeof json.tallies === 'object' ? json.tallies : {},
      myVotes: json.myVotes && typeof json.myVotes === 'object' ? json.myVotes : {},
    };
  } catch {
    return { tallies: {}, myVotes: {} };
  }
}

export interface LivePollVoteUpdatePayload {
  type: 'vote' | 'reset';
  pollId: string;
  optionCounts: Record<string, number>;
  totalVotes: number;
  updatedAt?: string;
}

export function subscribeToLivePollStream(callbacks: {
  onSnapshot: (tallies: Record<string, PollServerTally>) => void;
  onUpdate: (update: LivePollVoteUpdatePayload) => void;
  onReconnect?: () => void;
}): () => void {
  if (typeof window === 'undefined') {
    return () => {};
  }

  let closed = false;
  let ws: WebSocket | null = null;
  let source: EventSource | null = null;
  let reconnectTimer: number | null = null;
  let fallbackPollTimer: number | null = null;
  let wsPingTimer: number | null = null;
  let hasConnectedOnce = false;
  let reconnectAttempts = 0;
  let wsFailedCount = 0;

  const clearTimers = () => {
    if (fallbackPollTimer !== null) {
      window.clearInterval(fallbackPollTimer);
      fallbackPollTimer = null;
    }
    if (wsPingTimer !== null) {
      window.clearInterval(wsPingTimer);
      wsPingTimer = null;
    }
    if (reconnectTimer !== null) {
      window.clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
  };

  const closeConnections = () => {
    if (ws) {
      try {
        ws.onopen = null;
        ws.onmessage = null;
        ws.onerror = null;
        ws.onclose = null;
        ws.close();
      } catch {
        // ignore
      }
      ws = null;
    }
    if (source) {
      try {
        source.close();
      } catch {
        // ignore
      }
      source = null;
    }
  };

  const stopFallbackPoll = () => {
    if (fallbackPollTimer !== null) {
      window.clearInterval(fallbackPollTimer);
      fallbackPollTimer = null;
    }
  };

  const startFallbackPoll = () => {
    if (closed || !callbacks.onReconnect || fallbackPollTimer !== null) return;
    fallbackPollTimer = window.setInterval(() => {
      if (!closed) {
        callbacks.onReconnect?.();
      }
    }, 10_000);
  };

  const handleOpen = () => {
    reconnectAttempts = 0;
    stopFallbackPoll();
    if (hasConnectedOnce) {
      callbacks.onReconnect?.();
    }
    hasConnectedOnce = true;
  };

  const scheduleReconnect = (useSseFallback: boolean) => {
    if (closed) return;
    closeConnections();
    if (wsPingTimer !== null) {
      window.clearInterval(wsPingTimer);
      wsPingTimer = null;
    }
    startFallbackPoll();
    if (reconnectTimer !== null) {
      window.clearTimeout(reconnectTimer);
    }
    const delayMs = Math.min(15_000, 1200 * Math.pow(1.5, Math.min(reconnectAttempts, 6)));
    reconnectAttempts += 1;
    reconnectTimer = window.setTimeout(() => {
      if (useSseFallback) {
        connectSse();
      } else {
        connectWebSocket();
      }
    }, delayMs);
  };

  const connectSse = () => {
    if (closed) return;
    if (typeof EventSource === 'undefined') {
      startFallbackPoll();
      return;
    }
    closeConnections();
    try {
      source = new EventSource('/api/polls/stream');
    } catch {
      scheduleReconnect(true);
      return;
    }

    source.addEventListener('open', handleOpen);

    source.addEventListener('snapshot', (ev) => {
      try {
        const parsed = JSON.parse((ev as MessageEvent).data) as {
          tallies?: Record<string, PollServerTally>;
        };
        if (parsed?.tallies && typeof parsed.tallies === 'object') {
          callbacks.onSnapshot(parsed.tallies);
        }
      } catch {
        // Ignore malformed snapshot frame
      }
    });

    source.addEventListener('update', (ev) => {
      try {
        const parsed = JSON.parse((ev as MessageEvent).data) as LivePollVoteUpdatePayload;
        if (parsed?.pollId) {
          callbacks.onUpdate(parsed);
        }
      } catch {
        // Ignore malformed update frame
      }
    });

    source.onerror = () => {
      if (closed) return;
      scheduleReconnect(wsFailedCount >= 2);
    };
  };

  const connectWebSocket = () => {
    if (closed) return;
    if (typeof WebSocket === 'undefined') {
      connectSse();
      return;
    }
    closeConnections();
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${proto}//${window.location.host}/api/polls/ws`;
    let opened = false;
    try {
      ws = new WebSocket(wsUrl);
    } catch {
      wsFailedCount += 1;
      connectSse();
      return;
    }

    ws.onopen = () => {
      opened = true;
      wsFailedCount = 0;
      handleOpen();
      if (wsPingTimer !== null) {
        window.clearInterval(wsPingTimer);
      }
      wsPingTimer = window.setInterval(() => {
        if (ws && ws.readyState === WebSocket.OPEN) {
          try {
            ws.send('ping');
          } catch {
            // ignore
          }
        }
      }, 20_000);
    };

    ws.onmessage = (ev) => {
      try {
        const frame = JSON.parse(String(ev.data)) as {
          type?: string;
          data?: {
            tallies?: Record<string, PollServerTally>;
          } & Partial<LivePollVoteUpdatePayload>;
        };
        if (frame.type === 'snapshot' && frame.data?.tallies && typeof frame.data.tallies === 'object') {
          callbacks.onSnapshot(frame.data.tallies);
        } else if (frame.type === 'update' && frame.data?.pollId) {
          callbacks.onUpdate(frame.data as LivePollVoteUpdatePayload);
        }
      } catch {
        // Ignore malformed WS frame
      }
    };

    ws.onclose = () => {
      if (closed) return;
      if (!opened) {
        wsFailedCount += 1;
        connectSse();
        return;
      }
      scheduleReconnect(false);
    };

    ws.onerror = () => {
      // onclose handles fallback / reconnect cleanly
    };
  };

  connectWebSocket();

  return () => {
    closed = true;
    clearTimers();
    closeConnections();
  };
}

export async function castIpCommunityPollVote(
  pollId: string,
  optionId: string
): Promise<{
  pollId: string;
  myVoteOptionId: string;
  optionCounts: Record<string, number>;
  totalVotes: number;
}> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const currentUser = auth.currentUser;
  if (currentUser) {
    try {
      headers.Authorization = `Bearer ${await currentUser.getIdToken()}`;
    } catch {
      // Proceed with cookie + IP identity if token refresh fails
    }
  }
  const resp = await fetch(`/api/polls/${encodeURIComponent(pollId)}/vote`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ optionId }),
  });

  let data: {
    ok?: boolean;
    error?: string;
    pollId?: string;
    myVoteOptionId?: string;
    optionCounts?: Record<string, number>;
    totalVotes?: number;
  } = {};
  try {
    data = (await resp.json()) as typeof data;
  } catch {
    // fallback if response body is not JSON
  }

  if (!resp.ok || !data.ok) {
    throw new Error(data.error || 'Unable to record vote right now. Please try again.');
  }

  return {
    pollId: data.pollId || pollId,
    myVoteOptionId: data.myVoteOptionId || optionId,
    optionCounts:
      data.optionCounts && typeof data.optionCounts === 'object' ? data.optionCounts : {},
    totalVotes:
      typeof data.totalVotes === 'number' && Number.isFinite(data.totalVotes)
        ? data.totalVotes
        : 0,
  };
}

export interface AdminLoginUserEntry {
  id: string;
  provider: 'google' | 'discord_oauth' | 'discord_lookup';
  providerUserId: string;
  displayName: string;
  username: string;
  email: string;
  avatarUrl: string;
  role: 'owner' | 'admin' | 'player';
  loginCount: number;
  firstLoginAt: string;
  lastLoginAt: string;
  lastPath: string;
  linkedMinecraftName?: string | null;
  linkedEdition?: 'java' | 'bedrock' | null;
  verifiedAt?: string | null;
}

export interface AdminLoginUsersResponse {
  ok: boolean;
  users: AdminLoginUserEntry[];
  counts: {
    total: number;
    google: number;
    discordOAuth: number;
    discordLookup: number;
    admins: number;
    linkedMinecraft: number;
  };
}

const recordedGoogleSessionUids = new Set<string>();

export async function recordCurrentGoogleLogin(lastPath = '/'): Promise<void> {
  const currentUser = auth.currentUser;
  if (!currentUser || !currentUser.uid) return;
  if (recordedGoogleSessionUids.has(currentUser.uid)) return;
  recordedGoogleSessionUids.add(currentUser.uid);

  try {
    const idToken = await currentUser.getIdToken();
    const resp = await fetch('/api/auth/record-login', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({ lastPath: (lastPath || '/').slice(0, 120) }),
    });
    if (!resp.ok) {
      recordedGoogleSessionUids.delete(currentUser.uid);
    }
  } catch {
    recordedGoogleSessionUids.delete(currentUser.uid);
  }
}

export async function fetchAdminLoginUsers(): Promise<AdminLoginUsersResponse> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Sign in as an administrator to view logged-in users.');
  }
  const idToken = await currentUser.getIdToken();
  const resp = await fetch('/api/admin/login-users', {
    cache: 'no-store',
    headers: { Authorization: `Bearer ${idToken}` },
  });
  const data = (await resp.json().catch(() => ({}))) as Partial<AdminLoginUsersResponse> & {
    error?: string;
  };
  if (!resp.ok || !data.ok) {
    throw new Error(data.error || 'Could not load login user records.');
  }
  return {
    ok: true,
    users: Array.isArray(data.users) ? data.users : [],
    counts: data.counts || {
      total: 0,
      google: 0,
      discordOAuth: 0,
      discordLookup: 0,
      admins: 0,
      linkedMinecraft: 0,
    },
  };
}

export async function deleteAdminLoginUser(id: string): Promise<void> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Administrator authentication required.');
  }
  const idToken = await currentUser.getIdToken();
  const resp = await fetch(`/api/admin/login-users/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${idToken}` },
  });
  const data = (await resp.json().catch(() => ({}))) as { ok?: boolean; error?: string };
  if (!resp.ok || !data.ok) {
    throw new Error(data.error || 'Failed to delete login user record.');
  }
}

export async function clearAdminLoginUsers(): Promise<number> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Administrator authentication required.');
  }
  const idToken = await currentUser.getIdToken();
  const resp = await fetch('/api/admin/login-users', {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${idToken}` },
  });
  const data = (await resp.json().catch(() => ({}))) as {
    ok?: boolean;
    clearedCount?: number;
    error?: string;
  };
  if (!resp.ok || !data.ok) {
    throw new Error(data.error || 'Failed to clear login user list.');
  }
  return typeof data.clearedCount === 'number' ? data.clearedCount : 0;
}

export async function fetchVerifiedPlayersFromFirestore(): Promise<PlayerProfile[]> {
  try {
    const snap = await getDocs(query(collection(db, 'verified_players'), limit(500)));
    const list: PlayerProfile[] = [];
    snap.forEach((d) => {
      const data = d.data() as Record<string, unknown>;
      const minecraftName = typeof data.minecraftName === 'string' ? data.minecraftName.trim() : '';
      const discordId = typeof data.discordId === 'string' ? data.discordId.trim() : '';
      const discordUsername =
        typeof data.discordUsername === 'string' ? data.discordUsername.trim() : '';
      if (!minecraftName || !discordId || !discordUsername) return;
      list.push({
        id: typeof data.id === 'string' && data.id.trim() ? data.id.trim() : d.id,
        minecraftName,
        minecraftUuid: typeof data.minecraftUuid === 'string' ? data.minecraftUuid : '',
        edition: data.edition === 'bedrock' ? 'bedrock' : 'java',
        discordId,
        discordUsername,
        discordGlobalName:
          typeof data.discordGlobalName === 'string' ? data.discordGlobalName : discordUsername,
        discordAvatarUrl:
          typeof data.discordAvatarUrl === 'string'
            ? data.discordAvatarUrl
            : 'https://cdn.discordapp.com/embed/avatars/0.png',
        ...(data.authMethod === 'discord_oauth' ||
        data.authMethod === 'discord_lookup' ||
        data.authMethod === 'google'
          ? { authMethod: data.authMethod }
          : {}),
        ...(typeof data.discordServerVerified === 'boolean'
          ? { discordServerVerified: data.discordServerVerified }
          : {}),
        ...(typeof data.discordSyncedNickname === 'string' && data.discordSyncedNickname
          ? { discordSyncedNickname: data.discordSyncedNickname }
          : {}),
        ...(data.discordNicknameSyncStatus === 'synced' ||
        data.discordNicknameSyncStatus === 'skipped' ||
        data.discordNicknameSyncStatus === 'failed'
          ? { discordNicknameSyncStatus: data.discordNicknameSyncStatus }
          : {}),
        ...(typeof data.discordNicknameSyncNote === 'string' && data.discordNicknameSyncNote
          ? { discordNicknameSyncNote: data.discordNicknameSyncNote }
          : {}),
        verifiedAt:
          typeof data.verifiedAt === 'string' ? data.verifiedAt : new Date().toISOString(),
        updatedAt:
          typeof data.updatedAt === 'string' ? data.updatedAt : new Date().toISOString(),
        bio: typeof data.bio === 'string' ? data.bio : '',
        favoriteMode:
          typeof data.favoriteMode === 'string' ? data.favoriteMode : 'Survival SMP',
        clan: typeof data.clan === 'string' ? data.clan : '',
        playstyleTag:
          typeof data.playstyleTag === 'string' ? data.playstyleTag : 'Verified Member',
      });
    });
    return list;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'verified_players');
  }
}

export async function saveVerifiedPlayersToFirestore(profiles: PlayerProfile[]): Promise<number> {
  const caller = auth.currentUser;
  if (!caller || !caller.emailVerified) {
    throw new Error('Verified administrator sign-in is required to save verified player data.');
  }
  const cleanList = profiles.filter(
    (p) =>
      p &&
      typeof p.id === 'string' &&
      /^[a-zA-Z0-9_-]{1,128}$/.test(p.id) &&
      typeof p.minecraftName === 'string' &&
      p.minecraftName.trim().length >= 2 &&
      typeof p.discordId === 'string' &&
      p.discordId.trim().length >= 1
  );
  if (cleanList.length === 0) return 0;

  try {
    let saved = 0;
    for (let i = 0; i < cleanList.length; i += 350) {
      const chunk = cleanList.slice(i, i + 350);
      const batch = writeBatch(db);
      for (const p of chunk) {
        const ref = doc(db, 'verified_players', p.id);
        const payload: Record<string, unknown> = {
          id: p.id,
          minecraftName: p.minecraftName.trim().slice(0, 32),
          minecraftUuid: (p.minecraftUuid || '').trim().slice(0, 64),
          edition: p.edition === 'bedrock' ? 'bedrock' : 'java',
          discordId: p.discordId.trim().slice(0, 128),
          discordUsername: (p.discordUsername || 'player').trim().slice(0, 80),
          discordGlobalName: (p.discordGlobalName || p.discordUsername || 'Player')
            .trim()
            .slice(0, 100),
          discordAvatarUrl: (
            p.discordAvatarUrl || 'https://cdn.discordapp.com/embed/avatars/0.png'
          )
            .trim()
            .slice(0, 400),
          verifiedAt: (p.verifiedAt || new Date().toISOString()).slice(0, 40),
          updatedAt: (p.updatedAt || p.verifiedAt || new Date().toISOString()).slice(0, 40),
          bio: (p.bio || '').trim().slice(0, 220),
          favoriteMode: (p.favoriteMode || 'Survival SMP').trim().slice(0, 60),
          clan: (p.clan || '').trim().slice(0, 48),
          playstyleTag: (p.playstyleTag || 'Verified Member').trim().slice(0, 40),
          savedBy: caller.uid,
          savedAt: serverTimestamp(),
        };
        if (p.authMethod) payload.authMethod = p.authMethod;
        if (typeof p.discordServerVerified === 'boolean') {
          payload.discordServerVerified = p.discordServerVerified;
        }
        if (p.discordSyncedNickname) {
          payload.discordSyncedNickname = p.discordSyncedNickname.trim().slice(0, 64);
        }
        if (p.discordNicknameSyncStatus) {
          payload.discordNicknameSyncStatus = p.discordNicknameSyncStatus;
        }
        if (p.discordNicknameSyncNote) {
          payload.discordNicknameSyncNote = p.discordNicknameSyncNote.trim().slice(0, 300);
        }
        batch.set(ref, payload);
        saved += 1;
      }
      await batch.commit();
    }
    return saved;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'verified_players');
  }
}

export async function deleteVerifiedPlayerFromFirestore(profileId: string): Promise<void> {
  const cleanId = profileId.trim();
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(cleanId)) return;
  const caller = auth.currentUser;
  if (!caller || !caller.emailVerified) {
    throw new Error('Verified administrator sign-in is required to remove verified player data.');
  }
  try {
    await deleteDoc(doc(db, 'verified_players', cleanId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `verified_players/${cleanId}`);
  }
}

export interface VerifiedCloudSyncResult {
  pushedToCloudCount: number;
  pulledToServerCount: number;
  profiles: PlayerProfile[];
  lastCloudSavedAt: string | null;
  lastServerResyncAt: string | null;
}

let activeVerifiedCloudSyncPromise: Promise<VerifiedCloudSyncResult> | null = null;

function hasProfileDiff(server: PlayerProfile, cloud: PlayerProfile): boolean {
  const sUpd = Date.parse(server.updatedAt || server.verifiedAt || '') || 0;
  const cUpd = Date.parse(cloud.updatedAt || cloud.verifiedAt || '') || 0;
  if (sUpd > cUpd) return true;
  if ((server.minecraftUuid || '') && !cloud.minecraftUuid) return true;
  if ((server.discordSyncedNickname || '') !== (cloud.discordSyncedNickname || '')) return true;
  if ((server.discordNicknameSyncStatus || '') !== (cloud.discordNicknameSyncStatus || '')) return true;
  if ((server.bio || '') !== (cloud.bio || '')) return true;
  if ((server.clan || '') !== (cloud.clan || '')) return true;
  if ((server.favoriteMode || '') !== (cloud.favoriteMode || '')) return true;
  if ((server.playstyleTag || '') !== (cloud.playstyleTag || '')) return true;
  return false;
}

export async function syncVerifiedPlayersWithCloud(options?: {
  serverProfiles?: PlayerProfile[];
}): Promise<VerifiedCloudSyncResult> {
  if (activeVerifiedCloudSyncPromise) {
    return activeVerifiedCloudSyncPromise;
  }

  activeVerifiedCloudSyncPromise = (async () => {
    const caller = auth.currentUser;
    if (!caller || !caller.emailVerified) {
      return {
        pushedToCloudCount: 0,
        pulledToServerCount: 0,
        profiles: options?.serverProfiles || [],
        lastCloudSavedAt: null,
        lastServerResyncAt: null,
      };
    }

    const token = await caller.getIdToken();
    let serverProfiles = options?.serverProfiles;
    let lastCloudSavedAt: string | null = null;
    let lastServerResyncAt: string | null = null;

    if (!serverProfiles) {
      const sumResp = await fetch('/api/admin/verification/summary', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!sumResp.ok) {
        return {
          pushedToCloudCount: 0,
          pulledToServerCount: 0,
          profiles: [],
          lastCloudSavedAt: null,
          lastServerResyncAt: null,
        };
      }
      const sumData = (await sumResp.json()) as {
        ok?: boolean;
        profiles?: PlayerProfile[];
        lastCloudSavedAt?: string | null;
        lastServerResyncAt?: string | null;
      };
      serverProfiles = Array.isArray(sumData.profiles) ? sumData.profiles : [];
      lastCloudSavedAt = sumData.lastCloudSavedAt ?? null;
      lastServerResyncAt = sumData.lastServerResyncAt ?? null;
    }

    const cloudProfiles = await fetchVerifiedPlayersFromFirestore();

    const cloudById = new Map<string, PlayerProfile>();
    const cloudByIgn = new Map<string, PlayerProfile>();
    for (const cp of cloudProfiles) {
      cloudById.set(cp.id.toLowerCase(), cp);
      cloudByIgn.set(cp.minecraftName.toLowerCase(), cp);
    }

    const serverById = new Map<string, PlayerProfile>();
    const serverByIgn = new Map<string, PlayerProfile>();
    for (const sp of serverProfiles) {
      serverById.set(sp.id.toLowerCase(), sp);
      serverByIgn.set(sp.minecraftName.toLowerCase(), sp);
    }

    const toPullToServer = cloudProfiles.filter(
      (cp) => !serverById.has(cp.id.toLowerCase()) && !serverByIgn.has(cp.minecraftName.toLowerCase())
    );

    const toPushToCloud = serverProfiles.filter((sp) => {
      const match =
        cloudById.get(sp.id.toLowerCase()) || cloudByIgn.get(sp.minecraftName.toLowerCase());
      return !match || hasProfileDiff(sp, match);
    });

    let mergedProfiles = serverProfiles;
    let pushedToCloudCount = 0;
    const pulledToServerCount = toPullToServer.length;

    if (toPullToServer.length > 0) {
      const pullResp = await fetch('/api/admin/verification/save-cloud', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ profiles: toPullToServer }),
      });
      if (pullResp.ok) {
        const pullJson = (await pullResp.json()) as {
          ok?: boolean;
          profiles?: PlayerProfile[];
          lastCloudSavedAt?: string | null;
          lastServerResyncAt?: string | null;
        };
        if (pullJson.ok && Array.isArray(pullJson.profiles)) {
          mergedProfiles = pullJson.profiles;
          lastCloudSavedAt = pullJson.lastCloudSavedAt ?? lastCloudSavedAt;
          lastServerResyncAt = pullJson.lastServerResyncAt ?? lastServerResyncAt;
        }
      }
    }

    if (toPushToCloud.length > 0) {
      pushedToCloudCount = await saveVerifiedPlayersToFirestore(toPushToCloud);
      const saveMetaResp = await fetch('/api/admin/verification/save-cloud', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ profiles: toPushToCloud }),
      });
      if (saveMetaResp.ok) {
        const metaJson = (await saveMetaResp.json()) as {
          ok?: boolean;
          profiles?: PlayerProfile[];
          lastCloudSavedAt?: string | null;
          lastServerResyncAt?: string | null;
        };
        if (metaJson.ok) {
          if (Array.isArray(metaJson.profiles)) mergedProfiles = metaJson.profiles;
          lastCloudSavedAt = metaJson.lastCloudSavedAt ?? new Date().toISOString();
          lastServerResyncAt = metaJson.lastServerResyncAt ?? lastServerResyncAt;
        }
      }
    }

    return {
      pushedToCloudCount,
      pulledToServerCount,
      profiles: mergedProfiles,
      lastCloudSavedAt,
      lastServerResyncAt,
    };
  })();

  try {
    return await activeVerifiedCloudSyncPromise;
  } finally {
    activeVerifiedCloudSyncPromise = null;
  }
}

export type CloudBackupKind = 'manual' | 'pre_restore' | 'auto_checkpoint';

export interface CloudBackupRecord {
  id: string;
  note: string;
  kind: CloudBackupKind;
  sha256: string;
  byteSize: number;
  summary: BackupVaultSummary;
  configSnapshot: Partial<RecruitmentConfig>;
  createdBy: string;
  createdByEmail: string;
  createdAt: Date | null;
  checksumValid?: boolean;
}

export interface FirebaseStoreSnapshotSummary {
  storeId: string;
  schemaVersion: number;
  sha256: string;
  byteSize: number;
  recordCount: number;
  source: 'server_resilient_store' | 'admin_manual_sync';
  updatedBy: string;
  updatedAt: string | null;
  checksumValid: boolean;
}

export interface FirebasePublicLeaderboardCacheSummary {
  sha256: string;
  seasonLabel: string;
  serverName: string;
  syncedAt: string;
  uniquePlayers: number;
  entryCount: number;
  checksumValid: boolean;
}

function buildSanitizedConfigSnapshot(config: RecruitmentConfig): Partial<RecruitmentConfig> {
  return stripUndefinedDeep({
    id: config.id || 'global',
    channelName: config.channelName || '',
    channelTagline: config.channelTagline || '',
    availability: config.availability,
    availabilityBanner: config.availabilityBanner || '',
    requirements: Array.isArray(config.requirements) ? config.requirements : [],
    questions: Array.isArray(config.questions) ? config.questions : [],
    siteCustomization: config.siteCustomization,
    programs: Array.isArray(config.programs) ? config.programs : [],
  });
}

export async function createCloudBackupSnapshot(params: {
  config: RecruitmentConfig;
  note?: string;
  kind?: CloudBackupKind;
}): Promise<CloudBackupRecord> {
  const caller = auth.currentUser;
  if (!caller || !caller.emailVerified) {
    throw new Error('Verified administrator sign-in is required.');
  }

  const backupId = sanitizeBackupId(makeSafeId('bkp'));
  const snapshotPayload = buildSanitizedConfigSnapshot(params.config);
  const serialized = canonicalSerialize(snapshotPayload);
  const byteSize = estimateUtf8Bytes(serialized);
  if (byteSize > MAX_FIRESTORE_SAFE_BYTES) {
    throw new Error(
      `Snapshot size (${Math.round(byteSize / 1024)} KB) exceeds the 900 KB Firestore document safety limit.`
    );
  }
  const sha256 = await computeBrowserSha256(serialized);
  const summary = buildBackupVaultSummary(snapshotPayload);
  const cleanNote = sanitizeBackupNote(params.note) || 'Manual cloud restore point';
  const kind: CloudBackupKind =
    params.kind === 'pre_restore' || params.kind === 'auto_checkpoint' ? params.kind : 'manual';

  const docPath = `portal_backups/${backupId}`;
  try {
    await setDoc(doc(db, 'portal_backups', backupId), {
      id: backupId,
      note: cleanNote,
      kind,
      sha256,
      byteSize,
      summary,
      configSnapshot: snapshotPayload,
      createdBy: caller.uid,
      createdByEmail: (caller.email || '').slice(0, 200),
      createdAt: serverTimestamp(),
    });
    void writeActivityLog({
      category: 'config',
      action: kind === 'pre_restore' ? 'Pre-Restore Checkpoint Created' : 'Cloud Backup Created',
      targetId: backupId,
      summary: `Saved Firebase backup "${cleanNote}" (${Math.round(byteSize / 1024)} KB).`,
    }).catch(() => {});

    return {
      id: backupId,
      note: cleanNote,
      kind,
      sha256,
      byteSize,
      summary,
      configSnapshot: snapshotPayload,
      createdBy: caller.uid,
      createdByEmail: (caller.email || '').slice(0, 200),
      createdAt: new Date(),
      checksumValid: true,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, docPath);
  }
}

export async function listCloudBackupSnapshots(maxCount = 25): Promise<CloudBackupRecord[]> {
  const caller = auth.currentUser;
  if (!caller || !caller.emailVerified) {
    throw new Error('Verified administrator sign-in is required.');
  }

  const bounded = Math.min(40, Math.max(1, Math.floor(maxCount)));
  const path = 'portal_backups';
  try {
    const q = query(collection(db, path), orderBy('createdAt', 'desc'), limit(bounded));
    const snap = await getDocs(q);
    const items: CloudBackupRecord[] = [];
    for (const d of snap.docs) {
      const data = d.data() as Record<string, unknown>;
      const configSnapshot =
        data.configSnapshot && typeof data.configSnapshot === 'object'
          ? (data.configSnapshot as Partial<RecruitmentConfig>)
          : {};
      const expectedSha = typeof data.sha256 === 'string' ? data.sha256 : '';
      const computedSha = await computeBrowserSha256(canonicalSerialize(configSnapshot)).catch(
        () => ''
      );
      items.push({
        id: String(data.id || d.id),
        note: String(data.note || 'Cloud restore point'),
        kind:
          data.kind === 'pre_restore' || data.kind === 'auto_checkpoint' ? data.kind : 'manual',
        sha256: expectedSha,
        byteSize: Number(data.byteSize) || 0,
        summary:
          data.summary && typeof data.summary === 'object'
            ? (data.summary as BackupVaultSummary)
            : buildBackupVaultSummary(configSnapshot),
        configSnapshot,
        createdBy: String(data.createdBy || ''),
        createdByEmail: String(data.createdByEmail || ''),
        createdAt: toDate(data.createdAt),
        checksumValid: Boolean(expectedSha && expectedSha === computedSha),
      });
    }
    return items;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function deleteCloudBackupSnapshot(backupId: string): Promise<void> {
  const cleanId = sanitizeBackupId(backupId);
  if (!cleanId) throw new Error('Invalid backup identifier.');
  const path = `portal_backups/${cleanId}`;
  try {
    await deleteDoc(doc(db, 'portal_backups', cleanId));
    void writeActivityLog({
      category: 'config',
      action: 'Cloud Backup Deleted',
      targetId: cleanId,
      summary: `Deleted Firebase backup snapshot ${cleanId}.`,
    }).catch(() => {});
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function restoreCloudBackupSnapshot(params: {
  backup: CloudBackupRecord;
  currentConfig: RecruitmentConfig;
  sections: {
    brand: boolean;
    smp: boolean;
    leaderboard: boolean;
    team: boolean;
    programs: boolean;
  };
}): Promise<{ checkpointId: string }> {
  const { backup, currentConfig, sections } = params;
  const src = backup.configSnapshot || {};
  const srcCustom = (src.siteCustomization || {}) as Partial<SiteCustomization>;

  const checkpoint = await createCloudBackupSnapshot({
    config: currentConfig,
    note: `Auto checkpoint before restoring "${backup.note}"`,
    kind: 'pre_restore',
  });

  const nextCustom: SiteCustomization = {
    ...currentConfig.siteCustomization,
    ...(sections.brand ? { ...srcCustom } : {}),
  };

  if (sections.brand) {
    // Keep sections user opted OUT of intact
    if (!sections.smp) {
      nextCustom.smpConfig = currentConfig.siteCustomization.smpConfig;
      nextCustom.launchCountdown = currentConfig.siteCustomization.launchCountdown;
      nextCustom.smpCommands = currentConfig.siteCustomization.smpCommands;
      nextCustom.smpRules = currentConfig.siteCustomization.smpRules;
      nextCustom.smpWarps = currentConfig.siteCustomization.smpWarps;
      nextCustom.smpEvents = currentConfig.siteCustomization.smpEvents;
    }
    if (!sections.leaderboard) {
      nextCustom.leaderboardEntries = currentConfig.siteCustomization.leaderboardEntries;
    }
    if (!sections.team) {
      nextCustom.teamMembers = currentConfig.siteCustomization.teamMembers;
    }
  } else {
    if (sections.smp) {
      if (srcCustom.smpConfig) nextCustom.smpConfig = srcCustom.smpConfig;
      if (srcCustom.launchCountdown) nextCustom.launchCountdown = srcCustom.launchCountdown;
      if (Array.isArray(srcCustom.smpCommands)) nextCustom.smpCommands = srcCustom.smpCommands;
      if (Array.isArray(srcCustom.smpRules)) nextCustom.smpRules = srcCustom.smpRules;
      if (Array.isArray(srcCustom.smpWarps)) nextCustom.smpWarps = srcCustom.smpWarps;
      if (Array.isArray(srcCustom.smpEvents)) nextCustom.smpEvents = srcCustom.smpEvents;
    }
    if (sections.leaderboard && Array.isArray(srcCustom.leaderboardEntries)) {
      nextCustom.leaderboardEntries = srcCustom.leaderboardEntries;
    }
    if (sections.team && Array.isArray(srcCustom.teamMembers)) {
      nextCustom.teamMembers = srcCustom.teamMembers;
    }
  }

  await saveRecruitmentConfig({
    channelName: sections.brand ? src.channelName || currentConfig.channelName : currentConfig.channelName,
    channelTagline: sections.brand
      ? src.channelTagline || currentConfig.channelTagline
      : currentConfig.channelTagline,
    availability: sections.programs
      ? src.availability || currentConfig.availability
      : currentConfig.availability,
    availabilityBanner: sections.programs
      ? src.availabilityBanner || currentConfig.availabilityBanner
      : currentConfig.availabilityBanner,
    requirements: sections.programs
      ? Array.isArray(src.requirements)
        ? src.requirements
        : currentConfig.requirements
      : currentConfig.requirements,
    questions: sections.programs
      ? Array.isArray(src.questions)
        ? src.questions
        : currentConfig.questions
      : currentConfig.questions,
    siteCustomization: nextCustom,
    programs: sections.programs
      ? Array.isArray(src.programs)
        ? src.programs
        : currentConfig.programs
      : currentConfig.programs,
    scope: 'all',
  });

  void writeActivityLog({
    category: 'config',
    action: 'Cloud Backup Restored',
    targetId: backup.id,
    summary: `Restored selected sections from "${backup.note}" (rollback saved as ${checkpoint.id}).`,
  }).catch(() => {});

  return { checkpointId: checkpoint.id };
}

export async function listFirebaseStoreSnapshots(): Promise<{
  projectId: string;
  databaseId: string;
  snapshots: FirebaseStoreSnapshotSummary[];
  publicLeaderboardCache: FirebasePublicLeaderboardCacheSummary | null;
}> {
  const caller = auth.currentUser;
  if (!caller || !caller.emailVerified) {
    throw new Error('Verified administrator sign-in is required.');
  }
  const token = await caller.getIdToken();
  const resp = await fetch('/api/admin/datastore/firebase-snapshots', {
    headers: { Authorization: `Bearer ${token}` },
  });
  const json = (await resp.json().catch(() => ({}))) as {
    ok?: boolean;
    error?: string;
    projectId?: string;
    databaseId?: string;
    snapshots?: FirebaseStoreSnapshotSummary[];
    publicLeaderboardCache?: FirebasePublicLeaderboardCacheSummary | null;
  };
  if (!resp.ok || !json.ok) {
    throw new Error(json.error || 'Unable to load Firebase cloud store snapshots.');
  }
  return {
    projectId: json.projectId || '',
    databaseId: json.databaseId || '',
    snapshots: Array.isArray(json.snapshots) ? json.snapshots : [],
    publicLeaderboardCache: json.publicLeaderboardCache || null,
  };
}

export async function syncServerStoresToFirebase(): Promise<{
  syncedAt: string;
  syncedStores: Array<{ storeId: string; sha256: string; byteSize: number }>;
  publicLeaderboardSynced: boolean;
}> {
  const caller = auth.currentUser;
  if (!caller || !caller.emailVerified) {
    throw new Error('Verified administrator sign-in is required.');
  }
  const token = await caller.getIdToken();
  const resp = await fetch('/api/admin/datastore/firebase-sync', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
  const json = (await resp.json().catch(() => ({}))) as {
    ok?: boolean;
    error?: string;
    syncedAt?: string;
    syncedStores?: Array<{ storeId: string; sha256: string; byteSize: number }>;
    publicLeaderboardSynced?: boolean;
  };
  if (!resp.ok || !json.ok) {
    throw new Error(json.error || 'Unable to mirror server stores to Firebase.');
  }
  return {
    syncedAt: json.syncedAt || new Date().toISOString(),
    syncedStores: Array.isArray(json.syncedStores) ? json.syncedStores : [],
    publicLeaderboardSynced: Boolean(json.publicLeaderboardSynced),
  };
}



