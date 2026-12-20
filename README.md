# 华为配置加解密 · 离线网页版

双击 `huawei-config-web.html`，在 Windows 或 macOS 的现代浏览器中打开。单文件包含所需算法和依赖；不需要安装 Node.js 或 pnpm、打开终端或联网。选择本地文件后可解密/加密华为 XML、CFG 容器，粘贴 `$1`/`$2` 字段可解密明文，也能根据 8 字符挑战串生成 SU 口令。界面使用 [Liquid Glass UI](https://liquidglass.onemorethink.dev/docs) 官方组件；WebGL2 不可用时会保留普通 CSS 外观，不影响加解密。

- 全程只在浏览器本机计算，不向服务器上传文件或口令，也不会改写选择的原文件。按“保存结果”下载一个新文件。
- XML/CFG 加密仅针对[本工具已验证的格式](https://github.com/QingNetwork/FuckingHuaweiHG8321R/blob/main/get-cfg.md)；未知固件、无效 CRC/HMAC 和截断数据会拒绝处理。请保留原始备份，勿直接把重加密的文件刷回光猫。
- 解密后的 XML 内的 `$1`/`$2` 密文不会自动批量解密；如需查看，单独粘贴到字段区。华为板级文件 `hw_boardinfo` 的 `$2` 字段可能采用不同的密钥，字段解密失败不代表配置文件损坏。
- 文件大小上限 64 MiB，解压结果上限 128 MiB。不要将含宽带、光口认证密码的解密文件分享到聊天或网站。

## 从源码重新生成单文件

使用 Node.js 24 和 [pnpm](https://pnpm.io/) 11，进入本目录运行：

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm test
```

本地开发运行 `pnpm dev`，打开 `http://127.0.0.1:5173/`。修改 `src/` 后自动重新构建，刷新浏览器即可查看。按 `Ctrl+C` 停止。

打包脚本将 `src/` 和本地 `node_modules` 依赖内联到 `huawei-config-web.html`；HTML 底部包含三方许可证。加解密源码采用 `@noble/ciphers`、`@noble/hashes` 与 `fflate`，界面采用 Liquid Glass UI 的 MIT 授权组件；无需运行原始 Windows 可执行程序。相关逆向算法的来源见 HTML 底部链接。
