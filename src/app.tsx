import { createElement, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { GlassButton } from './components/liquid-glass/glass-button.tsx';
import { GlassTabs } from './components/liquid-glass/glass-tabs.tsx';
import { GlassSelect, type GlassSelectOption } from './components/liquid-glass/glass-select.tsx';
import { GlassCard } from './components/liquid-glass/glass-card.tsx';
import { CodePreview, Compatibility, decryptedPreview, preview, previewLimit } from './preview.tsx';
import { decryptConfig, encryptXml, encryptCfg } from './container.ts';
import { decryptField, generateSu } from './fields.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const errorMessage = (error: unknown) => error instanceof Error ? error.message : String(error);
const actionStyle = { size: 'lg', material: 'clear', tint: 0.16, pull: false } as const;
const glassButton = (root: string, id: string, label: string) => createRoot($(root)).render(
  <GlassButton {...actionStyle} id={id}>{label}</GlassButton>
);
const tools = [
  { value: 'file', label: '文件处理' },
  { value: 'field', label: '字段解密' },
  { value: 'su', label: 'SU 口令' },
];
function ToolTabs() {
  const [active, setActive] = useState('file');
  function select(value: string) {
    setActive(value);
    for (const tool of tools) $(`${tool.value}-panel`).hidden = tool.value !== value;
  }
  return createElement(GlassTabs, {
    'aria-label': '选择工具',
    options: tools,
    value: active,
    onValueChange: select,
    size: 'lg',
    className: 'max-w-full',
  });
}
flushSync(() => {
  createRoot($('tool-tabs')).render(createElement(ToolTabs));
  glassButton('file-run-root', 'file-run', '开始处理');
  createRoot($('file-save-root')).render(
    <GlassButton {...actionStyle} asChild>
      <a id="file-save" role="button" aria-disabled="true" tabIndex={-1}>保存结果</a>
    </GlassButton>
  );
  createRoot($('file-pick-root')).render(createElement(GlassButton, {
    size: 'md', onClick: () => $('source-file').click(),
  }, '选择文件'));
  const notice = $('file-notice');
  createRoot(notice).render(createElement(GlassCard, { className: 'notice', tint: 0.45 }, notice.textContent));
  createRoot($('compatibility')).render(<Compatibility />);
  glassButton('field-run-root', 'field-run', '解密字段');
  glassButton('field-copy-root', 'field-copy', '复制明文');
  glassButton('su-run-root', 'su-run', '生成口令');
});
$('field-panel').hidden = true;
$('su-panel').hidden = true;
const fileInput = $<HTMLInputElement>('source-file');
const previewRoot = createRoot($('file-preview'));
let revision = 0;
const choices = { operation: 'decrypt', format: 'xml' };
const save = $<HTMLAnchorElement>('file-save');
let resultUrl: string | undefined;

function status(id: string, message: string, state: 'ok' | 'error' | '' = '') {
  const node = $(id);
  node.textContent = message;
  node.dataset.state = state;
}

function resetFile() {
  revision++;
  previewRoot.render(null);
  $('file-name').textContent = fileInput.files?.[0]?.name ?? '';
  $('file-save-root').hidden = choices.operation === 'preview';
  if (resultUrl) URL.revokeObjectURL(resultUrl);
  resultUrl = undefined;
  save.removeAttribute('href');
  save.removeAttribute('download');
  save.setAttribute('aria-disabled', 'true');
  save.tabIndex = -1;
  status('file-status', choices.operation === 'preview' ? '预览仅支持 4 MiB 以内的 UTF-8 明文 XML。' : '');
}

function safeName(name: string) {
  return (name.replace(/\.(xml\.gz|xml\.enc|xml|cfg|gz|enc|bin)$/i, '') || 'huawei-config').replace(/[\\/<>:"|?*\x00-\x1f]/g, '_');
}

fileInput.addEventListener('change', resetFile);
const dropZone = $('file-drop');
dropZone.addEventListener('dragover', (event) => {
  if (!event.dataTransfer?.types.includes('Files')) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = 'copy';
  dropZone.classList.add('dragging');
});
dropZone.addEventListener('dragleave', (event) => {
  if (event.relatedTarget instanceof Node && dropZone.contains(event.relatedTarget)) return;
  dropZone.classList.remove('dragging');
});
dropZone.addEventListener('drop', (event) => {
  event.preventDefault();
  dropZone.classList.remove('dragging');
  const data = event.dataTransfer;
  if (!data?.types.includes('Files')) return;
  if (data.files.length !== 1 || data.items[0]?.webkitGetAsEntry?.()?.isDirectory) {
    return status('file-status', '请一次拖入一个文件，不支持文件夹。', 'error');
  }
  fileInput.files = data.files;
  resetFile();
});

function mountSelect(key: keyof typeof choices, label: string, options: GlassSelectOption[]) {
  createRoot($(`file-${key}`)).render(createElement(GlassSelect, {
    label, options, defaultValue: choices[key],
    onValueChange(value) {
      if (value === null) return;
      choices[key] = value;
      $('file-format').hidden = choices.operation !== 'encrypt';
      resetFile();
    },
  }));
}
mountSelect('operation', '操作', [
  { value: 'decrypt', label: '解密为 XML' },
  { value: 'encrypt', label: '加密 XML' },
  { value: 'preview', label: '预览明文 XML' },
]);
mountSelect('format', '输出格式', [
  { value: 'xml', label: '华为 XML 容器' },
  { value: 'cfg', label: '华为 CFG 备份' },
]);

$('file-run').addEventListener('click', async () => {
  const file = fileInput.files?.[0];
  if (!file) return status('file-status', '请先选择文件。', 'error');
  resetFile();
  const request = revision;
  if (choices.operation === 'preview' && file.size > previewLimit) return status('file-status', '预览上限为 4 MiB。', 'error');
  if (file.size > 64 * 1024 * 1024) return status('file-status', '文件超过 64 MiB 上限。', 'error');
  const button = $<HTMLButtonElement>('file-run');
  button.disabled = true;
  status('file-status', '正在本地处理，请稍候…');
  // Let the browser paint the progress message before synchronous hashing and compression.
  await new Promise((resolve) => setTimeout(resolve, 0));
  try {
    const input = new Uint8Array(await file.arrayBuffer());
    if (request !== revision) return;
    if (choices.operation === 'preview') {
      const result = preview(input);
      previewRoot.render(<CodePreview result={result} key={request} />);
      return status('file-status', '已生成脱敏预览，原文件未修改。', 'ok');
    }
    const decrypt = choices.operation === 'decrypt';
    const output = decrypt ? decryptConfig(input) : choices.format === 'cfg' ? encryptCfg(input) : encryptXml(input);
    const filename = safeName(file.name) + (decrypt ? '.decrypted.xml' : choices.format === 'cfg' ? '.encrypted.cfg' : '.encrypted.xml');
    resultUrl = URL.createObjectURL(new Blob([output], { type: decrypt ? 'application/xml' : 'application/octet-stream' }));
    save.href = resultUrl;
    save.download = filename;
    save.setAttribute('aria-disabled', 'false');
    save.tabIndex = 0;
    if (decrypt) previewRoot.render(decryptedPreview(output));
    status('file-status', `处理成功：${filename}（${output.length.toLocaleString()} 字节）。点击“保存结果”；原文件未改变。`, 'ok');
  } catch (error) {
    status('file-status', `处理失败：${errorMessage(error)}`, 'error');
  } finally {
    button.disabled = false;
  }
});

const fieldInput = $<HTMLTextAreaElement>('field-input');
const fieldCopy = $<HTMLButtonElement>('field-copy');
fieldCopy.disabled = true;
const fieldResult = $('field-result');
fieldInput.addEventListener('input', () => {
  $('field-output').textContent = '';
  fieldResult.hidden = true;
  fieldCopy.disabled = true;
  status('field-status', '');
});
$('field-run').addEventListener('click', () => {
  try {
    const result = decryptField(fieldInput.value.trim());
    $('field-output').textContent = result;
    fieldResult.hidden = false;
    fieldCopy.disabled = false;
    status('field-status', '已在浏览器本地解出字段；请勿公开明文。', 'ok');
  } catch (error) {
    fieldResult.hidden = true;
    fieldCopy.disabled = true;
    status('field-status', `解密失败：${errorMessage(error)}`, 'error');
  }
});
fieldCopy.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText($('field-output').textContent ?? '');
    status('field-status', '明文已复制到剪贴板。', 'ok');
  } catch {
    const selection = window.getSelection();
    selection?.removeAllRanges();
    const range = document.createRange();
    range.selectNodeContents($('field-output'));
    selection?.addRange(range);
    status('field-status', '浏览器不允许直接复制，已选中文本；请手动复制。');
  }
});
const suInput = $<HTMLInputElement>('su-input');
suInput.addEventListener('input', () => {
  $('su-result').hidden = true;
  $('su-output').textContent = '';
  status('su-status', '');
});
$('su-run').addEventListener('click', () => {
  try {
    $('su-output').textContent = generateSu(suInput.value);
    $('su-result').hidden = false;
    status('su-status', '已在本地生成口令。', 'ok');
  } catch (error) {
    $('su-result').hidden = true;
    status('su-status', `生成失败：${errorMessage(error)}`, 'error');
  }
});
