// TEMPORARY CI diagnostic (removed before merge): times ways to list processes on Windows.
import { execFile, spawn } from 'node:child_process';

const PS =
  'Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId | ConvertTo-Json -Compress';
function viaExecFile(cmd, args) {
  return new Promise((resolve) => {
    const t = Date.now();
    const c = execFile(
      cmd,
      args,
      { windowsHide: true, maxBuffer: 64 << 20, timeout: 60_000 },
      (e, out, err) =>
        resolve({
          ms: Date.now() - t,
          out: out.length,
          err: String(err).slice(0, 300),
          e: e?.message.slice(0, 200),
        }),
    );
    c.stdin?.end();
  });
}
function viaSpawn(cmd, args) {
  return new Promise((resolve) => {
    const t = Date.now();
    let out = 0,
      err = '';
    const c = spawn(cmd, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const timer = setTimeout(() => c.kill(), 60_000);
    c.stdout.on('data', (d) => (out += d.length));
    c.stderr.on('data', (d) => (err += d));
    c.on('error', (e) => {
      clearTimeout(timer);
      resolve({ ms: Date.now() - t, e: e.message });
    });
    c.on('exit', (code) => resolve({ ms: Date.now() - t, out, code, err: err.slice(0, 300) }));
    c.on('close', () => clearTimeout(timer));
  });
}
const base = ['-NoProfile', '-NonInteractive', '-Command'];
const cases = {
  psGetProcess: () =>
    viaExecFile('powershell.exe', [
      ...base,
      'Get-Process | Select-Object Id | ConvertTo-Json -Compress',
    ]),
  cimExecFile: () => viaExecFile('powershell.exe', [...base, PS]),
  cimSpawnIgnoreStdin: () => viaSpawn('powershell.exe', [...base, PS]),
  cimSpawnAgain: () => viaSpawn('powershell.exe', [...base, PS]),
  cimProps: () =>
    viaSpawn('powershell.exe', [
      ...base,
      'Get-CimInstance -ClassName Win32_Process -Property ProcessId,ParentProcessId | ForEach-Object { "$($_.ProcessId) $($_.ParentProcessId)" }',
    ]),
  wmiObject: () =>
    viaSpawn('powershell.exe', [
      ...base,
      'Get-WmiObject Win32_Process | ForEach-Object { "$($_.ProcessId) $($_.ParentProcessId)" }',
    ]),
  wmic: () => viaSpawn('wmic', ['process', 'get', 'ProcessId,ParentProcessId']),
  pwsh: () =>
    viaSpawn('pwsh', [...base, 'Get-Process | ForEach-Object { "$($_.Id) $($_.Parent.Id)" }']),
};
for (const [name, run] of Object.entries(cases)) console.log(name, JSON.stringify(await run()));
