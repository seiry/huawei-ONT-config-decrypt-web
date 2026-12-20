import { useState } from 'react';
import { GlassButton } from './components/liquid-glass/glass-button';
import { GlassCard } from './components/liquid-glass/glass-card';
const models = [
  ['EchoLife HS8145C5', '有历史样本', '此前核对过 V5R019C00S050 的 InternetGatewayDevice 配置结构。预览模式只接受已经是明文的 XML，不直接读取原始加密备份。'],
  ['HG8321R、HS8145V5、HS8546V', '未逐机验证', '这些光猫的运营商版本和导出格式可能不同。若文件是 UTF-8 明文 XML，可按通用结构查看；不保证能读取设备直接导出的文件。'],
  ['华为路由 AX3、AX3 Pro、AX6、BE3', '未逐机验证', '家用路由器与光猫不是同一系列。这里没有这些机型专用的配置解析器，不支持专有二进制备份。'],
];

// Only retain values with a known, non-identifying meaning and a constrained syntax.
function redact(name, value) {
  if (!value) return '';
  if (/^(Enable|Enabled|NATEnabled)$/i.test(name) && /^(true|false|0|1)$/i.test(value)) return value;
  if (/^(X_HW_)?(VLAN|VLANID|MTU|Priority)$/i.test(name) && /^\d{1,4}$/.test(value)) return value;
  if (/^(ConnectionType|Protocol|Mode)$/i.test(name) && /^(IP_Bridged|IP_Routed|Bridge|PPPoE|DHCP|IPv4|IPv6)$/i.test(value)) return value;
  return '••••';
}

export function preview(input) {
  let xml;
  try {
    xml = new TextDecoder('utf-8', { fatal: true }).decode(input);
  } catch {
    throw Error('预览仅接受 UTF-8 明文 XML。');
  }
  if (!xml.trimStart().startsWith('<') || /<!DOCTYPE/i.test(xml)) throw Error('请选择不含 DTD 的明文 XML。');
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.querySelector('parsererror')) throw Error('XML 格式错误，请检查标签是否配对、属性是否有引号。');
  const lines = [];
  let tokens = 0;
  function line(depth, parts) {
    tokens += parts.length;
    if (tokens > 120000) throw Error('节点或属性过多，请选择较小的 XML。');
    const number = lines.length + 1;
    lines.push('  '.repeat(depth) + parts.map(p => p[1]).join(''));
    return <span key={number} className="line" data-line={number} style={{paddingLeft: `${depth * 2}ch`}}>{parts.map(([type, text], i) => <span key={i} className={type}>{text}</span>)}</span>;
  }
  function visit(el, depth) {
    if (depth > 80) throw Error('XML 嵌套超过 80 层。');
    const parts = [['tag', '<' + el.tagName]];
    for (const a of el.attributes) parts.push(['attr', ` ${a.name}=`], ['val', `"${redact(a.name, a.value)}"`]);
    const content = [];
    for (const child of el.childNodes) {
      if (child.nodeType === 1) content.push(child);
      else if ((child.nodeType === 3 || child.nodeType === 4) && child.data.trim()) content.push(redact(el.localName, child.data.trim()));
    }
    if (!content.length) return line(depth, [...parts, ['tag', ' />']]);
    const end = ['tag', `</${el.tagName}>`];
    parts.push(['tag', '>']);
    if (content.length === 1 && typeof content[0] === 'string') return line(depth, [...parts, ['val', content[0]], end]);
    const start = line(depth, parts);
    return <details key={start.key} open><summary>{start}</summary>{content.map(child => typeof child === 'string' ? line(depth + 1, [['val', child]]) : visit(child, depth + 1))}{line(depth, [end])}</details>;
  }
  const tree = visit(doc.documentElement, 0);
  return { tree, lines };
}

export function Compatibility() {
  return <GlassCard className="compat" tint={0.66}>
    <h2>明文 XML 预览范围</h2>
    <p>在「操作」中选择「预览明文 XML」，支持 4 MiB 以内的 UTF-8 明文 XML，不限根节点名称。文件开头通常是 &lt;?xml 或 &lt;InternetGatewayDevice。</p>
    {models.map(([name, status, detail]) => <section key={name}><h3>{name} <small>{status}</small></h3><p>{detail}</p></section>)}
    <section><h3>不支持的格式</h3><p>加密 XML、CFG 专有容器、GZIP、二进制文件和含 DTD 的 XML。改后缀不会转换文件格式。本页不校验固件兼容性，也不能判断备份能否恢复到另一台设备。</p></section>
  </GlassCard>;
}

export function CodePreview({ result }) {
  const [message, setMessage] = useState('');
  async function copy() {
    try {
      await navigator.clipboard.writeText(result.lines.join('\n'));
      setMessage('已复制');
    } catch {
      setMessage('浏览器不允许复制，请手动选择代码。');
    }
  }
  return <GlassCard className="preview" tint={0.6}>
    <div className="preview-bar">
      <strong>脱敏预览 · {result.lines.length} 行</strong>
      <small aria-live="polite">{message}</small>
      <GlassButton size="sm" onClick={copy}>复制全部</GlassButton>
    </div>
    <div className="code" tabIndex={0} aria-label="XML 代码，点击三角折叠节点">{result.tree}</div>
    <small>仅保留标签、属性名及部分开关、协议和 VLAN 等值。其他值以 •••• 代替，注释省略。复制内容不用于恢复设备。</small>
  </GlassCard>;
}
