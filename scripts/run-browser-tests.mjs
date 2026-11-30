// Own the server process explicitly so Windows shells do not leave test servers
// behind after Playwright exits. No real credentials are used by security tests.
import { spawn, spawnSync } from 'node:child_process';
const security = process.argv[2] === 'security';
const port = security ? 3101 : 3000;
const readyPath = security ? '/api/public/quotes/b46ffadc-f332-4f50-a28f-003000000001' : '/demo';
let server; let testProcess;
function stop(child) {
  if (!child?.pid || child.exitCode !== null) return;
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
  else child.kill('SIGTERM');
  child.stdout?.destroy(); child.stderr?.destroy();
}
for (const signal of ['SIGINT','SIGTERM']) process.once(signal, () => { stop(testProcess); stop(server); process.exit(130); });
let exitCode = 1;
try {
  const url = `http://127.0.0.1:${port}${readyPath}`;
  let ready = await fetch(url, { signal: AbortSignal.timeout(1000) }).then(response => response.ok).catch(() => false);
  if (!ready) {
    const args = security ? ['tests/fixtures/security-server.mjs'] : ['node_modules/next/dist/bin/next', 'start', '--hostname','127.0.0.1','--port',String(port)];
    server = spawn(process.execPath, args, { stdio: ['ignore','pipe','pipe'], windowsHide: true });
    server.stdout.on('data', data => process.stdout.write(data));
    server.stderr.on('data', data => process.stderr.write(data));
    for (let i=0;i<180&&!ready;i++) {
      if (server.exitCode !== null) throw new Error('Browser test server stopped. Run npm run build before browser tests.');
      ready = await fetch(url, { signal: AbortSignal.timeout(1000) }).then(response => response.ok).catch(() => false);
      if (!ready) await new Promise(resolve => setTimeout(resolve,1000));
    }
  }
  if (!ready) throw new Error('Browser test server did not become ready.');
  testProcess = spawn(process.execPath, ['node_modules/@playwright/test/cli.js','test',
    '--config', security ? 'playwright.security.config.ts' : 'playwright.config.ts', ...process.argv.slice(3)], {
    env: { ...process.env, BROWSER_TEST_SERVER_EXTERNAL:'1' }, stdio:'inherit', windowsHide:true,
  });
  exitCode = await new Promise(resolve => testProcess.once('exit', code => resolve(code ?? 1)));
} catch (error) { console.error(error.message); }
finally { stop(testProcess); stop(server); }
process.exit(exitCode);
