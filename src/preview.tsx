import { useState, type ReactElement } from 'react';
import { createPortal } from 'react-dom';
import { decryptField } from './fields.ts';
import { GlassButton } from './components/liquid-glass/glass-button';
import { GlassCard } from './components/liquid-glass/glass-card';
const models = [
  ['EchoLife HS8145C5', '有历史样本', '此前核对过 V5R019C00S050 的 InternetGatewayDevice 配置结构。预览模式只接受已经是明文的 XML，不直接读取原始加密备份。'],
  ['HG8321R、HS8145V5、HS8546V', '未逐机验证', '这些光猫的运营商版本和导出格式可能不同。若文件是 UTF-8 明文 XML，可按通用结构查看；不保证能读取设备直接导出的文件。'],
  ['华为路由 AX3、AX3 Pro、AX6、BE3', '未逐机验证', '家用路由器与光猫不是同一系列。这里没有这些机型专用的配置解析器，不支持专有二进制备份。'],
];

// Only retain values with a known, non-identifying meaning and a constrained syntax.
function redact(name: string, value: string) {
  if (!value) return '';
  if (/^(Enable|Enabled|NATEnabled)$/i.test(name) && /^(true|false|0|1)$/i.test(value)) return value;
  if (/^(X_HW_)?(VLAN|VLANID|MTU|Priority)$/i.test(name) && /^\d{1,4}$/.test(value)) return value;
  if (/^(ConnectionType|Protocol|Mode)$/i.test(name) && /^(IP_Bridged|IP_Routed|Bridge|PPPoE|DHCP|IPv4|IPv6)$/i.test(value)) return value;
  return '••••';
}

type Part = ['tag' | 'attr' | 'val', string, string?, string?];
const encryptedField = /\$1(?:[!-~]{24})+\$|\$2(?:[!-~]{20}){2,}\$/g;

function EncryptedValue({ cipher, redacted = false, attribute = false }: { cipher: string; redacted?: boolean; attribute?: boolean }) {
  const [tip, setTip] = useState<{ text: string; top: number; left: number; above: boolean } | null>(null);
  function show(event: React.SyntheticEvent<HTMLElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    let text: string;
    try {
      text = decryptField(cipher);
    } catch {
      text = '解密失败（可能使用不同的密钥或密文无效）';
    }
    const above = bounds.bottom + 100 > window.innerHeight;
    setTip({
      text,
      top: above ? bounds.top - 8 : bounds.bottom + 8,
      left: Math.max(8, Math.min(bounds.left, window.innerWidth - 328)),
      above,
    });
  }
  return <>
    <span className="encrypted-field" tabIndex={0} onMouseEnter={show} onMouseLeave={() => setTip(null)}
      onFocus={show} onBlur={() => setTip(null)} aria-label={`${redacted ? '已隐藏密文字段' : cipher}，悬停或聚焦查看解密值`}>{redacted ? `${cipher.slice(0, 2)}…$` : cipher.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', attribute ? '&quot;' : '"')}</span>
    {tip && createPortal(<span className="field-tooltip" role="tooltip"
      style={{ top: tip.top, left: tip.left, transform: tip.above ? 'translateY(-100%)' : undefined }}>
      {tip.text}
    </span>, document.body)}
  </>;
}

function valueParts(raw: string, attribute: boolean): ReactElement {
  const parts: (string | ReactElement)[] = [];
  let from = 0;
  for (const match of raw.matchAll(encryptedField)) {
    const cipher = match[0];
    const at = match.index;
    if (at > from) parts.push(raw.slice(from, at).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', attribute ? '&quot;' : '"'));
    parts.push(<EncryptedValue key={at} cipher={cipher} attribute={attribute} />);
    from = at + cipher.length;
  }
  if (from < raw.length) parts.push(raw.slice(from).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', attribute ? '&quot;' : '"'));
  return <>{parts}</>;
}
interface XmlPreview {
  tree: ReactElement;
  lines: string[];
  mode: 'plain' | 'redacted';
}
export const previewLimit = 4 * 1024 * 1024;

export function preview(input: Uint8Array) {
  let xml;
  try {
    xml = new TextDecoder('utf-8', { fatal: true }).decode(input);
  } catch {
    throw Error('预览仅接受 UTF-8 明文 XML。');
  }
  return formatXml(xml, 'redacted');
}

export function decryptedPreview(output: Uint8Array) {
  const xml = new TextDecoder().decode(output);
  if (output.length <= previewLimit) {
    try {
      return <CodePreview result={formatXml(xml, 'plain')} />;
    } catch (error) {
      if (!(error instanceof PreviewError)) throw error;
    }
  }
  return <GlassCard className="preview" tint={0.6}>
    <strong>解密结果 · XML 原文（未脱敏，请勿分享）</strong>
    <pre className="code" tabIndex={0}><code>{xml}</code></pre>
  </GlassCard>;
}

class PreviewError extends Error {}

function formatXml(xml: string, mode: XmlPreview['mode']): XmlPreview {
  function display(name: string, value: string) {
    if (mode === 'redacted') return redact(name, value);
    return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  }
  if (!xml.trimStart().startsWith('<') || /<!DOCTYPE/i.test(xml)) throw new PreviewError('请选择不含 DTD 的明文 XML。');
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.querySelector('parsererror')) throw new PreviewError('XML 格式错误，请检查标签是否配对、属性是否有引号。');
  const lines: string[] = [];
  let tokens = 0;
  function line(depth: number, parts: Part[]) {
    tokens += parts.length;
    if (tokens > 120000) throw new PreviewError('节点或属性过多，请选择较小的 XML。');
    const number = lines.length + 1;
    lines.push('  '.repeat(depth) + parts.map(p => p[1]).join(''));
    return <span key={number} className="line" data-line={number} style={{paddingLeft: `${depth * 2}ch`}}>{parts.map(([type, text, raw, cipher], i) => <span key={i} className={type}>{cipher ? <>{text.startsWith('"') && '"'}<EncryptedValue cipher={cipher} redacted />{text.endsWith('"') && '"'}</> : raw === undefined ? text : text.startsWith('"') ? <>"{valueParts(raw.slice(1, -1), true)}"</> : valueParts(raw, false)}</span>)}</span>;
  }
  function visit(el: Element, depth: number): ReactElement {
    if (depth > 80) throw new PreviewError('XML 嵌套超过 80 层。');
    const parts: Part[] = [['tag', '<' + el.tagName]];
    for (const a of el.attributes) {
      const value = display(a.name, a.value).replaceAll('"', '&quot;');
      const cipher = mode === 'redacted' && Array.from(a.value.matchAll(encryptedField)).some(match => match[0] === a.value);
      parts.push(['attr', ` ${a.name}=`], ['val', cipher ? `"${a.value.slice(0, 2)}…$"` : `"${value}"`,
        mode === 'plain' ? `"${a.value}"` : undefined, cipher ? a.value : undefined]);
    }
    const content: (Element | Part)[] = [];
    for (const child of el.childNodes) {
      if (child instanceof Element) content.push(child);
      else if (child instanceof CDATASection && mode === 'plain') content.push(['val', `<![CDATA[${child.data}]]>`]);
      else if (child instanceof Text && child.data.trim()) {
        const cipher = mode === 'redacted' && Array.from(child.data.matchAll(encryptedField)).some(match => match[0] === child.data);
        content.push(['val', cipher ? `${child.data.slice(0, 2)}…$` : display(el.localName, child.data),
          mode === 'plain' ? child.data : undefined, cipher ? child.data : undefined]);
      } else if (child instanceof Comment && mode === 'plain') content.push(['val', `<!--${child.data}-->`]);
    }
    if (!content.length) return line(depth, [...parts, ['tag', ' />']]);
    const end: Part = ['tag', `</${el.tagName}>`];
    parts.push(['tag', '>']);
    if (content.length === 1 && !(content[0] instanceof Element)) return line(depth, [...parts, content[0], end]);
    const start = line(depth, parts);
    return <details key={start.key} open><summary>{start}</summary>{content.map(child => child instanceof Element ? visit(child, depth + 1) : line(depth + 1, [child]))}{line(depth, [end])}</details>;
  }
  const declaration = mode === 'plain' && xml.match(/^<\?xml\s.*?\?>/s);
  const header = declaration && line(0, [['tag', declaration[0]]]);
  const tree = <>{header}{visit(doc.documentElement, 0)}</>;
  return { tree, lines, mode };
}

export function Compatibility() {
  return <GlassCard className="compat" tint={0.66}>
    <h2>明文 XML 预览范围</h2>
    <p>在「操作」中选择「预览明文 XML」，支持 4 MiB 以内的 UTF-8 明文 XML，不限根节点名称。文件开头通常是 &lt;?xml 或 &lt;InternetGatewayDevice。</p>
    {models.map(([name, status, detail]) => <section key={name}><h3>{name} <small>{status}</small></h3><p>{detail}</p></section>)}
    <section><h3>不支持的格式</h3><p>加密 XML、CFG 专有容器、GZIP、二进制文件和含 DTD 的 XML。改后缀不会转换文件格式。本页不校验固件兼容性，也不能判断备份能否恢复到另一台设备。</p></section>
  </GlassCard>;
}

export function CodePreview({ result }: { result: XmlPreview }) {
  const plain = result.mode === 'plain';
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
      <strong>{plain ? '解密结果 · 未脱敏，请勿分享' : '脱敏预览'} · {result.lines.length} 行</strong>
      <small aria-live="polite">{message}</small>
      <GlassButton size="sm" onClick={copy}>复制全部</GlassButton>
    </div>
    <div className="code" tabIndex={0} aria-label="XML 代码，点击三角折叠节点">{result.tree}</div>
    <small>{plain ? '预览和复制内容已排版。悬停密文字段可查看解密值；需要原始 XML 请点击“保存结果”。' : '密文字段以 $1…$ / $2…$ 显示，悬停可查看解密值；其他敏感值以 •••• 代替。复制内容不包含密文或解密值，不用于恢复设备。'}</small>
  </GlassCard>;
}
