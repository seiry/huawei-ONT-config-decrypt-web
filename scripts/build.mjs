import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const escapeHtml = (text) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const sourcePath = join(root, 'src').replaceAll('\\', '/');
const tailwindPath = join(root, 'node_modules/tailwindcss').replaceAll('\\', '/');
const work = await mkdtemp(join(tmpdir(), 'huawei-config-css-'));
try {
  const input = join(work, 'input.css');
  const output = join(work, 'output.css');
  await Bun.write(input, `@import "${tailwindPath}/theme.css" layer(theme);\n@import "${tailwindPath}/utilities.css" layer(utilities) source(none);\n@source "${sourcePath}";\n`);
  const cssProcess = Bun.spawn([
    process.execPath,
    join(root, 'node_modules/@tailwindcss/cli/dist/index.mjs'),
    '--input', input, '--output', output, '--minify',
  ], { cwd: root, stdout: 'pipe', stderr: 'pipe' });
  const [cssExit, cssErrors] = await Promise.all([cssProcess.exited, new Response(cssProcess.stderr).text()]);
  if (cssExit !== 0) throw new Error(`Tailwind CSS compilation failed: ${cssErrors}`);

  const result = await Bun.build({
    entrypoints: [join(root, 'src/app.js')],
    target: 'browser',
    format: 'iife',
    minify: true,
    jsx: { runtime: 'automatic', importSource: 'react' },
  });
  if (!result.success || result.outputs.length !== 1) {
    for (const message of result.logs) console.error(message);
    process.exitCode = 1;
  } else {
    const template = await readFile(join(root, 'src/index.html'), 'utf8');
    const licenses = await Promise.all([
      ['@noble/ciphers', 'node_modules/@noble/ciphers/LICENSE'],
      ['@noble/hashes', 'node_modules/@noble/hashes/LICENSE'],
      ['fflate', 'node_modules/fflate/LICENSE'],
      ['Liquid Glass UI', 'licenses/liquid-glass.LICENSE'],
      ['React', 'licenses/react.LICENSE'],
      ['React DOM', 'licenses/react-dom.LICENSE'],
      ['React Scheduler', 'node_modules/scheduler/LICENSE'],
      ['UI SDK Core', 'node_modules/@ui-sdk/core/LICENSE'],
      ['UI SDK React', 'node_modules/@ui-sdk/react/LICENSE'],
      ['Tailwind CSS', 'node_modules/tailwindcss/LICENSE'],
    ].map(async ([name, path]) => `${name}\n${await readFile(join(root, path), 'utf8')}`));
    const css = (await readFile(output, 'utf8')).replace(/<\/style/gi, '<\\/style');
    const script = (await result.outputs[0].text()).replace(/<\/script/gi, '<\\/script');
    const html = template
      .replace('<!-- INLINE_CSS -->', `<style>${css}</style>`)
      .replace('<pre id="license-text"></pre>', `<pre id="license-text">${escapeHtml(licenses.join('\n\n'))}</pre>`)
      .replace('<!-- INLINE_APP -->', `<script>${script}</script>`);
    const destination = join(root, 'huawei-config-web.html');
    await Bun.write(destination, html);
    console.log(`Generated ${destination} (${new TextEncoder().encode(html).length} bytes)`);
  }
} finally {
  await rm(work, { recursive: true, force: true });
}
