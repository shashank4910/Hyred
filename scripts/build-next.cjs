// Next 15.5's process workers require IPC pipes unavailable in some Windows
// sandboxes. Leave ordinary builds on Next's default process implementation.
const threaded = process.env.HYRED_BUILD_THREADS ??=
  process.platform === 'win32' && process.env.CODEX_WINDOWS_SANDBOX_PACKAGE_FAMILY ? '1' : '0';

if (threaded === '1') {
  const { Worker } = require('next/dist/compiled/jest-worker');
  const send = Worker.prototype._callFunctionWithArgs;
  if (!send) throw new Error('Check Next worker compatibility after updating Next.js');
  // Process IPC serializes the config as JSON. Do the same only for the two
  // config references in exportPages. Build callbacks cannot cross threads.
  Worker.prototype._callFunctionWithArgs = function (method, ...args) {
    if (method === 'exportPages' && args[0]?.nextConfig) {
      const input = args[0];
      const nextConfig = JSON.parse(JSON.stringify(input.nextConfig));
      args[0] = { ...input, nextConfig, options: { ...input.options, nextConfig } };
    }
    return send.call(this, method, ...args);
  };
}
process.argv.splice(2, 0, 'build');
require('next/dist/bin/next');
