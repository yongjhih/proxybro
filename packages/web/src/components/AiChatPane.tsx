import { useMemo, useRef, useState } from 'react';
import {
  deepDecodeJson,
  matchesViewFilter,
  runRecipe,
  type MockRule,
  type RecipeName,
  type TrafficRecord,
  type ViewState
} from '@proxybro/core';
import {
  AtSignIcon,
  ExternalLinkIcon,
  SendHorizontalIcon,
  SparklesIcon,
  WrenchIcon,
  XIcon
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Bubble, BubbleContent } from '@/components/ui/bubble';
import { Button } from '@/components/ui/button';
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton
} from '@/components/ui/code-block';
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupTextarea
} from '@/components/ui/input-group';
import { Marker, MarkerContent } from '@/components/ui/marker';
import {
  Message,
  MessageContent,
  MessageHeader
} from '@/components/ui/message';
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport
} from '@/components/ui/message-scroller';
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceDescription,
  TraceIcon,
  TraceLine,
  TraceTitle
} from '@/components/ui/trace';
import { useTextareaVim } from '@/hooks/use-textarea-vim';
import type { AppMessages } from '@/i18n/messages';
import { cn } from '@/lib/utils';
import { useGlobalVimMode } from '@/lib/vim-context';

interface ChatTraceItem {
  readonly id: string;
  readonly tool: string;
  readonly durationMs: number;
  readonly output: string;
  readonly status?: 'error';
}

interface ChatTurn {
  readonly id: string;
  readonly role: 'user' | 'assistant';
  readonly text: string;
  readonly traces?: readonly ChatTraceItem[];
  readonly mcpConnectUrl?: string;
}

interface AiChatPaneProps {
  readonly records: readonly TrafficRecord[];
  readonly mocks: readonly MockRule[];
  readonly selectedRecord?: TrafficRecord;
  readonly connected: boolean;
  readonly messages: AppMessages;
  readonly onFocusView: (view: Partial<ViewState>) => void;
  readonly onCreateQuickMock: (record: TrafficRecord, status: number) => Promise<void>;
  readonly onClose?: () => void;
}

const MCP_PAGE_URL = 'https://yongjhih.github.io/proxybro/mcp.html';
const AI_PROXY_CONNECT_URL = `https://yongjhih.github.io/ai-proxy/dashboard#add-url=${encodeURIComponent(MCP_PAGE_URL)}`;

function recordNumber(r: TrafficRecord, fallbackIndex: number): number {
  return r.seq ?? fallbackIndex + 1;
}

function summarizeTrafficList(records: readonly TrafficRecord[]): { summary: string; table: string } {
  if (records.length === 0) {
    return { summary: '0 records in current traffic list.', table: '_No traffic records in current view._' };
  }
  let okCount = 0;
  let errCount = 0;
  let mutatedCount = 0;
  let slowest = records[0]!;
  for (const r of records) {
    if (r.error || (r.status !== undefined && r.status >= 400)) errCount += 1;
    else okCount += 1;
    if (r.mutations.length > 0) mutatedCount += 1;
    if (r.timing.totalMs > slowest.timing.totalMs) slowest = r;
  }
  const slowTag = slowest.seq !== undefined ? `#${slowest.seq}` : slowest.id.slice(0, 6);
  const rows = records.slice(0, 15).map((r, idx) => {
    const num = recordNumber(r, idx);
    const st = r.error ? 'ERR' : String(r.status ?? '…');
    const mod = r.mutations.length > 0 ? r.mutations.map((m) => m.kind).join(',') : '-';
    return `| #${num} | ${st} | ${r.method} | ${r.timing.totalMs}ms | ${mod} | ${r.host}${r.path} |`;
  });
  const table = [
    '| # | Status | Method | Time | Changes | Path |',
    '| --- | --- | --- | --- | --- | --- |',
    ...rows
  ].join('\n');
  const summary = `${records.length} requests in list (${okCount} ok, ${errCount} failing, ${mutatedCount} modified; slowest: ${slowTag} ${slowest.method} ${slowest.path} ${slowest.timing.totalMs}ms).`;
  return { summary, table };
}

function describeRecord(record: TrafficRecord, num: number): string {
  let bodyPreview = '(no response body)';
  if (record.responseBody?.content) {
    try {
      const parsed = JSON.parse(record.responseBody.content) as unknown;
      const decoded = deepDecodeJson(parsed);
      bodyPreview = JSON.stringify(decoded.value, null, 2).slice(0, 600);
    } catch {
      bodyPreview = record.responseBody.content.slice(0, 400);
    }
  }
  return JSON.stringify(
    {
      ref: `#${num}`,
      method: record.method,
      url: record.url,
      status: record.error ? `ERR: ${record.error}` : (record.status ?? 'pending'),
      client: record.client.id,
      timing: `${record.timing.waitingMs}ms wait + ${record.timing.downloadingMs}ms dl = ${record.timing.totalMs}ms`,
      mutations: record.mutations.map((m) => `[${m.kind}] ${m.summary}`),
      responsePreview: bodyPreview
    },
    null,
    2
  );
}

/**
 * Extracts explicit `@#N`, `@N`, or `#N` record references from a user prompt.
 */
function resolveMentionedRecords(
  prompt: string,
  records: readonly TrafficRecord[]
): readonly { readonly num: number; readonly record: TrafficRecord }[] {
  const byNum = new Map<number, TrafficRecord>();
  records.forEach((r, idx) => {
    byNum.set(recordNumber(r, idx), r);
  });

  const found: { num: number; record: TrafficRecord }[] = [];
  const seen = new Set<number>();
  const regex = /(?:@#?|#)(\d+)\b/g;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(prompt)) !== null) {
    const num = Number(m[1]);
    if (seen.has(num)) continue;
    const rec = byNum.get(num);
    if (rec) {
      seen.add(num);
      found.push({ num, record: rec });
    }
  }
  return found;
}

export function AiChatPane({
  records,
  mocks,
  selectedRecord,
  connected,
  messages,
  onFocusView,
  onCreateQuickMock,
  onClose
}: AiChatPaneProps) {
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const { vimMode } = useGlobalVimMode();

  const chatVim = useTextareaVim({
    enabled: vimMode,
    value: input,
    onChange: setInput,
    textareaRef,
    onCommand: (cmd) => {
      if (cmd === 'w' || cmd === 'wq' || cmd === 'send') {
        if (input.trim()) void runPrompt(input);
        return true;
      }
      return false;
    }
  });
  const [turns, setTurns] = useState<ChatTurn[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: messages.chatWelcome
    }
  ]);

  const selectedNum = useMemo(() => {
    if (!selectedRecord) return null;
    const idx = records.findIndex((r) => r.id === selectedRecord.id);
    return selectedRecord.seq ?? (idx >= 0 ? idx + 1 : null);
  }, [selectedRecord, records]);

  const insertSelectedMention = () => {
    if (!selectedRecord || selectedNum === null) return;
    const tag = `@#${selectedNum}`;
    setInput((prev) => (prev.includes(tag) ? prev : prev.trim() ? `${tag} ${prev}` : `${tag} `));
    textareaRef.current?.focus();
  };

  const runPrompt = async (rawPrompt: string) => {
    const prompt = rawPrompt.trim();
    if (!prompt || busy) return;

    const userTurn: ChatTurn = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: prompt
    };
    setTurns((prev) => [...prev, userTurn]);
    setInput('');
    setBusy(true);

    const start = performance.now();
    const lower = prompt.toLowerCase();
    const traces: ChatTraceItem[] = [];
    let replyText = '';
    let mcpConnectUrl: string | undefined;

    try {
      const mentioned = resolveMentionedRecords(prompt, records);
      const wantsCreateMock =
        (lower.includes('mock') || lower.includes('模擬') || lower.includes('モック')) &&
        (lower.includes('500') ||
          lower.includes('503') ||
          lower.includes('404') ||
          lower.includes('200') ||
          lower.includes('create') ||
          lower.includes('建立') ||
          lower.includes('作成') ||
          lower.includes('생성'));

      if (lower.includes('mcp') || lower.includes('ai-proxy')) {
        traces.push({
          id: `t-${Date.now()}`,
          tool: 'mcp_endpoints',
          durationMs: Math.max(1, Math.round(performance.now() - start)),
          output: JSON.stringify(
            {
              localFullMcp: 'http://localhost:8888/mcp',
              localReadOnlyAppMcp: 'http://localhost:8888/app/mcp',
              staticMcpPage: MCP_PAGE_URL,
              cli: `npx ai-proxy add ${MCP_PAGE_URL}`
            },
            null,
            2
          )
        });
        replyText = messages.chatMcpReply;
        mcpConnectUrl = AI_PROXY_CONNECT_URL;
      } else if (wantsCreateMock) {
        const target = mentioned[0]?.record;
        const targetNum = mentioned[0]?.num;
        if (!target) {
          replyText = messages.chatSelectRecordFirst;
        } else {
          const statusMatch = /\b([245]\d\d)\b/.exec(prompt);
          const status = statusMatch ? Number(statusMatch[1]) : 503;
          await onCreateQuickMock(target, status);
          onFocusView({ selectedRecordId: target.id });
          traces.push({
            id: `t-${Date.now()}`,
            tool: `create_mock(#${targetNum} ${target.method} ${target.path} -> ${status})`,
            durationMs: Math.max(1, Math.round(performance.now() - start)),
            output: JSON.stringify(
              {
                ref: `#${targetNum}`,
                method: target.method,
                urlPattern: `${target.scheme}://${target.host}${target.path}`,
                status,
                client: target.client.id,
                liveServer: connected
              },
              null,
              2
            )
          });
          replyText = `${messages.chatMockCreated} (#${targetNum} · ${status} · ${target.client.id})`;
        }
      } else if (mentioned.length >= 2) {
        const rows = mentioned.map(({ num, record: r }) =>
          `| #${num} | ${r.error ? 'ERR' : (r.status ?? '…')} | ${r.method} | ${r.timing.waitingMs}ms / ${r.timing.totalMs}ms | ${r.client.id} | ${r.host}${r.path} |`
        );
        const table = [
          '| # | Status | Method | Wait / Total | Client | Path |',
          '| --- | --- | --- | --- | --- | --- |',
          ...rows
        ].join('\n');
        traces.push({
          id: `t-${Date.now()}`,
          tool: `compare(${mentioned.map((x) => `#${x.num}`).join(', ')})`,
          durationMs: Math.max(1, Math.round(performance.now() - start)),
          output: table
        });
        replyText = `Compared ${mentioned.map((x) => `#${x.num}`).join(' vs ')} from the current traffic list.`;
      } else if (mentioned.length === 1) {
        const { num, record: target } = mentioned[0]!;
        onFocusView({ selectedRecordId: target.id });
        traces.push({
          id: `t-${Date.now()}`,
          tool: `get_record(#${num} ${target.method} ${target.path})`,
          durationMs: Math.max(1, Math.round(performance.now() - start)),
          output: describeRecord(target, num)
        });
        const statusDesc = target.error ? `ERR (${target.error})` : String(target.status ?? 'pending');
        replyText = `#${num} ${target.method} ${target.host}${target.path} → ${statusDesc} (${target.timing.totalMs}ms, client: ${target.client.id}).`;
      } else if (
        lower.includes('summary') ||
        lower.includes('overview') ||
        lower.includes('總結') ||
        lower.includes('列表') ||
        lower.includes('全部') ||
        lower.includes('サマリー') ||
        lower.includes('요약')
      ) {
        const res = summarizeTrafficList(records);
        traces.push({
          id: `t-${Date.now()}`,
          tool: `summarize_traffic_list(${records.length})`,
          durationMs: Math.max(1, Math.round(performance.now() - start)),
          output: res.table
        });
        replyText = res.summary;
      } else if (
        lower.includes('fail') ||
        lower.includes('error') ||
        lower.includes('失敗') ||
        lower.includes('錯誤') ||
        lower.includes('エラー') ||
        lower.includes('실패')
      ) {
        const res = runRecipe('failures', records, mocks, 15);
        traces.push({
          id: `t-${Date.now()}`,
          tool: 'recipe(failures)',
          durationMs: Math.max(1, Math.round(performance.now() - start)),
          output: res.table
        });
        onFocusView({ statusClasses: ['4xx', '5xx', 'err'] });
        replyText = `${res.summary} ${messages.chatViewFocused}`;
      } else if (
        lower.includes('slow') ||
        lower.includes('latency') ||
        lower.includes('最慢') ||
        lower.includes('遅い') ||
        lower.includes('느린')
      ) {
        const res = runRecipe('slowest', records, mocks, 10);
        traces.push({
          id: `t-${Date.now()}`,
          tool: 'recipe(slowest)',
          durationMs: Math.max(1, Math.round(performance.now() - start)),
          output: res.table
        });
        replyText = res.summary;
      } else if (
        lower.includes('endpoint') ||
        lower.includes('端點') ||
        lower.includes('エンドポイント') ||
        lower.includes('엔드포인트')
      ) {
        const res = runRecipe('endpoints', records, mocks, 15);
        traces.push({
          id: `t-${Date.now()}`,
          tool: 'recipe(endpoints)',
          durationMs: Math.max(1, Math.round(performance.now() - start)),
          output: res.table
        });
        replyText = res.summary;
      } else if (
        lower.includes('mock') ||
        lower.includes('模擬') ||
        lower.includes('モック')
      ) {
        const res = runRecipe('mocks', records, mocks, 20);
        traces.push({
          id: `t-${Date.now()}`,
          tool: 'recipe(mocks)',
          durationMs: Math.max(1, Math.round(performance.now() - start)),
          output: res.table
        });
        replyText = res.summary;
      } else if (
        lower.includes('change') ||
        lower.includes('mutat') ||
        lower.includes('變更') ||
        lower.includes('改変') ||
        lower.includes('변경')
      ) {
        const res = runRecipe('changes', records, mocks, 15);
        traces.push({
          id: `t-${Date.now()}`,
          tool: 'recipe(changes)',
          durationMs: Math.max(1, Math.round(performance.now() - start)),
          output: res.table
        });
        replyText = res.summary;
      } else {
        const matched = records.filter((r) => matchesViewFilter(r, { query: prompt }));
        onFocusView({ query: prompt });
        traces.push({
          id: `t-${Date.now()}`,
          tool: `list_records("${prompt}")`,
          durationMs: Math.max(1, Math.round(performance.now() - start)),
          output:
            matched.length > 0
              ? matched
                  .slice(0, 10)
                  .map(
                    (r, idx) =>
                      `#${recordNumber(r, idx)} ${r.status ?? 'ERR'} ${r.method} ${r.url} (${r.timing.totalMs}ms · ${r.client.id})`
                  )
                  .join('\n')
              : 'No matching traffic records.'
        });
        replyText = `${matched.length} ${messages.chatMatchesSuffix}`;
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      traces.push({
        id: `t-err-${Date.now()}`,
        tool: 'proxybro_agent',
        durationMs: Math.max(1, Math.round(performance.now() - start)),
        output: msg,
        status: 'error'
      });
      replyText = msg;
    } finally {
      setBusy(false);
    }

    setTurns((prev) => [
      ...prev,
      {
        id: `a-${Date.now()}`,
        role: 'assistant',
        text: replyText,
        ...(traces.length > 0 ? { traces } : {}),
        ...(mcpConnectUrl ? { mcpConnectUrl } : {})
      }
    ]);
  };

  const quickRecipes: { readonly label: string; readonly prompt: string; readonly recipe?: RecipeName }[] = [
    { label: messages.chatQuickSummary, prompt: 'summary' },
    { label: messages.chatQuickFailures, prompt: 'failures', recipe: 'failures' },
    { label: messages.chatQuickSlowest, prompt: 'slowest', recipe: 'slowest' },
    { label: messages.chatQuickChanges, prompt: 'changes', recipe: 'changes' },
    { label: messages.chatQuickMocks, prompt: 'mocks', recipe: 'mocks' },
    { label: 'MCP / ai-proxy', prompt: 'How do I connect MCP Pages with ai-proxy?' }
  ];

  return (
    <section aria-label={messages.paneAiChat} className="flex min-h-0 flex-1 flex-col bg-card">
      <div className="flex items-center justify-between gap-2 border-b px-3 py-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
          <SparklesIcon className="size-3.5 text-primary" />
          <span>{messages.chatTitle}</span>
        </div>
        <div className="flex items-center gap-1.5">
          <Badge variant="secondary" data-testid="chat-list-scope-badge" className="h-5 font-mono text-[10px] tabular-nums">
            {messages.chatScopeList}: {records.length}
          </Badge>
          <span className="font-mono text-[11px] text-muted-foreground">/mcp</span>
          {onClose && (
            <Button
              size="icon-xs"
              variant="ghost"
              aria-label={messages.cancel}
              data-testid="global-ai-chat-close-btn"
              onClick={onClose}
            >
              <XIcon className="size-3.5" />
            </Button>
          )}
        </div>
      </div>

      <div className="min-h-0 flex-1">
        <MessageScrollerProvider autoScroll>
          <MessageScroller>
            <MessageScrollerViewport className="p-3">
              <MessageScrollerContent className="gap-4">
                <Marker variant="separator">
                  <MarkerContent>{messages.chatSessionMarker}</MarkerContent>
                </Marker>

                {turns.map((turn) => (
                  <MessageScrollerItem
                    key={turn.id}
                    messageId={turn.id}
                    scrollAnchor={turn.role === 'user'}
                  >
                    <Message align={turn.role === 'user' ? 'end' : 'start'}>
                      <MessageContent>
                        <MessageHeader>
                          {turn.role === 'user' ? messages.chatYou : messages.chatAssistant}
                        </MessageHeader>

                        {turn.traces && turn.traces.length > 0 && (
                          <Trace>
                            {turn.traces.map((tr) => (
                              <TraceCollapsible key={tr.id} defaultOpen>
                                <TraceCollapsibleTrigger>
                                  <TraceLine status={tr.status}>
                                    <TraceIcon>
                                      <WrenchIcon />
                                    </TraceIcon>
                                    <TraceTitle>{tr.tool}</TraceTitle>
                                    <TraceDescription>{tr.durationMs}ms</TraceDescription>
                                  </TraceLine>
                                </TraceCollapsibleTrigger>
                                <TraceCollapsibleContent>
                                  <CodeBlock
                                    size="sm"
                                    variant={tr.status === 'error' ? 'destructive' : 'default'}
                                  >
                                    <CodeBlockActions>
                                      <CodeBlockCopyButton value={tr.output} />
                                    </CodeBlockActions>
                                    <CodeBlockContent wrap className="max-h-52">
                                      {tr.output}
                                    </CodeBlockContent>
                                  </CodeBlock>
                                </TraceCollapsibleContent>
                              </TraceCollapsible>
                            ))}
                          </Trace>
                        )}

                        <Bubble
                          variant={turn.role === 'user' ? 'default' : 'muted'}
                          align={turn.role === 'user' ? 'end' : 'start'}
                        >
                          <BubbleContent>{turn.text}</BubbleContent>
                        </Bubble>

                        {turn.mcpConnectUrl && (
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            <Button
                              size="xs"
                              variant="outline"
                              nativeButton={false}
                              render={
                                <a href={turn.mcpConnectUrl} target="_blank" rel="noreferrer" />
                              }
                            >
                              <ExternalLinkIcon data-icon="inline-start" />
                              {messages.chatAddMcpCta}
                            </Button>
                          </div>
                        )}
                      </MessageContent>
                    </Message>
                  </MessageScrollerItem>
                ))}
              </MessageScrollerContent>
            </MessageScrollerViewport>
            <MessageScrollerButton />
          </MessageScroller>
        </MessageScrollerProvider>
      </div>

      <div className="flex flex-col gap-2 border-t bg-background p-2.5">
        <div className="flex flex-wrap items-center gap-1">
          {quickRecipes.map((item) => (
            <Button
              key={item.label}
              size="xs"
              variant="outline"
              disabled={busy}
              onClick={() => void runPrompt(item.prompt)}
            >
              {item.label}
            </Button>
          ))}
        </div>

        {/* Optional 1-click @#N mention chip for the currently selected Traffic Item */}
        {selectedRecord && selectedNum !== null && (
          <div className="flex items-center gap-1.5 text-[11px]">
            <Button
              size="xs"
              variant="secondary"
              data-testid="chat-at-selected-btn"
              onClick={insertSelectedMention}
              title={messages.chatMentionSelected}
              className="max-w-full font-mono text-[11px]"
            >
              <AtSignIcon data-icon="inline-start" />
              <span className="truncate">
                #{selectedNum} {selectedRecord.method} {selectedRecord.path}
              </span>
            </Button>
          </div>
        )}

        <InputGroup>
          <InputGroupTextarea
            ref={textareaRef}
            data-testid="ai-chat-textarea"
            data-vim-mode={vimMode ? chatVim.vimState : 'OFF'}
            rows={2}
            value={input}
            onFocus={(e) => {
              if (vimMode && chatVim.vimState === 'NORMAL') {
                const pos = e.currentTarget.selectionStart ?? 0;
                if (pos < e.currentTarget.value.length && e.currentTarget.value[pos] !== '\n') {
                  e.currentTarget.setSelectionRange(pos, pos + 1);
                }
              }
              chatVim.syncCursor(e.currentTarget);
            }}
            onChange={(e) => {
              if (chatVim.canTypeDirectly) setInput(e.target.value);
            }}
            onClick={(e) => chatVim.syncCursor(e.currentTarget)}
            onKeyUp={(e) => chatVim.syncCursor(e.currentTarget)}
            onKeyDown={(e) => {
              if (chatVim.handleKeyDown(e)) return;
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void runPrompt(input);
              }
            }}
            placeholder={messages.chatPlaceholder}
            className={cn(
              'text-xs selection:bg-primary/60 selection:text-primary-foreground',
              vimMode && chatVim.vimState === 'NORMAL' ? 'caret-transparent' : 'caret-foreground'
            )}
          />
          <InputGroupAddon align="block-end" className="justify-end">
            <InputGroupButton
              variant="default"
              size="xs"
              disabled={busy || !input.trim()}
              onClick={() => void runPrompt(input)}
            >
              <SendHorizontalIcon data-icon="inline-start" />
              {messages.chatSend}
            </InputGroupButton>
          </InputGroupAddon>
        </InputGroup>

        {vimMode && (
          <div
            data-testid="chat-vim-status-bar"
            className="flex items-center justify-between gap-2 rounded border bg-muted/60 px-2 py-1 font-mono text-[11px]"
          >
            {chatVim.cmdOpen ? (
              <form
                className="flex flex-1 items-center gap-1"
                onSubmit={(e) => {
                  e.preventDefault();
                  chatVim.submitCommand();
                }}
              >
                <span className="font-bold text-primary">:</span>
                <input
                  autoFocus
                  data-testid="chat-vim-command-input"
                  value={chatVim.cmdText}
                  onChange={(e) => chatVim.setCmdText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      e.preventDefault();
                      e.stopPropagation();
                      chatVim.setCmdOpen(false);
                      textareaRef.current?.focus();
                    }
                  }}
                  placeholder="w | send | clear | q"
                  className="flex-1 bg-transparent outline-none"
                />
              </form>
            ) : chatVim.searchOpen ? (
              <form
                className="flex flex-1 items-center gap-1"
                onSubmit={(e) => {
                  e.preventDefault();
                  chatVim.submitSearch();
                }}
              >
                <span className="font-bold text-primary">/</span>
                <input
                  autoFocus
                  data-testid="chat-vim-search-input"
                  value={chatVim.searchText}
                  onChange={(e) => chatVim.setSearchText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      e.preventDefault();
                      e.stopPropagation();
                      chatVim.setSearchOpen(false);
                      textareaRef.current?.focus();
                    }
                  }}
                  placeholder={messages.vimSearchPlaceholder}
                  className="flex-1 bg-transparent outline-none"
                />
              </form>
            ) : (
              <span
                data-testid="chat-vim-mode-badge"
                className={cn(
                  'font-semibold',
                  chatVim.vimState === 'INSERT' ? 'text-status-ok' : 'text-primary'
                )}
              >
                -- {chatVim.vimState} --{chatVim.pendingOp ? ` (${chatVim.pendingOp})` : ''}
                {chatVim.lastSearch ? `  /${chatVim.lastSearch}` : ''}
              </span>
            )}
            <span className="text-muted-foreground tabular-nums">
              Ln {chatVim.cursorInfo.line}, Col {chatVim.cursorInfo.col}
            </span>
          </div>
        )}
      </div>
    </section>
  );
}
