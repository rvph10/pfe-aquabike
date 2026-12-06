import { spawnSync } from 'node:child_process';
import { createSocket } from 'node:dgram';
import { existsSync } from 'node:fs';

// npm passes its own config to scripts as npm_config_* variables; a nested npm install can reject them.
const env = Object.fromEntries(
  Object.entries(process.env).filter(([key]) => !key.toLowerCase().startsWith('npm_config_')),
);
// `npm run mobile -- --local`: Expo Go uses the API of this PC, started with `npm run dev -- --lan`.
// Otherwise a phone cannot reach it: Expo Go uses the deployed one, unless EXPO_PUBLIC_API_URL is set.
if (process.argv.includes('--local')) {
  env.EXPO_PUBLIC_API_URL = `http://${await lanAddress()}:5000`;
  console.log(`API : ${env.EXPO_PUBLIC_API_URL}`);
}
env.EXPO_PUBLIC_API_URL ??= 'https://api.kineline.lab.upintown.dev';

if (!existsSync('frontend/node_modules')) spawnSync('npm install', { cwd: 'frontend', env, shell: true, stdio: 'inherit' });
process.exit(spawnSync('npx expo start', { cwd: 'frontend', env, shell: true, stdio: 'inherit' }).status ?? 1);

// The PC's address on the Wi-Fi. Connecting a UDP socket sends nothing: it only picks the network card
// that leads out, and not a Docker or WSL one.
function lanAddress() {
  return new Promise((resolve, reject) => {
    const socket = createSocket('udp4');
    socket.on('error', reject);
    socket.connect(53, '8.8.8.8', () => {
      resolve(socket.address().address);
      socket.close();
    });
  });
}
