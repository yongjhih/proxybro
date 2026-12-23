export type TextObjectModifier = 'i' | 'a';

export type RepeatableVimOp =
  | { readonly kind: 'x' }
  | { readonly kind: 'X' }
  | { readonly kind: 'dd' }
  | { readonly kind: 'dw' }
  | { readonly kind: 'de' }
  | { readonly kind: 'db' }
  | { readonly kind: 'D' }
  | { readonly kind: 'd0' }
  | { readonly kind: 'delete_obj'; readonly modifier: TextObjectModifier; readonly obj: string }
  | { readonly kind: 'i' }
  | { readonly kind: 'a' }
  | { readonly kind: 'I' }
  | { readonly kind: 'A' }
  | { readonly kind: 'o' }
  | { readonly kind: 'O' }
  | { readonly kind: 's' }
  | { readonly kind: 'S' }
  | { readonly kind: 'C' }
  | { readonly kind: 'cc' }
  | { readonly kind: 'cw' }
  | { readonly kind: 'ce' }
  | { readonly kind: 'cb' }
  | { readonly kind: 'c0' }
  | { readonly kind: 'change_obj'; readonly modifier: TextObjectModifier; readonly obj: string }
  | { readonly kind: 'p' }
  | { readonly kind: 'P' };

export interface LastVimChange {
  readonly op: RepeatableVimOp;
  readonly insertedText: string;
}

export interface VimLineBounds {
  readonly start: number;
  readonly end: number;
  readonly line: number;
  readonly col: number;
}

export function getVimLineBounds(text: string, pos: number): VimLineBounds {
  const safePos = Math.max(0, Math.min(text.length, pos));
  const start = text.lastIndexOf('\n', safePos - 1) + 1;
  const nextNl = text.indexOf('\n', safePos);
  const end = nextNl === -1 ? text.length : nextNl;
  const before = text.slice(0, safePos);
  const line = before.split('\n').length;
  const col = safePos - start + 1;
  return { start, end, line, col };
}

function isWordChar(ch: string): boolean {
  return /[A-Za-z0-9_]/.test(ch);
}

function isWhitespace(ch: string): boolean {
  return /\s/.test(ch);
}

/**
 * Vim `w` motion: advances to the start of the next word.
 * When `stopAtEol` is true (used by `dw`), stops at end of current line rather than swallowing the newline.
 */
export function findWordForward(text: string, pos: number, stopAtEol = false): number {
  const len = text.length;
  if (pos >= len) return len;
  const bounds = getVimLineBounds(text, pos);
  const limit = stopAtEol ? bounds.end : len;
  let i = pos;
  if (i >= limit) return limit;

  const ch = text[i]!;
  if (isWordChar(ch)) {
    while (i < limit && isWordChar(text[i]!)) i += 1;
  } else if (!isWhitespace(ch)) {
    while (i < limit && !isWordChar(text[i]!) && !isWhitespace(text[i]!)) i += 1;
  }
  while (i < limit && isWhitespace(text[i]!)) {
    if (stopAtEol && text[i] === '\n') break;
    i += 1;
  }
  return Math.min(limit, i);
}

/**
 * Vim `e` / `cw` motion: returns exclusive end index right after the current/next word.
 */
export function findWordEndExclusive(text: string, pos: number): number {
  const len = text.length;
  if (pos >= len) return len;
  const bounds = getVimLineBounds(text, pos);
  let i = pos;
  if (i < bounds.end && isWhitespace(text[i]!)) {
    while (i < bounds.end && isWhitespace(text[i]!)) i += 1;
  }
  if (i >= bounds.end) return bounds.end;
  if (isWordChar(text[i]!)) {
    while (i < bounds.end && isWordChar(text[i]!)) i += 1;
  } else {
    while (i < bounds.end && !isWordChar(text[i]!) && !isWhitespace(text[i]!)) i += 1;
  }
  return i;
}

/**
 * Vim `b` motion: moves backward to start of current/previous word.
 */
export function findWordBackward(text: string, pos: number): number {
  if (pos <= 0) return 0;
  let i = Math.min(text.length, pos) - 1;
  while (i > 0 && isWhitespace(text[i]!)) i -= 1;
  if (isWordChar(text[i]!)) {
    while (i > 0 && isWordChar(text[i - 1]!)) i -= 1;
  } else if (!isWhitespace(text[i]!)) {
    while (i > 0 && !isWordChar(text[i - 1]!) && !isWhitespace(text[i - 1]!)) i -= 1;
  }
  return Math.max(0, i);
}

const PAIR_MAP: Record<string, readonly [string, string]> = {
  '(': ['(', ')'],
  ')': ['(', ')'],
  '[': ['[', ']'],
  ']': ['[', ']'],
  '{': ['{', '}'],
  '}': ['{', '}'],
  '<': ['<', '>'],
  '>': ['<', '>']
};

/**
 * Finds Vim text object range `[start, end)` for quotes (`"`, `'`, `` ` ``),
 * brackets (`()`, `[]`, `{}`, `<>`), and words (`w`) with modifier `i` (inner) or `a` (around).
 */
export function findTextObjectRange(
  text: string,
  pos: number,
  modifier: TextObjectModifier,
  obj: string
): readonly [number, number] | null {
  const safePos = Math.max(0, Math.min(text.length, pos));

  // 1. Word text object: `iw` / `aw`
  if (obj === 'w') {
    if (text.length === 0) return null;
    const p = Math.min(safePos, text.length - 1);
    const ch = text[p]!;
    let start = p;
    let end = p + 1;
    if (isWordChar(ch)) {
      while (start > 0 && isWordChar(text[start - 1]!)) start -= 1;
      while (end < text.length && isWordChar(text[end]!)) end += 1;
    } else if (isWhitespace(ch)) {
      while (start > 0 && text[start - 1] !== '\n' && isWhitespace(text[start - 1]!)) start -= 1;
      while (end < text.length && text[end] !== '\n' && isWhitespace(text[end]!)) end += 1;
    } else {
      while (start > 0 && !isWordChar(text[start - 1]!) && !isWhitespace(text[start - 1]!)) start -= 1;
      while (end < text.length && !isWordChar(text[end]!) && !isWhitespace(text[end]!)) end += 1;
    }
    if (modifier === 'a') {
      const origEnd = end;
      while (end < text.length && text[end] !== '\n' && isWhitespace(text[end]!)) end += 1;
      if (end === origEnd) {
        while (start > 0 && text[start - 1] !== '\n' && isWhitespace(text[start - 1]!)) start -= 1;
      }
    }
    return [start, end];
  }

  // 2. Quote text objects: `"`, `'`, `` ` `` (line-scoped, handles escaped quotes `\"`,
  //    and follows Vim's rule: if cursor is outside a quote pair, jumps to the next pair on the line!)
  if (obj === '"' || obj === "'" || obj === '`') {
    const bounds = getVimLineBounds(text, safePos);
    const line = text.slice(bounds.start, bounds.end);
    const relPos = safePos - bounds.start;

    const quotePositions: number[] = [];
    for (let i = 0; i < line.length; i += 1) {
      if (line[i] === obj) {
        let backslashes = 0;
        for (let b = i - 1; b >= 0 && line[b] === '\\'; b -= 1) backslashes += 1;
        if (backslashes % 2 === 0) {
          quotePositions.push(i);
        }
      }
    }

    const pairs: [number, number][] = [];
    for (let i = 0; i + 1 < quotePositions.length; i += 2) {
      pairs.push([quotePositions[i]!, quotePositions[i + 1]!]);
    }
    if (pairs.length === 0) return null;

    // Prefer pair containing cursor (inclusive of quotes), otherwise first pair starting after cursor
    let chosen = pairs.find(([o, c]) => relPos >= o && relPos <= c);
    if (!chosen) {
      chosen = pairs.find(([o]) => o >= relPos);
    }
    if (!chosen) return null;

    const absOpen = bounds.start + chosen[0];
    const absClose = bounds.start + chosen[1];
    return modifier === 'i' ? [absOpen + 1, absClose] : [absOpen, absClose + 1];
  }

  // 3. Balanced bracket text objects: `()`, `[]`, `{}`, `<>`
  const pair = PAIR_MAP[obj];
  if (pair) {
    const [openCh, closeCh] = pair;
    // Scan from beginning to find innermost balanced pair enclosing `safePos`
    const stack: number[] = [];
    const pairs: [number, number][] = [];
    let inQuote: string | null = null;
    for (let i = 0; i < text.length; i += 1) {
      const ch = text[i]!;
      if (inQuote) {
        if (ch === '\\') {
          i += 1;
          continue;
        }
        if (ch === inQuote) inQuote = null;
        continue;
      }
      if (ch === '"' || ch === "'") {
        inQuote = ch;
        continue;
      }
      if (ch === openCh) {
        stack.push(i);
      } else if (ch === closeCh && stack.length > 0) {
        const openIdx = stack.pop()!;
        pairs.push([openIdx, i]);
      }
    }

    // Innermost pair containing safePos
    let best: [number, number] | null = null;
    for (const [o, c] of pairs) {
      if (safePos >= o && safePos <= c) {
        if (!best || c - o < best[1] - best[0]) {
          best = [o, c];
        }
      }
    }
    // Otherwise next pair on the same line
    if (!best) {
      const bounds = getVimLineBounds(text, safePos);
      for (const [o, c] of pairs) {
        if (o >= safePos && o <= bounds.end) {
          if (!best || o < best[0]) best = [o, c];
        }
      }
    }
    if (!best) return null;
    return modifier === 'i' ? [best[0] + 1, best[1]] : [best[0], best[1] + 1];
  }

  return null;
}

export interface VimOpExecution {
  readonly changed: boolean;
  readonly nextText: string;
  readonly nextCursor: number;
  readonly enterInsert: boolean;
  readonly yanked?: { readonly text: string; readonly linewise: boolean };
}

/**
 * Executes a repeatable Vim operator at `(text, pos)` (optionally splicing `insertedText`
 * immediately when replaying a change/insert operation via `.`).
 */
export function executeVimOp(
  text: string,
  pos: number,
  op: RepeatableVimOp,
  options: {
    readonly insertedText?: string;
    readonly yank?: { readonly text: string; readonly linewise: boolean };
    readonly replayMode?: boolean;
  } = {}
): VimOpExecution {
  const safePos = Math.max(0, Math.min(text.length, pos));
  const bounds = getVimLineBounds(text, safePos);
  const replay = Boolean(options.replayMode);
  const ins = options.insertedText ?? '';

  const finishInsertOp = (nextBase: string, insertAt: number, yanked?: { text: string; linewise: boolean }): VimOpExecution => {
    if (replay) {
      const finalText = nextBase.slice(0, insertAt) + ins + nextBase.slice(insertAt);
      const endPos = Math.max(0, insertAt + ins.length - (ins.length > 0 ? 1 : 0));
      return {
        changed: true,
        nextText: finalText,
        nextCursor: Math.min(finalText.length, endPos),
        enterInsert: false,
        ...(yanked ? { yanked } : {})
      };
    }
    return {
      changed: nextBase !== text,
      nextText: nextBase,
      nextCursor: insertAt,
      enterInsert: true,
      ...(yanked ? { yanked } : {})
    };
  };

  switch (op.kind) {
    case 'x': {
      if (safePos >= bounds.end) {
        return { changed: false, nextText: text, nextCursor: safePos, enterInsert: false };
      }
      const deleted = text[safePos]!;
      const nextText = text.slice(0, safePos) + text.slice(safePos + 1);
      return {
        changed: true,
        nextText,
        nextCursor: Math.min(safePos, Math.max(bounds.start, bounds.end - 2)),
        enterInsert: false,
        yanked: { text: deleted, linewise: false }
      };
    }
    case 'X': {
      if (safePos <= bounds.start) {
        return { changed: false, nextText: text, nextCursor: safePos, enterInsert: false };
      }
      const deleted = text[safePos - 1]!;
      const nextText = text.slice(0, safePos - 1) + text.slice(safePos);
      return {
        changed: true,
        nextText,
        nextCursor: safePos - 1,
        enterInsert: false,
        yanked: { text: deleted, linewise: false }
      };
    }
    case 'dd': {
      const lineText = text.slice(bounds.start, bounds.end);
      const removeStart = bounds.start > 0 && bounds.end === text.length ? bounds.start - 1 : bounds.start;
      const removeEnd = bounds.end < text.length ? bounds.end + 1 : bounds.end;
      const nextText = text.slice(0, removeStart) + text.slice(removeEnd);
      return {
        changed: true,
        nextText,
        nextCursor: Math.min(bounds.start, nextText.length),
        enterInsert: false,
        yanked: { text: lineText, linewise: true }
      };
    }
    case 'dw': {
      const end = findWordForward(text, safePos, true);
      if (end <= safePos) return { changed: false, nextText: text, nextCursor: safePos, enterInsert: false };
      const deleted = text.slice(safePos, end);
      const nextText = text.slice(0, safePos) + text.slice(end);
      return {
        changed: true,
        nextText,
        nextCursor: Math.min(safePos, nextText.length),
        enterInsert: false,
        yanked: { text: deleted, linewise: false }
      };
    }
    case 'de': {
      const end = findWordEndExclusive(text, safePos);
      if (end <= safePos) return { changed: false, nextText: text, nextCursor: safePos, enterInsert: false };
      const deleted = text.slice(safePos, end);
      const nextText = text.slice(0, safePos) + text.slice(end);
      return {
        changed: true,
        nextText,
        nextCursor: Math.min(safePos, nextText.length),
        enterInsert: false,
        yanked: { text: deleted, linewise: false }
      };
    }
    case 'db': {
      const start = findWordBackward(text, safePos);
      if (start >= safePos) return { changed: false, nextText: text, nextCursor: safePos, enterInsert: false };
      const deleted = text.slice(start, safePos);
      const nextText = text.slice(0, start) + text.slice(safePos);
      return {
        changed: true,
        nextText,
        nextCursor: start,
        enterInsert: false,
        yanked: { text: deleted, linewise: false }
      };
    }
    case 'D': {
      if (safePos >= bounds.end) return { changed: false, nextText: text, nextCursor: safePos, enterInsert: false };
      const deleted = text.slice(safePos, bounds.end);
      const nextText = text.slice(0, safePos) + text.slice(bounds.end);
      return {
        changed: true,
        nextText,
        nextCursor: Math.max(bounds.start, safePos - (safePos > bounds.start ? 1 : 0)),
        enterInsert: false,
        yanked: { text: deleted, linewise: false }
      };
    }
    case 'd0': {
      if (safePos <= bounds.start) return { changed: false, nextText: text, nextCursor: safePos, enterInsert: false };
      const deleted = text.slice(bounds.start, safePos);
      const nextText = text.slice(0, bounds.start) + text.slice(safePos);
      return {
        changed: true,
        nextText,
        nextCursor: bounds.start,
        enterInsert: false,
        yanked: { text: deleted, linewise: false }
      };
    }
    case 'delete_obj': {
      const range = findTextObjectRange(text, safePos, op.modifier, op.obj);
      if (!range) return { changed: false, nextText: text, nextCursor: safePos, enterInsert: false };
      const [s, e] = range;
      const deleted = text.slice(s, e);
      const nextText = text.slice(0, s) + text.slice(e);
      return {
        changed: e > s,
        nextText,
        nextCursor: Math.min(s, nextText.length),
        enterInsert: false,
        yanked: { text: deleted, linewise: false }
      };
    }
    case 'i':
      return finishInsertOp(text, safePos);
    case 'a':
      return finishInsertOp(text, Math.min(bounds.end, safePos + 1));
    case 'I': {
      const lineText = text.slice(bounds.start, bounds.end);
      const indentLen = /^\s*/.exec(lineText)?.[0].length ?? 0;
      return finishInsertOp(text, bounds.start + indentLen);
    }
    case 'A':
      return finishInsertOp(text, bounds.end);
    case 'o': {
      const nextBase = `${text.slice(0, bounds.end)}\n${text.slice(bounds.end)}`;
      return finishInsertOp(nextBase, bounds.end + 1);
    }
    case 'O': {
      const nextBase = `${text.slice(0, bounds.start)}\n${text.slice(bounds.start)}`;
      return finishInsertOp(nextBase, bounds.start);
    }
    case 's': {
      const delEnd = safePos < bounds.end ? safePos + 1 : safePos;
      const deleted = text.slice(safePos, delEnd);
      const nextBase = text.slice(0, safePos) + text.slice(delEnd);
      return finishInsertOp(nextBase, safePos, { text: deleted, linewise: false });
    }
    case 'S':
    case 'cc': {
      const lineText = text.slice(bounds.start, bounds.end);
      const indent = /^\s*/.exec(lineText)?.[0] ?? '';
      const nextBase = text.slice(0, bounds.start) + indent + text.slice(bounds.end);
      return finishInsertOp(nextBase, bounds.start + indent.length, { text: lineText, linewise: true });
    }
    case 'C': {
      const deleted = text.slice(safePos, bounds.end);
      const nextBase = text.slice(0, safePos) + text.slice(bounds.end);
      return finishInsertOp(nextBase, safePos, { text: deleted, linewise: false });
    }
    case 'cw':
    case 'ce': {
      const end = findWordEndExclusive(text, safePos);
      const deleted = text.slice(safePos, end);
      const nextBase = text.slice(0, safePos) + text.slice(end);
      return finishInsertOp(nextBase, safePos, { text: deleted, linewise: false });
    }
    case 'cb': {
      const start = findWordBackward(text, safePos);
      const deleted = text.slice(start, safePos);
      const nextBase = text.slice(0, start) + text.slice(safePos);
      return finishInsertOp(nextBase, start, { text: deleted, linewise: false });
    }
    case 'c0': {
      const deleted = text.slice(bounds.start, safePos);
      const nextBase = text.slice(0, bounds.start) + text.slice(safePos);
      return finishInsertOp(nextBase, bounds.start, { text: deleted, linewise: false });
    }
    case 'change_obj': {
      const range = findTextObjectRange(text, safePos, op.modifier, op.obj);
      if (!range) return { changed: false, nextText: text, nextCursor: safePos, enterInsert: false };
      const [s, e] = range;
      const deleted = text.slice(s, e);
      const nextBase = text.slice(0, s) + text.slice(e);
      return finishInsertOp(nextBase, s, { text: deleted, linewise: false });
    }
    case 'p': {
      const y = options.yank;
      if (!y || !y.text) return { changed: false, nextText: text, nextCursor: safePos, enterInsert: false };
      if (y.linewise) {
        const nextText = `${text.slice(0, bounds.end)}\n${y.text}${text.slice(bounds.end)}`;
        return { changed: true, nextText, nextCursor: bounds.end + 1, enterInsert: false };
      }
      const insertAt = Math.min(bounds.end, safePos + 1);
      const nextText = text.slice(0, insertAt) + y.text + text.slice(insertAt);
      return {
        changed: true,
        nextText,
        nextCursor: Math.max(insertAt, insertAt + y.text.length - 1),
        enterInsert: false
      };
    }
    case 'P': {
      const y = options.yank;
      if (!y || !y.text) return { changed: false, nextText: text, nextCursor: safePos, enterInsert: false };
      if (y.linewise) {
        const nextText = `${text.slice(0, bounds.start)}${y.text}\n${text.slice(bounds.start)}`;
        return { changed: true, nextText, nextCursor: bounds.start, enterInsert: false };
      }
      const nextText = text.slice(0, safePos) + y.text + text.slice(safePos);
      return {
        changed: true,
        nextText,
        nextCursor: Math.max(safePos, safePos + y.text.length - 1),
        enterInsert: false
      };
    }
  }
}

/**
 * Computes the substring inserted during an INSERT session between `baseText` (snapshot
 * taken right upon entering INSERT at `insertStart`) and `finalText` (when pressing Esc).
 */
export function computeInsertedSessionText(
  baseText: string,
  insertStart: number,
  finalText: string
): string {
  const prefix = baseText.slice(0, insertStart);
  const suffix = baseText.slice(insertStart);
  if (finalText.startsWith(prefix) && finalText.endsWith(suffix) && finalText.length >= prefix.length + suffix.length) {
    return finalText.slice(prefix.length, finalText.length - suffix.length);
  }
  // Fallback: compute common prefix & suffix diff
  let p = 0;
  const minLen = Math.min(baseText.length, finalText.length);
  while (p < minLen && baseText[p] === finalText[p]) p += 1;
  let bEnd = baseText.length;
  let fEnd = finalText.length;
  while (bEnd > p && fEnd > p && baseText[bEnd - 1] === finalText[fEnd - 1]) {
    bEnd -= 1;
    fEnd -= 1;
  }
  return finalText.slice(p, fEnd);
}
