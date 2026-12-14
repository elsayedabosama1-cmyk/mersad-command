// السيرفر المحلي بيشيل قاعدة بيانات المقر، وملوش لازمة يبقى مفتوح على الشبكة.
// الاختبار بيشغّل العملية الحقيقية (api/server.js) ويقرأ سطر التشغيل اللي بتطبعه.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SERVER = fileURLToPath(new URL('../api/server.js', import.meta.url));

function start(env) {
  const dir = mkdtempSync(join(tmpdir(), 'mersad-bind-'));
  const child = spawn(process.execPath, [SERVER], {
    env: { ...process.env, PORT: '0', MIRSAD_DB: join(dir, 'bind.db'), ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '';
  let err = '';
  const ready = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`server never reported listening: ${err || out}`)), 20000);
    child.stdout.on('data', (d) => {
      out += d;
      const nl = out.indexOf('\n');
      if (nl === -1) return;
      clearTimeout(timer);
      resolve(JSON.parse(out.slice(0, nl)));
    });
    child.stderr.on('data', (d) => { err += d; });
    child.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`server exited ${code}: ${err || out}`));
    });
  });
  const stop = () => {
    child.kill('SIGKILL');
    rmSync(dir, { recursive: true, force: true });
  };
  return { ready, stop };
}

test('السيرفر المحلي بيسمع على loopback بس', async () => {
  const { ready, stop } = start({});
  try {
    const info = await ready;
    assert.equal(info.host, '127.0.0.1');
    const res = await fetch(`http://127.0.0.1:${info.listening}/api/health`);
    assert.equal(res.status, 200);
  } finally {
    stop();
  }
});

test('MIRSAD_API_HOST بيغيّر عنوان الفتح لما يتحدد', async () => {
  const { ready, stop } = start({ MIRSAD_API_HOST: '0.0.0.0' });
  try {
    const info = await ready;
    assert.equal(info.host, '0.0.0.0');
  } finally {
    stop();
  }
});
