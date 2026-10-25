import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import test from 'node:test';

test('local API rejects invalid paths and non-GET methods like the production handler', async (t) => {
  const probe = createServer();
  probe.listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const port = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));
  const child = spawn(process.execPath, ['server.mjs'], {
    cwd: new URL('..', import.meta.url), env: { ...process.env, PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(async () => { if (child.exitCode === null) { const stopped = once(child, 'close'); child.kill(); await stopped; } });
  await new Promise((resolve, reject) => {
    let output = '';
    const timer = setTimeout(() => reject(new Error('Local server did not start: ' + output)), 10000);
    const fail = (error) => { clearTimeout(timer); reject(error); };
    child.once('error', fail);
    child.once('exit', () => fail(new Error('Local server exited: ' + output)));
    child.stdout.on('data', (data) => {
      output += data;
      if (output.includes(`http://127.0.0.1:${port}`)) { clearTimeout(timer); resolve(); }
    });
    child.stderr.on('data', (data) => { output += data; });
  });
  const invalid = await fetch(`http://127.0.0.1:${port}/api/page?path=https%3A%2F%2Fexample.com`);
  assert.equal(invalid.status, 400);
  assert.deepEqual(await invalid.json(), { error: 'Percorso non consentito' });
  const unsupported = await fetch(`http://127.0.0.1:${port}/api/page?path=%2Faccordi%2Ftest%2F`, { method: 'POST' });
  assert.equal(unsupported.status, 405);
  assert.equal(unsupported.headers.get('Allow'), 'GET');
});
