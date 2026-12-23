import { useEffect, useMemo, useRef, useState } from 'react';
import {
  decodeBase64ToBytes,
  decodeProtobufSchemaless,
  deepDecodeJson,
  protobufFieldsToObject,
  tryDecodeBase64Text,
  type BodySnapshot,
  type RejsonKind
} from '@proxybro/core';
import {
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  ChevronsDownUpIcon,
  ChevronsUpDownIcon,
  CopyIcon,
  PencilIcon,
  SparklesIcon,
  TerminalIcon,
  Wand2Icon
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { AppMessages } from '@/i18n/messages';
import { cn } from '@/lib/utils';

interface BodyViewerEditorProps {
  readonly title: string;
  readonly body?: BodySnapshot;
  readonly editable?: boolean;
  readonly defaultStatus?: number;
  readonly messages: AppMessages;
  readonly onSaveDirectMock?: (params: { readonly body: string; readonly status: number }) => Promise<void>;
}

type ViewMode = 'tree' | 'pretty' | 'raw' | 'edit';
type VimState = 'NORMAL' | 'INSERT';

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

/**
 * Tokenizes pretty-printed JSON into syntax-highlighted spans synchronously.
 */
function HighlightedJsonCode({ text }: { text: string }) {
  const tokens = useMemo(() => {
    const regex =
      /("(?:\\u[0-9a-fA-F]{4}|\\[^u]|[^\\"])*"(?:\s*:)?|\b(?:true|false|null)\b|-?\d+(?:\.\d*)?(?:[eE][+-]?\d+)?)/g;
    const parts: { text: string; kind: 'plain' | 'key' | 'string' | 'number' | 'boolean' | 'null' }[] = [];
    let last = 0;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(text)) !== null) {
      if (match.index > last) {
        parts.push({ text: text.slice(last, match.index), kind: 'plain' });
      }
      const raw = match[0]!;
      let kind: 'key' | 'string' | 'number' | 'boolean' | 'null' = 'number';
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
    if (last < text.length) {
      parts.push({ text: text.slice(last), kind: 'plain' });
    }
    return parts;
  }, [text]);

  return (
    <pre
      data-testid="body-highlighted-code"
      className="max-h-96 overflow-auto rounded-md border bg-background p-2.5 font-mono text-xs leading-5 whitespace-pre-wrap break-words"
    >
      {tokens.map((tok, i) => {
        if (tok.kind === 'plain') return <span key={i}>{tok.text}</span>;
        const cls =
          tok.kind === 'key'
            ? 'text-primary font-medium'
            : tok.kind === 'string'
              ? 'text-status-ok'
              : tok.kind === 'number'
                ? 'text-status-warn'
                : tok.kind === 'boolean'
                  ? 'text-mutation font-medium'
                  : 'text-muted-foreground italic';
        return (
          <span key={i} className={cls}>
            {tok.text}
          </span>
        );
      })}
    </pre>
  );
}

function JsonTreeNode({
  name,
  value,
  depth,
  collapseSignal,
  expandAll
}: {
  name?: string;
  value: unknown;
  depth: number;
  collapseSignal: number;
  expandAll: boolean;
}) {
  const isContainer = value !== null && typeof value === 'object';
  const [expanded, setExpanded] = useState(depth < 3);

  useEffect(() => {
    if (collapseSignal > 0) {
      setExpanded(expandAll);
    }
  }, [collapseSignal, expandAll]);

  if (!isContainer) {
    let valEl: React.ReactNode;
    if (typeof value === 'string') {
      valEl = <span className="break-all text-status-ok">{JSON.stringify(value)}</span>;
    } else if (typeof value === 'number') {
      valEl = <span className="text-status-warn tabular-nums">{String(value)}</span>;
    } else if (typeof value === 'boolean') {
      valEl = <span className="font-medium text-mutation">{String(value)}</span>;
    } else {
      valEl = <span className="italic text-muted-foreground">null</span>;
    }
    return (
      <div className="flex items-start gap-1 py-0.5 leading-5">
        {name !== undefined && <span className="shrink-0 font-medium text-primary">{name}:</span>}
        {valEl}
      </div>
    );
  }

  const isArr = Array.isArray(value);
  const entries = isArr
    ? (value as unknown[]).map((v, i) => [String(i), v] as const)
    : Object.entries(value as Record<string, unknown>);
  const rejsonTag = !isArr && typeof (value as Record<string, unknown>).__rejson === 'string'
    ? String((value as Record<string, unknown>).__rejson)
    : null;
  const openBracket = isArr ? '[' : '{';
  const closeBracket = isArr ? ']' : '}';
  const summary = isArr ? `${entries.length} items` : `${entries.length} keys`;

  return (
    <div className="flex flex-col">
      <div className="flex items-center gap-1 py-0.5 leading-5">
        <button
          type="button"
          data-testid={`tree-toggle-${name ?? 'root'}`}
          aria-expanded={expanded}
          onClick={() => setExpanded((e) => !e)}
          className="inline-flex size-4 shrink-0 items-center justify-center rounded-xs text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          {expanded ? <ChevronDownIcon className="size-3" /> : <ChevronRightIcon className="size-3" />}
        </button>
        {name !== undefined && <span className="font-medium text-primary">{name}:</span>}
        {rejsonTag && (
          <Badge variant="secondary" className="h-4 px-1 text-[10px] text-mutation">
            {rejsonTag}
          </Badge>
        )}
        <span className="text-muted-foreground">{openBracket}</span>
        {!expanded && (
          <button
            type="button"
            onClick={() => setExpanded(true)}
            className="rounded-xs bg-muted px-1 text-[11px] text-muted-foreground hover:text-foreground"
          >
            {summary}
          </button>
        )}
        {!expanded && <span className="text-muted-foreground">{closeBracket}</span>}
      </div>

      {expanded && (
        <div className="ml-3 border-l border-border/70 pl-2.5">
          {entries.map(([k, v]) => (
            <JsonTreeNode
              key={k}
              name={isArr ? `[${k}]` : k}
              value={v}
              depth={depth + 1}
              collapseSignal={collapseSignal}
              expandAll={expandAll}
            />
          ))}
        </div>
      )}
      {expanded && <div className="pl-5 text-muted-foreground">{closeBracket}</div>}
    </div>
  );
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

export function BodyViewerEditor({
  title,
  body,
  editable = false,
  defaultStatus = 200,
  messages,
  onSaveDirectMock
}: BodyViewerEditorProps) {
  const analyzed = useMemo(() => (body ? analyzeBody(body) : null), [body]);
  const hasStructured = Boolean(analyzed && (analyzed.rejsonValue !== null || analyzed.baseParsed !== null));

  const [mode, setMode] = useState<ViewMode>(hasStructured ? 'tree' : 'pretty');
  const [rejsonEnabled, setRejsonEnabled] = useState(true);
  const [collapseSignal, setCollapseSignal] = useState(0);
  const [expandAll, setExpandAll] = useState(true);
  const [copied, setCopied] = useState(false);

  // Direct editor + Vim Mode + 1-click Mock state
  const [draft, setDraft] = useState('');
  const [mockStatus, setMockStatus] = useState(String(defaultStatus));
  const [draftError, setDraftError] = useState<string | null>(null);
  const [savingMock, setSavingMock] = useState(false);
  const [savedMock, setSavedMock] = useState(false);

  const [vimEnabled, setVimEnabled] = useState(false);
  const [vimState, setVimState] = useState<VimState>('NORMAL');
  const [vimPendingOp, setVimPendingOp] = useState<string>('');
  const [vimYank, setVimYank] = useState<string>('');
  const [vimCmdOpen, setVimCmdOpen] = useState(false);
  const [vimCmdText, setVimCmdText] = useState('');
  const [undoStack, setUndoStack] = useState<string[]>([]);
  const [cursorInfo, setCursorInfo] = useState({ line: 1, col: 1 });
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const activeData = useMemo(() => {
    if (!analyzed) return null;
    if (rejsonEnabled && analyzed.rejsonValue !== null) return analyzed.rejsonValue;
    return analyzed.baseParsed;
  }, [analyzed, rejsonEnabled]);

  const prettyText = useMemo(() => {
    if (!analyzed) return '';
    if (activeData !== null) {
      try {
        return JSON.stringify(activeData, null, 2);
      } catch {
        return analyzed.rawText;
      }
    }
    return analyzed.base64Text ?? analyzed.rawText;
  }, [analyzed, activeData]);

  // Reset editor draft & default mode when switching to a different record body
  useEffect(() => {
    setMode(hasStructured ? 'tree' : 'pretty');
    setDraft(prettyText || body?.content || '');
    setMockStatus(String(defaultStatus));
    setDraftError(null);
    setSavedMock(false);
    setUndoStack([]);
    setVimState('NORMAL');
    setVimPendingOp('');
    setVimCmdOpen(false);
  }, [body, defaultStatus, hasStructured, prettyText]);

  const setTextareaSelection = (pos: number) => {
    const el = textareaRef.current;
    if (!el) return;
    const clamped = Math.max(0, Math.min(el.value.length, pos));
    el.setSelectionRange(clamped, clamped);
    const info = getLineBounds(el.value, clamped);
    setCursorInfo({ line: info.line, col: info.col });
  };

  const pushDraft = (next: string, nextCursor?: number) => {
    setUndoStack((prev) => [...prev.slice(-24), draft]);
    setDraft(next);
    setDraftError(null);
    if (nextCursor !== undefined) {
      window.setTimeout(() => setTextareaSelection(nextCursor), 0);
    }
  };

  const handleBeautyFormat = () => {
    try {
      const parsed = JSON.parse(draft) as unknown;
      const formatted = JSON.stringify(parsed, null, 2);
      pushDraft(formatted, 0);
      setDraftError(null);
    } catch (err) {
      setDraftError(`${messages.bodyInvalidJson}${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleSaveMock = async () => {
    if (!onSaveDirectMock) return;
    setSavingMock(true);
    setDraftError(null);
    try {
      const bodyToSave = mode === 'edit' ? draft : prettyText || body?.content || '';
      const parsedStatus = Math.max(100, Math.min(599, Number(mockStatus) || defaultStatus || 200));
      await onSaveDirectMock({ body: bodyToSave, status: parsedStatus });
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
    } else if (cmd === 'fmt' || cmd === 'beauty') {
      handleBeautyFormat();
    }
    textareaRef.current?.focus();
  };

  const handleEditorKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (!vimEnabled) return;
    const el = e.currentTarget;
    const pos = el.selectionStart ?? 0;

    if (vimState === 'INSERT') {
      if (e.key === 'Escape') {
        e.preventDefault();
        setVimState('NORMAL');
        setVimPendingOp('');
        setTextareaSelection(Math.max(0, pos - 1));
      }
      return;
    }

    // NORMAL mode
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'Shift') return;
    e.preventDefault();

    const { start, end } = getLineBounds(draft, pos);

    // Handle two-key operators (dd, yy, gg)
    if (vimPendingOp) {
      const combo = `${vimPendingOp}${e.key}`;
      setVimPendingOp('');
      if (combo === 'dd') {
        const lineContent = draft.slice(start, end);
        setVimYank(lineContent);
        const delStart = start > 0 && end === draft.length ? start - 1 : start;
        const delEnd = end < draft.length ? end + 1 : end;
        const next = draft.slice(0, delStart) + draft.slice(delEnd);
        pushDraft(next, Math.min(delStart, next.length));
        return;
      }
      if (combo === 'yy') {
        setVimYank(draft.slice(start, end));
        return;
      }
      if (combo === 'gg') {
        setTextareaSelection(0);
        return;
      }
      return;
    }

    if (e.key === 'd' || e.key === 'y' || e.key === 'g') {
      setVimPendingOp(e.key);
      return;
    }

    switch (e.key) {
      case 'i':
        setVimState('INSERT');
        return;
      case 'a':
        setVimState('INSERT');
        setTextareaSelection(Math.min(end, pos + 1));
        return;
      case 'I':
        setVimState('INSERT');
        setTextareaSelection(start);
        return;
      case 'A':
        setVimState('INSERT');
        setTextareaSelection(end);
        return;
      case 'o': {
        const next = `${draft.slice(0, end)}\n${draft.slice(end)}`;
        setVimState('INSERT');
        pushDraft(next, end + 1);
        return;
      }
      case 'O': {
        const next = `${draft.slice(0, start)}\n${draft.slice(start)}`;
        setVimState('INSERT');
        pushDraft(next, start);
        return;
      }
      case 'h':
      case 'ArrowLeft':
        setTextareaSelection(Math.max(start, pos - 1));
        return;
      case 'l':
      case 'ArrowRight':
        setTextareaSelection(Math.min(end, pos + 1));
        return;
      case 'j':
      case 'ArrowDown': {
        if (end >= draft.length) return;
        const nextLineStart = end + 1;
        const nextBounds = getLineBounds(draft, nextLineStart);
        const colOffset = pos - start;
        setTextareaSelection(Math.min(nextBounds.end, nextLineStart + colOffset));
        return;
      }
      case 'k':
      case 'ArrowUp': {
        if (start === 0) return;
        const prevBounds = getLineBounds(draft, start - 1);
        const colOffset = pos - start;
        setTextareaSelection(Math.min(prevBounds.end, prevBounds.start + colOffset));
        return;
      }
      case '0':
        setTextareaSelection(start);
        return;
      case '$':
        setTextareaSelection(end);
        return;
      case 'G':
        setTextareaSelection(draft.length);
        return;
      case 'w': {
        const rest = draft.slice(pos);
        const m = /^\S*\s+/.exec(rest);
        setTextareaSelection(m ? pos + m[0].length : draft.length);
        return;
      }
      case 'b': {
        const before = draft.slice(0, pos);
        const m = /\S+\s*$/.exec(before);
        setTextareaSelection(m ? pos - m[0].length : 0);
        return;
      }
      case 'x': {
        if (pos < draft.length && draft[pos] !== '\n') {
          const next = draft.slice(0, pos) + draft.slice(pos + 1);
          pushDraft(next, pos);
        }
        return;
      }
      case 'p': {
        if (vimYank) {
          const next = `${draft.slice(0, end)}\n${vimYank}${draft.slice(end)}`;
          pushDraft(next, end + 1);
        }
        return;
      }
      case 'u': {
        if (undoStack.length > 0) {
          const prev = undoStack[undoStack.length - 1]!;
          setUndoStack((s) => s.slice(0, -1));
          setDraft(prev);
        }
        return;
      }
      case ':': {
        setVimCmdOpen(true);
        setVimCmdText('');
        return;
      }
      default:
        return;
    }
  };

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
      {/* Header Row: Title + Size + Decoded Badges */}
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <h3 className="text-xs font-semibold text-foreground">{title}</h3>
          {analyzed?.protobufObj && (
            <Badge variant="secondary" className="h-5 px-1.5 text-[10px] text-primary">
              {messages.bodyDecodedProtobuf}
            </Badge>
          )}
          {analyzed && analyzed.rejsonCount > 0 && (
            <button
              type="button"
              data-testid="rejson-toggle-btn"
              onClick={() => setRejsonEnabled((v) => !v)}
              className={cn(
                'inline-flex h-5 items-center gap-1 rounded-full border px-2 text-[10px] font-medium transition-colors',
                rejsonEnabled
                  ? 'border-mutation/60 bg-mutation/15 text-mutation'
                  : 'border-border bg-muted text-muted-foreground'
              )}
            >
              <Wand2Icon className="size-2.5" />
              {messages.bodyRejsonLabel} (+{analyzed.rejsonCount})
            </button>
          )}
        </div>
        {body && (
          <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
            {body.byteLength.toLocaleString()} B{body.truncated ? ' (truncated)' : ''}
          </span>
        )}
      </div>

      {/* Mode & Action Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex flex-wrap items-center gap-1">
          {hasStructured && (
            <Button
              size="xs"
              variant={mode === 'tree' ? 'default' : 'outline'}
              onClick={() => setMode('tree')}
            >
              {messages.bodyModeTree}
            </Button>
          )}
          <Button
            size="xs"
            variant={mode === 'pretty' ? 'default' : 'outline'}
            onClick={() => setMode('pretty')}
          >
            {messages.bodyModePretty}
          </Button>
          <Button
            size="xs"
            variant={mode === 'raw' ? 'default' : 'outline'}
            onClick={() => setMode('raw')}
          >
            {messages.bodyModeRaw}
          </Button>
          {editable && (
            <Button
              size="xs"
              variant={mode === 'edit' ? 'default' : 'outline'}
              data-testid="body-edit-mode-btn"
              onClick={() => {
                if (mode !== 'edit' && !draft) setDraft(prettyText || body?.content || '');
                setMode('edit');
              }}
            >
              <PencilIcon data-icon="inline-start" />
              {messages.bodyModeEdit}
            </Button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1">
          {mode === 'tree' && hasStructured && (
            <>
              <Button
                size="icon-xs"
                variant="ghost"
                title={messages.bodyExpandAll}
                aria-label={messages.bodyExpandAll}
                onClick={() => {
                  setExpandAll(true);
                  setCollapseSignal((n) => n + 1);
                }}
              >
                <ChevronsUpDownIcon />
              </Button>
              <Button
                size="icon-xs"
                variant="ghost"
                title={messages.bodyCollapseAll}
                aria-label={messages.bodyCollapseAll}
                onClick={() => {
                  setExpandAll(false);
                  setCollapseSignal((n) => n + 1);
                }}
              >
                <ChevronsDownUpIcon />
              </Button>
            </>
          )}

          {mode === 'edit' && (
            <>
              <Button
                size="xs"
                variant="outline"
                data-testid="body-beauty-btn"
                onClick={handleBeautyFormat}
              >
                <Wand2Icon data-icon="inline-start" />
                {messages.bodyBeauty}
              </Button>
              <Button
                size="xs"
                variant={vimEnabled ? 'default' : 'outline'}
                data-testid="body-vim-toggle-btn"
                onClick={() => {
                  setVimEnabled((v) => {
                    const next = !v;
                    setVimState('NORMAL');
                    setVimPendingOp('');
                    setVimCmdOpen(false);
                    return next;
                  });
                  textareaRef.current?.focus();
                }}
              >
                <TerminalIcon data-icon="inline-start" />
                {messages.bodyVimMode}
              </Button>
            </>
          )}

          <Button
            size="xs"
            variant="ghost"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(mode === 'edit' ? draft : prettyText || body?.content || '');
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

      {/* Inline 1-Click Direct Save to Mock Bar (when editing Response Body) */}
      {editable && mode === 'edit' && onSaveDirectMock && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-muted/40 px-2.5 py-1.5 text-xs">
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

      {/* Body Content Area */}
      {mode === 'tree' && activeData !== null ? (
        <div
          data-testid="body-json-tree"
          className="max-h-96 overflow-auto rounded-md border bg-background p-2.5 font-mono text-xs"
        >
          <JsonTreeNode
            value={activeData}
            depth={0}
            collapseSignal={collapseSignal}
            expandAll={expandAll}
          />
        </div>
      ) : mode === 'pretty' ? (
        body || prettyText ? (
          <HighlightedJsonCode text={prettyText || body?.content || ''} />
        ) : (
          <p className="text-xs text-muted-foreground">{messages.noBody}</p>
        )
      ) : mode === 'raw' ? (
        <pre
          data-testid="body-raw-pre"
          className="max-h-96 overflow-auto rounded-md border bg-background p-2.5 font-mono text-xs whitespace-pre-wrap break-words text-foreground"
        >
          {body?.content || messages.noBody}
        </pre>
      ) : (
        <div className="flex flex-col overflow-hidden rounded-md border bg-background">
          <textarea
            ref={textareaRef}
            data-testid="body-editor-textarea"
            aria-label={title}
            value={draft}
            onChange={(e) => {
              if (!vimEnabled || vimState === 'INSERT') {
                setDraft(e.target.value);
                setDraftError(null);
              }
            }}
            onClick={(e) => {
              const info = getLineBounds(e.currentTarget.value, e.currentTarget.selectionStart ?? 0);
              setCursorInfo({ line: info.line, col: info.col });
            }}
            onKeyUp={(e) => {
              const info = getLineBounds(e.currentTarget.value, e.currentTarget.selectionStart ?? 0);
              setCursorInfo({ line: info.line, col: info.col });
            }}
            onKeyDown={handleEditorKeyDown}
            spellCheck={false}
            rows={12}
            className="w-full resize-y bg-background p-2.5 font-mono text-xs leading-5 text-foreground outline-none"
          />

          {vimEnabled && (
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
                        setVimCmdOpen(false);
                        textareaRef.current?.focus();
                      }
                    }}
                    placeholder="w | fmt"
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
                </span>
              )}
              <span className="text-muted-foreground tabular-nums">
                Ln {cursorInfo.line}, Col {cursorInfo.col}
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
