import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const search = process.argv.includes('--search');
const args = process.argv.slice(2).filter(arg => arg !== '--search');
const command = fileURLToPath(new URL('../node_modules/@playwright/test/cli.js', import.meta.url));
const child = spawn(process.execPath, [command, 'test', ...args], {
  stdio: 'inherit', windowsHide: true, env: { ...process.env, COURSE_SEARCH_E2E: String(search) },
});
child.on('error', error => { console.error(error.message); process.exitCode = 1; });
child.on('exit', code => { process.exitCode = code ?? 1; });
