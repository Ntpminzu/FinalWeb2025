import { spawn } from 'node:child_process';
import { once } from 'node:events';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import net from 'node:net';
import { randomUUID } from 'node:crypto';

const root = fileURLToPath(new URL('../../../', import.meta.url));
async function available(port) {
  const socket = net.createServer();
  await new Promise((resolve, reject) => {
    socket.once('error', reject);
    socket.listen(port, '127.0.0.1', resolve);
  });
  await new Promise((resolve) => socket.close(resolve));
}
export default async function setup() {
  const search = process.env.COURSE_SEARCH_E2E === 'true';
  const searchUrl = process.env.COURSE_SEARCH_TEST_URL || 'http://127.0.0.1:9200';
  const searchAlias = `academy_courses_e2e_${randomUUID().replaceAll('-', '')}`;
  if (search && !['127.0.0.1', 'localhost', '[::1]'].includes(new URL(searchUrl).hostname)) throw new Error('Search E2E requires a loopback test engine.');
  await available(11435);
  await available(4100);
  await available(5174);
  const children = [];
  function start(args, cwd, env) {
    const child = spawn(process.execPath, args, {
      cwd,
      stdio: 'inherit',
      env: { ...process.env, ...env },
      windowsHide: true,
    });
    children.push(child);
    return child;
  }
  async function stop() {
    await Promise.all(
      children.map(async (child) => {
        if (child.exitCode !== null || child.signalCode !== null) return;
        const exited = once(child, 'exit');
        child.kill();
        await exited;
      }),
    );
    // Windows child.kill may bypass the child's shutdown hooks: parent owns final test-index cleanup.
    if (search) {
      const prefix = `${searchAlias}__`;
      const response = await fetch(`${searchUrl}/${prefix}*?allow_no_indices=true`, { signal: AbortSignal.timeout(5000) });
      if (!response.ok) throw new Error('Could not inspect disposable search indices for cleanup.');
      const owned = Object.keys(await response.json()).filter(name => name.startsWith(prefix));
      for (const name of owned) {
        const deleted = await fetch(`${searchUrl}/${encodeURIComponent(name)}`, { method: 'DELETE', signal: AbortSignal.timeout(5000) });
        if (!deleted.ok && deleted.status !== 404) throw new Error('Could not clean disposable search index.');
      }
    }
  }
  try {
    // Direct child processes let Windows terminate exactly these servers without taskkill/tree enumeration.
    start(['backend/tests/helpers/fake-ai-providers.js'], root, {});
    start(['backend/scripts/demo-server.js'], root, { SERVE_CLIENT: 'true',
      COURSE_SEARCH_PROVIDER: search ? 'elasticsearch' : 'postgres',
      ELASTICSEARCH_URL: searchUrl, ELASTICSEARCH_ALIAS: searchAlias,
      ELASTICSEARCH_API_KEY: '', ELASTICSEARCH_USERNAME: '', ELASTICSEARCH_PASSWORD: '',
      COURSE_SEARCH_DEMO_CLEANUP: search ? 'true' : 'false',
      GROQ_API_KEY: 'test-key', GROQ_API_URL: 'http://127.0.0.1:11435',
      CLOUDFLARE_ACCOUNT_ID: 'test-account', CLOUDFLARE_API_TOKEN: 'test-key',
      CLOUDFLARE_API_URL: 'http://127.0.0.1:11435' });
    start(
      [path.join(root, 'client/node_modules/vite/bin/vite.js'), '--host', '127.0.0.1'],
      path.join(root, 'client'),
      { API_PROXY_TARGET: 'http://127.0.0.1:4100', CLIENT_PORT: '5174' },
    );
    const deadline = Date.now() + 60000;
    for (const url of ['http://127.0.0.1:4100/api/v1/health', 'http://127.0.0.1:5174']) {
      while (true) {
        if (children.some((child) => child.exitCode !== null))
          throw new Error('Demo server exited before startup.');
        if (
          await fetch(url)
            .then((response) => response.ok)
            .catch(() => false)
        )
          break;
        if (Date.now() > deadline) throw new Error(`Demo server did not become ready: ${url}`);
        await new Promise((resolve) => setTimeout(resolve, 200));
      }
    }
    if (search) {
      while (true) {
        const response = await fetch('http://127.0.0.1:4100/api/v1/courses?q=React');
        if (response.ok && (await response.json()).data.some(course => course.id === 1)) break;
        if (Date.now() > deadline) throw new Error('Search index did not become ready. Start the local Elasticsearch container.');
        await new Promise(resolve => setTimeout(resolve, 300));
      }
    }
    return stop;
  } catch (error) {
    await stop();
    throw error;
  }
}
