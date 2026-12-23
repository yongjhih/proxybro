import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ProxybroServer, createDefaultServerConfig } from '@proxybro/server';
import { runCli } from '../src/index.js';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'proxybro-cli-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('@proxybro/cli end-to-end commands', () => {
  it('runs status, mock add, recipe mocks, and header add against a live server', async () => {
    const server = new ProxybroServer({
      ...createDefaultServerConfig(makeTempDir()),
      port: 0
    });
    const { port } = await server.start();
    const env = { PROXYBRO_URL: `http://127.0.0.1:${port}`, PROXYBRO_KEY: server.apiKey };

    const capture = async (argv: string[]) => {
      const out: string[] = [];
      const err: string[] = [];
      const code = await runCli(argv, {
        stdout: (s) => out.push(s),
        stderr: (s) => err.push(s),
        env
      });
      return { code, stdout: out.join('\n'), stderr: err.join('\n') };
    };

    try {
      const help = await capture(['help']);
      expect(help.code).toBe(0);
      expect(help.stdout).toContain('proxybro serve');
      expect(help.stdout).toContain('proxybro start');

      const pauseRes = await capture(['pause']);
      expect(pauseRes.code).toBe(0);
      expect(JSON.parse(pauseRes.stdout).recordingEnabled).toBe(false);

      const resumeRes = await capture(['resume']);
      expect(resumeRes.code).toBe(0);
      expect(JSON.parse(resumeRes.stdout).recordingEnabled).toBe(true);

      const mockOff = await capture(['mock', 'disable']);
      expect(mockOff.code).toBe(0);
      expect(JSON.parse(mockOff.stdout).mocksEnabled).toBe(false);

      const mockOn = await capture(['mock', 'enable']);
      expect(mockOn.code).toBe(0);
      expect(JSON.parse(mockOn.stdout).mocksEnabled).toBe(true);

      const st = await capture(['status', '--json']);
      expect(st.code).toBe(0);
      expect(JSON.parse(st.stdout).ok).toBe(true);

      const addMock = await capture([
        'mock',
        'add',
        'GET',
        'https://api.example.com/v1/*',
        '--status',
        '503',
        '--body',
        '{"err":"maintenance"}',
        '--client',
        'lan:10.0.0.5'
      ]);
      expect(addMock.code).toBe(0);
      expect(JSON.parse(addMock.stdout).clientScope).toEqual({
        mode: 'selected',
        clients: ['lan:10.0.0.5']
      });

      const addHeader = await capture([
        'header',
        'add',
        'https://api.example.com/**',
        '--put',
        'x-env: content-qa',
        '--client',
        'lan:10.0.0.5'
      ]);
      expect(addHeader.code).toBe(0);
      expect(JSON.parse(addHeader.stdout).headerName).toBe('x-env');

      const recMocks = await capture(['recipe', 'mocks']);
      expect(recMocks.code).toBe(0);
      expect(recMocks.stdout).toContain('https://api.example.com/v1/*');

      // Slow network / throttling CLI parity
      const slowList = await capture(['slow', 'list']);
      expect(slowList.code).toBe(0);
      expect(JSON.parse(slowList.stdout).profiles.some((p: { id: string }) => p.id === 'slow-3g')).toBe(true);

      const slowSet = await capture(['slow', 'set', 'slow-3g']);
      expect(slowSet.code).toBe(0);
      expect(JSON.parse(slowSet.stdout).activeNetworkProfileId).toBe('slow-3g');

      const slowCustom = await capture([
        'slow',
        'custom',
        '--name',
        'Elevator',
        '--latency',
        '800',
        '--down',
        '32000',
        '--up',
        '16000'
      ]);
      expect(slowCustom.code).toBe(0);
      expect(JSON.parse(slowCustom.stdout).activeNetworkProfileId).toBe('custom-slow');

      const slowOff = await capture(['slow', 'off']);
      expect(slowOff.code).toBe(0);
      expect(JSON.parse(slowOff.stdout).activeNetworkProfileId).toBeNull();

      // MCP slow network profile parity
      const mcpSet = await fetch(`http://127.0.0.1:${port}/mcp`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 9,
          method: 'tools/call',
          params: { name: 'set_network_profile', arguments: { profileId: 'fast-3g' } }
        })
      });
      expect(mcpSet.status).toBe(200);
      const mcpList = await fetch(`http://127.0.0.1:${port}/app/mcp`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 10,
          method: 'tools/call',
          params: { name: 'list_network_profiles', arguments: {} }
        })
      });
      const mcpListJson = (await mcpList.json()) as { result: { content: { text: string }[] } };
      expect(mcpListJson.result.content[0]?.text).toContain('"activeNetworkProfileId": "fast-3g"');

      // Built-in traffic simulator via CLI -> bulk archive list -> delete archived
      const simCli = await capture(['sim', '--rounds', '1']);
      expect(simCli.code).toBe(0);
      expect(JSON.parse(simCli.stdout).sent).toBe(11);

      const archAll = await capture(['archive', '--json']);
      expect(archAll.code).toBe(0);
      expect(JSON.parse(archAll.stdout).count).toBeGreaterThanOrEqual(8);

      const delArch = await capture(['delete', '--archived']);
      expect(delArch.code).toBe(0);
      expect(JSON.parse(delArch.stdout).deleted).toBeGreaterThanOrEqual(8);
    } finally {
      await server.stop();
    }
  });
});
