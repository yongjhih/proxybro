import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type {
  ApiCollection,
  ApiEnvironment,
  ApiRequestItem,
  WorkbenchSnapshot
} from '@proxybro/core';

interface PersistedWorkbenchFile {
  readonly version: 1;
  readonly activeEnvironmentId: string | null;
  readonly collections: readonly ApiCollection[];
  readonly environments: readonly ApiEnvironment[];
}

export class WorkbenchStore {
  private readonly filePath: string;
  private collections: ApiCollection[] = [];
  private environments: ApiEnvironment[] = [];
  private activeEnvironmentId: string | null = null;

  constructor(dataDir: string) {
    this.filePath = join(dataDir, 'workbench.json');
    this.load();
  }

  private load(): void {
    if (!existsSync(this.filePath)) return;
    try {
      const parsed = JSON.parse(readFileSync(this.filePath, 'utf8')) as Partial<PersistedWorkbenchFile>;
      if (Array.isArray(parsed.collections)) this.collections = [...parsed.collections];
      if (Array.isArray(parsed.environments)) this.environments = [...parsed.environments];
      if (typeof parsed.activeEnvironmentId === 'string' || parsed.activeEnvironmentId === null) {
        this.activeEnvironmentId = parsed.activeEnvironmentId;
      }
    } catch {
      // Ignore corrupt workbench file rather than crashing proxy startup
    }
  }

  private persist(): void {
    mkdirSync(dirname(this.filePath), { recursive: true, mode: 0o700 });
    const payload: PersistedWorkbenchFile = {
      version: 1,
      activeEnvironmentId: this.activeEnvironmentId,
      collections: this.collections,
      environments: this.environments
    };
    const tmp = `${this.filePath}.tmp-${process.pid}-${Date.now()}`;
    writeFileSync(tmp, `${JSON.stringify(payload, null, 2)}\n`, { mode: 0o600 });
    renameSync(tmp, this.filePath);
  }

  snapshot(): WorkbenchSnapshot {
    return {
      collections: this.collections,
      environments: this.environments,
      activeEnvironmentId: this.activeEnvironmentId
    };
  }

  listCollections(): readonly ApiCollection[] {
    return this.collections;
  }

  getCollection(id: string): ApiCollection | undefined {
    return this.collections.find((c) => c.id === id);
  }

  upsertCollection(input: {
    readonly id?: string;
    readonly name: string;
    readonly description?: string;
    readonly requests?: readonly ApiRequestItem[];
  }): ApiCollection {
    const now = Date.now();
    const id = input.id?.trim() || `col-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const existing = this.collections.find((c) => c.id === id);
    const next: ApiCollection = {
      id,
      name: input.name.trim() || 'Untitled Collection',
      ...(input.description !== undefined
        ? { description: input.description }
        : existing?.description !== undefined
          ? { description: existing.description }
          : {}),
      requests: input.requests ? [...input.requests] : existing ? [...existing.requests] : [],
      createdAt: existing?.createdAt ?? now,
      updatedAt: now
    };
    this.collections = existing
      ? this.collections.map((c) => (c.id === id ? next : c))
      : [...this.collections, next];
    this.persist();
    return next;
  }

  deleteCollection(id: string): boolean {
    const before = this.collections.length;
    this.collections = this.collections.filter((c) => c.id !== id);
    if (this.collections.length !== before) {
      this.persist();
      return true;
    }
    return false;
  }

  saveRequestToCollection(collectionId: string, request: ApiRequestItem): ApiCollection {
    const now = Date.now();
    let col = this.collections.find((c) => c.id === collectionId);
    if (!col) {
      col = this.upsertCollection({ id: collectionId, name: 'Captured Requests' });
    }
    const existingIdx = col.requests.findIndex((r) => r.id === request.id);
    const stamped: ApiRequestItem = {
      ...request,
      id: request.id || `req-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      createdAt: request.createdAt || now,
      updatedAt: now
    };
    const nextRequests =
      existingIdx >= 0
        ? col.requests.map((r, i) => (i === existingIdx ? stamped : r))
        : [...col.requests, stamped];
    return this.upsertCollection({
      id: col.id,
      name: col.name,
      ...(col.description !== undefined ? { description: col.description } : {}),
      requests: nextRequests
    });
  }

  deleteRequestFromCollection(collectionId: string, requestId: string): ApiCollection | null {
    const col = this.collections.find((c) => c.id === collectionId);
    if (!col) return null;
    const nextRequests = col.requests.filter((r) => r.id !== requestId);
    return this.upsertCollection({
      id: col.id,
      name: col.name,
      ...(col.description !== undefined ? { description: col.description } : {}),
      requests: nextRequests
    });
  }

  listEnvironments(): readonly ApiEnvironment[] {
    return this.environments;
  }

  getEnvironment(id: string): ApiEnvironment | undefined {
    return this.environments.find((e) => e.id === id);
  }

  getActiveEnvironment(): ApiEnvironment | undefined {
    if (!this.activeEnvironmentId) return undefined;
    return this.getEnvironment(this.activeEnvironmentId);
  }

  setActiveEnvironment(id: string | null): string | null {
    if (id !== null && !this.environments.some((e) => e.id === id)) {
      throw new Error(`Environment not found: ${id}`);
    }
    this.activeEnvironmentId = id;
    this.persist();
    return this.activeEnvironmentId;
  }

  upsertEnvironment(input: {
    readonly id?: string;
    readonly name: string;
    readonly variables: readonly ApiEnvironment['variables'][number][];
  }): ApiEnvironment {
    const now = Date.now();
    const id = input.id?.trim() || `env-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const existing = this.environments.find((e) => e.id === id);
    const next: ApiEnvironment = {
      id,
      name: input.name.trim() || 'Default Environment',
      variables: input.variables.map((v) => ({
        key: v.key.trim(),
        value: v.value,
        ...(v.secret !== undefined ? { secret: v.secret } : {}),
        enabled: v.enabled !== false
      })),
      createdAt: existing?.createdAt ?? now,
      updatedAt: now
    };
    this.environments = existing
      ? this.environments.map((e) => (e.id === id ? next : e))
      : [...this.environments, next];
    if (!this.activeEnvironmentId) {
      this.activeEnvironmentId = next.id;
    }
    this.persist();
    return next;
  }

  deleteEnvironment(id: string): boolean {
    const before = this.environments.length;
    this.environments = this.environments.filter((e) => e.id !== id);
    if (this.activeEnvironmentId === id) {
      this.activeEnvironmentId = this.environments[0]?.id ?? null;
    }
    if (this.environments.length !== before) {
      this.persist();
      return true;
    }
    return false;
  }
}
