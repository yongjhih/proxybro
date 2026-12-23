import { useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import {
  computeInsertedSessionText,
  executeVimOp,
  findTextObjectRange,
  findWordBackward,
  findWordEndExclusive,
  findWordForward,
  getVimLineBounds,
  type LastVimChange,
  type RepeatableVimOp,
  type TextObjectModifier
} from '../lib/vim-engine';

export type TextareaVimState = 'NORMAL' | 'INSERT';

export const getTextareaLineBounds = getVimLineBounds;

interface InsertSession {
  readonly preText: string;
  readonly baseAfterOp: string;
  readonly startPos: number;
  readonly op: RepeatableVimOp;
}

interface UseTextareaVimOptions {
  readonly enabled: boolean;
  readonly value: string;
  readonly onChange: (nextValue: string) => void;
  readonly textareaRef: RefObject<HTMLTextAreaElement | null>;
  readonly onCommand?: (cmd: string) => boolean | void;
  /** Keep collapsed caret selection in NORMAL mode when caller draws its own custom block cursor overlay. */
  readonly customBlockCursor?: boolean;
}

/**
 * Reusable Vim Mode engine for any `<textarea>` (Response Body, Mock Dialog,
 * AI Chat input, etc.): NORMAL/INSERT, Esc, /, n/N, :, motions (h/j/k/l/w/e/b/0/$/gg/G),
 * operators (dw/de/db/dd/D/d0/di"/da"/di{/cw/cc/C/ci"/ca"/ci{/s/S/x/X/p/P),
 * full INSERT-session undo (`u`) + redo (`Ctrl-r`), and dot-repeat (`.`).
 */
export function useTextareaVim({
  enabled,
  value,
  onChange,
  textareaRef,
  onCommand,
  customBlockCursor = false
}: UseTextareaVimOptions) {
  const [vimState, setVimState] = useState<TextareaVimState>('NORMAL');
  const [pendingOp, setPendingOp] = useState('');
  const [cmdOpen, setCmdOpen] = useState(false);
  const [cmdText, setCmdText] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [lastSearch, setLastSearch] = useState('');
  const [cursorInfo, setCursorInfo] = useState({ line: 1, col: 1, pos: 0 });

  const yankRef = useRef<{ text: string; linewise: boolean }>({ text: '', linewise: false });
  const undoStackRef = useRef<string[]>([]);
  const redoStackRef = useRef<string[]>([]);
  const insertSessionRef = useRef<InsertSession | null>(null);
  const lastChangeRef = useRef<LastVimChange | null>(null);
  const pendingSelectionRef = useRef<{ pos: number; mode: TextareaVimState } | null>(null);

  const setSelection = (pos: number, modeOverride?: TextareaVimState, textOverride?: string) => {
    const el = textareaRef.current;
    const text = textOverride ?? el?.value ?? value;
    const clamped = Math.max(0, Math.min(text.length, pos));
    if (el) {
      const activeMode = modeOverride ?? vimState;
      if (
        !customBlockCursor &&
        enabled &&
        activeMode === 'NORMAL' &&
        clamped < text.length &&
        text[clamped] !== '\n'
      ) {
        el.setSelectionRange(clamped, clamped + 1);
      } else {
        el.setSelectionRange(clamped, clamped);
      }
    }
    const info = getVimLineBounds(text, clamped);
    setCursorInfo({ line: info.line, col: info.col, pos: clamped });
  };

  // Synchronously restore caret position immediately after React commits a controlled value update
  // so rapid Vim sequences like `dw` -> `.` or `u` -> `.` never lose cursor position!
  useLayoutEffect(() => {
    const pending = pendingSelectionRef.current;
    if (!pending) return;
    pendingSelectionRef.current = null;
    setSelection(pending.pos, pending.mode, value);
  }, [value, vimState]);

  const syncCursor = (el: HTMLTextAreaElement) => {
    const pos = el.selectionStart ?? 0;
    const info = getVimLineBounds(el.value, pos);
    setCursorInfo({ line: info.line, col: info.col, pos });
  };

  const pushUndoSnapshot = (snapshot: string) => {
    const stack = undoStackRef.current;
    if (stack.length === 0 || stack[stack.length - 1] !== snapshot) {
      undoStackRef.current = [...stack.slice(-49), snapshot];
    }
    redoStackRef.current = [];
  };

  const pushExternalEdit = (next: string, nextCursor?: number) => {
    pushUndoSnapshot(value);
    if (nextCursor !== undefined) {
      pendingSelectionRef.current = { pos: nextCursor, mode: vimState };
    }
    onChange(next);
  };

  const resetHistory = () => {
    undoStackRef.current = [];
    redoStackRef.current = [];
    insertSessionRef.current = null;
    lastChangeRef.current = null;
    setVimState('NORMAL');
    setPendingOp('');
    setCmdOpen(false);
    setSearchOpen(false);
  };

  const applyOperator = (op: RepeatableVimOp, pos: number, replay = false) => {
    const result = executeVimOp(value, pos, op, {
      yank: yankRef.current,
      replayMode: replay,
      ...(replay && lastChangeRef.current ? { insertedText: lastChangeRef.current.insertedText } : {})
    });
    if (result.yanked) yankRef.current = result.yanked;

    if (result.enterInsert) {
      insertSessionRef.current = {
        preText: value,
        baseAfterOp: result.nextText,
        startPos: result.nextCursor,
        op
      };
      pendingSelectionRef.current = { pos: result.nextCursor, mode: 'INSERT' };
      setVimState('INSERT');
      if (result.nextText !== value) {
        onChange(result.nextText);
      } else {
        setSelection(result.nextCursor, 'INSERT', result.nextText);
      }
      return;
    }

    if (result.changed) {
      pushUndoSnapshot(value);
      if (!replay) {
        lastChangeRef.current = { op, insertedText: '' };
      }
      pendingSelectionRef.current = { pos: result.nextCursor, mode: 'NORMAL' };
      onChange(result.nextText);
    }
  };

  const commitInsertSession = (pos: number) => {
    const session = insertSessionRef.current;
    insertSessionRef.current = null;
    if (session) {
      if (value !== session.preText) {
        pushUndoSnapshot(session.preText);
        const insertedText = computeInsertedSessionText(session.baseAfterOp, session.startPos, value);
        lastChangeRef.current = { op: session.op, insertedText };
      } else if (session.baseAfterOp !== session.preText) {
        // User entered change-op then reverted manually; still record no-op cleanly
      }
    }
    setVimState('NORMAL');
    setPendingOp('');
    setSelection(Math.max(0, pos - 1), 'NORMAL', value);
  };

  const jumpToSearch = (query: string, direction: 1 | -1, fromPos?: number) => {
    const needle = query.trim().toLowerCase();
    if (!needle) return;
    const hay = value.toLowerCase();
    const cur = fromPos ?? textareaRef.current?.selectionStart ?? 0;
    let found = -1;
    if (direction === 1) {
      found = hay.indexOf(needle, cur + 1);
      if (found === -1) found = hay.indexOf(needle, 0);
    } else {
      found = cur > 0 ? hay.lastIndexOf(needle, cur - 1) : -1;
      if (found === -1) found = hay.lastIndexOf(needle);
    }
    if (found >= 0) setSelection(found, 'NORMAL');
  };

  const submitCommand = () => {
    const cmd = cmdText.trim();
    setCmdOpen(false);
    setCmdText('');
    if (cmd) {
      const handled = onCommand?.(cmd);
      if (!handled) {
        if (cmd === 'q') {
          textareaRef.current?.blur();
          return;
        }
        if (cmd === 'clear') {
          pushExternalEdit('', 0);
        }
      }
    }
    textareaRef.current?.focus();
  };

  const submitSearch = () => {
    const q = searchText.trim();
    setSearchOpen(false);
    if (q) {
      setLastSearch(q);
      const cur = textareaRef.current?.selectionStart ?? 0;
      jumpToSearch(q, 1, Math.max(-1, cur - 1));
    }
    textareaRef.current?.focus();
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>): boolean => {
    if (!enabled) return false;
    const el = e.currentTarget;
    const pos = el.selectionStart ?? 0;

    if (vimState === 'INSERT') {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        commitInsertSession(pos);
        return true;
      }
      return false;
    }

    // Ctrl-r redo in NORMAL mode
    if (e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === 'r') {
      e.preventDefault();
      e.stopPropagation();
      if (redoStackRef.current.length > 0) {
        const next = redoStackRef.current[redoStackRef.current.length - 1]!;
        redoStackRef.current = redoStackRef.current.slice(0, -1);
        undoStackRef.current = [...undoStackRef.current.slice(-49), value];
        onChange(next);
        setSelection(Math.min(pos, next.length), 'NORMAL', next);
      }
      return true;
    }

    if (e.ctrlKey || e.metaKey || e.altKey) return false;
    const key = e.key;
    if (key === 'Shift' || key === 'Control' || key === 'Alt' || key === 'Meta' || key === 'Tab') {
      return false;
    }

    e.preventDefault();
    e.stopPropagation();
    const bounds = getVimLineBounds(value, pos);

    if (key === 'Escape') {
      setPendingOp('');
      setCmdOpen(false);
      setSearchOpen(false);
      return true;
    }

    // 3-key text-object operators: di", da", ci", ca", yi", ya", di{, ci[, diw, ciw, etc.
    if (
      pendingOp === 'di' ||
      pendingOp === 'da' ||
      pendingOp === 'ci' ||
      pendingOp === 'ca' ||
      pendingOp === 'yi' ||
      pendingOp === 'ya'
    ) {
      const action = pendingOp[0]!;
      const modifier = pendingOp[1] as TextObjectModifier;
      setPendingOp('');
      if (action === 'd') {
        applyOperator({ kind: 'delete_obj', modifier, obj: key }, pos);
      } else if (action === 'c') {
        applyOperator({ kind: 'change_obj', modifier, obj: key }, pos);
      } else if (action === 'y') {
        const range = findTextObjectRange(value, pos, modifier, key);
        if (range) {
          yankRef.current = { text: value.slice(range[0], range[1]), linewise: false };
        }
      }
      return true;
    }

    // 2-key `d` motions/modifiers
    if (pendingOp === 'd') {
      if (key === 'i' || key === 'a') {
        setPendingOp(`d${key}`);
        return true;
      }
      setPendingOp('');
      if (key === 'd') applyOperator({ kind: 'dd' }, pos);
      else if (key === 'w') applyOperator({ kind: 'dw' }, pos);
      else if (key === 'e') applyOperator({ kind: 'de' }, pos);
      else if (key === 'b') applyOperator({ kind: 'db' }, pos);
      else if (key === '$') applyOperator({ kind: 'D' }, pos);
      else if (key === '0') applyOperator({ kind: 'd0' }, pos);
      return true;
    }

    // 2-key `c` motions/modifiers
    if (pendingOp === 'c') {
      if (key === 'i' || key === 'a') {
        setPendingOp(`c${key}`);
        return true;
      }
      setPendingOp('');
      if (key === 'c') applyOperator({ kind: 'cc' }, pos);
      else if (key === 'w') applyOperator({ kind: 'cw' }, pos);
      else if (key === 'e') applyOperator({ kind: 'ce' }, pos);
      else if (key === 'b') applyOperator({ kind: 'cb' }, pos);
      else if (key === '$') applyOperator({ kind: 'C' }, pos);
      else if (key === '0') applyOperator({ kind: 'c0' }, pos);
      return true;
    }

    // 2-key `y` motions/modifiers
    if (pendingOp === 'y') {
      if (key === 'i' || key === 'a') {
        setPendingOp(`y${key}`);
        return true;
      }
      setPendingOp('');
      if (key === 'y') {
        yankRef.current = { text: value.slice(bounds.start, bounds.end), linewise: true };
      } else if (key === 'w') {
        const end = findWordForward(value, pos, true);
        yankRef.current = { text: value.slice(pos, end), linewise: false };
      } else if (key === '$') {
        yankRef.current = { text: value.slice(pos, bounds.end), linewise: false };
      }
      return true;
    }

    if (pendingOp === 'g') {
      setPendingOp('');
      if (key === 'g') setSelection(0, 'NORMAL');
      return true;
    }

    switch (key) {
      case 'h':
      case 'ArrowLeft':
        setSelection(Math.max(0, pos - 1), 'NORMAL');
        return true;
      case 'l':
      case 'ArrowRight':
        setSelection(Math.min(value.length, pos + 1), 'NORMAL');
        return true;
      case 'j':
      case 'ArrowDown': {
        if (bounds.end >= value.length) return true;
        const nextLineStart = bounds.end + 1;
        const nextBounds = getVimLineBounds(value, nextLineStart);
        setSelection(Math.min(nextBounds.end, nextLineStart + (pos - bounds.start)), 'NORMAL');
        return true;
      }
      case 'k':
      case 'ArrowUp': {
        if (bounds.start === 0) return true;
        const prevLineEnd = bounds.start - 1;
        const prevBounds = getVimLineBounds(value, prevLineEnd);
        setSelection(Math.min(prevBounds.end, prevBounds.start + (pos - bounds.start)), 'NORMAL');
        return true;
      }
      case '0':
        setSelection(bounds.start, 'NORMAL');
        return true;
      case '^': {
        const lineText = value.slice(bounds.start, bounds.end);
        const indent = /^\s*/.exec(lineText)?.[0].length ?? 0;
        setSelection(bounds.start + indent, 'NORMAL');
        return true;
      }
      case '$':
        setSelection(Math.max(bounds.start, bounds.end - (bounds.end > bounds.start ? 1 : 0)), 'NORMAL');
        return true;
      case 'w':
        setSelection(findWordForward(value, pos, false), 'NORMAL');
        return true;
      case 'e': {
        const end = findWordEndExclusive(value, pos);
        setSelection(Math.max(pos, end - 1), 'NORMAL');
        return true;
      }
      case 'b':
        setSelection(findWordBackward(value, pos), 'NORMAL');
        return true;
      case 'g':
        setPendingOp('g');
        return true;
      case 'G':
        setSelection(value.length, 'NORMAL');
        return true;
      case 'i':
        applyOperator({ kind: 'i' }, pos);
        return true;
      case 'a':
        applyOperator({ kind: 'a' }, pos);
        return true;
      case 'I':
        applyOperator({ kind: 'I' }, pos);
        return true;
      case 'A':
        applyOperator({ kind: 'A' }, pos);
        return true;
      case 'o':
        applyOperator({ kind: 'o' }, pos);
        return true;
      case 'O':
        applyOperator({ kind: 'O' }, pos);
        return true;
      case 's':
        applyOperator({ kind: 's' }, pos);
        return true;
      case 'S':
        applyOperator({ kind: 'S' }, pos);
        return true;
      case 'x':
        applyOperator({ kind: 'x' }, pos);
        return true;
      case 'X':
        applyOperator({ kind: 'X' }, pos);
        return true;
      case 'D':
        applyOperator({ kind: 'D' }, pos);
        return true;
      case 'C':
        applyOperator({ kind: 'C' }, pos);
        return true;
      case 'd':
        setPendingOp('d');
        return true;
      case 'c':
        setPendingOp('c');
        return true;
      case 'y':
        setPendingOp('y');
        return true;
      case 'p':
        applyOperator({ kind: 'p' }, pos);
        return true;
      case 'P':
        applyOperator({ kind: 'P' }, pos);
        return true;
      case '.':
        if (lastChangeRef.current) {
          applyOperator(lastChangeRef.current.op, pos, true);
        }
        return true;
      case 'u':
        if (undoStackRef.current.length > 0) {
          const prev = undoStackRef.current[undoStackRef.current.length - 1]!;
          undoStackRef.current = undoStackRef.current.slice(0, -1);
          redoStackRef.current = [...redoStackRef.current.slice(-49), value];
          pendingSelectionRef.current = { pos: Math.min(pos, prev.length), mode: 'NORMAL' };
          onChange(prev);
        }
        return true;
      case ':':
        setSearchOpen(false);
        setCmdOpen(true);
        setCmdText('');
        return true;
      case '/':
        setCmdOpen(false);
        setSearchOpen(true);
        setSearchText('');
        return true;
      case 'n':
        if (lastSearch) jumpToSearch(lastSearch, 1, pos);
        return true;
      case 'N':
        if (lastSearch) jumpToSearch(lastSearch, -1, pos);
        return true;
      default:
        return true;
    }
  };

  return {
    vimState,
    setVimState,
    pendingOp,
    cmdOpen,
    setCmdOpen,
    cmdText,
    setCmdText,
    searchOpen,
    setSearchOpen,
    searchText,
    setSearchText,
    lastSearch,
    cursorInfo,
    syncCursor,
    setSelection,
    pushExternalEdit,
    resetHistory,
    submitCommand,
    submitSearch,
    handleKeyDown,
    canTypeDirectly: !enabled || vimState === 'INSERT'
  };
}
