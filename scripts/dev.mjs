import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';

// npm passes its own config to scripts as npm_config_* variables; a nested npm install can reject them.
const env = Object.fromEntries(
  Object.entries(process.env).filter(([key]) => !key.toLowerCase().startsWith('npm_config_')),
);
const isWindows = process.platform === 'win32';
// `npm run dev -- --lan`: the API also answers on the local network, for Expo Go (`npm run mobile -- --local`).
const lan = process.argv.includes('--lan');

function runSync(command, cwd) {
  if (spawnSync(command, { cwd, env, shell: true, stdio: 'inherit' }).status !== 0) process.exit(1);
}

runSync('docker compose up -d --wait');
if (!existsSync('frontend/node_modules')) runSync('npm install', 'frontend');

const services = [
  {
    name: 'api',
    color: 36,
    command: `dotnet watch run --project backend/src/Kineline.Api --non-interactive${lan ? ' -- --urls http://0.0.0.0:5000' : ''}`,
    // .NET file watchers each take an inotify instance; Linux allows only 128 per user by default.
    env: { DOTNET_USE_POLLING_FILE_WATCHER: '1' },
  },
  { name: 'web', color: 32, command: 'npm run web', cwd: 'frontend' },
];

let stopping = false;

function signalGroup(child, signal) {
  try {
    process.kill(-child.pid, signal);
  } catch {
    // group already gone
  }
}

function stopAll() {
  if (stopping) return;
  stopping = true;
  for (const child of children) {
    if (isWindows) spawnSync(`taskkill /pid ${child.pid} /T /F`, { shell: true });
    else signalGroup(child, 'SIGTERM');
  }
  // dotnet watch ignores SIGTERM without a terminal
  setTimeout(() => {
    if (!isWindows) for (const child of children) signalGroup(child, 'SIGKILL');
    process.exit(0);
  }, 2000);
}

const children = services.map(({ name, color, command, cwd, env: extraEnv }) => {
  const child = spawn(command, {
    cwd,
    env: { ...env, ...extraEnv, FORCE_COLOR: '1' },
    shell: true,
    detached: !isWindows,
  });
  const prefix = `\x1b[${color}m[${name}]\x1b[0m `;
  for (const stream of [child.stdout, child.stderr]) {
    let rest = '';
    stream.on('data', (chunk) => {
      const lines = (rest + chunk).split('\n');
      rest = lines.pop();
      for (const line of lines) process.stdout.write(prefix + line + '\n');
    });
  }
  child.on('exit', (code) => {
    if (!stopping) console.log(`${prefix}stopped (code ${code})`);
    stopAll();
  });
  return child;
});

process.on('SIGINT', stopAll);
process.on('SIGTERM', stopAll);
