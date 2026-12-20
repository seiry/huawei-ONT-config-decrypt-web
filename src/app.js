import { createElement, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { GlassButton } from './components/liquid-glass/glass-button.tsx';
import { GlassTabs } from './components/liquid-glass/glass-tabs.tsx';
import { GlassCard } from './components/liquid-glass/glass-card.tsx';
import { decryptConfig, encryptXml, encryptCfg } from './container.js';
import { decryptField, generateSu } from './fields.js';

const $ = (id) => document.getElementById(id);
const glassButton = (root, id, label) => createRoot($(root)).render(
  createElement(GlassButton, { id, size: 'lg', material: 'tinted', className: 'bg-blue-600 text-white dark:bg-blue-500', pull: false }, label)
);
const tools = [
  { value: 'file', label: '文件处理' },
  { value: 'field', label: '字段解密' },
  { value: 'su', label: 'SU 口令' },
];
function ToolTabs() {
  const [active, setActive] = useState('file');
  function select(value) {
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
  createRoot($('hero-card-root')).render(createElement(GlassCard, { className: 'hero-card' },
    createElement('span', { className: 'glyph', 'aria-hidden': 'true' }, '✳'),
    createElement('div', null,
      createElement('strong', null, '只在浏览器中处理'),
      createElement('div', { className: 'hero-card-bottom' },
        createElement('small', null, '你的配置，始终由你掌控。'),
        createElement('span', { className: 'hero-card-tag' }, 'LOCAL ONLY')
      )
    )
  ));
  glassButton('file-run-root', 'file-run', '开始处理');
  glassButton('field-run-root', 'field-run', '解密字段');
  glassButton('su-run-root', 'su-run', '生成口令');
});
$('field-panel').hidden = true;
$('su-panel').hidden = true;
const fileInput = $('source-file');
const operation = $('file-operation');
const formatLabel = $('format-label');
const format = $('file-format');
const save = $('file-save');
let resultUrl;

function status(id, message, state = '') {
  const node = $(id);
  node.textContent = message;
  node.dataset.state = state;
}

function resetFile() {
  if (resultUrl) URL.revokeObjectURL(resultUrl);
  resultUrl = undefined;
  save.removeAttribute('href');
  save.removeAttribute('download');
  save.classList.add('disabled');
  save.setAttribute('aria-disabled', 'true');
  save.tabIndex = -1;
  status('file-status', fileInput.files[0] ? `已选择：${fileInput.files[0].name}` : '尚未选择文件。');
}

function safeName(name) {
  return (name.replace(/\.(xml\.gz|xml\.enc|xml|cfg|gz|enc|bin)$/i, '') || 'huawei-config').replace(/[\\/<>:"|?*\x00-\x1f]/g, '_');
}

fileInput.addEventListener('change', resetFile);
operation.addEventListener('change', () => {
  formatLabel.hidden = operation.value !== 'encrypt';
  resetFile();
});
format.addEventListener('change', resetFile);

$('file-run').addEventListener('click', async () => {
  const file = fileInput.files[0];
  if (!file) return status('file-status', '请先选择文件。', 'error');
  resetFile();
  if (file.size > 64 * 1024 * 1024) return status('file-status', '文件超过 64 MiB 上限。', 'error');
  const button = $('file-run');
  button.disabled = true;
  status('file-status', '正在本地处理，请稍候…');
  // Let the browser paint the progress message before synchronous hashing and compression.
  await new Promise((resolve) => setTimeout(resolve, 0));
  try {
    const input = new Uint8Array(await file.arrayBuffer());
    const decrypt = operation.value === 'decrypt';
    const output = decrypt ? decryptConfig(input) : format.value === 'cfg' ? encryptCfg(input) : encryptXml(input);
    const filename = safeName(file.name) + (decrypt ? '.decrypted.xml' : format.value === 'cfg' ? '.encrypted.cfg' : '.encrypted.xml');
    resultUrl = URL.createObjectURL(new Blob([output], { type: decrypt ? 'application/xml' : 'application/octet-stream' }));
    save.href = resultUrl;
    save.download = filename;
    save.classList.remove('disabled');
    save.setAttribute('aria-disabled', 'false');
    save.tabIndex = 0;
    status('file-status', `处理成功：${filename}（${output.length.toLocaleString()} 字节）。点击“保存结果”；原文件未改变。`, 'ok');
  } catch (error) {
    status('file-status', `处理失败：${error.message}`, 'error');
  } finally {
    button.disabled = false;
  }
});

const fieldInput = $('field-input');
const fieldResult = $('field-result');
fieldInput.addEventListener('input', () => {
  $('field-output').textContent = '';
  fieldResult.hidden = true;
  $('field-copy').disabled = true;
  status('field-status', '');
});
$('field-run').addEventListener('click', () => {
  try {
    const result = decryptField(fieldInput.value.trim());
    $('field-output').textContent = result;
    fieldResult.hidden = false;
    $('field-copy').disabled = false;
    status('field-status', '已在浏览器本地解出字段；请勿公开明文。', 'ok');
  } catch (error) {
    fieldResult.hidden = true;
    $('field-copy').disabled = true;
    status('field-status', `解密失败：${error.message}`, 'error');
  }
});
$('field-copy').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText($('field-output').textContent);
    status('field-status', '明文已复制到剪贴板。', 'ok');
  } catch {
    const selection = window.getSelection();
    selection.removeAllRanges();
    const range = document.createRange();
    range.selectNodeContents($('field-output'));
    selection.addRange(range);
    status('field-status', '浏览器不允许直接复制，已选中文本；请手动复制。');
  }
});
const suInput = $('su-input');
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
    status('su-status', `生成失败：${error.message}`, 'error');
  }
});
