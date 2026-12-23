import {
  SUPPORTED_LOCALES,
  type Locale,
  type RestGroupKeyMode,
  type StreamGroupKeyMode
} from '@proxybro/core';

export const UI_PREFS_STORAGE_KEY = 'proxybro:ui-prefs:v1';

export type ThemePreset = 'default' | 'macos-studio' | 'midnight' | 'paper';
export type SyntaxTheme = 'default' | 'vivid' | 'monokai' | 'dracula' | 'github';
export type InspectorPosition = 'right' | 'bottom' | 'left';
export type FoldLayoutMode = 'auto' | 'book' | 'tabletop' | 'tablet-split';

export const THEME_PRESETS: readonly ThemePreset[] = ['default', 'macos-studio', 'midnight', 'paper'];
export const SYNTAX_THEMES: readonly SyntaxTheme[] = ['default', 'vivid', 'monokai', 'dracula', 'github'];
export const INSPECTOR_POSITIONS: readonly InspectorPosition[] = ['right', 'bottom', 'left'];
export const FOLD_LAYOUT_MODES: readonly FoldLayoutMode[] = ['auto', 'book', 'tabletop', 'tablet-split'];
export const REST_GROUP_KEY_MODES: readonly RestGroupKeyMode[] = ['default', 'endpoint_status', 'endpoint', 'host'];
export const STREAM_GROUP_KEY_MODES: readonly StreamGroupKeyMode[] = [
  'auto',
  'event_only',
  'json_fields',
  'exact_payload'
];

export interface SavedTrafficColumn {
  readonly id: string;
  readonly visible: boolean;
  readonly width: number;
  readonly customWidth?: boolean;
}

/**
 * Strictly non-sensitive UI/UX preferences persisted locally in the browser.
 * NEVER store API keys, session tokens, passkey credentials, or proxy URLs here.
 */
export interface UiPreferences {
  readonly vimMode?: boolean;
  readonly dark?: boolean;
  readonly locale?: Locale;
  readonly defaultProxyPort?: number;
  readonly themePreset?: ThemePreset;
  readonly syntaxTheme?: SyntaxTheme;
  readonly sidebarWidth?: number;
  readonly sidebarCollapsed?: boolean;
  readonly inspectorWidth?: number;
  readonly inspectorHeight?: number;
  readonly inspectorCollapsed?: boolean;
  readonly inspectorPosition?: InspectorPosition;
  readonly foldLayoutMode?: FoldLayoutMode;
  readonly timelineCollapsed?: boolean;
  readonly timelineShowHostTracks?: boolean;
  readonly timelineShowClientTracks?: boolean;
  readonly expandStreams?: boolean;
  readonly groupConsecutive?: boolean;
  readonly restGroupKeyMode?: RestGroupKeyMode;
  readonly streamGroupKeyMode?: StreamGroupKeyMode;
  readonly streamGroupJsonFields?: string;
  readonly editorWordWrap?: boolean;
  readonly editorShowLineNumbers?: boolean;
  readonly trafficColumns?: readonly SavedTrafficColumn[];
}

function isOneOf<T extends string>(list: readonly T[], value: unknown): value is T {
  return typeof value === 'string' && (list as readonly string[]).includes(value);
}

function clampNumber(value: unknown, min: number, max: number): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  return Math.max(min, Math.min(max, Math.round(value)));
}

function sanitizeTrafficColumns(value: unknown): readonly SavedTrafficColumn[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const out: SavedTrafficColumn[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    if (typeof obj['id'] !== 'string' || typeof obj['visible'] !== 'boolean') continue;
    if (typeof obj['width'] !== 'number' || !Number.isFinite(obj['width'])) continue;
    out.push({
      id: obj['id'],
      visible: obj['visible'],
      width: Math.max(40, Math.min(800, Math.round(obj['width']))),
      ...(obj['customWidth'] === true ? { customWidth: true } : {})
    });
  }
  return out.length > 0 ? out : undefined;
}

function sanitizePreferences(raw: unknown): UiPreferences {
  if (!raw || typeof raw !== 'object') return {};
  const obj = raw as Record<string, unknown>;
  const prefs: {
    vimMode?: boolean;
    dark?: boolean;
    locale?: Locale;
    defaultProxyPort?: number;
    themePreset?: ThemePreset;
    syntaxTheme?: SyntaxTheme;
    sidebarWidth?: number;
    sidebarCollapsed?: boolean;
    inspectorWidth?: number;
    inspectorHeight?: number;
    inspectorCollapsed?: boolean;
    inspectorPosition?: InspectorPosition;
    foldLayoutMode?: FoldLayoutMode;
    timelineCollapsed?: boolean;
    timelineShowHostTracks?: boolean;
    timelineShowClientTracks?: boolean;
    expandStreams?: boolean;
    groupConsecutive?: boolean;
    restGroupKeyMode?: RestGroupKeyMode;
    streamGroupKeyMode?: StreamGroupKeyMode;
    streamGroupJsonFields?: string;
    editorWordWrap?: boolean;
    editorShowLineNumbers?: boolean;
    trafficColumns?: readonly SavedTrafficColumn[];
  } = {};

  if (typeof obj['vimMode'] === 'boolean') prefs.vimMode = obj['vimMode'];
  if (typeof obj['dark'] === 'boolean') prefs.dark = obj['dark'];
  if (isOneOf(SUPPORTED_LOCALES, obj['locale'])) prefs.locale = obj['locale'];
  const dp = clampNumber(obj['defaultProxyPort'], 1, 65535);
  if (dp !== undefined) prefs.defaultProxyPort = dp;
  if (isOneOf(THEME_PRESETS, obj['themePreset'])) prefs.themePreset = obj['themePreset'];
  if (isOneOf(SYNTAX_THEMES, obj['syntaxTheme'])) prefs.syntaxTheme = obj['syntaxTheme'];
  const sw = clampNumber(obj['sidebarWidth'], 160, 420);
  if (sw !== undefined) prefs.sidebarWidth = sw;
  if (typeof obj['sidebarCollapsed'] === 'boolean') prefs.sidebarCollapsed = obj['sidebarCollapsed'];
  const iw = clampNumber(obj['inspectorWidth'], 280, 760);
  if (iw !== undefined) prefs.inspectorWidth = iw;
  const ih = clampNumber(obj['inspectorHeight'], 180, 560);
  if (ih !== undefined) prefs.inspectorHeight = ih;
  if (typeof obj['inspectorCollapsed'] === 'boolean') prefs.inspectorCollapsed = obj['inspectorCollapsed'];
  if (isOneOf(INSPECTOR_POSITIONS, obj['inspectorPosition'])) prefs.inspectorPosition = obj['inspectorPosition'];
  if (isOneOf(FOLD_LAYOUT_MODES, obj['foldLayoutMode'])) prefs.foldLayoutMode = obj['foldLayoutMode'];
  if (typeof obj['timelineCollapsed'] === 'boolean') prefs.timelineCollapsed = obj['timelineCollapsed'];
  if (typeof obj['timelineShowHostTracks'] === 'boolean') {
    prefs.timelineShowHostTracks = obj['timelineShowHostTracks'];
  }
  if (typeof obj['timelineShowClientTracks'] === 'boolean') {
    prefs.timelineShowClientTracks = obj['timelineShowClientTracks'];
  }
  if (typeof obj['expandStreams'] === 'boolean') prefs.expandStreams = obj['expandStreams'];
  if (typeof obj['groupConsecutive'] === 'boolean') prefs.groupConsecutive = obj['groupConsecutive'];
  if (isOneOf(REST_GROUP_KEY_MODES, obj['restGroupKeyMode'])) prefs.restGroupKeyMode = obj['restGroupKeyMode'];
  if (isOneOf(STREAM_GROUP_KEY_MODES, obj['streamGroupKeyMode'])) {
    prefs.streamGroupKeyMode = obj['streamGroupKeyMode'];
  }
  if (typeof obj['streamGroupJsonFields'] === 'string') {
    prefs.streamGroupJsonFields = obj['streamGroupJsonFields'].slice(0, 200);
  }
  if (typeof obj['editorWordWrap'] === 'boolean') prefs.editorWordWrap = obj['editorWordWrap'];
  if (typeof obj['editorShowLineNumbers'] === 'boolean') {
    prefs.editorShowLineNumbers = obj['editorShowLineNumbers'];
  }
  const cols = sanitizeTrafficColumns(obj['trafficColumns']);
  if (cols) prefs.trafficColumns = cols;
  return prefs;
}

export function loadUiPreferences(): UiPreferences {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(UI_PREFS_STORAGE_KEY);
    if (!raw) return {};
    return sanitizePreferences(JSON.parse(raw));
  } catch {
    return {};
  }
}

export function saveUiPreferences(patch: Partial<UiPreferences>): void {
  if (typeof window === 'undefined') return;
  try {
    const current = loadUiPreferences();
    const merged = sanitizePreferences({ ...current, ...patch });
    window.localStorage.setItem(UI_PREFS_STORAGE_KEY, JSON.stringify(merged));
  } catch {
    // Ignore storage quota or private-mode restrictions
  }
}
