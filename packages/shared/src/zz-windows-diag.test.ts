// TEMPORARY CI diagnostic (removed before merge): which way of listing processes works inside vitest on Windows.
import { execFile, spawn } from 'node:child_process';
import { describe, it } from 'vitest';

const PS =
  'Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId | ConvertTo-Json -Compress';
const base = ['-NoProfile', '-NonInteractive'];

function viaSpawn(cmd: string, args: string[], stdin: 'ignore' | 'pipe'): Promise<string> {
  return new Promise((resolve) => {
    const t = Date.now();
    let out = 0;
    let err = '';
    const c = spawn(cmd, args, { windowsHide: true, stdio: [stdin, 'pipe', 'pipe'] });
    if (stdin === 'pipe') c.stdin?.end();
    const timer = setTimeout(() => c.kill(), 15_000);
    c.stdout?.on('data', (d: Buffer) => (out += d.length));
    c.stderr?.on('data', (d: Buffer) => (err += d.toString()));
    c.on('error', (e) => {
      clearTimeout(timer);
      resolve(`error ${e.message}`);
    });
    c.on('close', (code) => {
      clearTimeout(timer);
      resolve(
        `${String(Date.now() - t)}ms out=${String(out)} code=${String(code)} err=${err.slice(0, 200)}`,
      );
    });
  });
}
function viaExecFile(args: string[]): Promise<string> {
  return new Promise((resolve) => {
    const t = Date.now();
    const c = execFile('powershell.exe', args, { windowsHide: true, timeout: 15_000 }, (e, out) => {
      resolve(
        `${String(Date.now() - t)}ms out=${String(out.length)} e=${e?.message.slice(0, 100) ?? ''}`,
      );
    });
    c.stdin?.end();
  });
}

describe.runIf(process.platform === 'win32')('windows process listing diagnostic', () => {
  it('times the options', { timeout: 200_000 }, async () => {
    const cases: [string, () => Promise<string>][] = [
      ['psEcho', () => viaSpawn('powershell.exe', [...base, '-Command', '1'], 'ignore')],
      ['cimExecFile', () => viaExecFile([...base, '-Command', PS])],
      ['cimSpawnIgnore', () => viaSpawn('powershell.exe', [...base, '-Command', PS], 'ignore')],
      ['cimSpawnPipe', () => viaSpawn('powershell.exe', [...base, '-Command', PS], 'pipe')],
      [
        'cimInputNone',
        () =>
          viaSpawn('powershell.exe', [...base, '-InputFormat', 'None', '-Command', PS], 'ignore'),
      ],
      [
        'wmiObject',
        () =>
          viaSpawn(
            'powershell.exe',
            [
              ...base,
              '-Command',
              'Get-WmiObject Win32_Process | ForEach-Object { "$($_.ProcessId) $($_.ParentProcessId)" }',
            ],
            'ignore',
          ),
      ],
      ['pwsh', () => viaSpawn('pwsh', [...base, '-Command', PS], 'ignore')],
      [
        'cmdWrapped',
        () =>
          viaSpawn(
            'cmd.exe',
            ['/d', '/s', '/c', `powershell.exe -NoProfile -NonInteractive -Command "${PS}"`],
            'ignore',
          ),
      ],
    ];
    for (const [name, run] of cases) console.log(`DIAG ${name}: ${await run()}`);
    console.log(`DIAG env PSModulePath=${process.env['PSModulePath'] ?? ''}`);
  });
});
