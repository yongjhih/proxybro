import { useState } from 'react';
import {
  matchesViewFilter,
  runRecipe,
  type MockRule,
  type RecipeName,
  type TrafficRecord,
  type ViewState
} from '@proxybro/core';
import {
  ExternalLinkIcon,
  SendHorizontalIcon,
  SparklesIcon,
  WrenchIcon
} from 'lucide-react';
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
import type { AppMessages } from '@/i18n/messages';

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
}

const MCP_PAGE_URL = 'https://yongjhih.github.io/proxybro/mcp.html';
const AI_PROXY_CONNECT_URL = `https://yongjhih.github.io/ai-proxy/dashboard#add-url=${encodeURIComponent(MCP_PAGE_URL)}`;

export function AiChatPane({
  records,
  mocks,
  selectedRecord,
  connected,
  messages,
  onFocusView,
  onCreateQuickMock
}: AiChatPaneProps) {
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [turns, setTurns] = useState<ChatTurn[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: messages.chatWelcome
    }
  ]);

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
      if (lower.includes('mcp') || lower.includes('ai-proxy')) {
        traces.push({
          id: `t-${Date.now()}`,
          tool: 'mcp_endpoints',
          durationMs: Math.max(1, Math.round(performance.now() - start)),
          output: JSON.stringify(
            {
              localFullMcp: 'http://127.0.0.1:8888/mcp',
              localReadOnlyAppMcp: 'http://127.0.0.1:8888/app/mcp',
              staticMcpPage: MCP_PAGE_URL,
              cli: `npx ai-proxy add ${MCP_PAGE_URL}`
            },
            null,
            2
          )
        });
        replyText = messages.chatMcpReply;
        mcpConnectUrl = AI_PROXY_CONNECT_URL;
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
        (lower.includes('mock') || lower.includes('模擬') || lower.includes('モック')) &&
        (lower.includes('500') || lower.includes('503') || lower.includes('404') || lower.includes('create') || lower.includes('建立'))
      ) {
        if (!selectedRecord) {
          replyText = messages.chatSelectRecordFirst;
        } else {
          const statusMatch = /\b([45]\d\d|200)\b/.exec(prompt);
          const status = statusMatch ? Number(statusMatch[1]) : 503;
          await onCreateQuickMock(selectedRecord, status);
          traces.push({
            id: `t-${Date.now()}`,
            tool: `create_mock(${selectedRecord.method} ${selectedRecord.path} -> ${status})`,
            durationMs: Math.max(1, Math.round(performance.now() - start)),
            output: JSON.stringify(
              {
                method: selectedRecord.method,
                urlPattern: `${selectedRecord.scheme}://${selectedRecord.host}${selectedRecord.path}`,
                status,
                client: selectedRecord.client.id,
                liveServer: connected
              },
              null,
              2
            )
          });
          replyText = `${messages.chatMockCreated} (${status} · ${selectedRecord.client.id})`;
        }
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
                  .map((r) => `${r.status ?? 'ERR'} ${r.method} ${r.url} (${r.timing.totalMs}ms · ${r.client.id})`)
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
        <span className="font-mono text-[11px] text-muted-foreground">/mcp</span>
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
        <div className="flex flex-wrap gap-1">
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

        <InputGroup>
          <InputGroupTextarea
            rows={2}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void runPrompt(input);
              }
            }}
            placeholder={messages.chatPlaceholder}
            className="text-xs"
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
      </div>
    </section>
  );
}
