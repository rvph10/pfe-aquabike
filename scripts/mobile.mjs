import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';

// npm passes its own config to scripts as npm_config_* variables; a nested npm install can reject them.
const env = Object.fromEntries(
  Object.entries(process.env).filter(([key]) => !key.toLowerCase().startsWith('npm_config_')),
);
// A phone cannot reach the API on this PC: Expo Go uses the deployed one, unless EXPO_PUBLIC_API_URL is set.
env.EXPO_PUBLIC_API_URL ??= 'https://api.kineline.lab.upintown.dev';

if (!existsSync('frontend/node_modules')) spawnSync('npm install', { cwd: 'frontend', env, shell: true, stdio: 'inherit' });
process.exit(spawnSync('npx expo start', { cwd: 'frontend', env, shell: true, stdio: 'inherit' }).status ?? 1);
