import { SUPPORTED_LOCALES, type Locale } from '@proxybro/core';

export const UI_PREFS_STORAGE_KEY = 'proxybro:ui-prefs:v1';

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
  readonly expandStreams?: boolean;
  readonly groupConsecutive?: boolean;
  readonly editorWordWrap?: boolean;
  readonly editorShowLineNumbers?: boolean;
  readonly trafficColumns?: readonly SavedTrafficColumn[];
}

function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && (SUPPORTED_LOCALES as readonly string[]).includes(value);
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
    expandStreams?: boolean;
    groupConsecutive?: boolean;
    editorWordWrap?: boolean;
    editorShowLineNumbers?: boolean;
    trafficColumns?: readonly SavedTrafficColumn[];
  } = {};

  if (typeof obj['vimMode'] === 'boolean') prefs.vimMode = obj['vimMode'];
  if (typeof obj['dark'] === 'boolean') prefs.dark = obj['dark'];
  if (isLocale(obj['locale'])) prefs.locale = obj['locale'];
  if (typeof obj['expandStreams'] === 'boolean') prefs.expandStreams = obj['expandStreams'];
  if (typeof obj['groupConsecutive'] === 'boolean') prefs.groupConsecutive = obj['groupConsecutive'];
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
