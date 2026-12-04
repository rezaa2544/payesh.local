// Cross-platform direct agent commands. Windows .bat/.cmd tools run through PowerShell,
// never bash and never an interpolated cmd.exe command line.
import { spawnSync } from 'node:child_process';
export function commandSpec(program, args, platform = process.platform) {
  if (typeof program !== 'string' || !program || !Array.isArray(args) || !args.every(x => typeof x === 'string')) throw Error('Invalid command arguments');
  if ([program, ...args].some(x => x.includes('\0'))) throw Error('NUL in command argument');
  if (platform !== 'win32') return { program, args };
  const literal = x => "'" + x.replaceAll("'", "''") + "'";
  const script = "$ProgressPreference='SilentlyContinue'; $ErrorActionPreference='Stop'; & " + literal(program) + ' @(' + args.map(literal).join(',') + '); if ($LASTEXITCODE -ne $null) { exit $LASTEXITCODE }';
  return { program: 'powershell.exe', args: ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')] };
}
export function agentSpawn(program, args, options = {}) {
  const spec = commandSpec(program, args);
  return spawnSync(spec.program, spec.args, { ...options, shell: false });
}
