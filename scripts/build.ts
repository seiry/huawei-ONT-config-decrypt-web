import { execFileSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { build } from 'esbuild';

const root = dirname(import.meta.dirname);
const escapeHtml = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const css = execFileSync(process.execPath, [
  join(root, 'node_modules/@tailwindcss/cli/dist/index.mjs'), '--input', '-', '--minify',
], {
  cwd: root,
  encoding: 'utf8',
  input: `@import "tailwindcss/theme.css" layer(theme);
@import "tailwindcss/utilities.css" layer(utilities) source(none);
@source "./src";`,
});
const { outputFiles } = await build({
  absWorkingDir: root,
  entryPoints: ['src/app.tsx'],
  bundle: true,
  write: false,
  platform: 'browser',
  format: 'iife',
  minify: true,
  jsx: 'automatic',
});
if (outputFiles.length !== 1) throw new Error('Expected one standalone JavaScript bundle');

// pnpm keeps scheduler under React DOM's own dependency tree.
const fromReactDom = createRequire(import.meta.resolve('react-dom'));
const scheduler = dirname(fromReactDom.resolve('scheduler'));
const licenses = await Promise.all([
  ['@noble/ciphers', 'node_modules/@noble/ciphers/LICENSE'],
  ['@noble/hashes', 'node_modules/@noble/hashes/LICENSE'],
  ['fflate', 'node_modules/fflate/LICENSE'],
  ['Liquid Glass UI', 'licenses/liquid-glass.LICENSE'],
  ['React', 'licenses/react.LICENSE'],
  ['React DOM', 'licenses/react-dom.LICENSE'],
  ['React Scheduler', join(scheduler, 'LICENSE')],
  ['UI SDK Core', 'node_modules/@ui-sdk/core/LICENSE'],
  ['UI SDK React', 'node_modules/@ui-sdk/react/LICENSE'],
  ['Tailwind CSS', 'node_modules/tailwindcss/LICENSE'],
].map(async ([name, path]) => `${name}\n${await readFile(resolve(root, path), 'utf8')}`));
const template = await readFile(join(root, 'src/index.html'), 'utf8');
const html = template
  .replace('<!-- INLINE_CSS -->', () => `<style>${css.replace(/<\/style/gi, '<\\/style')}</style>`)
  .replace('<pre id="license-text"></pre>', () => `<pre id="license-text">${escapeHtml(licenses.join('\n\n'))}</pre>`)
  .replace('<!-- INLINE_APP -->', () => `<script>${outputFiles[0].text.replace(/<\/script/gi, '<\\/script')}</script>`);
const destination = join(root, 'huawei-config-web.html');
await writeFile(destination, html);
console.log(`Generated ${destination} (${Buffer.byteLength(html)} bytes)`);
