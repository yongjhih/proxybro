import { useState, type KeyboardEvent, type RefObject } from 'react';

export type TextareaVimState = 'NORMAL' | 'INSERT';

export function getTextareaLineBounds(
  text: string,
  pos: number
): { start: number; end: number; line: number; col: number } {
  const safePos = Math.max(0, Math.min(text.length, pos));
  const start = text.lastIndexOf('\n', safePos - 1) + 1;
  const nextNl = text.indexOf('\n', safePos);
  const end = nextNl === -1 ? text.length : nextNl;
  const before = text.slice(0, safePos);
  const line = before.split('\n').length;
  const col = safePos - start + 1;
  return { start, end, line, col };
}

interface UseTextareaVimOptions {
  readonly enabled: boolean;
  readonly value: string;
  readonly onChange: (nextValue: string) => void;
  readonly textareaRef: RefObject<HTMLTextAreaElement | null>;
  readonly onCommand?: (cmd: string) => boolean | void;
}

/**
 * Reusable Vim Mode engine for any `<textarea>` (Response Body, Mock Dialog,
 * AI Chat input, etc.): NORMAL/INSERT, Esc, /, n/N, :, motions, dd/yy/p/x/u.
 */
export function useTextareaVim({
  enabled,
  value,
  onChange,
  textareaRef,
  onCommand
}: UseTextareaVimOptions) {
  const [vimState, setVimState] = useState<TextareaVimState>('NORMAL');
  const [pendingOp, setPendingOp] = useState('');
  const [yankBuffer, setYankBuffer] = useState('');
  const [undoStack, setUndoStack] = useState<string[]>([]);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [cmdText, setCmdText] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [lastSearch, setLastSearch] = useState('');
  const [cursorInfo, setCursorInfo] = useState({ line: 1, col: 1 });

  const setSelection = (pos: number, modeOverride?: TextareaVimState) => {
    const el = textareaRef.current;
    if (!el) return;
    const clamped = Math.max(0, Math.min(el.value.length, pos));
    const activeMode = modeOverride ?? vimState;
    // In Vim NORMAL mode, select the character under the cursor (1-char block selection)
    // so the cursor visually contrasts with INSERT mode's thin vertical bar!
    if (enabled && activeMode === 'NORMAL' && clamped < el.value.length && el.value[clamped] !== '\n') {
      el.setSelectionRange(clamped, clamped + 1);
    } else {
      el.setSelectionRange(clamped, clamped);
    }
    const info = getTextareaLineBounds(el.value, clamped);
    setCursorInfo({ line: info.line, col: info.col });
  };

  const syncCursor = (el: HTMLTextAreaElement) => {
    const info = getTextareaLineBounds(el.value, el.selectionStart ?? 0);
    setCursorInfo({ line: info.line, col: info.col });
  };

  const pushValue = (next: string, nextCursor?: number) => {
    setUndoStack((prev) => [...prev.slice(-24), value]);
    onChange(next);
    if (nextCursor !== undefined) {
      window.setTimeout(() => setSelection(nextCursor), 0);
    }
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
    if (found >= 0) setSelection(found);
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
          pushValue('', 0);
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
        setVimState('NORMAL');
        setPendingOp('');
        setSelection(Math.max(0, pos - 1), 'NORMAL');
        return true;
      }
      return false;
    }

    if (e.ctrlKey || e.metaKey || e.altKey) return false;
    const key = e.key;
    if (key === 'Shift' || key === 'Control' || key === 'Alt' || key === 'Meta' || key === 'Tab') {
      return false;
    }

    e.preventDefault();
    e.stopPropagation();
    const bounds = getTextareaLineBounds(value, pos);

    if (key === 'Escape') {
      setPendingOp('');
      setCmdOpen(false);
      setSearchOpen(false);
      return true;
    }

    if (pendingOp === 'd') {
      setPendingOp('');
      if (key === 'd') {
        setYankBuffer(value.slice(bounds.start, bounds.end));
        const removeStart = bounds.start > 0 && bounds.end === value.length ? bounds.start - 1 : bounds.start;
        const removeEnd = bounds.end < value.length ? bounds.end + 1 : bounds.end;
        pushValue(value.slice(0, removeStart) + value.slice(removeEnd), Math.min(bounds.start, value.length));
      }
      return true;
    }

    if (pendingOp === 'y') {
      setPendingOp('');
      if (key === 'y') setYankBuffer(value.slice(bounds.start, bounds.end));
      return true;
    }

    if (pendingOp === 'g') {
      setPendingOp('');
      if (key === 'g') setSelection(0);
      return true;
    }

    switch (key) {
      case 'h':
      case 'ArrowLeft':
        setSelection(Math.max(0, pos - 1));
        return true;
      case 'l':
      case 'ArrowRight':
        setSelection(Math.min(value.length, pos + 1));
        return true;
      case 'j':
      case 'ArrowDown': {
        if (bounds.end >= value.length) return true;
        const nextLineStart = bounds.end + 1;
        const nextBounds = getTextareaLineBounds(value, nextLineStart);
        setSelection(Math.min(nextBounds.end, nextLineStart + (pos - bounds.start)));
        return true;
      }
      case 'k':
      case 'ArrowUp': {
        if (bounds.start === 0) return true;
        const prevLineEnd = bounds.start - 1;
        const prevBounds = getTextareaLineBounds(value, prevLineEnd);
        setSelection(Math.min(prevBounds.end, prevBounds.start + (pos - bounds.start)));
        return true;
      }
      case '0':
        setSelection(bounds.start);
        return true;
      case '$':
        setSelection(bounds.end);
        return true;
      case 'w': {
        const rest = value.slice(pos);
        const m = /^\S*\s*/.exec(rest);
        setSelection(Math.min(value.length, pos + Math.max(1, m?.[0].length ?? 1)));
        return true;
      }
      case 'b': {
        const before = value.slice(0, pos);
        const m = /\S+\s*$/.exec(before);
        setSelection(Math.max(0, pos - Math.max(1, m?.[0].length ?? 1)));
        return true;
      }
      case 'g':
        setPendingOp('g');
        return true;
      case 'G':
        setSelection(value.length);
        return true;
      case 'i':
        setVimState('INSERT');
        setSelection(pos, 'INSERT');
        return true;
      case 'a':
        setVimState('INSERT');
        setSelection(Math.min(value.length, pos + 1), 'INSERT');
        return true;
      case 'I':
        setVimState('INSERT');
        setSelection(bounds.start, 'INSERT');
        return true;
      case 'A':
        setVimState('INSERT');
        setSelection(bounds.end, 'INSERT');
        return true;
      case 'o':
        setVimState('INSERT');
        pushValue(`${value.slice(0, bounds.end)}\n${value.slice(bounds.end)}`, bounds.end + 1);
        return true;
      case 'O':
        setVimState('INSERT');
        pushValue(`${value.slice(0, bounds.start)}\n${value.slice(bounds.start)}`, bounds.start);
        return true;
      case 'x':
        if (pos < value.length) pushValue(value.slice(0, pos) + value.slice(pos + 1), pos);
        return true;
      case 'd':
        setPendingOp('d');
        return true;
      case 'y':
        setPendingOp('y');
        return true;
      case 'p':
        if (yankBuffer) {
          pushValue(`${value.slice(0, bounds.end)}\n${yankBuffer}${value.slice(bounds.end)}`, bounds.end + 1);
        }
        return true;
      case 'u':
        if (undoStack.length > 0) {
          const prev = undoStack[undoStack.length - 1]!;
          setUndoStack((s) => s.slice(0, -1));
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
    handleKeyDown,
    submitCommand,
    submitSearch,
    canTypeDirectly: !enabled || vimState === 'INSERT'
  };
}
