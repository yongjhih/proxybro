import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  decodeBase64ToBytes,
  decodeProtobufSchemaless,
  deepDecodeJson,
  formatSmartBody,
  protobufFieldsToObject,
  reencodeRejsonDocument,
  renderRejsonAnnotated,
  tryDecodeBase64Text,
  type BodySnapshot,
  type RejsonInlineAnnotation,
  type RejsonKind,
  type RejsonShortCodec
} from '@proxybro/core';
import {
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  ChevronsDownUpIcon,
  ChevronsUpDownIcon,
  CopyIcon,
  HashIcon,
  RotateCcwIcon,
  SparklesIcon,
  Wand2Icon,
  WrapTextIcon
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { AppMessages } from '@/i18n/messages';
import { loadUiPreferences, saveUiPreferences } from '@/lib/ui-prefs';
import { cn } from '@/lib/utils';
import { useGlobalVimMode } from '@/lib/vim-context';

type VimState = 'NORMAL' | 'INSERT';

interface BodyViewerEditorProps {
  readonly title: string;
  readonly body?: BodySnapshot;
  readonly editable?: boolean;
  readonly defaultStatus?: number;
  readonly hideInlineMockBar?: boolean;
  readonly vimMode?: boolean;
  readonly onToggleVimMode?: () => void;
  readonly messages: AppMessages;
  readonly onDraftChange?: (params: { readonly body: string; readonly status: number }) => void;
  readonly onSaveDirectMock?: (params: { readonly body: string; readonly status: number }) => Promise<void>;
}

interface ParsedBodyInfo {
  readonly rawText: string;
  readonly baseParsed: unknown | null;
  readonly rejsonValue: unknown | null;
  readonly rejsonCount: number;
  readonly rejsonKinds: readonly RejsonKind[];
  readonly protobufObj: Record<string, unknown> | null;
  readonly base64Text: string | null;
}

function analyzeBody(body: BodySnapshot): ParsedBodyInfo {
  const rawText = body.content;

  if (body.encoding === 'base64') {
    const bytes = decodeBase64ToBytes(body.content);
    const protoFields = bytes ? decodeProtobufSchemaless(bytes) : null;
    const protoObj = protoFields && protoFields.length > 0 ? protobufFieldsToObject(protoFields) : null;
    if (protoObj) {
      const re = deepDecodeJson(protoObj);
      return {
        rawText,
        baseParsed: protoObj,
        rejsonValue: re.value,
        rejsonCount: re.decodedCount,
        rejsonKinds: ['protobuf', ...re.kinds],
        protobufObj: protoObj,
        base64Text: null
      };
    }
    const text = tryDecodeBase64Text(body.content);
    if (text) {
      try {
        const parsed = JSON.parse(text) as unknown;
        const re = deepDecodeJson(parsed);
        return {
          rawText,
          baseParsed: parsed,
          rejsonValue: re.value,
          rejsonCount: re.decodedCount + 1,
          rejsonKinds: ['base64-json', ...re.kinds],
          protobufObj: null,
          base64Text: text
        };
      } catch {
        return {
          rawText,
          baseParsed: null,
          rejsonValue: null,
          rejsonCount: 0,
          rejsonKinds: [],
          protobufObj: null,
          base64Text: text
        };
      }
    }
    return {
      rawText,
      baseParsed: null,
      rejsonValue: null,
      rejsonCount: 0,
      rejsonKinds: [],
      protobufObj: null,
      base64Text: null
    };
  }

  // UTF-8 body
  try {
    const parsed = JSON.parse(rawText) as unknown;
    const re = deepDecodeJson(parsed);
    return {
      rawText,
      baseParsed: parsed,
      rejsonValue: re.value,
      rejsonCount: re.decodedCount,
      rejsonKinds: re.kinds,
      protobufObj: null,
      base64Text: null
    };
  } catch {
    const re = deepDecodeJson(rawText);
    if (re.decodedCount > 0 && typeof re.value === 'object' && re.value !== null) {
      return {
        rawText,
        baseParsed: re.value,
        rejsonValue: re.value,
        rejsonCount: re.decodedCount,
        rejsonKinds: re.kinds,
        protobufObj: null,
        base64Text: null
      };
    }
    const b64Text = tryDecodeBase64Text(rawText);
    return {
      rawText,
      baseParsed: null,
      rejsonValue: null,
      rejsonCount: 0,
      rejsonKinds: [],
      protobufObj: null,
      base64Text: b64Text
    };
  }
}

interface SyntaxToken {
  readonly text: string;
  readonly kind: 'plain' | 'directive' | 'key' | 'string' | 'number' | 'boolean' | 'null';
}

function tokenizeJsonSyntax(text: string): readonly SyntaxToken[] {
  const parts: SyntaxToken[] = [];
  let offset = 0;

  // Highlight SSE / structured directive prefixes (event:, data:, id:, retry:) separately from embedded JSON
  const directiveMatch = /^(\s*(?:event|data|id|retry)\s*:)(\s*)/.exec(text);
  if (directiveMatch) {
    parts.push({ text: directiveMatch[1]!, kind: 'directive' });
    if (directiveMatch[2]) parts.push({ text: directiveMatch[2], kind: 'plain' });
    offset = directiveMatch[0].length;
  }

  const rest = text.slice(offset);
  const regex =
    /("(?:\\u[0-9a-fA-F]{4}|\\[^u]|[^\\"])*"(?:\s*:)?|\b(?:true|false|null)\b|-?\d+(?:\.\d*)?(?:[eE][+-]?\d+)?)/g;
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(rest)) !== null) {
    if (match.index > last) {
      parts.push({ text: rest.slice(last, match.index), kind: 'plain' });
    }
    const raw = match[0]!;
    let kind: SyntaxToken['kind'] = 'number';
    if (raw.startsWith('"')) {
      kind = raw.endsWith(':') ? 'key' : 'string';
    } else if (raw === 'true' || raw === 'false') {
      kind = 'boolean';
    } else if (raw === 'null') {
      kind = 'null';
    }
    parts.push({ text: raw, kind });
    last = regex.lastIndex;
  }
  if (last < rest.length) {
    parts.push({ text: rest.slice(last), kind: 'plain' });
  }
  return parts;
}

function tokenKindClass(kind: SyntaxToken['kind']): string | undefined {
  if (kind === 'plain') return undefined;
  return kind === 'directive'
    ? 'text-mutation font-semibold'
    : kind === 'key'
      ? 'text-primary font-medium'
      : kind === 'string'
        ? 'text-status-ok'
        : kind === 'number'
          ? 'text-status-warn'
          : kind === 'boolean'
            ? 'text-mutation font-medium'
            : 'text-muted-foreground italic';
}

function renderHighlightedTokens(
  tokens: readonly SyntaxToken[],
  options?: {
    readonly cursorCol?: number;
    readonly inlinePills?: readonly { readonly col: number; readonly node: React.ReactNode }[];
  }
) {
  const cursorCol = options?.cursorCol;
  const inlinePills = options?.inlinePills;

  // Fast path: no cursor overlay and no inline pills
  if (cursorCol === undefined && (!inlinePills || inlinePills.length === 0)) {
    return tokens.map((tok, i) => {
      const cls = tokenKindClass(tok.kind);
      return cls ? (
        <span key={i} className={cls}>
          {tok.text}
        </span>
      ) : (
        <span key={i}>{tok.text}</span>
      );
    });
  }

  // Always tokenize the FULL line first so Vim block cursor or inline ReJSON pills
  // NEVER break quote/key/string boundaries and NEVER change syntax highlight colors!
  const nodes: React.ReactNode[] = [];
  let offset = 0;
  let pillIdx = 0;
  let cursorRendered = false;

  const flushPillsAt = (pos: number) => {
    if (!inlinePills) return;
    while (pillIdx < inlinePills.length && inlinePills[pillIdx]!.col <= pos) {
      nodes.push(inlinePills[pillIdx]!.node);
      pillIdx += 1;
    }
  };

  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i]!;
    const cls = tokenKindClass(tok.kind);
    const start = offset;
    const end = start + tok.text.length;

    // Collect split points strictly inside [start, end]
    let segStart = start;
    while (segStart < end) {
      flushPillsAt(segStart);

      if (cursorCol !== undefined && !cursorRendered && cursorCol === segStart) {
        const ch = tok.text[segStart - start]!;
        nodes.push(
          <span
            key={`cur-${i}-${segStart}`}
            data-testid="vim-block-cursor"
            className="rounded-[1px] bg-primary text-primary-foreground"
          >
            {ch}
          </span>
        );
        cursorRendered = true;
        segStart += 1;
        continue;
      }

      let nextStop = end;
      if (cursorCol !== undefined && !cursorRendered && cursorCol > segStart && cursorCol < nextStop) {
        nextStop = cursorCol;
      }
      if (inlinePills && pillIdx < inlinePills.length) {
        const pillCol = inlinePills[pillIdx]!.col;
        if (pillCol > segStart && pillCol < nextStop) {
          nextStop = pillCol;
        }
      }

      const sliceText = tok.text.slice(segStart - start, nextStop - start);
      nodes.push(
        cls ? (
          <span key={`tok-${i}-${segStart}`} className={cls}>
            {sliceText}
          </span>
        ) : (
          <span key={`tok-${i}-${segStart}`}>{sliceText}</span>
        )
      );
      segStart = nextStop;
    }

    offset = end;
  }

  flushPillsAt(offset);

  if (cursorCol !== undefined && !cursorRendered) {
    nodes.push(
      <span
        key="cur-eol"
        data-testid="vim-block-cursor"
        className="inline-block rounded-[1px] bg-primary text-primary-foreground"
      >
        {'\u00A0'}
      </span>
    );
  }

  return nodes;
}

/**
 * Computes foldable multi-line `{ ... }` and `[ ... ]` block ranges by 0-based line index
 * (ignoring braces/brackets inside JSON string literals).
 */
function computeFoldRanges(lines: readonly string[]): ReadonlyMap<number, number> {
  const ranges = new Map<number, number>();
  const stack: { line: number; ch: '{' | '[' }[] = [];

  for (let lineIdx = 0; lineIdx < lines.length; lineIdx += 1) {
    const line = lines[lineIdx]!;
    let inString = false;
    let escaped = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i]!;
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (ch === '\\') {
          escaped = true;
        } else if (ch === '"') {
          inString = false;
        }
        continue;
      }
      if (ch === '"') {
        inString = true;
      } else if (ch === '{' || ch === '[') {
        stack.push({ line: lineIdx, ch });
      } else if (ch === '}' || ch === ']') {
        const expected = ch === '}' ? '{' : '[';
        for (let s = stack.length - 1; s >= 0; s -= 1) {
          if (stack[s]!.ch === expected) {
            const opened = stack.splice(s, 1)[0]!;
            if (lineIdx > opened.line && !ranges.has(opened.line)) {
              ranges.set(opened.line, lineIdx);
            }
            break;
          }
        }
      }
    }
  }
  return ranges;
}

function getLineBounds(text: string, pos: number): { start: number; end: number; line: number; col: number } {
  const safePos = Math.max(0, Math.min(text.length, pos));
  const start = text.lastIndexOf('\n', safePos - 1) + 1;
  const nextNl = text.indexOf('\n', safePos);
  const end = nextNl === -1 ? text.length : nextNl;
  const before = text.slice(0, safePos);
  const line = before.split('\n').length;
  const col = safePos - start + 1;
  return { start, end, line, col };
}

function initialTextForBody(body: BodySnapshot | undefined, analyzed: ParsedBodyInfo | null): string {
  if (!body) return '';
  // Preserve exact original UTF-8 text without silently altering formatting!
  if (body.encoding === 'utf8') return body.content;
  // For binary payloads (e.g. schema-less Protobuf or Base64 text), show decoded JSON representation
  if (analyzed?.protobufObj) {
    try {
      return JSON.stringify(analyzed.protobufObj, null, 2);
    } catch {
      return body.content;
    }
  }
  return analyzed?.base64Text ?? body.content;
}

function rejsonPillClass(codec: RejsonShortCodec, state: 'decoded' | 'raw'): string {
  if (state === 'raw') {
    return 'border-border border-dashed bg-muted/90 text-muted-foreground hover:border-primary/60 hover:text-foreground';
  }
  switch (codec) {
    case 'json':
      return 'border-status-ok/50 bg-status-ok/15 text-status-ok';
    case 'jwt':
      return 'border-mutation/50 bg-mutation/15 text-mutation';
    case 'protobuf':
      return 'border-status-warn/50 bg-status-warn/15 text-status-warn';
    case 'url':
      return 'border-status-redirect/50 bg-status-redirect/15 text-status-redirect';
    case 'base64':
    default:
      return 'border-primary/50 bg-primary/15 text-primary';
  }
}

function strataLineClass(depth: number): string {
  if (depth <= 0) return '';
  if (depth === 1) return 'bg-primary/[0.04]';
  if (depth === 2) return 'bg-mutation/[0.06]';
  return 'bg-status-ok/[0.06]';
}

export function BodyViewerEditor({
  title,
  body,
  editable = false,
  defaultStatus = 200,
  hideInlineMockBar = false,
  vimMode,
  onToggleVimMode,
  messages,
  onDraftChange,
  onSaveDirectMock
}: BodyViewerEditorProps) {
  const analyzed = useMemo(() => (body ? analyzeBody(body) : null), [body]);
  const originalText = useMemo(() => initialTextForBody(body, analyzed), [body, analyzed]);
  const defaultFormattedText = useMemo(() => {
    if (!originalText) return '';
    const res = formatSmartBody(originalText);
    return res.ok ? res.formatted : originalText;
  }, [originalText]);
  const defaultDecodedText = useMemo(() => {
    if (analyzed && analyzed.baseParsed !== null && analyzed.rejsonCount > 0) {
      const doc = renderRejsonAnnotated(analyzed.baseParsed, { decodeAll: true });
      if (doc.totalCount > 0) return doc.text;
    }
    return defaultFormattedText;
  }, [analyzed, defaultFormattedText]);

  const [draft, setDraft] = useState(defaultDecodedText);
  const [mockStatus, setMockStatus] = useState(String(defaultStatus));
  const [rejsonDecodeAll, setRejsonDecodeAll] = useState(true);
  const [rejsonDecodedPaths, setRejsonDecodedPaths] = useState<ReadonlySet<string>>(() => new Set());
  const [rejsonRawPaths, setRejsonRawPaths] = useState<ReadonlySet<string>>(() => new Set());
  const [foldedLines, setFoldedLines] = useState<ReadonlySet<number>>(() => new Set());
  const [wordWrap, setWordWrap] = useState<boolean>(() => loadUiPreferences().editorWordWrap ?? true);
  const [showLineNumbers, setShowLineNumbers] = useState<boolean>(
    () => loadUiPreferences().editorShowLineNumbers ?? true
  );
  const [editorFocused, setEditorFocused] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    saveUiPreferences({ editorWordWrap: wordWrap, editorShowLineNumbers: showLineNumbers });
  }, [wordWrap, showLineNumbers]);

  const [draftError, setDraftError] = useState<string | null>(null);
  const [savingMock, setSavingMock] = useState(false);
  const [savedMock, setSavedMock] = useState(false);

  const globalVim = useGlobalVimMode();
  const vimEnabled = vimMode ?? globalVim.vimMode;
  const [vimState, setVimState] = useState<VimState>('NORMAL');
  const [vimPendingOp, setVimPendingOp] = useState<string>('');
  const [vimYank, setVimYank] = useState<string>('');
  const [vimCmdOpen, setVimCmdOpen] = useState(false);
  const [vimCmdText, setVimCmdText] = useState('');
  const [vimSearchOpen, setVimSearchOpen] = useState(false);
  const [vimSearchText, setVimSearchText] = useState('');
  const [vimLastSearch, setVimLastSearch] = useState('');
  const [undoStack, setUndoStack] = useState<string[]>([]);
  const [cursorInfo, setCursorInfo] = useState({ line: 1, col: 1, pos: 0 });
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const highlightBackdropRef = useRef<HTMLDivElement>(null);
  const gutterRef = useRef<HTMLDivElement>(null);

  // Dynamically check ReJSON decodable fields on original/live content
  const liveAnalyzed = useMemo(() => {
    if (!body && !draft) return null;
    if (body && draft === originalText) return analyzed;
    return analyzeBody({
      encoding: 'utf8',
      content: draft,
      byteLength: draft.length,
      truncated: false
    });
  }, [body, draft, originalText, analyzed]);

  const rejsonDoc = useMemo(() => {
    if (!analyzed || analyzed.baseParsed === null) return null;
    const doc = renderRejsonAnnotated(analyzed.baseParsed, {
      decodeAll: rejsonDecodeAll,
      decodedPaths: rejsonDecodedPaths,
      rawPaths: rejsonRawPaths
    });
    return doc.totalCount > 0 ? doc : null;
  }, [analyzed, rejsonDecodeAll, rejsonDecodedPaths, rejsonRawPaths]);

  const rejsonActive = Boolean(rejsonDoc && rejsonDoc.decodedCount > 0);
  const lines = useMemo(() => draft.split('\n'), [draft]);
  const inlineAnnotationsAligned = Boolean(rejsonDoc && draft === rejsonDoc.text);

  // Locate inline pill positions on raw single-line minified JSON too (right after `"key":`)
  const singleLineInlinePills = useMemo(() => {
    if (!rejsonDoc || inlineAnnotationsAligned || lines.length !== 1) return [];
    const line0 = lines[0] ?? '';
    const found: { readonly col: number; readonly ann: RejsonInlineAnnotation }[] = [];
    for (const ann of rejsonDoc.annotations) {
      const key = ann.label.split('.').pop();
      if (!key) continue;
      const needle = `${JSON.stringify(key)}:`;
      const idx = line0.indexOf(needle);
      if (idx >= 0) {
        let col = idx + needle.length;
        while (col < line0.length && line0[col] === ' ') col += 1;
        found.push({ col, ann });
      }
    }
    return found.sort((a, b) => a.col - b.col);
  }, [rejsonDoc, inlineAnnotationsAligned, lines]);

  const { inlineAnnByLine, strataDepthByLine } = useMemo(() => {
    const byLine = new Map<number, RejsonInlineAnnotation>();
    const depthMap = new Map<number, number>();
    if (!rejsonDoc || !inlineAnnotationsAligned) {
      return { inlineAnnByLine: byLine, strataDepthByLine: depthMap };
    }
    for (const ann of rejsonDoc.annotations) {
      const existing = byLine.get(ann.line);
      if (!existing || ann.depth >= existing.depth) {
        byLine.set(ann.line, ann);
      }
      if (ann.state === 'decoded') {
        for (let ln = ann.line; ln <= ann.endLine; ln += 1) {
          const prev = depthMap.get(ln) ?? 0;
          if (ann.depth > prev) depthMap.set(ln, ann.depth);
        }
      }
    }
    return { inlineAnnByLine: byLine, strataDepthByLine: depthMap };
  }, [rejsonDoc, inlineAnnotationsAligned]);

  const renderInlineCodecPill = (ann: RejsonInlineAnnotation, floating = false) => (
    <button
      key={`pill-${ann.path}`}
      type="button"
      data-testid="rejson-inline-pill"
      data-rejson-path={ann.path}
      aria-pressed={ann.state === 'decoded'}
      title={`${ann.path} (${ann.shortCodec})`}
      onMouseDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        handleToggleRejsonPath(ann.path, ann.state);
      }}
      className={cn(
        'inline-flex h-4 cursor-pointer items-center rounded border px-1.5 align-middle font-mono text-[10px] leading-none font-semibold transition-colors',
        floating ? 'absolute top-0.5 right-2 z-30 shadow-xs' : 'mr-1.5',
        rejsonPillClass(ann.shortCodec, ann.state)
      )}
    >
      {ann.shortCodec}
    </button>
  );

  const renderLineWithOptionalBlockCursor = (line: string, lineIdx: number, showBlockCursor: boolean) => {
    const tokens = line ? tokenizeJsonSyntax(line) : [];
    if (!showBlockCursor || cursorInfo.line - 1 !== lineIdx) {
      return line ? renderHighlightedTokens(tokens) : '\u00A0';
    }
    const colIdx = Math.max(0, Math.min(line.length, cursorInfo.col - 1));
    return renderHighlightedTokens(tokens, { cursorCol: colIdx });
  };

  /**
   * Renders a line with its ReJSON pill placed directly inline right after `"key": `
   * (`"metaJson": [json] "..."` <-> `"metaJson": [json] {`) so toggling never shifts
   * the pill's horizontal position — only its style changes!
   */
  const renderLineContent = (
    line: string,
    lineIdx: number,
    allowInlinePill: boolean,
    showBlockCursor = false
  ) => {
    if (showBlockCursor) {
      return renderLineWithOptionalBlockCursor(line, lineIdx, true);
    }
    if (!line) return '\u00A0';

    const tokens = tokenizeJsonSyntax(line);

    if (allowInlinePill) {
      const lineAnn = inlineAnnByLine.get(lineIdx);
      if (lineAnn) {
        const col = Math.max(0, Math.min(line.length, lineAnn.insertCol));
        return renderHighlightedTokens(tokens, {
          inlinePills: [{ col, node: renderInlineCodecPill(lineAnn, false) }]
        });
      }

      if (lineIdx === 0 && singleLineInlinePills.length > 0) {
        return renderHighlightedTokens(tokens, {
          inlinePills: singleLineInlinePills.map((item) => ({
            col: Math.max(0, Math.min(line.length, item.col)),
            node: renderInlineCodecPill(item.ann, false)
          }))
        });
      }
    }

    return renderHighlightedTokens(tokens);
  };

  const foldRanges = useMemo(() => computeFoldRanges(lines), [lines]);
  const hasAnyFolded = foldedLines.size > 0;
  const formattedNow = useMemo(() => {
    if (!draft.trim()) return null;
    const res = formatSmartBody(draft);
    return res.ok ? res.formatted : null;
  }, [draft]);
  const canBeautify = formattedNow !== null && formattedNow !== draft;
  const canRevert = !canBeautify && draft !== originalText;
  const canFormat = useMemo(() => {
    const t = draft.trim();
    if (!t) return false;
    return t.startsWith('{') || t.startsWith('[') || /(?:^|\n)\s*[a-zA-Z0-9_-]+\s*:\s*[{\[]/.test(draft);
  }, [draft]);

  // Reset only when switching to a different body snapshot
  const lastBodyRef = useRef<BodySnapshot | undefined>(body);
  useEffect(() => {
    if (lastBodyRef.current === body) return;
    lastBodyRef.current = body;
    setDraft(defaultDecodedText);
    setMockStatus(String(defaultStatus));
    setRejsonDecodeAll(true);
    setRejsonDecodedPaths(new Set());
    setRejsonRawPaths(new Set());
    setFoldedLines(new Set());
    setDraftError(null);
    setSavedMock(false);
    setUndoStack([]);
    setVimState('NORMAL');
    setVimPendingOp('');
    setVimCmdOpen(false);
    setVimSearchOpen(false);
  }, [body, defaultDecodedText, defaultStatus]);

  const encodeDraftForMock = useCallback(
    (text: string): string => {
      if (rejsonDoc && rejsonDoc.decodedCount > 0) {
        if (text === rejsonDoc.text) {
          return originalText;
        }
        return reencodeRejsonDocument(text, rejsonDoc.annotations, {
          compact: !originalText.includes('\n')
        });
      }
      return text;
    },
    [rejsonDoc, originalText]
  );

  useEffect(() => {
    if (!onDraftChange) return;
    const statusNum = Math.max(100, Math.min(599, Number(mockStatus) || defaultStatus));
    onDraftChange({ body: encodeDraftForMock(draft), status: statusNum });
  }, [draft, mockStatus, defaultStatus, onDraftChange, encodeDraftForMock]);

  const setTextareaSelection = (pos: number) => {
    const el = textareaRef.current;
    if (!el) return;
    const clamped = Math.max(0, Math.min(el.value.length, pos));
    el.setSelectionRange(clamped, clamped);
    const info = getLineBounds(el.value, clamped);
    setCursorInfo({ line: info.line, col: info.col, pos: clamped });
  };

  const pushDraft = (next: string, nextCursor?: number) => {
    setUndoStack((prev) => [...prev.slice(-24), draft]);
    setDraft(next);
    setFoldedLines(new Set());
    setDraftError(null);
    if (nextCursor !== undefined) {
      window.setTimeout(() => setTextareaSelection(nextCursor), 0);
    }
  };

  const handleFormat = () => {
    const res = formatSmartBody(draft);
    if (res.ok) {
      pushDraft(res.formatted, 0);
      setDraftError(null);
    } else {
      setDraftError(`${messages.bodyInvalidJson}${res.error}`);
    }
  };

  const handleRevert = () => {
    setRejsonDecodeAll(false);
    setRejsonDecodedPaths(new Set());
    setRejsonRawPaths(new Set());
    pushDraft(originalText, 0);
  };

  const applyRejsonState = (
    nextDecodeAll: boolean,
    nextDecoded: ReadonlySet<string>,
    nextRaw: ReadonlySet<string>
  ) => {
    if (!analyzed || analyzed.baseParsed === null) return;
    setRejsonDecodeAll(nextDecodeAll);
    setRejsonDecodedPaths(nextDecoded);
    setRejsonRawPaths(nextRaw);
    const rendered = renderRejsonAnnotated(analyzed.baseParsed, {
      decodeAll: nextDecodeAll,
      decodedPaths: nextDecoded,
      rawPaths: nextRaw
    });
    pushDraft(rendered.text, 0);
  };

  const handleToggleRejson = () => {
    if (rejsonActive) {
      setRejsonDecodeAll(false);
      setRejsonDecodedPaths(new Set());
      setRejsonRawPaths(new Set());
      pushDraft(defaultFormattedText, 0);
      return;
    }
    if (analyzed && analyzed.baseParsed !== null) {
      applyRejsonState(true, new Set(), new Set());
      return;
    }
    const target = liveAnalyzed?.rejsonValue ?? analyzed?.rejsonValue;
    if (target !== null && target !== undefined) {
      try {
        pushDraft(JSON.stringify(target, null, 2), 0);
      } catch {
        // ignore unserializable
      }
    }
  };

  const handleToggleRejsonPath = (path: string, currentState: 'decoded' | 'raw') => {
    if (!analyzed || analyzed.baseParsed === null) return;
    if (rejsonDecodeAll) {
      const nextRaw = new Set(rejsonRawPaths);
      if (currentState === 'decoded') nextRaw.add(path);
      else nextRaw.delete(path);
      applyRejsonState(true, rejsonDecodedPaths, nextRaw);
      return;
    }
    const nextDecoded = new Set(rejsonDecodedPaths);
    if (currentState === 'decoded') nextDecoded.delete(path);
    else nextDecoded.add(path);
    applyRejsonState(false, nextDecoded, rejsonRawPaths);
  };

  const toggleFoldLine = (lineIdx: number) => {
    setFoldedLines((prev) => {
      const next = new Set(prev);
      if (next.has(lineIdx)) next.delete(lineIdx);
      else next.add(lineIdx);
      return next;
    });
  };

  const handleCollapseAll = () => {
    let targetRanges = foldRanges;
    // If single-line JSON or SSE JSON has no line breaks yet, format first so its blocks can fold!
    if (targetRanges.size === 0 && canFormat) {
      const res = formatSmartBody(draft);
      if (!res.ok) return;
      const formattedLines = res.formatted.split('\n');
      targetRanges = computeFoldRanges(formattedLines);
      setUndoStack((prev) => [...prev.slice(-24), draft]);
      setDraft(res.formatted);
    }
    if (targetRanges.size === 0) return;
    // Fold nested blocks (depth >= 1) if present, else fold root
    const nestedStarts = [...targetRanges.keys()].filter((ln) => ln > 0);
    setFoldedLines(new Set(nestedStarts.length > 0 ? nestedStarts : [...targetRanges.keys()]));
  };

  const handleExpandAll = () => {
    setFoldedLines(new Set());
  };

  const handleSaveMock = async () => {
    if (!onSaveDirectMock) return;
    setSavingMock(true);
    setDraftError(null);
    try {
      const parsedStatus = Math.max(100, Math.min(599, Number(mockStatus) || defaultStatus || 200));
      await onSaveDirectMock({ body: encodeDraftForMock(draft), status: parsedStatus });
      setSavedMock(true);
      window.setTimeout(() => setSavedMock(false), 2000);
    } catch (err) {
      setDraftError(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingMock(false);
    }
  };

  const handleVimCommandSubmit = () => {
    const cmd = vimCmdText.trim();
    setVimCmdOpen(false);
    setVimCmdText('');
    if (cmd === 'w' || cmd === 'wq') {
      void handleSaveMock();
    } else if (cmd === 'fmt' || cmd === 'format' || cmd === 'beauty') {
      handleFormat();
    } else if (cmd === 'e!' || cmd === 'revert') {
      handleRevert();
    } else if (cmd === 'wrap' || cmd === 'set wrap') {
      setWordWrap(true);
    } else if (cmd === 'nowrap' || cmd === 'set nowrap') {
      setWordWrap(false);
    } else if (cmd === 'nu' || cmd === 'number' || cmd === 'set nu') {
      setShowLineNumbers(true);
    } else if (cmd === 'nonu' || cmd === 'nonumber' || cmd === 'set nonu') {
      setShowLineNumbers(false);
    } else if (cmd === 'q') {
      textareaRef.current?.blur();
      return;
    }
    textareaRef.current?.focus();
  };

  const jumpToSearchMatch = (query: string, direction: 1 | -1, fromPos?: number) => {
    const needle = query.trim().toLowerCase();
    if (!needle) return;
    const hay = draft.toLowerCase();
    const cur = fromPos ?? textareaRef.current?.selectionStart ?? 0;
    let found = -1;
    if (direction === 1) {
      found = hay.indexOf(needle, cur + 1);
      if (found === -1) found = hay.indexOf(needle, 0);
    } else {
      found = cur > 0 ? hay.lastIndexOf(needle, cur - 1) : -1;
      if (found === -1) found = hay.lastIndexOf(needle);
    }
    if (found >= 0) {
      setTextareaSelection(found);
    }
  };

  const handleVimSearchSubmit = () => {
    const q = vimSearchText.trim();
    setVimSearchOpen(false);
    if (q) {
      setVimLastSearch(q);
      const cur = textareaRef.current?.selectionStart ?? 0;
      jumpToSearchMatch(q, 1, Math.max(-1, cur - 1));
    }
    textareaRef.current?.focus();
  };

  const handleEditorKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (!vimEnabled || !editable) return;
    const el = e.currentTarget;
    const pos = el.selectionStart ?? 0;

    if (vimState === 'INSERT') {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setVimState('NORMAL');
        setVimPendingOp('');
        setTextareaSelection(Math.max(0, pos - 1));
      }
      return;
    }

    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const key = e.key;
    if (key === 'Shift' || key === 'Control' || key === 'Alt' || key === 'Meta' || key === 'Tab') return;

    e.preventDefault();
    e.stopPropagation();
    const bounds = getLineBounds(draft, pos);

    if (key === 'Escape') {
      setVimPendingOp('');
      setVimCmdOpen(false);
      setVimSearchOpen(false);
      return;
    }

    if (vimPendingOp === 'd') {
      setVimPendingOp('');
      if (key === 'd') {
        const lineText = draft.slice(bounds.start, bounds.end);
        setVimYank(lineText);
        const removeStart = bounds.start > 0 && bounds.end === draft.length ? bounds.start - 1 : bounds.start;
        const removeEnd = bounds.end < draft.length ? bounds.end + 1 : bounds.end;
        pushDraft(draft.slice(0, removeStart) + draft.slice(removeEnd), Math.min(bounds.start, draft.length));
      }
      return;
    }

    if (vimPendingOp === 'y') {
      setVimPendingOp('');
      if (key === 'y') {
        setVimYank(draft.slice(bounds.start, bounds.end));
      }
      return;
    }

    if (vimPendingOp === 'g') {
      setVimPendingOp('');
      if (key === 'g') setTextareaSelection(0);
      return;
    }

    switch (key) {
      case 'h':
      case 'ArrowLeft':
        setTextareaSelection(Math.max(0, pos - 1));
        return;
      case 'l':
      case 'ArrowRight':
        setTextareaSelection(Math.min(draft.length, pos + 1));
        return;
      case 'j':
      case 'ArrowDown': {
        if (bounds.end >= draft.length) return;
        const nextLineStart = bounds.end + 1;
        const nextBounds = getLineBounds(draft, nextLineStart);
        const colOffset = pos - bounds.start;
        setTextareaSelection(Math.min(nextBounds.end, nextLineStart + colOffset));
        return;
      }
      case 'k':
      case 'ArrowUp': {
        if (bounds.start === 0) return;
        const prevLineEnd = bounds.start - 1;
        const prevBounds = getLineBounds(draft, prevLineEnd);
        const colOffset = pos - bounds.start;
        setTextareaSelection(Math.min(prevBounds.end, prevBounds.start + colOffset));
        return;
      }
      case '0':
        setTextareaSelection(bounds.start);
        return;
      case '$':
        setTextareaSelection(bounds.end);
        return;
      case 'w': {
        const rest = draft.slice(pos);
        const m = /^\S*\s*/.exec(rest);
        setTextareaSelection(Math.min(draft.length, pos + Math.max(1, m?.[0].length ?? 1)));
        return;
      }
      case 'b': {
        const before = draft.slice(0, pos);
        const m = /\S+\s*$/.exec(before);
        setTextareaSelection(Math.max(0, pos - Math.max(1, m?.[0].length ?? 1)));
        return;
      }
      case 'g':
        setVimPendingOp('g');
        return;
      case 'G':
        setTextareaSelection(draft.length);
        return;
      case 'i':
        setVimState('INSERT');
        return;
      case 'a':
        setVimState('INSERT');
        setTextareaSelection(Math.min(draft.length, pos + 1));
        return;
      case 'I':
        setVimState('INSERT');
        setTextareaSelection(bounds.start);
        return;
      case 'A':
        setVimState('INSERT');
        setTextareaSelection(bounds.end);
        return;
      case 'o':
        setVimState('INSERT');
        pushDraft(`${draft.slice(0, bounds.end)}\n${draft.slice(bounds.end)}`, bounds.end + 1);
        return;
      case 'O':
        setVimState('INSERT');
        pushDraft(`${draft.slice(0, bounds.start)}\n${draft.slice(bounds.start)}`, bounds.start);
        return;
      case 'x':
        if (pos < draft.length) {
          pushDraft(draft.slice(0, pos) + draft.slice(pos + 1), pos);
        }
        return;
      case 'd':
        setVimPendingOp('d');
        return;
      case 'y':
        setVimPendingOp('y');
        return;
      case 'p':
        if (vimYank) {
          pushDraft(`${draft.slice(0, bounds.end)}\n${vimYank}${draft.slice(bounds.end)}`, bounds.end + 1);
        }
        return;
      case 'u': {
        if (undoStack.length > 0) {
          const prev = undoStack[undoStack.length - 1]!;
          setUndoStack((s) => s.slice(0, -1));
          setDraft(prev);
        }
        return;
      }
      case ':': {
        setVimSearchOpen(false);
        setVimCmdOpen(true);
        setVimCmdText('');
        return;
      }
      case '/': {
        setVimCmdOpen(false);
        setVimSearchOpen(true);
        setVimSearchText('');
        return;
      }
      case 'n': {
        if (vimLastSearch) jumpToSearchMatch(vimLastSearch, 1, pos);
        return;
      }
      case 'N': {
        if (vimLastSearch) jumpToSearchMatch(vimLastSearch, -1, pos);
        return;
      }
      default:
        return;
    }
  };

  // Compute visible line descriptors when 1 or more blocks are folded
  const foldedDisplayLines = useMemo(() => {
    if (!hasAnyFolded) return null;
    const out: { readonly lineIdx: number; readonly text: string; readonly foldedEnd?: number }[] = [];
    let i = 0;
    while (i < lines.length) {
      const end = foldRanges.get(i);
      if (end !== undefined && foldedLines.has(i)) {
        out.push({ lineIdx: i, text: lines[i]!, foldedEnd: end });
        i = end + 1;
      } else {
        out.push({ lineIdx: i, text: lines[i]! });
        i += 1;
      }
    }
    return out;
  }, [hasAnyFolded, lines, foldRanges, foldedLines]);

  if (!body && !editable) {
    return (
      <div className="flex flex-col gap-1">
        <h3 className="text-xs font-semibold text-foreground">{title}</h3>
        <p className="text-xs text-muted-foreground">{messages.noBody}</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2" data-testid={`body-viewer-${editable ? 'response' : 'request'}`}>
      {/* Header Row: Title + Size + Decoded Badges + Direct Action Toolbar (Zero redundant mode buttons!) */}
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <h3 className="text-xs font-semibold text-foreground">{title}</h3>
          {analyzed?.protobufObj && (
            <Badge variant="secondary" className="h-5 px-1.5 text-[10px] text-primary">
              {messages.bodyDecodedProtobuf}
            </Badge>
          )}
          {((analyzed && analyzed.rejsonCount > 0) || (liveAnalyzed && liveAnalyzed.rejsonCount > 0)) && (
            <button
              type="button"
              data-testid="rejson-toggle-btn"
              onClick={handleToggleRejson}
              className={cn(
                'inline-flex h-5 items-center gap-1 rounded-full border px-2 text-[10px] font-medium transition-colors',
                rejsonActive
                  ? 'border-mutation/60 bg-mutation/15 text-mutation'
                  : 'border-border bg-muted text-muted-foreground hover:text-foreground'
              )}
            >
              <Wand2Icon className="size-2.5" />
              {messages.bodyRejsonLabel} (+{analyzed?.rejsonCount || liveAnalyzed?.rejsonCount})
            </button>
          )}
          {body && (
            <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
              {body.byteLength.toLocaleString()} B{body.truncated ? ' (truncated)' : ''}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1">
          {canBeautify ? (
            <Button
              size="xs"
              variant="outline"
              data-testid="body-format-btn"
              onClick={handleFormat}
            >
              <Wand2Icon data-icon="inline-start" />
              {messages.bodyFormat}
            </Button>
          ) : canRevert ? (
            <Button
              size="xs"
              variant="outline"
              data-testid="body-revert-btn"
              onClick={handleRevert}
            >
              <RotateCcwIcon data-icon="inline-start" />
              {messages.bodyRevert}
            </Button>
          ) : null}

          {(foldRanges.size > 0 || canFormat) && (
            <>
              <Button
                size="icon-xs"
                variant="ghost"
                title={messages.bodyExpandAll}
                aria-label={messages.bodyExpandAll}
                data-testid="body-expand-all-btn"
                onClick={handleExpandAll}
              >
                <ChevronsUpDownIcon />
              </Button>
              <Button
                size="icon-xs"
                variant="ghost"
                title={messages.bodyCollapseAll}
                aria-label={messages.bodyCollapseAll}
                data-testid="body-collapse-all-btn"
                onClick={handleCollapseAll}
              >
                <ChevronsDownUpIcon />
              </Button>
            </>
          )}

          <Button
            size="xs"
            variant={wordWrap ? 'secondary' : 'ghost'}
            aria-pressed={wordWrap}
            data-testid="body-wrap-toggle-btn"
            title={messages.bodyWrap}
            onClick={() => setWordWrap((w) => !w)}
          >
            <WrapTextIcon data-icon="inline-start" />
            {messages.bodyWrap}
          </Button>

          <Button
            size="xs"
            variant={showLineNumbers ? 'secondary' : 'ghost'}
            aria-pressed={showLineNumbers}
            data-testid="body-line-numbers-toggle-btn"
            title={messages.bodyLineNumbers}
            onClick={() => setShowLineNumbers((n) => !n)}
          >
            <HashIcon data-icon="inline-start" />
            {messages.bodyLineNumbers}
          </Button>

          <Button
            size="xs"
            variant="ghost"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(draft);
                setCopied(true);
                window.setTimeout(() => setCopied(false), 1500);
              } catch {
                // ignore
              }
            }}
          >
            {copied ? <CheckIcon data-icon="inline-start" /> : <CopyIcon data-icon="inline-start" />}
            {copied ? messages.bodyCopied : messages.bodyCopy}
          </Button>
        </div>
      </div>

      {/* Inline 1-Click Direct Save to Mock Bar (always available when editing Response Body) */}
      {editable && onSaveDirectMock && !hideInlineMockBar && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-muted/40 px-2.5 py-1.5 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5">
              <span className="text-muted-foreground">{messages.fieldStatus}</span>
              <Input
                type="number"
                aria-label={messages.fieldStatus}
                data-testid="inline-mock-status-input"
                value={mockStatus}
                onChange={(e) => setMockStatus(e.target.value)}
                className="h-6 w-20 bg-background font-mono text-xs"
              />
            </label>
            {rejsonActive && (
              <span
                data-testid="rejson-reencode-hint"
                className="text-[11px] text-mutation"
              >
                {messages.bodyReencodeMockHint}
              </span>
            )}
          </div>
          <Button
            size="xs"
            disabled={savingMock}
            data-testid="inspector-quick-mock-save"
            onClick={() => void handleSaveMock()}
          >
            {savedMock ? <CheckIcon data-icon="inline-start" /> : <SparklesIcon data-icon="inline-start" />}
            {savedMock ? messages.bodySavedToMock : messages.bodySaveToMock}
          </Button>
        </div>
      )}

      {draftError && (
        <p className="rounded-md border border-destructive/40 bg-destructive/10 px-2.5 py-1.5 text-xs text-destructive">
          {draftError}
        </p>
      )}

      {/* ReJSON Per-Field Clickable Tag Bar (toggle any detected field decoded <-> raw independently, inspired by rejson) */}
      {rejsonDoc && rejsonDoc.annotations.length > 0 && (
        <div
          data-testid="rejson-chips-bar"
          className="flex flex-wrap items-center gap-1 rounded-md border bg-muted/40 px-2 py-1.5 text-xs"
        >
          {rejsonDoc.annotations.map((ann) => (
            <button
              key={ann.path}
              type="button"
              data-testid="rejson-chip-btn"
              data-rejson-path={ann.path}
              aria-pressed={ann.state === 'decoded'}
              title={`${ann.path} (${ann.shortCodec})`}
              onClick={() => handleToggleRejsonPath(ann.path, ann.state)}
              className={cn(
                'inline-flex h-5 cursor-pointer items-center gap-1 rounded-full border px-2 font-mono text-[10px] transition-colors',
                rejsonPillClass(ann.shortCodec, ann.state)
              )}
            >
              <span className="max-w-28 truncate">{ann.label}</span>
              <span className="font-semibold opacity-80">{ann.shortCodec}</span>
            </button>
          ))}
        </div>
      )}

      {/* Unified Always-Highlighted, Always-Editable, Gutter-Foldable Code Editor */}
      <div className="flex flex-col overflow-hidden rounded-md border bg-background">
        {foldedDisplayLines ? (
          <div
            data-testid="body-folded-code"
            className="max-h-96 overflow-auto py-1 font-mono text-xs leading-5"
          >
            {foldedDisplayLines.map((item) => {
              const hasFold = foldRanges.has(item.lineIdx);
              const isFolded = item.foldedEnd !== undefined;
              const hiddenCount = isFolded ? item.foldedEnd - item.lineIdx : 0;
              const closeLine = isFolded ? (lines[item.foldedEnd]?.trim() ?? '') : '';
              const lineAnn = inlineAnnByLine.get(item.lineIdx);
              const depth = strataDepthByLine.get(item.lineIdx) ?? 0;

              return (
                <div
                  key={item.lineIdx}
                  className={cn('relative flex items-start px-1.5 hover:bg-muted/30', strataLineClass(depth))}
                >
                  {(showLineNumbers || foldRanges.size > 0) && (
                    <span
                      className={cn(
                        'flex shrink-0 items-center justify-end gap-0.5 pr-1.5 text-[10px] text-muted-foreground/70 select-none tabular-nums',
                        showLineNumbers ? 'w-10' : 'w-5'
                      )}
                    >
                      {showLineNumbers && <span data-testid="editor-line-number">{item.lineIdx + 1}</span>}
                      {hasFold ? (
                        <button
                          type="button"
                          data-testid={`fold-toggle-line-${item.lineIdx}`}
                          aria-expanded={!isFolded}
                          onClick={() => toggleFoldLine(item.lineIdx)}
                          className="inline-flex size-4 items-center justify-center rounded hover:bg-muted text-muted-foreground hover:text-foreground"
                        >
                          {isFolded ? <ChevronRightIcon className="size-3" /> : <ChevronDownIcon className="size-3" />}
                        </button>
                      ) : (
                        <span className="inline-block w-4" />
                      )}
                    </span>
                  )}
                  <div
                    className={cn(
                      'min-w-0 flex-1 cursor-text',
                      wordWrap ? 'whitespace-pre-wrap break-words' : 'whitespace-pre'
                    )}
                    onClick={() => {
                      if (editable && !isFolded) {
                        setFoldedLines(new Set());
                        window.setTimeout(() => textareaRef.current?.focus(), 0);
                      }
                    }}
                  >
                    {renderLineContent(item.text, item.lineIdx, true)}
                    {isFolded && (
                      <button
                        type="button"
                        data-testid={`fold-pill-line-${item.lineIdx}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleFoldLine(item.lineIdx);
                        }}
                        className="mx-1 inline-flex items-center rounded bg-muted px-1.5 py-0 text-[10px] text-muted-foreground hover:bg-primary/15 hover:text-primary"
                      >
                        … {hiddenCount} lines {closeLine}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : wordWrap ? (
          /* Word-Wrap Mode: Inline pills sit right after `"key": ` (stable x-position) when browsing; exact caret alignment when focused */
          <div className="relative h-72 w-full overflow-hidden">
            <div
              ref={highlightBackdropRef}
              data-testid="body-highlighted-code"
              onClick={() => {
                if (editable && !editorFocused) {
                  textareaRef.current?.focus();
                }
              }}
              className={cn(
                'absolute inset-0 font-mono text-xs leading-5 text-foreground',
                editorFocused ? 'pointer-events-none overflow-hidden' : 'z-20 cursor-text overflow-y-auto overflow-x-hidden'
              )}
            >
              <div className="py-2.5">
                {draft ? (
                  lines.map((line, idx) => {
                    const foldable = foldRanges.has(idx);
                    const showGutter = showLineNumbers || foldRanges.size > 0;
                    const lineAnn = inlineAnnByLine.get(idx);
                    const depth = strataDepthByLine.get(idx) ?? 0;
                    return (
                      <div key={idx} className={cn('relative flex min-h-5 items-start', strataLineClass(depth))}>
                        {showGutter && (
                          <span
                            className={cn(
                              'relative z-30 flex shrink-0 items-center justify-end gap-0.5 border-r bg-muted/25 pr-1 text-[10px] leading-5 text-muted-foreground/70 select-none tabular-nums',
                              showLineNumbers ? 'w-11' : 'w-5'
                            )}
                          >
                            {showLineNumbers && <span data-testid="editor-line-number">{idx + 1}</span>}
                            {foldable ? (
                              <button
                                type="button"
                                data-testid={`fold-toggle-line-${idx}`}
                                aria-expanded={true}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleFoldLine(idx);
                                }}
                                className="inline-flex size-3.5 items-center justify-center rounded hover:bg-muted text-muted-foreground hover:text-foreground"
                              >
                                <ChevronDownIcon className="size-3" />
                              </button>
                            ) : (
                              <span className="inline-block w-3.5" />
                            )}
                          </span>
                        )}
                        <div className="min-w-0 flex-1 px-2.5 whitespace-pre-wrap break-words">
                          {renderLineContent(
                            line,
                            idx,
                            !editorFocused,
                            editorFocused && vimEnabled && vimState === 'NORMAL'
                          )}
                        </div>
                        {editorFocused && lineAnn && renderInlineCodecPill(lineAnn, true)}
                      </div>
                    );
                  })
                ) : (
                  <div className="px-2.5 text-muted-foreground">{messages.noBody}</div>
                )}
              </div>
            </div>

            {editable && (
              <textarea
                ref={textareaRef}
                data-testid="body-editor-textarea"
                data-vim-mode={vimEnabled ? vimState : 'OFF'}
                aria-label={title}
                value={draft}
                style={{
                  left: showLineNumbers ? '44px' : foldRanges.size > 0 ? '20px' : '0px'
                }}
                onFocus={(e) => {
                  setEditorFocused(true);
                  const pos = e.currentTarget.selectionStart ?? 0;
                  const info = getLineBounds(e.currentTarget.value, pos);
                  setCursorInfo({ line: info.line, col: info.col, pos });
                }}
                onBlur={() => setEditorFocused(false)}
                onScroll={(e) => {
                  if (highlightBackdropRef.current) {
                    highlightBackdropRef.current.scrollTop = e.currentTarget.scrollTop;
                  }
                }}
                onChange={(e) => {
                  if (!vimEnabled || vimState === 'INSERT') {
                    setDraft(e.target.value);
                    setDraftError(null);
                  }
                }}
                onClick={(e) => {
                  const pos = e.currentTarget.selectionStart ?? 0;
                  const info = getLineBounds(e.currentTarget.value, pos);
                  setCursorInfo({ line: info.line, col: info.col, pos });
                }}
                onKeyUp={(e) => {
                  const pos = e.currentTarget.selectionStart ?? 0;
                  const info = getLineBounds(e.currentTarget.value, pos);
                  setCursorInfo({ line: info.line, col: info.col, pos });
                }}
                onKeyDown={handleEditorKeyDown}
                spellCheck={false}
                wrap="soft"
                className={cn(
                  'absolute top-0 right-0 bottom-0 resize-none overflow-y-auto overflow-x-hidden bg-transparent p-2.5 font-mono text-xs leading-5 whitespace-pre-wrap break-words text-transparent outline-none selection:bg-primary/25',
                  vimEnabled && vimState === 'NORMAL' ? 'caret-transparent' : 'caret-foreground',
                  editorFocused ? 'z-20 pointer-events-auto' : 'z-10 pointer-events-none'
                )}
              />
            )}
          </div>
        ) : (
          /* No-Wrap Mode: Pinned line-number gutter + horizontal scrolling highlighted code */
          <div className="relative flex h-72 w-full overflow-hidden">
            {(showLineNumbers || foldRanges.size > 0) && (
              <div
                ref={gutterRef}
                className={cn(
                  'shrink-0 overflow-hidden border-r bg-muted/25 py-2.5 pr-1 text-right font-mono text-[10px] leading-5 text-muted-foreground/70 select-none tabular-nums',
                  showLineNumbers ? 'w-11' : 'w-5'
                )}
              >
                {lines.map((_, idx) => {
                  const foldable = foldRanges.has(idx);
                  return (
                    <div key={idx} className="flex h-5 items-center justify-end gap-0.5">
                      {showLineNumbers && <span data-testid="editor-line-number">{idx + 1}</span>}
                      {foldable ? (
                        <button
                          type="button"
                          data-testid={`fold-toggle-line-${idx}`}
                          aria-expanded={true}
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleFoldLine(idx);
                          }}
                          className="inline-flex size-3.5 items-center justify-center rounded hover:bg-muted text-muted-foreground hover:text-foreground"
                        >
                          <ChevronDownIcon className="size-3" />
                        </button>
                      ) : (
                        <span className="inline-block w-3.5" />
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            <div className="relative min-w-0 flex-1 overflow-hidden">
              <div
                ref={highlightBackdropRef}
                data-testid="body-highlighted-code"
                onClick={() => {
                  if (editable && !editorFocused) {
                    textareaRef.current?.focus();
                  }
                }}
                className={cn(
                  'absolute inset-0 p-2.5 font-mono text-xs leading-5 whitespace-pre text-foreground',
                  editorFocused ? 'pointer-events-none overflow-hidden' : 'z-20 cursor-text overflow-auto'
                )}
              >
                {draft ? (
                  lines.map((line, idx) => {
                    const lineAnn = inlineAnnByLine.get(idx);
                    const depth = strataDepthByLine.get(idx) ?? 0;
                    return (
                      <div key={idx} className={cn('relative min-h-5', strataLineClass(depth))}>
                        {renderLineContent(
                          line,
                          idx,
                          !editorFocused,
                          editorFocused && vimEnabled && vimState === 'NORMAL'
                        )}
                        {editorFocused && lineAnn && renderInlineCodecPill(lineAnn, true)}
                      </div>
                    );
                  })
                ) : (
                  <span className="text-muted-foreground">{messages.noBody}</span>
                )}
              </div>

              {editable && (
                <textarea
                  ref={textareaRef}
                  data-testid="body-editor-textarea"
                  data-vim-mode={vimEnabled ? vimState : 'OFF'}
                  aria-label={title}
                  value={draft}
                  onFocus={(e) => {
                    setEditorFocused(true);
                    const pos = e.currentTarget.selectionStart ?? 0;
                    const info = getLineBounds(e.currentTarget.value, pos);
                    setCursorInfo({ line: info.line, col: info.col, pos });
                  }}
                  onBlur={() => setEditorFocused(false)}
                  onScroll={(e) => {
                    const top = e.currentTarget.scrollTop;
                    const left = e.currentTarget.scrollLeft;
                    if (highlightBackdropRef.current) {
                      highlightBackdropRef.current.scrollTop = top;
                      highlightBackdropRef.current.scrollLeft = left;
                    }
                    if (gutterRef.current) {
                      gutterRef.current.scrollTop = top;
                    }
                  }}
                  onChange={(e) => {
                    if (!vimEnabled || vimState === 'INSERT') {
                      setDraft(e.target.value);
                      setDraftError(null);
                    }
                  }}
                  onClick={(e) => {
                    const pos = e.currentTarget.selectionStart ?? 0;
                    const info = getLineBounds(e.currentTarget.value, pos);
                    setCursorInfo({ line: info.line, col: info.col, pos });
                  }}
                  onKeyUp={(e) => {
                    const pos = e.currentTarget.selectionStart ?? 0;
                    const info = getLineBounds(e.currentTarget.value, pos);
                    setCursorInfo({ line: info.line, col: info.col, pos });
                  }}
                  onKeyDown={handleEditorKeyDown}
                  spellCheck={false}
                  wrap="off"
                  className={cn(
                    'relative size-full resize-none overflow-auto bg-transparent p-2.5 font-mono text-xs leading-5 whitespace-pre text-transparent outline-none selection:bg-primary/25',
                    vimEnabled && vimState === 'NORMAL' ? 'caret-transparent' : 'caret-foreground',
                    editorFocused ? 'z-20 pointer-events-auto' : 'z-10 pointer-events-none'
                  )}
                />
              )}
            </div>
          </div>
        )}

        {editable && vimEnabled && (
          <div
            data-testid="vim-status-bar"
            className="flex items-center justify-between gap-2 border-t bg-muted/70 px-2.5 py-1 font-mono text-[11px]"
          >
            {vimCmdOpen ? (
              <form
                className="flex flex-1 items-center gap-1"
                onSubmit={(e) => {
                  e.preventDefault();
                  handleVimCommandSubmit();
                }}
              >
                <span className="font-bold text-primary">:</span>
                <input
                  autoFocus
                  data-testid="vim-command-input"
                  value={vimCmdText}
                  onChange={(e) => setVimCmdText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      e.preventDefault();
                      e.stopPropagation();
                      setVimCmdOpen(false);
                      textareaRef.current?.focus();
                    }
                  }}
                  placeholder="w | fmt | revert | wrap | nu | q"
                  className="flex-1 bg-transparent outline-none"
                />
              </form>
            ) : vimSearchOpen ? (
              <form
                className="flex flex-1 items-center gap-1"
                onSubmit={(e) => {
                  e.preventDefault();
                  handleVimSearchSubmit();
                }}
              >
                <span className="font-bold text-primary">/</span>
                <input
                  autoFocus
                  data-testid="vim-search-input"
                  value={vimSearchText}
                  onChange={(e) => setVimSearchText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      e.preventDefault();
                      e.stopPropagation();
                      setVimSearchOpen(false);
                      textareaRef.current?.focus();
                    }
                  }}
                  placeholder={messages.vimSearchPlaceholder}
                  className="flex-1 bg-transparent outline-none"
                />
              </form>
            ) : (
              <span
                data-testid="vim-mode-badge"
                className={cn(
                  'font-semibold',
                  vimState === 'INSERT' ? 'text-status-ok' : 'text-primary'
                )}
              >
                -- {vimState} --{vimPendingOp ? ` (${vimPendingOp})` : ''}
                {vimLastSearch ? `  /${vimLastSearch}` : ''}
              </span>
            )}
            <span className="text-muted-foreground tabular-nums">
              Ln {cursorInfo.line}, Col {cursorInfo.col}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
