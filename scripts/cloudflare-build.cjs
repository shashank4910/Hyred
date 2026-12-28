const { spawnSync } = require('node:child_process');
const result = spawnSync('opennextjs-cloudflare', ['build'], {
  stdio: 'inherit',
  shell: process.platform === 'win32',
  env: { ...process.env, HYRED_CF_BUILD: '1' },
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
