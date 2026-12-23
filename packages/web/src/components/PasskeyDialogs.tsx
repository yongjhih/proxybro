import { useState } from 'react';
import type { PairingRequestView } from '@proxybro/core';
import { FingerprintIcon, ShieldCheckIcon, ShieldXIcon } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import type { AppMessages } from '@/i18n/messages';

interface HostApprovalDialogProps {
  readonly pairing: PairingRequestView | null;
  readonly requireMutualPasskey: boolean;
  readonly messages: AppMessages;
  readonly onApprove: (pairing: PairingRequestView) => Promise<void>;
  readonly onReject: (pairing: PairingRequestView) => Promise<void>;
}

export function HostPasskeyApprovalDialog({
  pairing,
  requireMutualPasskey,
  messages,
  onApprove,
  onReject
}: HostApprovalDialogProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!pairing) return null;

  const handle = async (approve: boolean) => {
    setBusy(true);
    setError(null);
    try {
      if (approve) await onApprove(pairing);
      else await onReject(pairing);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={Boolean(pairing)} onOpenChange={() => {}}>
      <DialogContent showCloseButton={false} className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ShieldCheckIcon className="size-4 text-primary" />
            {messages.hostPairTitle}
          </DialogTitle>
          <DialogDescription>{messages.hostPairDesc}</DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-3 rounded-lg border bg-muted/40 p-3 text-xs">
          <div className="flex items-center justify-between">
            <span className="text-muted-foreground">{messages.pairDeviceLabel}</span>
            <span className="font-medium text-foreground">{pairing.clientLabel}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-muted-foreground">IP</span>
            <span className="font-mono text-foreground">{pairing.clientIp}</span>
          </div>
          <div className="flex flex-col items-center gap-1 rounded-md border bg-background py-3">
            <span className="text-[11px] text-muted-foreground">{messages.pairCodeLabel}</span>
            <span className="font-mono text-2xl font-semibold tracking-widest text-primary tabular-nums">
              {pairing.verificationCode}
            </span>
          </div>
          <div className="flex items-center justify-between text-[11px]">
            <span>{messages.pairClientStatus}</span>
            <Badge variant={pairing.clientVerified ? 'secondary' : 'outline'}>
              {pairing.clientVerified ? messages.pairVerified : messages.pairWaiting}
            </Badge>
          </div>
        </div>

        {error && (
          <p className="rounded-md border border-destructive/40 bg-destructive/10 p-2 text-xs text-destructive">
            {error}
          </p>
        )}

        <DialogFooter>
          <Button variant="destructive" size="sm" disabled={busy} onClick={() => void handle(false)}>
            <ShieldXIcon data-icon="inline-start" />
            {messages.pairReject}
          </Button>
          <Button size="sm" disabled={busy} onClick={() => void handle(true)}>
            <FingerprintIcon data-icon="inline-start" />
            {requireMutualPasskey ? messages.hostPairApprovePasskey : messages.hostPairApprove}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

interface RemotePairingDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly activePairing: PairingRequestView | null;
  readonly hasRegisteredDevices?: boolean;
  readonly messages: AppMessages;
  readonly onReconnectPasskey?: () => Promise<void>;
  readonly onStartPairing: (clientLabel: string) => Promise<void>;
  readonly onVerifyClientPasskey: (pairing: PairingRequestView) => Promise<void>;
}

export function RemotePairingDialog({
  open,
  onOpenChange,
  activePairing,
  hasRegisteredDevices = false,
  messages,
  onReconnectPasskey,
  onStartPairing,
  onVerifyClientPasskey
}: RemotePairingDialogProps) {
  const [label, setLabel] = useState('Mobile Browser');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FingerprintIcon className="size-4 text-primary" />
            {messages.remotePairTitle}
          </DialogTitle>
          <DialogDescription>{messages.remotePairDesc}</DialogDescription>
        </DialogHeader>

        {!activePairing ? (
          <div className="flex flex-col gap-3">
            {hasRegisteredDevices && onReconnectPasskey && (
              <div className="flex flex-col gap-2 rounded-md border border-primary/30 bg-primary/5 p-3">
                <p className="text-xs text-muted-foreground">{messages.remotePairReconnectHint}</p>
                <Button
                  size="sm"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    setError(null);
                    try {
                      await onReconnectPasskey();
                    } catch (err) {
                      setError(err instanceof Error ? err.message : String(err));
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  <FingerprintIcon data-icon="inline-start" />
                  {messages.remotePairReconnect}
                </Button>
              </div>
            )}

            <label className="flex flex-col gap-1 text-xs">
              <span>{messages.pairDeviceLabel}</span>
              <Input value={label} onChange={(e) => setLabel(e.target.value)} />
            </label>
            {error && <p className="text-xs text-destructive">{error}</p>}
            <Button
              size="sm"
              variant={hasRegisteredDevices ? 'outline' : 'default'}
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setError(null);
                try {
                  await onStartPairing(label);
                } catch (err) {
                  setError(err instanceof Error ? err.message : String(err));
                } finally {
                  setBusy(false);
                }
              }}
            >
              <FingerprintIcon data-icon="inline-start" />
              {messages.remotePairStart}
            </Button>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <div className="flex flex-col items-center gap-1 rounded-md border bg-muted/40 py-3">
              <span className="text-[11px] text-muted-foreground">{messages.pairCodeLabel}</span>
              <span className="font-mono text-2xl font-semibold tracking-widest text-primary tabular-nums">
                {activePairing.verificationCode}
              </span>
            </div>

            <div className="flex items-center justify-between text-xs">
              <span>{messages.pairHostStatus}</span>
              <Badge variant={activePairing.hostApproved ? 'secondary' : 'outline'}>
                {activePairing.hostApproved ? messages.pairVerified : messages.pairWaiting}
              </Badge>
            </div>
            {!activePairing.hostApproved && (
              <p className="rounded-md border bg-muted/40 px-2.5 py-2 text-[11px] text-muted-foreground">
                {messages.pairOpenHostHint}{' '}
                <a
                  href="http://localhost:8888/"
                  target="_blank"
                  rel="noreferrer"
                  className="font-mono font-medium text-primary underline"
                >
                  http://localhost:8888/
                </a>
              </p>
            )}
            <div className="flex items-center justify-between text-xs">
              <span>{messages.pairClientStatus}</span>
              <Badge variant={activePairing.clientVerified ? 'secondary' : 'outline'}>
                {activePairing.clientVerified ? messages.pairVerified : messages.pairWaiting}
              </Badge>
            </div>

            {error && (
              <p className="rounded-md border border-destructive/40 bg-destructive/10 p-2 text-xs text-destructive">
                {error}
              </p>
            )}

            {!activePairing.clientVerified && (
              <Button
                size="sm"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  setError(null);
                  try {
                    await onVerifyClientPasskey(activePairing);
                  } catch (err) {
                    setError(err instanceof Error ? err.message : String(err));
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                <FingerprintIcon data-icon="inline-start" />
                {messages.remotePairVerifyClient}
              </Button>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

interface WritePasskeyPromptProps {
  readonly open: boolean;
  readonly mode?: 'remote-write' | 'host-write';
  readonly actionLabel: string;
  readonly initialError?: string | null;
  readonly messages: AppMessages;
  readonly onConfirm: () => Promise<void>;
  readonly onCancel: () => void;
}

export function WritePasskeyPromptDialog({
  open,
  mode = 'remote-write',
  actionLabel,
  initialError = null,
  messages,
  onConfirm,
  onCancel
}: WritePasskeyPromptProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(initialError);

  const displayedError = error ?? initialError;

  const isHost = mode === 'host-write';
  const title = isHost ? messages.hostWritePasskeyTitle : messages.writePasskeyTitle;
  const desc = isHost ? messages.hostWritePasskeyDesc : messages.writePasskeyDesc;
  const confirmLabel = isHost ? messages.hostWritePasskeyConfirm : messages.writePasskeyConfirm;

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onCancel()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FingerprintIcon className="size-4 text-primary" />
            {title}
          </DialogTitle>
          <DialogDescription>{desc}</DialogDescription>
        </DialogHeader>

        <div className="rounded-md border bg-muted/40 px-3 py-2 font-mono text-xs text-foreground">
          {actionLabel}
        </div>

        {displayedError && <p className="text-xs text-destructive">{displayedError}</p>}

        <DialogFooter>
          <Button variant="outline" size="sm" disabled={busy} onClick={onCancel}>
            {messages.cancel}
          </Button>
          <Button
            size="sm"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                await onConfirm();
              } catch (err) {
                setError(err instanceof Error ? err.message : String(err));
              } finally {
                setBusy(false);
              }
            }}
          >
            <FingerprintIcon data-icon="inline-start" />
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
