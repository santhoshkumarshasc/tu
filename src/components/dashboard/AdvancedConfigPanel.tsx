import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Database,
  Download,
  FileSpreadsheet,
  HardDrive,
  Layers,
  Loader2,
  Plus,
  RotateCcw,
  Save,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import { z } from 'zod';
import {
  APPLICATION_STATUSES,
  DEFAULT_ADMIN_INVITE_CONFIG,
  DEFAULT_CHAT_SCENARIOS,
  DEFAULT_LAUNCH_COUNTDOWN,
  DEFAULT_PROGRAMS,
  DEFAULT_QUESTIONS,
  DEFAULT_REQUIREMENTS,
  DEFAULT_SITE_CUSTOMIZATION,
  DEFAULT_SMP_COMMANDS,
  DEFAULT_SMP_CONFIG,
  DEFAULT_SMP_RULES,
  DEFAULT_TEAM_MEMBERS,
  PROGRAM_PRESETS,
  type ActivityReportEntry,
  type AdminInviteConfig,
  type AdminPermissions,
  type ApplicationProgram,
  type ApplicationQuestion,
  type ApplicationStatus,
  type AvailabilityMode,
  type DiscordNotificationConfig,
  type EmailDeliveryLog,
  type ModeratorApplication,
  type QuestionFieldType,
  type RecruitmentConfig,
  type SiteCustomization,
} from '../../types';
import {
  clearEmailLogs,
  deleteApplicationRecord,
  deleteEmailLogEntry,
  saveAdminInviteConfig,
  saveRecruitmentConfig,
  updateApplicationReview,
} from '../../services/firestoreService';
import {
  adminInviteConfigSchema,
  applicationProgramSchema,
  getFirstZodError,
  launchCountdownSchema,
  leaderboardEntrySchema,
  recruitmentConfigSchema,
  siteCustomizationSchema,
  smpCommandItemSchema,
  smpEventItemSchema,
  smpRuleItemSchema,
  smpServerConfigSchema,
  smpWarpItemSchema,
  teamMemberSchema,
} from '../../validation/schemas';
import {
  buildCsv,
  computeConfigStorageBreakdown,
  downloadTextFile,
  formatBytes,
  getUtf8Bytes,
  normalizeImportedCommandRows,
  normalizeImportedEventRows,
  normalizeImportedLeaderboardRows,
  normalizeImportedRuleRows,
  normalizeImportedTeamRows,
  normalizeImportedWarpRows,
  parseCsv,
  sanitizeSlugId,
  summarizeBackupPayload,
  type BackupSummary,
} from '../../utils/adminDataTools';
import { ConfirmDialog } from '../ConfirmDialog';
import { ServerDataStoreCard } from './ServerDataStoreCard';
import { FirebaseStorageVaultCard } from './FirebaseStorageVaultCard';

interface AdvancedConfigPanelProps {
  config: RecruitmentConfig;
  applications: ModeratorApplication[];
  emailLogs: EmailDeliveryLog[];
  activityLogs: ActivityReportEntry[];
  discordConfig: DiscordNotificationConfig | null;
  inviteConfig: AdminInviteConfig | null;
  permissions: AdminPermissions;
}

type AdvancedSubTab = 'programs' | 'json' | 'bulk' | 'backups';

type JsonTargetKey =
  | 'global'
  | 'siteCustomization'
  | 'smpConfig'
  | 'launchCountdown'
  | 'leaderboardEntries'
  | 'teamMembers'
  | 'smpCommands'
  | 'smpRules'
  | 'smpWarps'
  | 'smpEvents'
  | 'programs'
  | 'inviteConfig';

type BulkDatasetKey =
  | 'leaderboard'
  | 'team'
  | 'commands'
  | 'rules'
  | 'warps'
  | 'events';

const MAX_CONFIG_BYTES = 900_000;

const JSON_TARGETS: Array<{
  key: JsonTargetKey;
  label: string;
  collectionPath: string;
  permission: 'customizeSite' | 'managePrograms' | 'manageTeam';
  description: string;
}> = [
  {
    key: 'global',
    label: 'Full Global Config',
    collectionPath: 'recruitment_config/global',
    permission: 'customizeSite',
    description: 'Complete portal document including branding, SMP, rosters, programs, and questions.',
  },
  {
    key: 'siteCustomization',
    label: 'Site Customization',
    collectionPath: 'recruitment_config/global → siteCustomization',
    permission: 'customizeSite',
    description: 'Colors, typography, hero, nav visibility, pages, footer, SMP, leaderboard, and team.',
  },
  {
    key: 'smpConfig',
    label: 'SMP Server Config',
    collectionPath: 'recruitment_config/global → siteCustomization.smpConfig',
    permission: 'customizeSite',
    description: 'Java/Bedrock IPs, ports, version, season name, coordinates, and quick links.',
  },
  {
    key: 'launchCountdown',
    label: 'Launch Countdown',
    collectionPath: 'recruitment_config/global → siteCustomization.launchCountdown',
    permission: 'customizeSite',
    description: 'Season launch countdown timer configuration and target ISO timestamp.',
  },
  {
    key: 'leaderboardEntries',
    label: 'Leaderboard Entries',
    collectionPath: 'recruitment_config/global → siteCustomization.leaderboardEntries',
    permission: 'customizeSite',
    description: 'Player rankings array across Playtime, Balance, Kills, Builds, and Events.',
  },
  {
    key: 'teamMembers',
    label: 'Team Members',
    collectionPath: 'recruitment_config/global → siteCustomization.teamMembers',
    permission: 'customizeSite',
    description: 'Public staff profiles, custom social media links, PNG side & vertical alignment.',
  },
  {
    key: 'smpCommands',
    label: 'SMP Commands',
    collectionPath: 'recruitment_config/global → siteCustomization.smpCommands',
    permission: 'customizeSite',
    description: 'Searchable command guide array displayed inside the SMP Hub.',
  },
  {
    key: 'smpRules',
    label: 'SMP Rules',
    collectionPath: 'recruitment_config/global → siteCustomization.smpRules',
    permission: 'customizeSite',
    description: 'Fair-play rules and punishment matrix displayed on the Rules page.',
  },
  {
    key: 'smpWarps',
    label: 'SMP Warps / Realms',
    collectionPath: 'recruitment_config/global → siteCustomization.smpWarps',
    permission: 'customizeSite',
    description: 'Featured world realms and warp coordinates shown on Home and SMP Hub.',
  },
  {
    key: 'smpEvents',
    label: 'SMP Events',
    collectionPath: 'recruitment_config/global → siteCustomization.smpEvents',
    permission: 'customizeSite',
    description: 'Weekly schedule and calendar-exportable events shown in the SMP Hub.',
  },
  {
    key: 'programs',
    label: 'Programs & Questions',
    collectionPath: 'recruitment_config/global → programs, questions, availability',
    permission: 'managePrograms',
    description: 'Global availability mode, requirements, default questions, and application programs.',
  },
  {
    key: 'inviteConfig',
    label: 'Admin Invite Config',
    collectionPath: 'admin_integrations/invite_config',
    permission: 'manageTeam',
    description: 'Default invite expiry hours, role label, email lock, and welcome note.',
  },
];

const QuestionEditorRow: React.FC<{
  question: ApplicationQuestion;
  index: number;
  total: number;
  onChange: (next: ApplicationQuestion) => void;
  onMove: (dir: -1 | 1) => void;
  onRemove: () => void;
  inputClass: string;
  labelClass: string;
}> = ({ question, index, total, onChange, onMove, onRemove, inputClass, labelClass }) => {
  const [optionsDraft, setOptionsDraft] = useState((question.options || []).join(', '));

  useEffect(() => {
    setOptionsDraft((question.options || []).join(', '));
  }, [question.id, question.options]);

  return (
    <div className="site-surface-bg dark:bg-[#241A1F] border-2 site-ink-border dark:border-zinc-600 site-btn-radius p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-mono text-xs font-extrabold uppercase tracking-wider site-accent-text">
          Question #{index + 1} · {question.id}
        </span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={index === 0}
            onClick={() => onMove(-1)}
            aria-label="Move question up"
            className="p-1.5 site-btn-radius border site-ink-border dark:border-zinc-600 bg-white dark:bg-[#1B1317] disabled:opacity-40"
          >
            <ArrowUp className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={index === total - 1}
            onClick={() => onMove(1)}
            aria-label="Move question down"
            className="p-1.5 site-btn-radius border site-ink-border dark:border-zinc-600 bg-white dark:bg-[#1B1317] disabled:opacity-40"
          >
            <ArrowDown className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onRemove}
            aria-label="Delete question"
            className="p-1.5 site-btn-radius border border-rose-600 text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/50"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
        <div className="md:col-span-3">
          <label className={labelClass}>Field ID</label>
          <input
            type="text"
            value={question.id}
            maxLength={64}
            onChange={(e) =>
              onChange({
                ...question,
                id: e.target.value.replace(/[^a-zA-Z0-9_-]/g, '_'),
              })
            }
            className={`${inputClass} font-mono text-xs`}
          />
        </div>
        <div className="md:col-span-3">
          <label className={labelClass}>Field Type</label>
          <select
            value={question.type || 'textarea'}
            onChange={(e) =>
              onChange({ ...question, type: e.target.value as QuestionFieldType })
            }
            className={inputClass}
          >
            <option value="textarea">Multi-line Text</option>
            <option value="short_text">Short Text</option>
            <option value="select">Dropdown Select</option>
            <option value="yes_no">Yes / No</option>
          </select>
        </div>
        <div className="md:col-span-4">
          <label className={labelClass}>Placeholder (Optional)</label>
          <input
            type="text"
            value={question.placeholder || ''}
            maxLength={160}
            onChange={(e) => onChange({ ...question, placeholder: e.target.value })}
            className={inputClass}
          />
        </div>
        <div className="md:col-span-2 flex items-end pb-2">
          <label className="inline-flex items-center gap-2 text-xs font-extrabold uppercase cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(question.required)}
              onChange={(e) => onChange({ ...question, required: e.target.checked })}
              className="w-4 h-4 accent-emerald-600"
            />
            Required
          </label>
        </div>
      </div>

      <div>
        <label className={labelClass}>Question Prompt</label>
        <input
          type="text"
          value={question.prompt}
          maxLength={220}
          onChange={(e) => onChange({ ...question, prompt: e.target.value })}
          className={inputClass}
        />
      </div>

      {(question.type || 'textarea') === 'select' && (
        <div>
          <label className={labelClass}>Dropdown Options (comma-separated, max 15)</label>
          <input
            type="text"
            value={optionsDraft}
            onChange={(e) => {
              const raw = e.target.value;
              setOptionsDraft(raw);
              const parsed = raw
                .split(',')
                .map((s) => s.trim())
                .filter(Boolean)
                .slice(0, 15);
              onChange({ ...question, options: parsed });
            }}
            placeholder="Builder, Redstone, Explorer, PvP"
            className={inputClass}
          />
        </div>
      )}
    </div>
  );
};

export const AdvancedConfigPanel: React.FC<AdvancedConfigPanelProps> = ({
  config,
  applications,
  emailLogs,
  activityLogs,
  discordConfig,
  inviteConfig,
  permissions,
}) => {
  const defaultSubTab: AdvancedSubTab = permissions.managePrograms
    ? 'programs'
    : permissions.customizeSite
    ? 'json'
    : 'backups';

  const [subTab, setSubTab] = useState<AdvancedSubTab>(defaultSubTab);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // =========================================================================
  // 1. PROGRAMS & ACCESS STATE
  // =========================================================================
  const [availability, setAvailability] = useState<AvailabilityMode>(config.availability);
  const [availabilityBanner, setAvailabilityBanner] = useState(config.availabilityBanner);
  const [globalReqs, setGlobalReqs] = useState<string[]>(config.requirements);
  const [globalQuestions, setGlobalQuestions] = useState<ApplicationQuestion[]>(config.questions);
  const [programs, setPrograms] = useState<ApplicationProgram[]>(config.programs);
  const [selectedProgramIdx, setSelectedProgramIdx] = useState(0);
  const [savingPrograms, setSavingPrograms] = useState(false);

  const buildProgramsFingerprint = (
    avail: AvailabilityMode,
    bannerText: string,
    reqs: string[],
    qs: ApplicationQuestion[],
    progs: ApplicationProgram[]
  ) =>
    JSON.stringify({
      availability: avail,
      availabilityBanner: bannerText,
      requirements: reqs,
      questions: qs,
      programs: progs,
    });

  const lastSyncedProgramsFpRef = useRef<string>(
    buildProgramsFingerprint(
      config.availability,
      config.availabilityBanner,
      config.requirements,
      config.questions,
      config.programs
    )
  );
  const programsDraftFpRef = useRef<string>(
    buildProgramsFingerprint(availability, availabilityBanner, globalReqs, globalQuestions, programs)
  );
  programsDraftFpRef.current = buildProgramsFingerprint(
    availability,
    availabilityBanner,
    globalReqs,
    globalQuestions,
    programs
  );

  useEffect(() => {
    const nextFp = buildProgramsFingerprint(
      config.availability,
      config.availabilityBanner,
      config.requirements,
      config.questions,
      config.programs
    );
    if (nextFp === lastSyncedProgramsFpRef.current) return;

    const currentDraftFp = programsDraftFpRef.current;
    if (currentDraftFp !== lastSyncedProgramsFpRef.current) {
      if (nextFp === currentDraftFp) {
        lastSyncedProgramsFpRef.current = nextFp;
      }
      return;
    }

    lastSyncedProgramsFpRef.current = nextFp;
    setAvailability(config.availability);
    setAvailabilityBanner(config.availabilityBanner);
    setGlobalReqs(config.requirements);
    setGlobalQuestions(config.questions);
    setPrograms(config.programs);
  }, [config]);

  const activeProgram = programs[selectedProgramIdx] || programs[0];

  const handleSavePrograms = async () => {
    if (!permissions.managePrograms) {
      setBanner({ type: 'error', text: 'Your account lacks the Manage Programs permission.' });
      return;
    }
    setSavingPrograms(true);
    setBanner(null);
    try {
      await saveRecruitmentConfig({
        channelName: config.channelName,
        channelTagline: config.channelTagline,
        availability,
        availabilityBanner: availabilityBanner.trim(),
        requirements: globalReqs.map((r) => r.trim()).filter(Boolean),
        questions: globalQuestions,
        siteCustomization: config.siteCustomization,
        programs,
        scope: 'programs',
      });
      lastSyncedProgramsFpRef.current = buildProgramsFingerprint(
        availability,
        availabilityBanner.trim(),
        globalReqs.map((r) => r.trim()).filter(Boolean),
        globalQuestions,
        programs
      );
      setBanner({
        type: 'success',
        text: `Published availability (${availability}), ${programs.length} program(s), ${globalReqs.filter((r) => r.trim()).length} requirement(s), and ${globalQuestions.length} global question(s).`,
      });
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to save program configuration.',
      });
    } finally {
      setSavingPrograms(false);
    }
  };

  const updateProgram = (idx: number, patch: Partial<ApplicationProgram>) => {
    setPrograms((prev) => prev.map((p, i) => (i === idx ? { ...p, ...patch } : p)));
  };

  const addProgramFromPreset = (presetId?: string) => {
    if (programs.length >= 15) {
      setBanner({ type: 'error', text: 'Maximum of 15 application programs allowed.' });
      return;
    }
    const existingIds = new Set(programs.map((p) => p.id.toLowerCase()));
    const preset = PROGRAM_PRESETS.find((p) => p.presetId === presetId);
    const baseSlug = preset ? preset.program.slug : `custom-program-${programs.length + 1}`;
    let uniqueId = baseSlug;
    let counter = 2;
    while (existingIds.has(uniqueId.toLowerCase())) {
      uniqueId = `${baseSlug}-${counter}`;
      counter += 1;
    }

    const nextProgram: ApplicationProgram = preset
      ? {
          ...preset.program,
          id: uniqueId,
          requirements: [...preset.program.requirements],
          questions: preset.program.questions.map((q) => ({ ...q })),
        }
      : {
          id: uniqueId,
          title: 'New Community Program',
          badge: 'Open',
          description: 'Describe what this program is for and how applicants contribute.',
          availability: 'open',
          accentColor: config.siteCustomization.primaryAccentColor,
          ctaLabel: 'Apply Now',
          minimumAge: 13,
          applyInstructions: 'Answer each question honestly before submitting.',
          successMessage: 'Thank you for applying! Save your Application ID to track status.',
          sectionHeadings: {
            personalTitle: 'PLAYER DETAILS',
            youtubeTitle: 'COMMUNITY PROFILE',
            experienceTitle: 'EXPERIENCE',
            questionsTitle: 'APPLICATION QUESTIONS',
          },
          requirements: ['Follow all Tamil Ulagam SMP rules and fair-play guidelines.'],
          questions: [
            {
              id: 'q_reason',
              prompt: 'Why would you like to join this program?',
              placeholder: 'Share a short overview...',
              required: true,
              type: 'textarea',
            },
          ],
        };

    const nextList = [...programs, nextProgram];
    setPrograms(nextList);
    setSelectedProgramIdx(nextList.length - 1);
  };

  // =========================================================================
  // 2. JSON CONFIG STUDIO STATE
  // =========================================================================
  const [jsonTarget, setJsonTarget] = useState<JsonTargetKey>(
    permissions.customizeSite
      ? 'siteCustomization'
      : permissions.managePrograms
      ? 'programs'
      : 'inviteConfig'
  );
  const [jsonText, setJsonText] = useState('');
  const [jsonCopied, setJsonCopied] = useState(false);
  const [savingJson, setSavingJson] = useState(false);

  const getSliceData = (target: JsonTargetKey): unknown => {
    switch (target) {
      case 'global':
        return {
          channelName: config.channelName,
          channelTagline: config.channelTagline,
          availability: config.availability,
          availabilityBanner: config.availabilityBanner,
          requirements: config.requirements,
          questions: config.questions,
          siteCustomization: config.siteCustomization,
          programs: config.programs,
        };
      case 'siteCustomization':
        return config.siteCustomization;
      case 'smpConfig':
        return config.siteCustomization.smpConfig;
      case 'launchCountdown':
        return config.siteCustomization.launchCountdown;
      case 'leaderboardEntries':
        return config.siteCustomization.leaderboardEntries || [];
      case 'teamMembers':
        return config.siteCustomization.teamMembers || [];
      case 'smpCommands':
        return config.siteCustomization.smpCommands || [];
      case 'smpRules':
        return config.siteCustomization.smpRules || [];
      case 'smpWarps':
        return config.siteCustomization.smpWarps || [];
      case 'smpEvents':
        return config.siteCustomization.smpEvents || [];
      case 'programs':
        return {
          availability: config.availability,
          availabilityBanner: config.availabilityBanner,
          requirements: config.requirements,
          questions: config.questions,
          programs: config.programs,
        };
      case 'inviteConfig': {
        const active = inviteConfig || DEFAULT_ADMIN_INVITE_CONFIG;
        return {
          invitesEnabled: active.invitesEnabled,
          defaultExpiryHours: active.defaultExpiryHours,
          defaultRoleLabel: active.defaultRoleLabel,
          requireExactEmailMatch: active.requireExactEmailMatch,
          customWelcomeNote: active.customWelcomeNote,
        };
      }
    }
  };

  const getDefaultSliceData = (target: JsonTargetKey): unknown => {
    switch (target) {
      case 'global':
        return {
          channelName: config.channelName,
          channelTagline: config.channelTagline,
          availability: 'open',
          availabilityBanner: 'Season 1 Whitelist Open · Java & Bedrock Crossplay',
          requirements: DEFAULT_REQUIREMENTS,
          questions: DEFAULT_QUESTIONS,
          siteCustomization: DEFAULT_SITE_CUSTOMIZATION,
          programs: DEFAULT_PROGRAMS,
        };
      case 'siteCustomization':
        return DEFAULT_SITE_CUSTOMIZATION;
      case 'smpConfig':
        return DEFAULT_SMP_CONFIG;
      case 'launchCountdown':
        return DEFAULT_LAUNCH_COUNTDOWN;
      case 'leaderboardEntries':
        return [];
      case 'teamMembers':
        return DEFAULT_TEAM_MEMBERS;
      case 'smpCommands':
        return DEFAULT_SMP_COMMANDS;
      case 'smpRules':
        return DEFAULT_SMP_RULES;
      case 'smpWarps':
        return [];
      case 'smpEvents':
        return [];
      case 'programs':
        return {
          availability: 'open',
          availabilityBanner: 'Season 1 Whitelist Open · Java & Bedrock Crossplay',
          requirements: DEFAULT_REQUIREMENTS,
          questions: DEFAULT_QUESTIONS,
          programs: DEFAULT_PROGRAMS,
        };
      case 'inviteConfig':
        return {
          invitesEnabled: DEFAULT_ADMIN_INVITE_CONFIG.invitesEnabled,
          defaultExpiryHours: DEFAULT_ADMIN_INVITE_CONFIG.defaultExpiryHours,
          defaultRoleLabel: DEFAULT_ADMIN_INVITE_CONFIG.defaultRoleLabel,
          requireExactEmailMatch: DEFAULT_ADMIN_INVITE_CONFIG.requireExactEmailMatch,
          customWelcomeNote: DEFAULT_ADMIN_INVITE_CONFIG.customWelcomeNote,
        };
    }
  };

  const lastJsonTargetRef = useRef<JsonTargetKey | null>(null);
  const lastSyncedJsonRef = useRef<string>('');
  const jsonDraftRef = useRef<string>(jsonText);
  jsonDraftRef.current = jsonText;

  useEffect(() => {
    const nextJson = JSON.stringify(getSliceData(jsonTarget), null, 2);
    const targetChanged = lastJsonTargetRef.current !== jsonTarget;

    if (targetChanged) {
      lastJsonTargetRef.current = jsonTarget;
      lastSyncedJsonRef.current = nextJson;
      setJsonText(nextJson);
      return;
    }

    if (nextJson === lastSyncedJsonRef.current) return;

    const currentDraft = jsonDraftRef.current;
    if (currentDraft !== lastSyncedJsonRef.current) {
      if (nextJson === currentDraft) {
        lastSyncedJsonRef.current = nextJson;
      }
      return;
    }

    lastSyncedJsonRef.current = nextJson;
    setJsonText(nextJson);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jsonTarget, config, inviteConfig]);

  const validateJsonSlice = (
    target: JsonTargetKey,
    text: string
  ): { ok: true; data: unknown; bytes: number } | { ok: false; error: string; bytes: number } => {
    const bytes = getUtf8Bytes(text);
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch (err) {
      return {
        ok: false,
        bytes,
        error: `JSON syntax error: ${err instanceof Error ? err.message : 'Invalid JSON'}`,
      };
    }

    const wrapResult = <T,>(
      res:
        | { success: true; data: T }
        | { success: false; error: { issues: Array<{ path: PropertyKey[]; message: string }> } }
    ) => {
      if (!res.success) {
        const first = res.error.issues[0];
        const path = first?.path?.length ? `${first.path.map(String).join('.')}: ` : '';
        return { ok: false as const, bytes, error: `${path}${first?.message || 'Schema error'}` };
      }
      return { ok: true as const, bytes, data: res.data };
    };

    switch (target) {
      case 'global':
        return wrapResult(recruitmentConfigSchema.safeParse(parsed));
      case 'siteCustomization':
        return wrapResult(siteCustomizationSchema.safeParse(parsed));
      case 'smpConfig':
        return wrapResult(smpServerConfigSchema.safeParse(parsed));
      case 'launchCountdown':
        return wrapResult(launchCountdownSchema.safeParse(parsed));
      case 'leaderboardEntries':
        return wrapResult(z.array(leaderboardEntrySchema).max(60).safeParse(parsed));
      case 'teamMembers':
        return wrapResult(z.array(teamMemberSchema).max(40).safeParse(parsed));
      case 'smpCommands':
        return wrapResult(z.array(smpCommandItemSchema).max(50).safeParse(parsed));
      case 'smpRules':
        return wrapResult(z.array(smpRuleItemSchema).max(20).safeParse(parsed));
      case 'smpWarps':
        return wrapResult(z.array(smpWarpItemSchema).max(16).safeParse(parsed));
      case 'smpEvents':
        return wrapResult(z.array(smpEventItemSchema).max(16).safeParse(parsed));
      case 'programs': {
        const fullCandidate = {
          channelName: config.channelName,
          channelTagline: config.channelTagline,
          siteCustomization: config.siteCustomization,
          ...(typeof parsed === 'object' && parsed !== null ? parsed : {}),
        };
        const res = recruitmentConfigSchema.safeParse(fullCandidate);
        if (!res.success) {
          const first = res.error.issues[0];
          const path = first?.path?.length ? `${first.path.join('.')}: ` : '';
          return { ok: false, bytes, error: `${path}${first?.message || 'Schema error'}` };
        }
        return { ok: true, bytes, data: res.data };
      }
      case 'inviteConfig':
        return wrapResult(adminInviteConfigSchema.safeParse(parsed));
    }
  };

  const jsonValidation = useMemo(
    () => validateJsonSlice(jsonTarget, jsonText),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [jsonTarget, jsonText, config]
  );

  const activeJsonMeta = JSON_TARGETS.find((t) => t.key === jsonTarget) || JSON_TARGETS[0];
  const canSaveActiveJson = permissions[activeJsonMeta.permission];

  const handleSaveJson = async () => {
    if (!canSaveActiveJson) {
      setBanner({
        type: 'error',
        text: `You need the "${activeJsonMeta.permission}" permission to save ${activeJsonMeta.label}.`,
      });
      return;
    }
    if (!jsonValidation.ok) {
      setBanner({ type: 'error', text: jsonValidation.error });
      return;
    }
    if (jsonTarget !== 'inviteConfig' && jsonValidation.bytes > MAX_CONFIG_BYTES) {
      setBanner({
        type: 'error',
        text: `Payload is ${formatBytes(jsonValidation.bytes)}, exceeding the safe 900 KB Firestore document cap.`,
      });
      return;
    }

    setSavingJson(true);
    setBanner(null);
    try {
      if (jsonTarget === 'inviteConfig') {
        const d = jsonValidation.data as z.infer<typeof adminInviteConfigSchema>;
        await saveAdminInviteConfig(d);
      } else if (jsonTarget === 'global') {
        const d = jsonValidation.data as z.infer<typeof recruitmentConfigSchema>;
        await saveRecruitmentConfig({
          ...(d as Omit<RecruitmentConfig, 'id' | 'updatedBy' | 'updatedAt'>),
          scope: 'all',
        });
      } else if (jsonTarget === 'programs') {
        const d = jsonValidation.data as z.infer<typeof recruitmentConfigSchema>;
        await saveRecruitmentConfig({
          ...(d as Omit<RecruitmentConfig, 'id' | 'updatedBy' | 'updatedAt'>),
          scope: 'programs',
        });
      } else {
        const nextCustom: SiteCustomization =
          jsonTarget === 'siteCustomization'
            ? (jsonValidation.data as SiteCustomization)
            : {
                ...config.siteCustomization,
                [jsonTarget]: jsonValidation.data,
              };
        const projectedBytes = getUtf8Bytes(nextCustom);
        if (projectedBytes > MAX_CONFIG_BYTES) {
          throw new Error(
            `Combined siteCustomization would be ${formatBytes(projectedBytes)} (max 900 KB). Reduce embedded image sizes first.`
          );
        }
        await saveRecruitmentConfig({
          channelName: config.channelName,
          channelTagline: config.channelTagline,
          availability: config.availability,
          availabilityBanner: config.availabilityBanner,
          requirements: config.requirements,
          questions: config.questions,
          siteCustomization: nextCustom,
          programs: config.programs,
          scope: 'customization',
        });
      }

      lastSyncedJsonRef.current = jsonText;
      setBanner({
        type: 'success',
        text: `Saved ${activeJsonMeta.label} directly to Firestore (${activeJsonMeta.collectionPath}).`,
      });
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to save JSON config.',
      });
    } finally {
      setSavingJson(false);
    }
  };

  // =========================================================================
  // 3. BULK CSV / JSON DATASET TOOLS
  // =========================================================================
  const [bulkMode, setBulkMode] = useState<'replace' | 'merge'>('replace');
  const [bulkBusyKey, setBulkBusyKey] = useState<string | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    variant: 'danger' | 'primary';
    action: () => Promise<void>;
  } | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const fileInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const bulkDatasets: Array<{
    key: BulkDatasetKey;
    label: string;
    description: string;
    csvHeaders: string[];
    count: number;
    bytes: number;
    items: unknown[];
    defaults: unknown[] | null;
    maxCount: number;
  }> = [
    {
      key: 'leaderboard',
      label: 'Leaderboard Entries',
      description: 'Rankings across Playtime, Balance, Kills, Builds, and Events.',
      csvHeaders: ['id', 'ign', 'category', 'value', 'unit', 'clan', 'badge'],
      count: config.siteCustomization.leaderboardEntries?.length || 0,
      bytes: getUtf8Bytes(config.siteCustomization.leaderboardEntries || []),
      items: config.siteCustomization.leaderboardEntries || [],
      defaults: [],
      maxCount: 60,
    },
    {
      key: 'team',
      label: 'Team Members',
      description: 'Staff roster including socialLinks JSON, imageSide, and imageAlign.',
      csvHeaders: [
        'id',
        'name',
        'ign',
        'role',
        'category',
        'bio',
        'avatarUrl',
        'discordHandle',
        'youtubeHandle',
        'specialty',
        'imageSide',
        'imageAlign',
        'socialLinks',
      ],
      count: config.siteCustomization.teamMembers?.length || 0,
      bytes: getUtf8Bytes(config.siteCustomization.teamMembers || []),
      items: config.siteCustomization.teamMembers || [],
      defaults: DEFAULT_TEAM_MEMBERS,
      maxCount: 40,
    },
    {
      key: 'commands',
      label: 'SMP Commands',
      description: 'Searchable command guide grouped by Claims, Economy, Teams, Warps, Safety.',
      csvHeaders: ['command', 'category', 'description', 'example'],
      count: config.siteCustomization.smpCommands?.length || 0,
      bytes: getUtf8Bytes(config.siteCustomization.smpCommands || []),
      items: config.siteCustomization.smpCommands || [],
      defaults: DEFAULT_SMP_COMMANDS,
      maxCount: 50,
    },
    {
      key: 'rules',
      label: 'SMP Rules',
      description: 'Server fair-play rules and penalty tiers shown on the Rules page.',
      csvHeaders: ['num', 'title', 'detail', 'penalty'],
      count: config.siteCustomization.smpRules?.length || 0,
      bytes: getUtf8Bytes(config.siteCustomization.smpRules || []),
      items: config.siteCustomization.smpRules || [],
      defaults: DEFAULT_SMP_RULES,
      maxCount: 20,
    },
    {
      key: 'warps',
      label: 'SMP Warps / Realms',
      description: 'Featured builds, spawn realms, Nether/End portals, and warp commands.',
      csvHeaders: ['id', 'name', 'dimension', 'command', 'coords', 'summary', 'imageUrl'],
      count: config.siteCustomization.smpWarps?.length || 0,
      bytes: getUtf8Bytes(config.siteCustomization.smpWarps || []),
      items: config.siteCustomization.smpWarps || [],
      defaults: [],
      maxCount: 16,
    },
    {
      key: 'events',
      label: 'SMP Events',
      description: 'Weekly events schedule with ISO timestamps, durations, and rewards.',
      csvHeaders: ['id', 'title', 'schedule', 'mode', 'reward', 'summary', 'startIso', 'durationHours'],
      count: config.siteCustomization.smpEvents?.length || 0,
      bytes: getUtf8Bytes(config.siteCustomization.smpEvents || []),
      items: config.siteCustomization.smpEvents || [],
      defaults: [],
      maxCount: 16,
    },
  ];

  const saveCustomizationPatch = async (patch: Partial<SiteCustomization>, label: string) => {
    const nextCustom: SiteCustomization = {
      ...config.siteCustomization,
      ...patch,
    };
    const bytes = getUtf8Bytes(nextCustom);
    if (bytes > MAX_CONFIG_BYTES) {
      throw new Error(
        `Combined site data would be ${formatBytes(bytes)} (max 900 KB). Reduce embedded image sizes or row count.`
      );
    }
    await saveRecruitmentConfig({
      channelName: config.channelName,
      channelTagline: config.channelTagline,
      availability: config.availability,
      availabilityBanner: config.availabilityBanner,
      requirements: config.requirements,
      questions: config.questions,
      siteCustomization: nextCustom,
      programs: config.programs,
      scope: 'customization',
    });
    setBanner({ type: 'success', text: label });
  };

  const handleBulkImportFile = async (
    key: BulkDatasetKey,
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!permissions.customizeSite) {
      setBanner({ type: 'error', text: 'Your account lacks the Customize Site permission.' });
      return;
    }
    if (file.size > 1_000_000) {
      setBanner({ type: 'error', text: 'Import file exceeds 1 MB limit.' });
      return;
    }

    setBulkBusyKey(key);
    setBanner(null);
    try {
      const text = await file.text();
      const isJson = file.name.toLowerCase().endsWith('.json') || text.trim().startsWith('[');
      let rawItems: unknown[];
      if (isJson) {
        const parsed = JSON.parse(text);
        if (!Array.isArray(parsed)) {
          throw new Error('JSON import must be an array of records ([...]).');
        }
        rawItems = parsed;
      } else {
        const rows = parseCsv(text);
        if (rows.length === 0) {
          throw new Error('No data rows found in CSV file. Include a header row and at least 1 record.');
        }
        switch (key) {
          case 'leaderboard':
            rawItems = normalizeImportedLeaderboardRows(rows);
            break;
          case 'team':
            rawItems = normalizeImportedTeamRows(rows);
            break;
          case 'commands':
            rawItems = normalizeImportedCommandRows(rows);
            break;
          case 'rules':
            rawItems = normalizeImportedRuleRows(rows);
            break;
          case 'warps':
            rawItems = normalizeImportedWarpRows(rows);
            break;
          case 'events':
            rawItems = normalizeImportedEventRows(rows);
            break;
        }
      }

      const applyMerge = <T,>(
        existing: T[],
        incoming: T[],
        idFn: (item: T) => string,
        max: number
      ): T[] => {
        if (bulkMode === 'replace') return incoming.slice(0, max);
        const map = new Map<string, T>();
        existing.forEach((item) => map.set(idFn(item).toLowerCase(), item));
        incoming.forEach((item) => map.set(idFn(item).toLowerCase(), item));
        return Array.from(map.values()).slice(0, max);
      };

      switch (key) {
        case 'leaderboard': {
          const parsed = z.array(leaderboardEntrySchema).max(60).safeParse(rawItems);
          if (!parsed.success) throw new Error(getFirstZodError(parsed));
          const next = applyMerge(
            config.siteCustomization.leaderboardEntries || [],
            parsed.data,
            (i) => i.id,
            60
          );
          await saveCustomizationPatch(
            { leaderboardEntries: next },
            `Imported ${parsed.data.length} leaderboard record(s) (${bulkMode}). Total: ${next.length}.`
          );
          break;
        }
        case 'team': {
          const parsed = z.array(teamMemberSchema).max(40).safeParse(rawItems);
          if (!parsed.success) throw new Error(getFirstZodError(parsed));
          const next = applyMerge(
            config.siteCustomization.teamMembers || [],
            parsed.data,
            (i) => i.id,
            40
          );
          await saveCustomizationPatch(
            { teamMembers: next },
            `Imported ${parsed.data.length} team member(s) (${bulkMode}). Total: ${next.length}.`
          );
          break;
        }
        case 'commands': {
          const parsed = z.array(smpCommandItemSchema).max(50).safeParse(rawItems);
          if (!parsed.success) throw new Error(getFirstZodError(parsed));
          const next = applyMerge(
            config.siteCustomization.smpCommands || [],
            parsed.data,
            (i) => i.command,
            50
          );
          await saveCustomizationPatch(
            { smpCommands: next },
            `Imported ${parsed.data.length} SMP command(s) (${bulkMode}). Total: ${next.length}.`
          );
          break;
        }
        case 'rules': {
          const parsed = z.array(smpRuleItemSchema).max(20).safeParse(rawItems);
          if (!parsed.success) throw new Error(getFirstZodError(parsed));
          const next = applyMerge(
            config.siteCustomization.smpRules || [],
            parsed.data,
            (i) => i.num,
            20
          );
          await saveCustomizationPatch(
            { smpRules: next },
            `Imported ${parsed.data.length} SMP rule(s) (${bulkMode}). Total: ${next.length}.`
          );
          break;
        }
        case 'warps': {
          const parsed = z.array(smpWarpItemSchema).max(16).safeParse(rawItems);
          if (!parsed.success) throw new Error(getFirstZodError(parsed));
          const next = applyMerge(
            config.siteCustomization.smpWarps || [],
            parsed.data,
            (i) => i.id,
            16
          );
          await saveCustomizationPatch(
            { smpWarps: next },
            `Imported ${parsed.data.length} realm/warp record(s) (${bulkMode}). Total: ${next.length}.`
          );
          break;
        }
        case 'events': {
          const parsed = z.array(smpEventItemSchema).max(16).safeParse(rawItems);
          if (!parsed.success) throw new Error(getFirstZodError(parsed));
          const next = applyMerge(
            config.siteCustomization.smpEvents || [],
            parsed.data,
            (i) => i.id,
            16
          );
          await saveCustomizationPatch(
            { smpEvents: next },
            `Imported ${parsed.data.length} SMP event(s) (${bulkMode}). Total: ${next.length}.`
          );
          break;
        }
      }
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Bulk import failed.',
      });
    } finally {
      setBulkBusyKey(null);
    }
  };

  const applyBulkReset = async (key: BulkDatasetKey, toDefault: boolean) => {
    const fieldMap: Record<BulkDatasetKey, keyof SiteCustomization> = {
      leaderboard: 'leaderboardEntries',
      team: 'teamMembers',
      commands: 'smpCommands',
      rules: 'smpRules',
      warps: 'smpWarps',
      events: 'smpEvents',
    };
    const defaultMap: Record<BulkDatasetKey, unknown[]> = {
      leaderboard: [],
      team: DEFAULT_TEAM_MEMBERS,
      commands: DEFAULT_SMP_COMMANDS,
      rules: DEFAULT_SMP_RULES,
      warps: [],
      events: [],
    };
    await saveCustomizationPatch(
      { [fieldMap[key]]: toDefault ? defaultMap[key] : [] } as Partial<SiteCustomization>,
      toDefault ? `Restored default ${key} records.` : `Cleared all ${key} records.`
    );
  };

  // =========================================================================
  // 4. BACKUPS, STORAGE & OPERATIONAL RECORDS
  // =========================================================================
  const storageBreakdown = useMemo(() => computeConfigStorageBreakdown(config), [config]);
  const [stripSecrets, setStripSecrets] = useState(true);
  const [includeLogsInBackup, setIncludeLogsInBackup] = useState(true);
  const [includeAppsInBackup, setIncludeAppsInBackup] = useState(false);

  const backupInputRef = useRef<HTMLInputElement>(null);
  const [backupCandidate, setBackupCandidate] = useState<{
    filename: string;
    raw: Record<string, unknown>;
    summary: BackupSummary;
  } | null>(null);
  const [restoreScopes, setRestoreScopes] = useState({
    branding: true,
    smp: true,
    roster: true,
    programs: true,
    inviteConfig: true,
  });

  const [recordFilter, setRecordFilter] = useState('');
  const [appStatusFilter, setAppStatusFilter] = useState<'All' | ApplicationStatus>('All');
  const [busyRecordId, setBusyRecordId] = useState<string | null>(null);

  const filteredApplications = useMemo(() => {
    const q = recordFilter.trim().toLowerCase();
    return applications.filter((app) => {
      if (appStatusFilter !== 'All' && app.status !== appStatusFilter) return false;
      if (!q) return true;
      return (
        app.id.toLowerCase().includes(q) ||
        app.fullName.toLowerCase().includes(q) ||
        app.email.toLowerCase().includes(q) ||
        (app.programTitle || '').toLowerCase().includes(q)
      );
    });
  }, [applications, recordFilter, appStatusFilter]);

  const handleFullBackupExport = () => {
    const safeDiscord = discordConfig
      ? {
          ...discordConfig,
          ...(stripSecrets
            ? { webhookUrl: discordConfig.webhookUrl ? '[STRIPPED]' : '', botToken: discordConfig.botToken ? '[STRIPPED]' : '' }
            : {}),
        }
      : null;

    const bundle: Record<string, unknown> = {
      schemaVersion: 2,
      exportedAt: new Date().toISOString(),
      app: 'Tamil Ulagam SMP',
      globalConfig: {
        channelName: config.channelName,
        channelTagline: config.channelTagline,
        availability: config.availability,
        availabilityBanner: config.availabilityBanner,
        requirements: config.requirements,
        questions: config.questions,
        siteCustomization: config.siteCustomization,
        programs: config.programs,
      },
      inviteConfig: inviteConfig
        ? {
            invitesEnabled: inviteConfig.invitesEnabled,
            defaultExpiryHours: inviteConfig.defaultExpiryHours,
            defaultRoleLabel: inviteConfig.defaultRoleLabel,
            requireExactEmailMatch: inviteConfig.requireExactEmailMatch,
            customWelcomeNote: inviteConfig.customWelcomeNote,
          }
        : null,
      discordConfig: safeDiscord,
      ...(includeAppsInBackup ? { applications } : {}),
      ...(includeLogsInBackup ? { activityLogs, emailLogs } : {}),
    };

    const stamp = new Date().toISOString().slice(0, 10);
    downloadTextFile(
      `tamil-ulagam-full-backup-${stamp}.json`,
      JSON.stringify(bundle, null, 2),
      'application/json'
    );
    setBanner({
      type: 'success',
      text: `Downloaded full backup (${formatBytes(getUtf8Bytes(bundle))})${stripSecrets ? ' with Discord secrets stripped.' : '.'}`,
    });
  };

  const handleBackupFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 5_000_000) {
      setBanner({ type: 'error', text: 'Backup file exceeds 5 MB limit.' });
      return;
    }
    try {
      const parsed = JSON.parse(await file.text()) as Record<string, unknown>;
      if (!parsed || typeof parsed !== 'object') {
        throw new Error('Backup JSON must be an object.');
      }
      const summary = summarizeBackupPayload(parsed, config);
      setBackupCandidate({ filename: file.name, raw: parsed, summary });
      setRestoreScopes({
        branding: summary.hasCustomization,
        smp: summary.hasSmp,
        roster: summary.hasRoster,
        programs: summary.hasPrograms && permissions.managePrograms,
        inviteConfig: summary.hasInviteConfig && permissions.manageTeam,
      });
      setBanner(null);
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to parse backup JSON file.',
      });
    }
  };

  const executeSelectiveRestore = async () => {
    if (!backupCandidate) return;
    const raw = backupCandidate.raw;
    const g =
      raw.globalConfig && typeof raw.globalConfig === 'object'
        ? (raw.globalConfig as Record<string, unknown>)
        : raw;
    const incomingCustom =
      g.siteCustomization && typeof g.siteCustomization === 'object'
        ? (g.siteCustomization as Partial<SiteCustomization>)
        : raw.siteCustomization && typeof raw.siteCustomization === 'object'
        ? (raw.siteCustomization as Partial<SiteCustomization>)
        : null;

    const restoredParts: string[] = [];
    const nextCustom: SiteCustomization = { ...config.siteCustomization };
    let shouldSaveGlobal = false;

    if (incomingCustom && restoreScopes.branding && permissions.customizeSite) {
      const keepSmp = {
        smpConfig: nextCustom.smpConfig,
        smpCommands: nextCustom.smpCommands,
        smpRules: nextCustom.smpRules,
        smpWarps: nextCustom.smpWarps,
        smpEvents: nextCustom.smpEvents,
        launchCountdown: nextCustom.launchCountdown,
      };
      const keepRoster = {
        leaderboardEntries: nextCustom.leaderboardEntries,
        leaderboardSeasonLabel: nextCustom.leaderboardSeasonLabel,
        teamMembers: nextCustom.teamMembers,
      };
      Object.assign(nextCustom, DEFAULT_SITE_CUSTOMIZATION, incomingCustom, keepSmp, keepRoster);
      shouldSaveGlobal = true;
      restoredParts.push('Branding & Site');
    }

    if (incomingCustom && restoreScopes.smp && permissions.customizeSite) {
      if (incomingCustom.smpConfig) nextCustom.smpConfig = incomingCustom.smpConfig;
      if (incomingCustom.smpCommands) nextCustom.smpCommands = incomingCustom.smpCommands;
      if (incomingCustom.smpRules) nextCustom.smpRules = incomingCustom.smpRules;
      if (incomingCustom.smpWarps) nextCustom.smpWarps = incomingCustom.smpWarps;
      if (incomingCustom.smpEvents) nextCustom.smpEvents = incomingCustom.smpEvents;
      if (incomingCustom.launchCountdown) nextCustom.launchCountdown = incomingCustom.launchCountdown;
      shouldSaveGlobal = true;
      restoredParts.push('SMP & Rules');
    }

    if (incomingCustom && restoreScopes.roster && permissions.customizeSite) {
      if (incomingCustom.leaderboardEntries) {
        nextCustom.leaderboardEntries = incomingCustom.leaderboardEntries;
      }
      if (incomingCustom.leaderboardSeasonLabel) {
        nextCustom.leaderboardSeasonLabel = incomingCustom.leaderboardSeasonLabel;
      }
      if (incomingCustom.teamMembers) {
        nextCustom.teamMembers = incomingCustom.teamMembers;
      }
      shouldSaveGlobal = true;
      restoredParts.push('Leaderboard & Team');
    }

    const nextChannelName =
      restoreScopes.branding && typeof g.channelName === 'string'
        ? g.channelName.trim()
        : config.channelName;
    const nextChannelTagline =
      restoreScopes.branding && typeof g.channelTagline === 'string'
        ? g.channelTagline.trim()
        : config.channelTagline;

    const nextAvailability =
      restoreScopes.programs && (g.availability === 'open' || g.availability === 'paused' || g.availability === 'closed')
        ? g.availability
        : config.availability;
    const nextBanner =
      restoreScopes.programs && typeof g.availabilityBanner === 'string'
        ? g.availabilityBanner
        : config.availabilityBanner;
    const nextReqs =
      restoreScopes.programs && Array.isArray(g.requirements)
        ? (g.requirements as string[])
        : config.requirements;
    const nextQuestions =
      restoreScopes.programs && Array.isArray(g.questions)
        ? (g.questions as ApplicationQuestion[])
        : config.questions;
    const nextPrograms =
      restoreScopes.programs && Array.isArray(g.programs)
        ? (g.programs as ApplicationProgram[])
        : config.programs;

    if (restoreScopes.programs && permissions.managePrograms && backupCandidate.summary.hasPrograms) {
      shouldSaveGlobal = true;
      restoredParts.push('Programs & Questions');
    }

    if (shouldSaveGlobal) {
      if (getUtf8Bytes(nextCustom) > MAX_CONFIG_BYTES) {
        throw new Error('Restored siteCustomization exceeds 900 KB Firestore document cap.');
      }
      await saveRecruitmentConfig({
        channelName: nextChannelName,
        channelTagline: nextChannelTagline,
        availability: nextAvailability,
        availabilityBanner: nextBanner,
        requirements: nextReqs,
        questions: nextQuestions,
        siteCustomization: nextCustom,
        programs: nextPrograms,
        scope: 'all',
      });
    }

    if (restoreScopes.inviteConfig && permissions.manageTeam && raw.inviteConfig && typeof raw.inviteConfig === 'object') {
      const parsedInvite = adminInviteConfigSchema.safeParse(raw.inviteConfig);
      if (!parsedInvite.success) {
        throw new Error(`Invalid inviteConfig in backup: ${getFirstZodError(parsedInvite)}`);
      }
      await saveAdminInviteConfig(parsedInvite.data);
      restoredParts.push('Invite Config');
    }

    if (restoredParts.length === 0) {
      throw new Error('No sections were selected or permitted for restore.');
    }

    setBackupCandidate(null);
    setBanner({
      type: 'success',
      text: `Restored from ${backupCandidate.filename}: ${restoredParts.join(', ')}.`,
    });
  };

  const handleQuickStatusUpdate = async (app: ModeratorApplication, nextStatus: ApplicationStatus) => {
    if (!permissions.reviewApplications) return;
    setBusyRecordId(app.id);
    setBanner(null);
    try {
      await updateApplicationReview({
        application: app,
        status: nextStatus,
        privateAdminNotes: app.privateAdminNotes || '',
        publicApplicantNotes: app.publicApplicantNotes || '',
        channelName: config.channelName,
        sendStatusEmail: false,
        sendDiscordStatusDm: false,
      });
      setBanner({
        type: 'success',
        text: `Updated ${app.id} (${app.fullName}) to "${nextStatus}".`,
      });
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to update application status.',
      });
    } finally {
      setBusyRecordId(null);
    }
  };

  const handleExportRecordsCsv = (kind: 'applications' | 'emailLogs' | 'activityLogs') => {
    const stamp = new Date().toISOString().slice(0, 10);
    if (kind === 'applications') {
      const csv = buildCsv(
        ['id', 'fullName', 'email', 'programTitle', 'status', 'preferredContact', 'discordHandle', 'age'],
        applications as unknown as Array<Record<string, unknown>>
      );
      downloadTextFile(`tamil-ulagam-applications-${stamp}.csv`, csv, 'text/csv;charset=utf-8');
    } else if (kind === 'emailLogs') {
      const csv = buildCsv(
        ['id', 'applicationId', 'recipientEmail', 'templateKey', 'subject', 'deliveryStatus', 'provider'],
        emailLogs as unknown as Array<Record<string, unknown>>
      );
      downloadTextFile(`tamil-ulagam-email-logs-${stamp}.csv`, csv, 'text/csv;charset=utf-8');
    } else {
      const csv = buildCsv(
        ['id', 'category', 'action', 'actorEmail', 'targetId', 'summary'],
        activityLogs as unknown as Array<Record<string, unknown>>
      );
      downloadTextFile(`tamil-ulagam-activity-logs-${stamp}.csv`, csv, 'text/csv;charset=utf-8');
    }
  };

  const inputClass =
    'w-full site-btn-radius border-2 site-ink-border dark:border-zinc-600 site-surface-bg dark:bg-[#241A1F] px-3.5 py-2 text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-500 dark:placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-emerald-600';
  const labelClass =
    'block text-xs font-extrabold uppercase tracking-wider text-zinc-700 dark:text-zinc-300 mb-1';
  const cardClass =
    'bg-white dark:bg-[#1B1317] border-2 site-ink-border dark:border-zinc-600 site-card-radius p-5 sm:p-6 shadow-[0_6px_0_var(--ink-color)] space-y-5';
  const headingClass =
    'font-poster text-2xl sm:text-3xl font-extrabold uppercase text-zinc-900 dark:text-zinc-100 leading-none';

  const allSubTabs: Array<{
    id: AdvancedSubTab;
    label: string;
    icon: React.ReactNode;
    visible: boolean;
  }> = [
    {
      id: 'programs',
      label: 'Programs & Access',
      icon: <Layers className="w-4 h-4 shrink-0" />,
      visible: permissions.managePrograms,
    },
    {
      id: 'json',
      label: 'JSON Config Studio',
      icon: <Code2 className="w-4 h-4 shrink-0" />,
      visible: permissions.customizeSite || permissions.managePrograms || permissions.manageTeam,
    },
    {
      id: 'bulk',
      label: 'Bulk CSV / Data',
      icon: <FileSpreadsheet className="w-4 h-4 shrink-0" />,
      visible: permissions.customizeSite,
    },
    {
      id: 'backups',
      label: 'Backups & Records',
      icon: <HardDrive className="w-4 h-4 shrink-0" />,
      visible: true,
    },
  ];
  const subTabs = allSubTabs.filter((t) => t.visible);

  const storagePct = Math.min(100, Math.round((storageBreakdown.totalBytes / MAX_CONFIG_BYTES) * 100));

  return (
    <div className="space-y-6">
      {/* Header Summary Strip */}
      <div className="bg-white dark:bg-[#1B1317] border-2 site-ink-border dark:border-zinc-600 site-card-radius p-5 shadow-[0_6px_0_var(--ink-color)] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className={headingClass}>Advanced Data &amp; Schema Config</h2>
          <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-400 mt-1">
            Manage programs, raw validated JSON configs, bulk CSV/JSON datasets, storage quota, full backups, and records.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-4 text-xs font-extrabold uppercase tracking-wider shrink-0">
          <div className="text-right">
            <span className="block text-[10px] text-zinc-500 dark:text-zinc-400">
              Global Doc Footprint
            </span>
            <span
              className={`font-mono tabular-nums ${
                storagePct >= 85
                  ? 'text-rose-700 dark:text-rose-400'
                  : storagePct >= 65
                  ? 'text-amber-700 dark:text-amber-400'
                  : 'text-emerald-700 dark:text-emerald-400'
              }`}
            >
              {formatBytes(storageBreakdown.totalBytes)} / 900 KB ({storagePct}%)
            </span>
          </div>
          <button
            type="button"
            onClick={handleFullBackupExport}
            className="inline-flex items-center gap-1.5 px-4 py-2 site-btn-radius site-accent-bg border-2 site-ink-border text-xs font-extrabold uppercase text-white shadow-[0_3px_0_var(--ink-color)] hover:-translate-y-0.5 transition-transform whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Export Full Backup
          </button>
        </div>
      </div>

      {banner && (
        <div
          className={`flex items-start gap-2.5 site-card-radius border-2 site-ink-border px-4 py-3 text-xs sm:text-sm font-bold shadow-[0_4px_0_var(--ink-color)] ${
            banner.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-200'
              : 'bg-rose-50 dark:bg-rose-950/60 text-rose-900 dark:text-rose-200'
          }`}
        >
          {banner.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          )}
          <span className="break-words">{banner.text}</span>
        </div>
      )}

      {/* Sub-Navigation */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 p-2 site-card-radius bg-white dark:bg-[#1B1317] border-2 site-ink-border dark:border-zinc-600 shadow-[0_5px_0_var(--ink-color)]">
        {subTabs.map((t) => {
          const active = subTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setSubTab(t.id);
                setBanner(null);
              }}
              className={`flex items-center justify-center gap-2 px-3 py-2.5 site-btn-radius border-2 text-xs font-extrabold uppercase tracking-wide transition-colors whitespace-nowrap ${
                active
                  ? 'site-accent-bg text-white site-ink-border shadow-[0_2px_0_var(--ink-color)]'
                  : 'border-transparent text-zinc-700 dark:text-zinc-300 hover:site-surface-bg dark:hover:bg-[#241A1F]'
              }`}
            >
              {t.icon}
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* ================================================================= */}
      {/* TAB 1: PROGRAMS, AVAILABILITY & QUESTIONS                         */}
      {/* ================================================================= */}
      {subTab === 'programs' && permissions.managePrograms && (
        <div className="space-y-6">
          {/* Global Availability & Banner */}
          <div className={cardClass}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className={headingClass}>Global Availability &amp; Access</h3>
                <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-1">
                  Controls recruitment state, availability banner copy, and default form requirements.
                </p>
              </div>
              <button
                type="button"
                disabled={savingPrograms}
                onClick={handleSavePrograms}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 site-btn-radius site-accent-bg border-2 site-ink-border text-xs font-extrabold uppercase text-white shadow-[0_3px_0_var(--ink-color)] hover:-translate-y-0.5 transition-transform disabled:opacity-50 whitespace-nowrap"
              >
                {savingPrograms ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                {savingPrograms ? 'Saving...' : 'Save Programs Config'}
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
              <div className="md:col-span-4">
                <label className={labelClass}>Portal Availability Mode</label>
                <select
                  value={availability}
                  onChange={(e) => setAvailability(e.target.value as AvailabilityMode)}
                  className={inputClass}
                >
                  <option value="open">Open — Accepting Submissions</option>
                  <option value="paused">Paused — Temporarily Held</option>
                  <option value="closed">Closed — Not Accepting</option>
                </select>
              </div>
              <div className="md:col-span-8">
                <label className={labelClass}>Availability Banner Message</label>
                <input
                  type="text"
                  maxLength={220}
                  value={availabilityBanner}
                  onChange={(e) => setAvailabilityBanner(e.target.value)}
                  placeholder="Season 1 Whitelist Open · Java & Bedrock Crossplay"
                  className={inputClass}
                />
              </div>
            </div>
          </div>

          {/* Application Programs Manager */}
          <div className={cardClass}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className={headingClass}>Application Programs ({programs.length}/15)</h3>
              <div className="flex flex-wrap items-center gap-2">
                {PROGRAM_PRESETS.slice(0, 3).map((preset) => (
                  <button
                    key={preset.presetId}
                    type="button"
                    onClick={() => addProgramFromPreset(preset.presetId)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#241A1F] text-xs font-bold hover:opacity-85 whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    {preset.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => addProgramFromPreset()}
                  className="inline-flex items-center gap-1 px-3 py-1.5 site-btn-radius site-accent-bg border-2 site-ink-border text-xs font-extrabold uppercase text-white whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Custom Program
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* Program Selector Rail */}
              <div className="lg:col-span-4 space-y-2">
                {programs.map((prog, idx) => {
                  const selected = idx === selectedProgramIdx;
                  return (
                    <button
                      key={`${prog.id}-${idx}`}
                      type="button"
                      onClick={() => setSelectedProgramIdx(idx)}
                      className={`w-full text-left p-3.5 site-btn-radius border-2 transition-colors ${
                        selected
                          ? 'site-surface-bg dark:bg-[#2A1D24] site-ink-border dark:border-zinc-400 shadow-[0_3px_0_var(--ink-color)]'
                          : 'bg-white dark:bg-[#1B1317] border-zinc-900/15 dark:border-zinc-700 hover:border-zinc-900/40'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-extrabold text-sm text-zinc-900 dark:text-zinc-100 truncate">
                          {prog.title || '(Untitled Program)'}
                        </span>
                        <span
                          className={`text-[10px] font-extrabold uppercase tracking-wider shrink-0 ${
                            prog.availability === 'open'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : prog.availability === 'paused'
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-rose-700 dark:text-rose-400'
                          }`}
                        >
                          {prog.availability}
                        </span>
                      </div>
                      <div className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400 mt-1 truncate">
                        {prog.id} · {prog.requirements.length} req · {prog.questions.length} q
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Active Program Editor */}
              {activeProgram && (
                <div className="lg:col-span-8 space-y-4 site-surface-bg dark:bg-[#241A1F] border-2 site-ink-border dark:border-zinc-600 site-card-radius p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-zinc-900/15 dark:border-zinc-700">
                    <div>
                      <p className="font-mono text-xs font-bold site-accent-text">
                        EDITING: {activeProgram.id}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={programs.length >= 15}
                        onClick={() => {
                          const clone: ApplicationProgram = {
                            ...activeProgram,
                            id: sanitizeSlugId(`${activeProgram.id}-copy-${Date.now().toString(36).slice(-3)}`, 'program-copy'),
                            title: `${activeProgram.title} (Copy)`,
                            requirements: [...activeProgram.requirements],
                            questions: activeProgram.questions.map((q) => ({ ...q })),
                          };
                          setPrograms((prev) => [...prev, clone]);
                          setSelectedProgramIdx(programs.length);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 site-btn-radius border site-ink-border dark:border-zinc-600 bg-white dark:bg-[#1B1317] text-xs font-bold disabled:opacity-40"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        Duplicate
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const next = programs.filter((_, i) => i !== selectedProgramIdx);
                          setPrograms(next);
                          setSelectedProgramIdx(Math.max(0, selectedProgramIdx - 1));
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 site-btn-radius border border-rose-600 bg-rose-50 dark:bg-rose-950/60 text-xs font-bold text-rose-700 dark:text-rose-300"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Delete
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className={labelClass}>Program Title</label>
                      <input
                        type="text"
                        maxLength={120}
                        value={activeProgram.title}
                        onChange={(e) => updateProgram(selectedProgramIdx, { title: e.target.value })}
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label className={labelClass}>Program ID / Slug</label>
                      <input
                        type="text"
                        maxLength={64}
                        value={activeProgram.id}
                        onChange={(e) =>
                          updateProgram(selectedProgramIdx, {
                            id: e.target.value.replace(/[^a-zA-Z0-9_-]/g, '-'),
                          })
                        }
                        className={`${inputClass} font-mono`}
                      />
                    </div>
                    <div>
                      <label className={labelClass}>Availability</label>
                      <select
                        value={activeProgram.availability}
                        onChange={(e) =>
                          updateProgram(selectedProgramIdx, {
                            availability: e.target.value as AvailabilityMode,
                          })
                        }
                        className={inputClass}
                      >
                        <option value="open">Open</option>
                        <option value="paused">Paused</option>
                        <option value="closed">Closed</option>
                      </select>
                    </div>
                    <div>
                      <label className={labelClass}>Badge Label</label>
                      <input
                        type="text"
                        maxLength={48}
                        value={activeProgram.badge}
                        onChange={(e) => updateProgram(selectedProgramIdx, { badge: e.target.value })}
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label className={labelClass}>CTA Button Label</label>
                      <input
                        type="text"
                        maxLength={48}
                        value={activeProgram.ctaLabel || ''}
                        onChange={(e) => updateProgram(selectedProgramIdx, { ctaLabel: e.target.value })}
                        className={inputClass}
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className={labelClass}>Min Age (0 = None)</label>
                        <input
                          type="number"
                          min={0}
                          max={25}
                          value={activeProgram.minimumAge ?? 0}
                          onChange={(e) =>
                            updateProgram(selectedProgramIdx, {
                              minimumAge: Math.min(25, Math.max(0, Number(e.target.value) || 0)),
                            })
                          }
                          className={inputClass}
                        />
                      </div>
                      <div>
                        <label className={labelClass}>Accent Color</label>
                        <input
                          type="color"
                          value={activeProgram.accentColor || '#047857'}
                          onChange={(e) => updateProgram(selectedProgramIdx, { accentColor: e.target.value })}
                          className="w-full h-[38px] site-btn-radius border-2 site-ink-border bg-white cursor-pointer"
                        />
                      </div>
                    </div>
                  </div>

                  <div>
                    <label className={labelClass}>Description</label>
                    <textarea
                      rows={2}
                      maxLength={300}
                      value={activeProgram.description}
                      onChange={(e) => updateProgram(selectedProgramIdx, { description: e.target.value })}
                      className={inputClass}
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className={labelClass}>Apply Instructions</label>
                      <textarea
                        rows={2}
                        maxLength={500}
                        value={activeProgram.applyInstructions || ''}
                        onChange={(e) => updateProgram(selectedProgramIdx, { applyInstructions: e.target.value })}
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label className={labelClass}>Success Message</label>
                      <textarea
                        rows={2}
                        maxLength={500}
                        value={activeProgram.successMessage || ''}
                        onChange={(e) => updateProgram(selectedProgramIdx, { successMessage: e.target.value })}
                        className={inputClass}
                      />
                    </div>
                  </div>

                  {/* Per-Program Requirements */}
                  <div className="space-y-2 pt-2 border-t border-zinc-900/15 dark:border-zinc-700">
                    <div className="flex items-center justify-between">
                      <span className={labelClass}>Program Requirements ({activeProgram.requirements.length}/20)</span>
                      <button
                        type="button"
                        disabled={activeProgram.requirements.length >= 20}
                        onClick={() =>
                          updateProgram(selectedProgramIdx, {
                            requirements: [...activeProgram.requirements, 'New requirement item'],
                          })
                        }
                        className="inline-flex items-center gap-1 text-xs font-extrabold uppercase site-accent-text hover:underline disabled:opacity-40"
                      >
                        <Plus className="w-3.5 h-3.5" /> Add Requirement
                      </button>
                    </div>
                    {activeProgram.requirements.map((req, rIdx) => (
                      <div key={rIdx} className="flex items-center gap-2">
                        <input
                          type="text"
                          maxLength={200}
                          value={req}
                          onChange={(e) => {
                            const next = [...activeProgram.requirements];
                            next[rIdx] = e.target.value;
                            updateProgram(selectedProgramIdx, { requirements: next });
                          }}
                          className={inputClass}
                        />
                        <button
                          type="button"
                          onClick={() =>
                            updateProgram(selectedProgramIdx, {
                              requirements: activeProgram.requirements.filter((_, i) => i !== rIdx),
                            })
                          }
                          aria-label="Remove requirement"
                          className="p-2 site-btn-radius border border-rose-600 text-rose-700 dark:text-rose-300 shrink-0"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>

                  {/* Per-Program Questions */}
                  <div className="space-y-3 pt-2 border-t border-zinc-900/15 dark:border-zinc-700">
                    <div className="flex items-center justify-between">
                      <span className={labelClass}>Program Questions ({activeProgram.questions.length}/20)</span>
                      <button
                        type="button"
                        disabled={activeProgram.questions.length >= 20}
                        onClick={() =>
                          updateProgram(selectedProgramIdx, {
                            questions: [
                              ...activeProgram.questions,
                              {
                                id: `q_${activeProgram.questions.length + 1}`,
                                prompt: 'New question prompt',
                                placeholder: '',
                                required: true,
                                type: 'textarea',
                              },
                            ],
                          })
                        }
                        className="inline-flex items-center gap-1 text-xs font-extrabold uppercase site-accent-text hover:underline disabled:opacity-40"
                      >
                        <Plus className="w-3.5 h-3.5" /> Add Question
                      </button>
                    </div>
                    {activeProgram.questions.map((q, qIdx) => (
                      <QuestionEditorRow
                        key={`${activeProgram.id}-${qIdx}`}
                        question={q}
                        index={qIdx}
                        total={activeProgram.questions.length}
                        inputClass={inputClass}
                        labelClass={labelClass}
                        onChange={(nextQ) => {
                          const next = [...activeProgram.questions];
                          next[qIdx] = nextQ;
                          updateProgram(selectedProgramIdx, { questions: next });
                        }}
                        onMove={(dir) => {
                          const next = [...activeProgram.questions];
                          const target = qIdx + dir;
                          if (target < 0 || target >= next.length) return;
                          [next[qIdx], next[target]] = [next[target], next[qIdx]];
                          updateProgram(selectedProgramIdx, { questions: next });
                        }}
                        onRemove={() =>
                          updateProgram(selectedProgramIdx, {
                            questions: activeProgram.questions.filter((_, i) => i !== qIdx),
                          })
                        }
                      />
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Global Default Requirements & Questions */}
          <div className={cardClass}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className={headingClass}>Global Default Requirements &amp; Questions</h3>
              <button
                type="button"
                onClick={() => {
                  setGlobalReqs(DEFAULT_REQUIREMENTS);
                  setGlobalQuestions(DEFAULT_QUESTIONS.map((q) => ({ ...q })));
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 site-btn-radius border-2 site-ink-border dark:border-zinc-600 text-xs font-extrabold uppercase hover:opacity-85"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Load Defaults
              </button>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className={labelClass}>Global Requirements ({globalReqs.length}/20)</span>
                <button
                  type="button"
                  disabled={globalReqs.length >= 20}
                  onClick={() => setGlobalReqs((prev) => [...prev, 'New requirement'])}
                  className="inline-flex items-center gap-1 text-xs font-extrabold uppercase site-accent-text hover:underline disabled:opacity-40"
                >
                  <Plus className="w-3.5 h-3.5" /> Add
                </button>
              </div>
              {globalReqs.map((r, i) => (
                <div key={i} className="flex items-center gap-2">
                  <input
                    type="text"
                    maxLength={200}
                    value={r}
                    onChange={(e) => {
                      const next = [...globalReqs];
                      next[i] = e.target.value;
                      setGlobalReqs(next);
                    }}
                    className={inputClass}
                  />
                  <button
                    type="button"
                    onClick={() => setGlobalReqs((prev) => prev.filter((_, idx) => idx !== i))}
                    aria-label="Remove global requirement"
                    className="p-2 site-btn-radius border border-rose-600 text-rose-700 dark:text-rose-300 shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>

            <div className="space-y-3 pt-2 border-t border-zinc-900/15 dark:border-zinc-700">
              <div className="flex items-center justify-between">
                <span className={labelClass}>Global Questions ({globalQuestions.length}/20)</span>
                <button
                  type="button"
                  disabled={globalQuestions.length >= 20}
                  onClick={() =>
                    setGlobalQuestions((prev) => [
                      ...prev,
                      {
                        id: `q_global_${prev.length + 1}`,
                        prompt: 'New global question',
                        placeholder: '',
                        required: true,
                        type: 'textarea',
                      },
                    ])
                  }
                  className="inline-flex items-center gap-1 text-xs font-extrabold uppercase site-accent-text hover:underline disabled:opacity-40"
                >
                  <Plus className="w-3.5 h-3.5" /> Add
                </button>
              </div>
              {globalQuestions.map((q, idx) => (
                <QuestionEditorRow
                  key={`global-${idx}`}
                  question={q}
                  index={idx}
                  total={globalQuestions.length}
                  inputClass={inputClass}
                  labelClass={labelClass}
                  onChange={(nextQ) => {
                    const next = [...globalQuestions];
                    next[idx] = nextQ;
                    setGlobalQuestions(next);
                  }}
                  onMove={(dir) => {
                    const next = [...globalQuestions];
                    const target = idx + dir;
                    if (target < 0 || target >= next.length) return;
                    [next[idx], next[target]] = [next[target], next[idx]];
                    setGlobalQuestions(next);
                  }}
                  onRemove={() =>
                    setGlobalQuestions((prev) => prev.filter((_, i) => i !== idx))
                  }
                />
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 2: JSON CONFIG STUDIO                                         */}
      {/* ================================================================= */}
      {subTab === 'json' && (
        <div className={cardClass}>
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
            <div className="flex-1 max-w-xl">
              <label className={labelClass}>Target Config Document / Slice</label>
              <select
                value={jsonTarget}
                onChange={(e) => setJsonTarget(e.target.value as JsonTargetKey)}
                className={inputClass}
              >
                {JSON_TARGETS.map((t) => (
                  <option key={t.key} value={t.key}>
                    {t.label} ({t.collectionPath})
                  </option>
                ))}
              </select>
              <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-1.5">
                {activeJsonMeta.description}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  try {
                    setJsonText(JSON.stringify(JSON.parse(jsonText), null, 2));
                  } catch {
                    setBanner({ type: 'error', text: 'Cannot format invalid JSON.' });
                  }
                }}
                className="px-3 py-2 site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#241A1F] text-xs font-extrabold uppercase hover:opacity-85"
              >
                Format
              </button>
              <button
                type="button"
                onClick={() => {
                  try {
                    setJsonText(JSON.stringify(JSON.parse(jsonText)));
                  } catch {
                    setBanner({ type: 'error', text: 'Cannot minify invalid JSON.' });
                  }
                }}
                className="px-3 py-2 site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#241A1F] text-xs font-extrabold uppercase hover:opacity-85"
              >
                Minify
              </button>
              <button
                type="button"
                onClick={async () => {
                  await navigator.clipboard.writeText(jsonText);
                  setJsonCopied(true);
                  setTimeout(() => setJsonCopied(false), 1800);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#241A1F] text-xs font-extrabold uppercase hover:opacity-85"
              >
                {jsonCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {jsonCopied ? 'Copied' : 'Copy'}
              </button>
              <button
                type="button"
                onClick={() => setJsonText(JSON.stringify(getDefaultSliceData(jsonTarget), null, 2))}
                className="px-3 py-2 site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#241A1F] text-xs font-extrabold uppercase hover:opacity-85"
              >
                Defaults
              </button>
              <button
                type="button"
                onClick={() => setJsonText(JSON.stringify(getSliceData(jsonTarget), null, 2))}
                className="px-3 py-2 site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#241A1F] text-xs font-extrabold uppercase hover:opacity-85"
              >
                Revert
              </button>
              <button
                type="button"
                disabled={savingJson || !jsonValidation.ok || !canSaveActiveJson}
                onClick={handleSaveJson}
                className="inline-flex items-center gap-1.5 px-5 py-2 site-btn-radius site-accent-bg border-2 site-ink-border text-xs font-extrabold uppercase text-white shadow-[0_3px_0_var(--ink-color)] disabled:opacity-50 whitespace-nowrap"
              >
                {savingJson ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                {savingJson ? 'Saving...' : 'Save to Firestore'}
              </button>
            </div>
          </div>

          {/* Live Validation Bar */}
          <div
            className={`flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 site-btn-radius border-2 text-xs font-bold ${
              jsonValidation.ok
                ? 'border-emerald-700 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-900 dark:text-emerald-200'
                : 'border-rose-600 bg-rose-50 dark:bg-rose-950/50 text-rose-900 dark:text-rose-200'
            }`}
          >
            <span className="inline-flex items-center gap-2 min-w-0">
              {jsonValidation.ok ? (
                <ShieldCheck className="w-4 h-4 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0" />
              )}
              <span className="break-all">
                {jsonValidation.ok
                  ? `Valid schema · Ready to write to ${activeJsonMeta.collectionPath}`
                  : jsonValidation.error}
              </span>
            </span>
            <span className="font-mono tabular-nums shrink-0">
              {formatBytes(jsonValidation.bytes)}
            </span>
          </div>

          {!canSaveActiveJson && (
            <p className="text-xs font-bold text-amber-700 dark:text-amber-400">
              Read-only view: you need the “{activeJsonMeta.permission}” permission to publish changes to this config slice.
            </p>
          )}

          <textarea
            value={jsonText}
            onChange={(e) => setJsonText(e.target.value)}
            spellCheck={false}
            rows={20}
            className="w-full site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-[#0B1E15] text-emerald-100 font-mono text-xs leading-relaxed p-4 focus:outline-none focus:ring-2 focus:ring-emerald-500"
          />
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 3: BULK CSV / JSON DATASET TOOLS                              */}
      {/* ================================================================= */}
      {subTab === 'bulk' && permissions.customizeSite && (
        <div className="space-y-5">
          <div className="bg-white dark:bg-[#1B1317] border-2 site-ink-border dark:border-zinc-600 site-card-radius p-5 shadow-[0_6px_0_var(--ink-color)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h3 className={headingClass}>Bulk CSV &amp; JSON Import / Export</h3>
              <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-1">
                Every imported file is validated with Zod before publishing to Firestore.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2 text-xs font-extrabold uppercase">
                <span className="text-zinc-600 dark:text-zinc-400">Import Mode:</span>
                <select
                  value={bulkMode}
                  onChange={(e) => setBulkMode(e.target.value as 'replace' | 'merge')}
                  className="site-btn-radius border-2 site-ink-border dark:border-zinc-600 site-surface-bg dark:bg-[#241A1F] px-3 py-1.5 text-xs font-extrabold"
                >
                  <option value="replace">Replace All</option>
                  <option value="merge">Merge by ID / Key</option>
                </select>
              </div>
              <button
                type="button"
                onClick={() =>
                  setPendingConfirm({
                    title: 'Remove All Items (Set All to 0)?',
                    description:
                      'This sets Leaderboard, Team, Commands, Rules, Warps/Realms, Events, Chat Scenarios, Responsibilities, Process Steps, Shield Pillars, Requirements, Questions, and Programs to 0 items. Download a full backup first if you want to restore later.',
                    confirmLabel: 'Remove All (0)',
                    variant: 'danger',
                    action: async () => {
                      await saveRecruitmentConfig({
                        channelName: config.channelName,
                        channelTagline: config.channelTagline,
                        availability: config.availability,
                        availabilityBanner: config.availabilityBanner,
                        requirements: [],
                        questions: [],
                        programs: [],
                        siteCustomization: {
                          ...config.siteCustomization,
                          leaderboardEntries: [],
                          teamMembers: [],
                          smpCommands: [],
                          smpRules: [],
                          smpWarps: [],
                          smpEvents: [],
                          chatScenarios: [],
                          aboutResponsibilities: [],
                          processSteps: [],
                          shieldBannerPillars: [],
                        },
                        scope: 'all',
                      });
                      setBanner({
                        type: 'success',
                        text: 'All configurable lists and records have been cleared to 0 items.',
                      });
                    },
                  })
                }
                className="inline-flex items-center gap-1.5 px-4 py-2 site-btn-radius border-2 border-rose-700 bg-rose-600 text-xs font-extrabold uppercase text-white hover:bg-rose-700 transition-colors whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Remove All (0)
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {bulkDatasets.map((ds) => (
              <div key={ds.key} className={cardClass}>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h4 className="font-poster text-2xl font-extrabold uppercase leading-none text-zinc-900 dark:text-zinc-100">
                      {ds.label}
                    </h4>
                    <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-1.5">
                      {ds.description}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-mono text-sm font-extrabold tabular-nums site-accent-text">
                      {ds.count} / {ds.maxCount}
                    </div>
                    <div className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                      {formatBytes(ds.bytes)}
                    </div>
                  </div>
                </div>

                <div className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400 bg-zinc-100 dark:bg-[#241A1F] site-btn-radius px-3 py-2 break-all">
                  CSV columns: {ds.csvHeaders.join(', ')}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={(el) => {
                      fileInputRefs.current[ds.key] = el;
                    }}
                    type="file"
                    accept=".csv,.json,text/csv,application/json"
                    onChange={(e) => handleBulkImportFile(ds.key, e)}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const csv = buildCsv(
                        ds.csvHeaders,
                        ds.items as Array<Record<string, unknown>>
                      );
                      downloadTextFile(`tamil-ulagam-${ds.key}.csv`, csv, 'text/csv;charset=utf-8');
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#241A1F] text-xs font-extrabold uppercase hover:opacity-85"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    CSV
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      downloadTextFile(
                        `tamil-ulagam-${ds.key}.json`,
                        JSON.stringify(ds.items, null, 2),
                        'application/json'
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-2 site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#241A1F] text-xs font-extrabold uppercase hover:opacity-85"
                  >
                    <Download className="w-3.5 h-3.5" />
                    JSON
                  </button>
                  <button
                    type="button"
                    disabled={bulkBusyKey === ds.key}
                    onClick={() => fileInputRefs.current[ds.key]?.click()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 site-btn-radius site-accent-bg border-2 site-ink-border text-xs font-extrabold uppercase text-white shadow-[0_2px_0_var(--ink-color)] disabled:opacity-50"
                  >
                    {bulkBusyKey === ds.key ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Upload className="w-3.5 h-3.5" />
                    )}
                    Import ({bulkMode})
                  </button>
                  {ds.defaults && ds.defaults.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        setPendingConfirm({
                          title: `Reset ${ds.label}?`,
                          description: `Replace all current ${ds.label.toLowerCase()} with the built-in defaults.`,
                          confirmLabel: 'Reset Defaults',
                          variant: 'primary',
                          action: () => applyBulkReset(ds.key, true),
                        })
                      }
                      className="inline-flex items-center gap-1 px-3 py-2 site-btn-radius border-2 site-ink-border dark:border-zinc-600 text-xs font-bold hover:opacity-85"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Defaults
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={ds.count === 0}
                    onClick={() =>
                      setPendingConfirm({
                        title: `Clear ${ds.label}?`,
                        description: `This removes all ${ds.count} saved record(s) from ${ds.label}. Export a backup first if needed.`,
                        confirmLabel: 'Clear All',
                        variant: 'danger',
                        action: () => applyBulkReset(ds.key, false),
                      })
                    }
                    className="inline-flex items-center gap-1 px-3 py-2 site-btn-radius border border-rose-600 bg-rose-50 dark:bg-rose-950/50 text-xs font-bold text-rose-700 dark:text-rose-300 disabled:opacity-40"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Clear
                  </button>
                </div>
              </div>
            ))}

            {/* Quick Chat Scenarios export/reset */}
            <div className={cardClass}>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h4 className="font-poster text-2xl font-extrabold uppercase leading-none text-zinc-900 dark:text-zinc-100">
                    Chat Guard Scenarios
                  </h4>
                  <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-1.5">
                    Homepage moderation showcase tabs and sample staff replies.
                  </p>
                </div>
                <div className="font-mono text-sm font-extrabold tabular-nums site-accent-text">
                  {config.siteCustomization.chatScenarios?.length || 0} / 8
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() =>
                    downloadTextFile(
                      'tamil-ulagam-chat-scenarios.json',
                      JSON.stringify(config.siteCustomization.chatScenarios || [], null, 2),
                      'application/json'
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-2 site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#241A1F] text-xs font-extrabold uppercase"
                >
                  <Download className="w-3.5 h-3.5" />
                  Export JSON
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setPendingConfirm({
                      title: 'Reset Chat Scenarios?',
                      description: 'Restore the default moderation chat showcase scenarios.',
                      confirmLabel: 'Reset Defaults',
                      variant: 'primary',
                      action: () =>
                        saveCustomizationPatch(
                          { chatScenarios: DEFAULT_CHAT_SCENARIOS },
                          'Restored default chat guard scenarios.'
                        ),
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-2 site-btn-radius border-2 site-ink-border dark:border-zinc-600 text-xs font-bold"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reset Defaults
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 4: BACKUPS, STORAGE & OPERATIONAL RECORDS                     */}
      {/* ================================================================= */}
      {subTab === 'backups' && (
        <div className="space-y-6">
          {/* Storage Footprint Breakdown */}
          <div className={cardClass}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className={headingClass}>Firestore Storage Footprint</h3>
                <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-1">
                  Firestore caps each document at 1 MiB. Keep your global config safely under 900 KB.
                </p>
              </div>
              <span className="font-mono text-sm font-extrabold tabular-nums">
                {formatBytes(storageBreakdown.totalBytes)} / 900 KB
              </span>
            </div>

            <div className="h-3.5 w-full rounded-full overflow-hidden bg-zinc-200 dark:bg-zinc-800 flex">
              {storageBreakdown.items.map((item) => {
                const widthPct =
                  storageBreakdown.totalBytes > 0
                    ? Math.max(0.5, (item.bytes / MAX_CONFIG_BYTES) * 100)
                    : 0;
                if (item.bytes <= 0) return null;
                return (
                  <div
                    key={item.id}
                    className={item.colorClass}
                    style={{ width: `${Math.min(100, widthPct)}%` }}
                    title={`${item.label}: ${formatBytes(item.bytes)}`}
                  />
                );
              })}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {storageBreakdown.items.map((item) => (
                <div
                  key={item.id}
                  className="site-surface-bg dark:bg-[#241A1F] site-btn-radius border border-zinc-900/15 dark:border-zinc-700 p-3 flex items-center justify-between gap-2"
                >
                  <span className="inline-flex items-center gap-2 text-xs font-bold min-w-0">
                    <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${item.colorClass}`} />
                    <span className="truncate">{item.label}</span>
                  </span>
                  <span className="font-mono text-xs font-extrabold tabular-nums shrink-0">
                    {formatBytes(item.bytes)}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <ServerDataStoreCard />

          <FirebaseStorageVaultCard config={config} />

          {/* Full Backup & Selective Restore */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className={cardClass}>
              <h3 className={headingClass}>Create Full Backup</h3>
              <p className="text-xs text-zinc-600 dark:text-zinc-400">
                Bundle site settings, SMP data, rosters, programs, invite rules, and optional logs into one downloadable JSON snapshot.
              </p>
              <div className="space-y-2.5 text-xs font-bold">
                <label className="flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={stripSecrets}
                    onChange={(e) => setStripSecrets(e.target.checked)}
                    className="w-4 h-4 accent-emerald-600"
                  />
                  Strip Discord webhook URL &amp; bot token secrets (recommended)
                </label>
                <label className="flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeLogsInBackup}
                    onChange={(e) => setIncludeLogsInBackup(e.target.checked)}
                    className="w-4 h-4 accent-emerald-600"
                  />
                  Include activity &amp; email delivery logs ({activityLogs.length + emailLogs.length} entries)
                </label>
                <label className="flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeAppsInBackup}
                    onChange={(e) => setIncludeAppsInBackup(e.target.checked)}
                    className="w-4 h-4 accent-emerald-600"
                  />
                  Include application submissions ({applications.length} records)
                </label>
              </div>
              <button
                type="button"
                onClick={handleFullBackupExport}
                className="inline-flex items-center gap-2 px-5 py-2.5 site-btn-radius site-accent-bg border-2 site-ink-border text-xs font-extrabold uppercase text-white shadow-[0_3px_0_var(--ink-color)]"
              >
                <Download className="w-4 h-4" />
                Download Backup Bundle
              </button>
            </div>

            <div className={cardClass}>
              <h3 className={headingClass}>Selective Restore</h3>
              <p className="text-xs text-zinc-600 dark:text-zinc-400">
                Upload a previously exported backup JSON to preview differences and restore selected sections only.
              </p>
              <input
                ref={backupInputRef}
                type="file"
                accept="application/json,.json"
                onChange={handleBackupFileSelected}
                className="hidden"
              />
              {!backupCandidate ? (
                <button
                  type="button"
                  onClick={() => backupInputRef.current?.click()}
                  className="inline-flex items-center gap-2 px-5 py-2.5 site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#241A1F] text-xs font-extrabold uppercase hover:opacity-85"
                >
                  <Upload className="w-4 h-4" />
                  Load Backup JSON
                </button>
              ) : (
                <div className="space-y-3 site-surface-bg dark:bg-[#241A1F] border-2 site-ink-border dark:border-zinc-600 site-btn-radius p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-extrabold truncate">
                      {backupCandidate.filename}
                    </span>
                    <button
                      type="button"
                      onClick={() => setBackupCandidate(null)}
                      className="text-xs font-bold underline shrink-0"
                    >
                      Cancel
                    </button>
                  </div>
                  <p className="text-[11px] text-zinc-600 dark:text-zinc-400">
                    Found: {backupCandidate.summary.leaderboardCount} leaderboard · {backupCandidate.summary.teamCount} team · {backupCandidate.summary.commandsCount} cmd · {backupCandidate.summary.rulesCount} rules · {backupCandidate.summary.programsCount} programs.
                    {backupCandidate.summary.changedSections.length > 0 && (
                      <> Changes detected in: <strong>{backupCandidate.summary.changedSections.join(', ')}</strong>.</>
                    )}
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs font-bold">
                    {[
                      { key: 'branding' as const, label: 'Branding & Site Theme', ok: backupCandidate.summary.hasCustomization && permissions.customizeSite },
                      { key: 'smp' as const, label: 'SMP Config, Commands & Rules', ok: backupCandidate.summary.hasSmp && permissions.customizeSite },
                      { key: 'roster' as const, label: 'Leaderboard & Team Roster', ok: backupCandidate.summary.hasRoster && permissions.customizeSite },
                      { key: 'programs' as const, label: 'Programs & Questions', ok: backupCandidate.summary.hasPrograms && permissions.managePrograms },
                      { key: 'inviteConfig' as const, label: 'Admin Invite Config', ok: backupCandidate.summary.hasInviteConfig && permissions.manageTeam },
                    ].map((opt) => (
                      <label key={opt.key} className={`flex items-center gap-2 ${opt.ok ? 'cursor-pointer' : 'opacity-45'}`}>
                        <input
                          type="checkbox"
                          disabled={!opt.ok}
                          checked={opt.ok && restoreScopes[opt.key]}
                          onChange={(e) =>
                            setRestoreScopes((prev) => ({ ...prev, [opt.key]: e.target.checked }))
                          }
                          className="w-4 h-4 accent-emerald-600"
                        />
                        {opt.label}
                      </label>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setPendingConfirm({
                        title: 'Restore Selected Backup Sections?',
                        description: `Overwrite the selected live Firestore sections using data from ${backupCandidate.filename}.`,
                        confirmLabel: 'Restore Now',
                        variant: 'primary',
                        action: executeSelectiveRestore,
                      })
                    }
                    className="inline-flex items-center gap-2 px-4 py-2 site-btn-radius site-accent-bg border-2 site-ink-border text-xs font-extrabold uppercase text-white"
                  >
                    <Database className="w-3.5 h-3.5" />
                    Apply Selective Restore
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Operational Records Inspector */}
          <div className={cardClass}>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className={headingClass}>Operational Data Inspector</h3>
                <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-1">
                  Quick export and management for applications, email delivery logs, and audit history.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => handleExportRecordsCsv('applications')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 site-btn-radius border-2 site-ink-border dark:border-zinc-600 text-xs font-extrabold uppercase"
                >
                  <Download className="w-3.5 h-3.5" />
                  Apps CSV ({applications.length})
                </button>
                <button
                  type="button"
                  onClick={() => handleExportRecordsCsv('emailLogs')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 site-btn-radius border-2 site-ink-border dark:border-zinc-600 text-xs font-extrabold uppercase"
                >
                  <Download className="w-3.5 h-3.5" />
                  Emails CSV ({emailLogs.length})
                </button>
                <button
                  type="button"
                  onClick={() => handleExportRecordsCsv('activityLogs')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 site-btn-radius border-2 site-ink-border dark:border-zinc-600 text-xs font-extrabold uppercase"
                >
                  <Download className="w-3.5 h-3.5" />
                  Audit CSV ({activityLogs.length})
                </button>
                {permissions.manageEmails && emailLogs.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      setPendingConfirm({
                        title: 'Clear All Email Logs?',
                        description: `Delete all ${emailLogs.length} email delivery log entries permanently.`,
                        confirmLabel: 'Clear Email Logs',
                        variant: 'danger',
                        action: async () => {
                          const removed = await clearEmailLogs(emailLogs);
                          setBanner({ type: 'success', text: `Cleared ${removed} email log entry(ies).` });
                        },
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 site-btn-radius border border-rose-600 bg-rose-50 dark:bg-rose-950/50 text-xs font-bold text-rose-700 dark:text-rose-300"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Clear Email Logs
                  </button>
                )}
              </div>
            </div>

            {/* Applications Search & Table */}
            <div className="space-y-3 pt-2 border-t border-zinc-900/15 dark:border-zinc-700">
              <div className="flex flex-col sm:flex-row gap-3">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={recordFilter}
                    onChange={(e) => setRecordFilter(e.target.value)}
                    placeholder="Search applications by ID, name, email, or program..."
                    className={`${inputClass} pl-9`}
                  />
                </div>
                <select
                  value={appStatusFilter}
                  onChange={(e) => setAppStatusFilter(e.target.value as 'All' | ApplicationStatus)}
                  className={`${inputClass} sm:w-48`}
                >
                  <option value="All">All Statuses</option>
                  {APPLICATION_STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>

              {filteredApplications.length === 0 ? (
                <p className="text-xs text-zinc-500 dark:text-zinc-400 py-4 text-center">
                  No applications match your filter.
                </p>
              ) : (
                <div className="overflow-x-auto border-2 site-ink-border dark:border-zinc-700 site-btn-radius">
                  <table className="w-full text-left text-xs">
                    <thead className="site-surface-bg dark:bg-[#241A1F] border-b-2 site-ink-border dark:border-zinc-700 uppercase tracking-wider font-extrabold">
                      <tr>
                        <th className="px-3 py-2.5">ID</th>
                        <th className="px-3 py-2.5">Applicant</th>
                        <th className="px-3 py-2.5">Program</th>
                        <th className="px-3 py-2.5">Status</th>
                        {permissions.deleteApplications && <th className="px-3 py-2.5 text-right">Action</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                      {filteredApplications.slice(0, 25).map((app) => (
                        <tr key={app.id} className="hover:bg-zinc-50 dark:hover:bg-[#241A1F]/60">
                          <td className="px-3 py-2 font-mono font-bold whitespace-nowrap">{app.id}</td>
                          <td className="px-3 py-2">
                            <div className="font-bold">{app.fullName}</div>
                            <div className="text-[11px] text-zinc-500 dark:text-zinc-400">{app.email}</div>
                          </td>
                          <td className="px-3 py-2">{app.programTitle || app.programId || 'General'}</td>
                          <td className="px-3 py-2">
                            {permissions.reviewApplications ? (
                              <select
                                disabled={busyRecordId === app.id}
                                value={app.status}
                                onChange={(e) =>
                                  handleQuickStatusUpdate(app, e.target.value as ApplicationStatus)
                                }
                                className="site-btn-radius border site-ink-border dark:border-zinc-600 bg-white dark:bg-[#1B1317] px-2 py-1 text-xs font-bold"
                              >
                                {APPLICATION_STATUSES.map((st) => (
                                  <option key={st} value={st}>
                                    {st}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <span className="font-bold">{app.status}</span>
                            )}
                          </td>
                          {permissions.deleteApplications && (
                            <td className="px-3 py-2 text-right">
                              <button
                                type="button"
                                disabled={busyRecordId === app.id}
                                onClick={() =>
                                  setPendingConfirm({
                                    title: `Delete ${app.id}?`,
                                    description: `Permanently delete the application from ${app.fullName} (${app.email}).`,
                                    confirmLabel: 'Delete Record',
                                    variant: 'danger',
                                    action: async () => {
                                      setBusyRecordId(app.id);
                                      try {
                                        await deleteApplicationRecord(app);
                                        setBanner({ type: 'success', text: `Deleted application ${app.id}.` });
                                      } finally {
                                        setBusyRecordId(null);
                                      }
                                    },
                                  })
                                }
                                aria-label={`Delete application ${app.id}`}
                                className="p-1.5 site-btn-radius border border-rose-600 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/60"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {filteredApplications.length > 25 && (
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  Showing first 25 of {filteredApplications.length} matching records. Export CSV for the full dataset.
                </p>
              )}
            </div>

            {/* Recent Email Logs Summary */}
            {emailLogs.length > 0 && (
              <div className="space-y-2 pt-3 border-t border-zinc-900/15 dark:border-zinc-700">
                <span className={labelClass}>Recent Email Delivery Logs (latest 5 of {emailLogs.length})</span>
                <div className="space-y-1.5">
                  {emailLogs.slice(0, 5).map((log) => (
                    <div
                      key={log.id}
                      className="flex flex-wrap items-center justify-between gap-2 text-xs site-surface-bg dark:bg-[#241A1F] site-btn-radius px-3 py-2 border border-zinc-900/10 dark:border-zinc-700"
                    >
                      <div className="min-w-0">
                        <span className="font-bold">{log.subject}</span>
                        <span className="text-zinc-500 dark:text-zinc-400 ml-2 font-mono text-[11px]">
                          → {log.recipientEmail} · {log.deliveryStatus}
                        </span>
                      </div>
                      {permissions.manageEmails && (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await deleteEmailLogEntry(log.id);
                              setBanner({ type: 'success', text: 'Deleted email log entry.' });
                            } catch (err) {
                              setBanner({
                                type: 'error',
                                text: err instanceof Error ? err.message : 'Unable to delete email log.',
                              });
                            }
                          }}
                          className="text-rose-700 dark:text-rose-300 font-bold hover:underline"
                        >
                          Remove
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(pendingConfirm)}
        title={pendingConfirm?.title || ''}
        description={pendingConfirm?.description || ''}
        confirmLabel={pendingConfirm?.confirmLabel || 'Confirm'}
        variant={pendingConfirm?.variant || 'danger'}
        loading={confirmBusy}
        onCancel={() => {
          if (!confirmBusy) setPendingConfirm(null);
        }}
        onConfirm={async () => {
          if (!pendingConfirm) return;
          setConfirmBusy(true);
          try {
            await pendingConfirm.action();
            setPendingConfirm(null);
          } catch (err) {
            setBanner({
              type: 'error',
              text: err instanceof Error ? err.message : 'Action failed.',
            });
            setPendingConfirm(null);
          } finally {
            setConfirmBusy(false);
          }
        }}
      />
    </div>
  );
};
