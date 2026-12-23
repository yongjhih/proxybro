import { useMemo, useState } from 'react';
import {
  decodeBase64ToBytes,
  decodeProtobufSchemaless,
  isSensitiveHeader,
  maskSecretValue,
  tryDecodeBase64Text,
  type BodySnapshot,
  type StreamCloseMode,
  type TrafficRecord
} from '@proxybro/core';
import {
  ArchiveIcon,
  EyeIcon,
  EyeOffIcon,
  RadioIcon,
  RefreshCwIcon,
  SendIcon,
  SparklesIcon,
  Trash2Icon,
  UnplugIcon
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Separator } from '@/components/ui/separator';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import type { AppMessages } from '@/i18n/messages';

interface RecordInspectorProps {
  readonly record?: TrafficRecord;
  readonly messages: AppMessages;
  readonly onCreateMockFromRecord: (record: TrafficRecord) => void;
  readonly onResend: (record: TrafficRecord) => void;
  readonly onToggleArchive: (record: TrafficRecord) => void;
  readonly onDelete: (record: TrafficRecord) => void;
  readonly onSendStream: (recordId: string, direction: 'in' | 'out', data: string) => void;
  readonly onCloseStream: (recordId: string, mode: StreamCloseMode) => void;
}

function formatBodyPretty(body: BodySnapshot): {
  pretty: string;
  protobufJson: string | null;
  base64Text: string | null;
} {
  let pretty = body.content;
  if (body.encoding === 'utf8') {
    try {
      pretty = JSON.stringify(JSON.parse(body.content), null, 2);
    } catch {
      pretty = body.content;
    }
  }
  const bytes = body.encoding === 'base64' ? decodeBase64ToBytes(body.content) : null;
  const proto = bytes ? decodeProtobufSchemaless(bytes) : null;
  const base64Text = body.encoding === 'utf8' ? tryDecodeBase64Text(body.content) : null;
  return {
    pretty,
    protobufJson: proto ? JSON.stringify(proto, null, 2) : null,
    base64Text
  };
}

function HeaderSection({
  title,
  headers,
  messages
}: {
  title: string;
  headers: Record<string, string | string[]>;
  messages: AppMessages;
}) {
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});
  const entries = Object.entries(headers);

  return (
    <div className="flex flex-col gap-1.5">
      <h3 className="text-xs font-semibold text-foreground">{title}</h3>
      {entries.length === 0 ? (
        <p className="text-xs text-muted-foreground">—</p>
      ) : (
        <div className="divide-y rounded-md border bg-card">
          {entries.map(([key, rawVal]) => {
            const val = Array.isArray(rawVal) ? rawVal.join(', ') : rawVal;
            const sensitive = isSensitiveHeader(key);
            const isShown = Boolean(revealed[key]);
            return (
              <div key={key} className="flex items-start justify-between gap-2 px-2.5 py-1.5 text-xs">
                <span className="shrink-0 font-mono font-medium text-muted-foreground">{key}</span>
                <div className="flex min-w-0 items-center gap-1.5">
                  <span className="break-all font-mono text-foreground">
                    {sensitive && !isShown ? maskSecretValue(val) : val}
                  </span>
                  {sensitive && (
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      aria-label={isShown ? messages.hideSecret : messages.revealSecret}
                      title={isShown ? messages.hideSecret : messages.revealSecret}
                      onClick={() => setRevealed((prev) => ({ ...prev, [key]: !prev[key] }))}
                    >
                      {isShown ? <EyeOffIcon /> : <EyeIcon />}
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function BodyBlock({
  title,
  body,
  messages
}: {
  title: string;
  body?: BodySnapshot;
  messages: AppMessages;
}) {
  const formatted = useMemo(() => (body ? formatBodyPretty(body) : null), [body]);
  if (!body || !formatted) {
    return (
      <div className="flex flex-col gap-1">
        <h3 className="text-xs font-semibold text-foreground">{title}</h3>
        <p className="text-xs text-muted-foreground">{messages.noBody}</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-semibold text-foreground">{title}</h3>
        <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
          {body.byteLength.toLocaleString()} B{body.truncated ? ' (truncated)' : ''}
        </span>
      </div>

      {formatted.protobufJson && (
        <div className="flex flex-col gap-1">
          <Badge variant="secondary" className="w-fit text-[11px]">
            {messages.bodyDecodedProtobuf}
          </Badge>
          <pre className="max-h-60 overflow-auto rounded-md border bg-muted/40 p-2.5 font-mono text-xs text-foreground">
            {formatted.protobufJson}
          </pre>
        </div>
      )}

      {formatted.base64Text && (
        <div className="flex flex-col gap-1">
          <Badge variant="secondary" className="w-fit text-[11px]">
            {messages.bodyDecodedBase64}
          </Badge>
          <pre className="max-h-48 overflow-auto rounded-md border bg-muted/40 p-2.5 font-mono text-xs text-foreground">
            {formatted.base64Text}
          </pre>
        </div>
      )}

      <pre className="max-h-72 overflow-auto rounded-md border bg-card p-2.5 font-mono text-xs whitespace-pre-wrap break-words text-foreground">
        {formatted.pretty}
      </pre>
    </div>
  );
}

export function RecordInspector({
  record,
  messages,
  onCreateMockFromRecord,
  onResend,
  onToggleArchive,
  onDelete,
  onSendStream,
  onCloseStream
}: RecordInspectorProps) {
  const [injectText, setInjectText] = useState('');

  if (!record) {
    return (
      <aside className="flex min-h-0 flex-1 items-center justify-center bg-card p-6 text-center">
        <p className="max-w-xs text-xs text-muted-foreground">{messages.selectRecordHint}</p>
      </aside>
    );
  }

  const totalTiming = Math.max(1, record.timing.totalMs);
  const waitPct = Math.round((record.timing.waitingMs / totalTiming) * 100);
  const dlPct = Math.max(0, 100 - waitPct);
  const isStream = record.kind === 'ws' || record.kind === 'sse';

  return (
    <aside className="flex min-h-0 flex-1 flex-col bg-card">
      <div className="flex flex-col gap-2 border-b px-3 py-2.5">
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 flex-col gap-0.5">
            <div className="flex items-center gap-1.5">
              <Badge variant="secondary" className="font-mono text-[11px]">
                {record.method}
              </Badge>
              <Badge variant="outline" className="font-mono text-[11px] tabular-nums">
                {record.error ? 'ERR' : (record.status ?? '…')}
              </Badge>
              <span className="text-xs text-muted-foreground">{record.client.label}</span>
            </div>
            <p className="truncate font-mono text-xs text-foreground" title={record.url}>
              {record.url}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <Button size="xs" onClick={() => onCreateMockFromRecord(record)}>
            <SparklesIcon data-icon="inline-start" />
            {messages.actionMockFromResponse}
          </Button>
          <Button size="xs" variant="outline" onClick={() => onResend(record)}>
            <RefreshCwIcon data-icon="inline-start" />
            {messages.actionResend}
          </Button>
          <Button size="xs" variant="outline" onClick={() => onToggleArchive(record)}>
            <ArchiveIcon data-icon="inline-start" />
            {record.archived ? messages.actionUnarchive : messages.actionArchive}
          </Button>
          <Button size="xs" variant="destructive" onClick={() => onDelete(record)}>
            <Trash2Icon data-icon="inline-start" />
            {messages.actionDelete}
          </Button>
        </div>
      </div>

      <Tabs defaultValue="overview" className="flex min-h-0 flex-1 flex-col gap-0">
        <div className="border-b px-3 py-1.5">
          <TabsList>
            <TabsTrigger value="overview">{messages.tabOverview}</TabsTrigger>
            <TabsTrigger value="headers">{messages.tabHeaders}</TabsTrigger>
            <TabsTrigger value="body">{messages.tabBody}</TabsTrigger>
            {isStream && <TabsTrigger value="stream">{messages.tabStream}</TabsTrigger>}
            <TabsTrigger value="mutations">
              {messages.tabMutations} ({record.mutations.length})
            </TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value="overview" className="min-h-0 flex-1 overflow-y-auto p-3">
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5 rounded-md border bg-background p-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">{messages.timingWaiting}</span>
                <span className="font-mono tabular-nums">{record.timing.waitingMs} ms</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">{messages.timingDownloading}</span>
                <span className="font-mono tabular-nums">{record.timing.downloadingMs} ms</span>
              </div>
              <Separator />
              <div className="flex items-center justify-between font-medium">
                <span>{messages.timingTotal}</span>
                <span className="font-mono tabular-nums">{record.timing.totalMs} ms</span>
              </div>
              <div className="mt-1 flex h-2 w-full overflow-hidden rounded-full bg-muted">
                <span style={{ width: `${waitPct}%` }} className="bg-primary" />
                <span style={{ width: `${dlPct}%` }} className="bg-status-ok" />
              </div>
            </div>

            {record.error && (
              <div className="rounded-md border border-destructive/40 bg-destructive/10 p-2.5 text-xs text-destructive">
                {record.error}
              </div>
            )}

            <div className="flex flex-col gap-1.5">
              <h3 className="text-xs font-semibold">{messages.tabMutations}</h3>
              {record.mutations.length === 0 ? (
                <p className="text-xs text-muted-foreground">{messages.noMutations}</p>
              ) : (
                <ul className="flex flex-col gap-1.5">
                  {record.mutations.map((m, idx) => (
                    <li
                      key={`${m.ruleId}-${idx}`}
                      className="flex items-center justify-between gap-2 rounded-md border bg-background px-2.5 py-1.5 text-xs"
                    >
                      <span className="font-medium text-mutation">
                        [{m.kind}] {m.summary}
                      </span>
                      <span className="font-mono text-[11px] text-muted-foreground">{m.ruleId}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </TabsContent>

        <TabsContent value="headers" className="min-h-0 flex-1 overflow-y-auto p-3">
          <div className="flex flex-col gap-4">
            <HeaderSection title={messages.requestHeaders} headers={record.requestHeaders} messages={messages} />
            <HeaderSection title={messages.responseHeaders} headers={record.responseHeaders} messages={messages} />
          </div>
        </TabsContent>

        <TabsContent value="body" className="min-h-0 flex-1 overflow-y-auto p-3">
          <div className="flex flex-col gap-4">
            <BodyBlock title={messages.responseBody} body={record.responseBody} messages={messages} />
            <Separator />
            <BodyBlock title={messages.requestBody} body={record.requestBody} messages={messages} />
          </div>
        </TabsContent>

        {isStream && (
          <TabsContent value="stream" className="min-h-0 flex-1 overflow-y-auto p-3">
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center gap-1.5">
                <Input
                  value={injectText}
                  onChange={(e) => setInjectText(e.target.value)}
                  placeholder={messages.streamInjectPlaceholder}
                  className="flex-1 text-xs"
                />
                <Button
                  size="xs"
                  onClick={() => {
                    if (!injectText.trim()) return;
                    onSendStream(record.id, 'in', injectText);
                    setInjectText('');
                  }}
                >
                  <SendIcon data-icon="inline-start" />
                  {messages.streamSendToClient}
                </Button>
                <Button
                  size="xs"
                  variant="outline"
                  onClick={() => {
                    if (!injectText.trim()) return;
                    onSendStream(record.id, 'out', injectText);
                    setInjectText('');
                  }}
                >
                  {messages.streamSendToServer}
                </Button>
              </div>

              <div className="flex items-center gap-1.5">
                <Button size="xs" variant="destructive" onClick={() => onCloseStream(record.id, 'tcp_reset')}>
                  <UnplugIcon data-icon="inline-start" />
                  {messages.streamCloseReset}
                </Button>
                {record.kind === 'ws' && (
                  <Button size="xs" variant="outline" onClick={() => onCloseStream(record.id, 'ws_close')}>
                    <RadioIcon data-icon="inline-start" />
                    {messages.streamCloseWs}
                  </Button>
                )}
              </div>

              <div className="flex flex-col gap-1.5">
                {(record.frames ?? []).map((frame) => (
                  <div key={frame.id} className="rounded-md border bg-background p-2 text-xs">
                    <div className="mb-1 flex items-center justify-between text-[11px] text-muted-foreground">
                      <span className="font-mono font-medium">
                        {frame.direction === 'in' ? 'IN' : 'OUT'} · {frame.opcode}
                      </span>
                      <span className="tabular-nums">{new Date(frame.timestamp).toLocaleTimeString()}</span>
                    </div>
                    <pre className="overflow-x-auto font-mono whitespace-pre-wrap break-words text-foreground">
                      {frame.data}
                    </pre>
                  </div>
                ))}
              </div>
            </div>
          </TabsContent>
        )}

        <TabsContent value="mutations" className="min-h-0 flex-1 overflow-y-auto p-3">
          {record.mutations.length === 0 ? (
            <p className="text-xs text-muted-foreground">{messages.noMutations}</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {record.mutations.map((m, idx) => (
                <li key={`${m.ruleId}-${idx}`} className="flex flex-col gap-1 rounded-md border bg-background p-2.5 text-xs">
                  <div className="flex items-center justify-between">
                    <Badge variant="secondary">{m.kind}</Badge>
                    <span className="font-mono text-[11px] text-muted-foreground">{m.ruleId}</span>
                  </div>
                  <p className="font-mono text-foreground">{m.summary}</p>
                </li>
              ))}
            </ul>
          )}
        </TabsContent>
      </Tabs>
    </aside>
  );
}
