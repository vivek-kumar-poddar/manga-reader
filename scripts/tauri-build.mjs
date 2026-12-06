import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const tauriCliPath = require.resolve('@tauri-apps/cli/tauri.js');

const rawArgs = process.argv.slice(2);
const requireSigning =
  rawArgs.includes('--require-signing') ||
  process.env.TAURI_REQUIRE_SIGNING === '1' ||
  process.env.TAURI_REQUIRE_SIGNING === 'true';

const forwardedArgs = rawArgs.filter((arg) => arg !== '--require-signing');

const hasSigningKey = Boolean(
  process.env.TAURI_SIGNING_PRIVATE_KEY?.trim() ||
  process.env.TAURI_SIGNING_PRIVATE_KEY_PATH?.trim() ||
  process.env.TAURI_PRIVATE_KEY?.trim(),
);

const buildArgs = ['build'];
if (!hasSigningKey && !requireSigning) {
  console.warn(
    '[tauri:build] TAURI_SIGNING_PRIVATE_KEY is not set; building local bundle with createUpdaterArtifacts=false. ' +
      'Set TAURI_SIGNING_PRIVATE_KEY (or use npm run tauri:build:signed) for signed updater artifacts.',
  );
  buildArgs.push('--config', JSON.stringify({ bundle: { createUpdaterArtifacts: false } }));
}
buildArgs.push(...forwardedArgs);

const result = spawnSync(process.execPath, [tauriCliPath, ...buildArgs], {
  stdio: 'inherit',
  env: {
    ...process.env,
    VITE_TARGET: 'desktop',
  },
});

if (result.error) {
  console.error(result.error);
  process.exit(1);
}

process.exit(result.status ?? 1);
