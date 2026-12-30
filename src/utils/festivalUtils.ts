import {
  DEFAULT_FESTIVAL_CONFIG,
  type FestivalCornerStyle,
  type FestivalGarlandStyle,
  type FestivalParticleStyle,
  type FestivalThemeMode,
  type WeatherAnimationMode,
  type SeasonalFestivalConfig,
  type SiteCustomization,
} from '../types';

export function resolveFestivalConfig(
  custom?: Partial<SiteCustomization> | null
): SeasonalFestivalConfig {
  const raw = custom?.festivalConfig;
  const legacyEnabled =
    typeof custom?.festivalDecorationsEnabled === 'boolean'
      ? custom.festivalDecorationsEnabled
      : DEFAULT_FESTIVAL_CONFIG.enabled;
  const legacyTheme: FestivalThemeMode =
    custom?.festivalTheme || DEFAULT_FESTIVAL_CONFIG.theme;
  const legacyBanner =
    typeof custom?.festivalBannerText === 'string'
      ? custom.festivalBannerText
      : DEFAULT_FESTIVAL_CONFIG.bannerText;

  if (!raw || typeof raw !== 'object') {
    return {
      ...DEFAULT_FESTIVAL_CONFIG,
      enabled: legacyEnabled,
      theme: legacyTheme,
      bannerText: legacyBanner,
    };
  }

  return {
    ...DEFAULT_FESTIVAL_CONFIG,
    ...raw,
    enabled: typeof raw.enabled === 'boolean' ? raw.enabled : legacyEnabled,
    theme: raw.theme || legacyTheme,
    bannerText: typeof raw.bannerText === 'string' ? raw.bannerText : legacyBanner,
    showAmbientLights: false,
    showHeroSeasonalBadge:
      typeof raw.showHeroSeasonalBadge === 'boolean'
        ? raw.showHeroSeasonalBadge
        : DEFAULT_FESTIVAL_CONFIG.showHeroSeasonalBadge,
    showBanner:
      typeof raw.showBanner === 'boolean' ? raw.showBanner : DEFAULT_FESTIVAL_CONFIG.showBanner,
    showTopGarland:
      typeof raw.showTopGarland === 'boolean'
        ? raw.showTopGarland
        : DEFAULT_FESTIVAL_CONFIG.showTopGarland,
    garlandOpacity: clampNumber(raw.garlandOpacity, 20, 100, DEFAULT_FESTIVAL_CONFIG.garlandOpacity),
    showFloatingParticles:
      typeof raw.showFloatingParticles === 'boolean'
        ? raw.showFloatingParticles
        : DEFAULT_FESTIVAL_CONFIG.showFloatingParticles,
    particleCount: clampNumber(raw.particleCount, 0, 32, DEFAULT_FESTIVAL_CONFIG.particleCount),
    particleOpacity: clampNumber(
      raw.particleOpacity,
      20,
      100,
      DEFAULT_FESTIVAL_CONFIG.particleOpacity
    ),
    showCornerOrnaments:
      typeof raw.showCornerOrnaments === 'boolean'
        ? raw.showCornerOrnaments
        : DEFAULT_FESTIVAL_CONFIG.showCornerOrnaments,
    cornerShowOnMobile:
      typeof raw.cornerShowOnMobile === 'boolean'
        ? raw.cornerShowOnMobile
        : DEFAULT_FESTIVAL_CONFIG.cornerShowOnMobile,
    weatherMode: raw.weatherMode || DEFAULT_FESTIVAL_CONFIG.weatherMode || 'clear',
    weatherIntensity: raw.weatherIntensity || DEFAULT_FESTIVAL_CONFIG.weatherIntensity || 'moderate',
    weatherWind: raw.weatherWind || DEFAULT_FESTIVAL_CONFIG.weatherWind || 'breeze',
    weatherOpacity: clampNumber(
      raw.weatherOpacity,
      20,
      100,
      DEFAULT_FESTIVAL_CONFIG.weatherOpacity ?? 82
    ),
    showWeatherClouds:
      typeof raw.showWeatherClouds === 'boolean'
        ? raw.showWeatherClouds
        : Boolean(DEFAULT_FESTIVAL_CONFIG.showWeatherClouds),
    showLightningFlashes:
      typeof raw.showLightningFlashes === 'boolean'
        ? raw.showLightningFlashes
        : Boolean(DEFAULT_FESTIVAL_CONFIG.showLightningFlashes),
  };
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

export interface SeasonalScheduleStatus {
  isActive: boolean;
  status: 'active' | 'scheduled' | 'expired' | 'disabled';
  label: string;
}

export function getSeasonalScheduleStatus(
  cfg: SeasonalFestivalConfig,
  nowMs: number = Date.now()
): SeasonalScheduleStatus {
  if (!cfg.enabled || cfg.theme === 'none') {
    return { isActive: false, status: 'disabled', label: 'Disabled' };
  }

  if (cfg.scheduleMode === 'scheduled') {
    const startMs = cfg.activeStartIso ? Date.parse(cfg.activeStartIso) : NaN;
    const endMs = cfg.activeEndIso ? Date.parse(cfg.activeEndIso) : NaN;

    if (!Number.isNaN(startMs) && nowMs < startMs) {
      return {
        isActive: false,
        status: 'scheduled',
        label: `Scheduled (Starts ${new Date(startMs).toLocaleDateString()})`,
      };
    }
    if (!Number.isNaN(endMs) && nowMs > endMs) {
      return {
        isActive: false,
        status: 'expired',
        label: `Ended (${new Date(endMs).toLocaleDateString()})`,
      };
    }
    return { isActive: true, status: 'active', label: 'Active (Scheduled Window)' };
  }

  return {
    isActive: true,
    status: 'active',
    label: cfg.scheduleMode === 'manual' ? 'Active (Manual Override)' : 'Active (Always On)',
  };
}

export function resolveEffectiveGarlandStyle(
  style: FestivalGarlandStyle,
  theme: FestivalThemeMode
): Exclude<FestivalGarlandStyle, 'auto'> {
  if (style !== 'auto') return style;
  switch (theme) {
    case 'pongal':
      return 'marigold';
    case 'diwali':
      return 'lanterns';
    case 'new_year':
      return 'bunting';
    case 'spring':
      return 'marigold';
    case 'summer':
    case 'monsoon':
      return 'festoon';
    case 'winter':
      return 'baubles';
    case 'none':
    default:
      return 'none';
  }
}

export function resolveEffectiveParticleStyle(
  style: FestivalParticleStyle,
  theme: FestivalThemeMode
): Exclude<FestivalParticleStyle, 'auto'> {
  if (style !== 'auto') return style;
  switch (theme) {
    case 'pongal':
      return 'marigold';
    case 'diwali':
      return 'embers';
    case 'new_year':
      return 'confetti';
    case 'spring':
      return 'blossoms';
    case 'summer':
    case 'monsoon':
      return 'orbs';
    case 'winter':
    default:
      return 'snowflakes';
  }
}

export function resolveEffectiveCornerStyle(
  style: FestivalCornerStyle,
  theme: FestivalThemeMode
): Exclude<FestivalCornerStyle, 'auto'> {
  if (style !== 'auto') return style;
  switch (theme) {
    case 'pongal':
      return 'pongal_pot';
    case 'diwali':
      return 'diya_lamp';
    case 'spring':
      return 'kolam_bowl';
    case 'new_year':
    case 'monsoon':
      return 'lantern_pair';
    case 'winter':
      return 'gift_stack';
    case 'summer':
    case 'none':
    default:
      return 'none';
  }
}

export function resolveEffectiveWeatherMode(
  mode: WeatherAnimationMode | undefined,
  theme: FestivalThemeMode
): Exclude<WeatherAnimationMode, 'auto'> {
  const safeMode = mode || 'clear';
  if (safeMode !== 'auto') return safeMode;
  switch (theme) {
    case 'winter':
      return 'snow';
    case 'monsoon':
      return 'rain';
    case 'diwali':
    case 'new_year':
      return 'fireflies';
    case 'spring':
    case 'pongal':
    case 'summer':
      return 'sunbeams';
    case 'none':
    default:
      return 'clear';
  }
}

export function shouldRenderWeatherOverlay(
  cfg: SeasonalFestivalConfig,
  previewMode = false,
  nowMs: number = Date.now()
): { active: boolean; mode: Exclude<WeatherAnimationMode, 'auto'> } {
  const rawMode = cfg.weatherMode || 'clear';
  const effectiveMode = resolveEffectiveWeatherMode(rawMode, cfg.theme);
  if (effectiveMode === 'clear') {
    return { active: false, mode: 'clear' };
  }
  if (previewMode) {
    // In admin preview, show auto weather only if festival decor is on; show explicit weather always
    if (rawMode === 'auto') {
      return {
        active: cfg.enabled && cfg.theme !== 'none',
        mode: effectiveMode,
      };
    }
    return { active: true, mode: effectiveMode };
  }
  const schedule = getSeasonalScheduleStatus(cfg, nowMs);
  if (rawMode === 'auto') {
    return {
      active: schedule.isActive && cfg.enabled && cfg.theme !== 'none',
      mode: effectiveMode,
    };
  }
  if (cfg.scheduleMode === 'scheduled' && cfg.enabled) {
    return { active: schedule.isActive, mode: effectiveMode };
  }
  // Explicit weather mode works site-wide whenever enabled or when theme is set to none
  return { active: true, mode: effectiveMode };
}

export const FESTIVAL_THEME_OPTIONS: Array<{
  value: FestivalThemeMode;
  label: string;
  description: string;
}> = [
  { value: 'winter', label: 'Winter Holiday', description: 'Glass baubles, gift boxes & winter palette' },
  { value: 'monsoon', label: 'Monsoon Palette', description: 'Festoon bulbs & lantern pair decor' },
  { value: 'pongal', label: 'Pongal Harvest', description: 'Marigold chain & brass Pongal pots' },
  { value: 'diwali', label: 'Deepavali Glow', description: 'Lanterns & glowing diya lamps' },
  { value: 'new_year', label: 'New Year Celebration', description: 'Bunting flags & hanging lanterns' },
  { value: 'spring', label: 'Puthandu Blossom', description: 'Marigold chain & kolam urli bowls' },
  { value: 'summer', label: 'Summer Festoon', description: 'Warm festoon string lights' },
  { value: 'none', label: 'None (Clean)', description: 'Turn off festival decorations' },
];

export const GARLAND_STYLE_OPTIONS: Array<{ value: FestivalGarlandStyle; label: string }> = [
  { value: 'auto', label: 'Auto (Match Selected Festival)' },
  { value: 'baubles', label: 'Holiday Glass Baubles' },
  { value: 'marigold', label: 'Marigold Flower Chain' },
  { value: 'lanterns', label: 'Paper Lanterns' },
  { value: 'bunting', label: 'Festival Bunting Flags' },
  { value: 'festoon', label: 'Warm Festoon Light Bulbs' },
  { value: 'none', label: 'Hidden (No Top Garland)' },
];

export const PARTICLE_STYLE_OPTIONS: Array<{ value: FestivalParticleStyle; label: string }> = [
  { value: 'auto', label: 'Auto (Match Selected Festival)' },
  { value: 'snowflakes', label: 'Geometric Snowflakes' },
  { value: 'marigold', label: 'Marigold Petals' },
  { value: 'embers', label: 'Glowing Diya Embers' },
  { value: 'confetti', label: 'Confetti Circles & Ribbons' },
  { value: 'blossoms', label: 'Spring Flower Blossoms' },
  { value: 'orbs', label: 'Warm Sunlit Orbs' },
];

export const CORNER_STYLE_OPTIONS: Array<{ value: FestivalCornerStyle; label: string }> = [
  { value: 'auto', label: 'Auto (Match Selected Festival)' },
  { value: 'none', label: 'None (Keep Corners Clean)' },
  { value: 'pongal_pot', label: 'Brass Pongal Clay Pot' },
  { value: 'diya_lamp', label: 'Rangoli Diya Flame Lamp' },
  { value: 'kolam_bowl', label: 'Flower Kolam Urli Bowl' },
  { value: 'lantern_pair', label: 'Festive Hanging Lanterns' },
  { value: 'gift_stack', label: 'Wrapped Gift Boxes' },
];

export const WEATHER_MODE_OPTIONS: Array<{ value: WeatherAnimationMode; label: string; description: string }> = [
  { value: 'clear', label: 'Clear Skies (No Weather)', description: 'Clean sky without weather particles' },
  { value: 'auto', label: 'Auto (Match Selected Festival)', description: 'Automatically match weather to the festival theme' },
  { value: 'snow', label: 'Falling Snow', description: 'Gentle drifting winter snowflakes' },
  { value: 'rain', label: 'Gentle Rain', description: 'Refreshing falling rain showers' },
  { value: 'thunderstorm', label: 'Thunderstorm & Lightning', description: 'Heavy rain with optional sky flashes' },
  { value: 'sunbeams', label: 'Warm Sunbeams & Dust Motes', description: 'Golden sun rays and floating dust' },
  { value: 'mist', label: 'Drifting Mist / Fog', description: 'Atmospheric cool fog bands' },
  { value: 'fireflies', label: 'Magical Fireflies', description: 'Glowing amber fireflies floating around' },
];


