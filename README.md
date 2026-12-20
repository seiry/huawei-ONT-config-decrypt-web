# 华为配置加解密 · 离线网页版

在仓库 Settings → Pages 中选择 GitHub Actions 作为发布源并完成首次发布后，也可通过 [GitHub Pages 在线使用](https://seiry.github.io/huawei-config-web/)；之后每次推送到 `main` 都会自动构建并发布。

双击 `huawei-config-web.html`，在 Windows 或 macOS 的现代浏览器中打开。单文件包含所需算法和依赖；不需要安装 Node.js 或 pnpm、打开终端或联网。选择本地文件后可解密/加密华为 XML、CFG 容器，粘贴 `$1`/`$2` 字段可解密明文，也能根据 8 字符挑战串生成 SU 口令。界面使用 [Liquid Glass UI](https://liquidglass.onemorethink.dev/docs) 官方组件；WebGL2 不可用时会保留普通 CSS 外观，不影响加解密。

- 点击“选择文件”或将单个文件拖入虚线框，再按“开始处理”。全程只在浏览器本机计算，不向服务器上传文件或口令，也不会改写选择的原文件。按“保存结果”下载一个新文件。
- 解密成功后直接显示未脱敏的 XML，支持缩进、高亮和折叠；超过 4 MiB 或无法排版时显示原文。保存结果不受排版影响。加密不显示预览；独立的“预览明文 XML”仍会脱敏。
- XML/CFG 加密仅针对[本工具已验证的格式](https://github.com/QingNetwork/FuckingHuaweiHG8321R/blob/main/get-cfg.md)；未知固件、无效 CRC/HMAC 和截断数据会拒绝处理。请保留原始备份，勿直接把重加密的文件刷回光猫。
- 预览中完整的 `$1`/`$2` 密文字段可通过鼠标悬停或键盘聚焦查看解密值；脱敏预览只显示密文类型，复制内容不包含密文或明文。华为板级文件 `hw_boardinfo` 的 `$2` 字段可能采用不同的密钥，字段解密失败不代表配置文件损坏。
- 文件大小上限 64 MiB，解压结果上限 128 MiB。不要将含宽带、光口认证密码的解密文件分享到聊天或网站。

![XML / CFG 文件解密成功后的 XML 预览和字段悬停提示](docs/xml-preview.png)

## 网上记录的相关光猫型号

以下是公开帖子/设备分析中出现过加密配置文件或 `$1`/`$2` 加密字段的**实例**，不是本工具逐台实测的兼容列表。文件容器加密与 XML 内字段加密是两层不同的处理；同一型号也可能因固件、运营商或导出方式不同而使用不同格式。

| 型号 | 公开记录的现象与来源 |
| --- | --- |
| HG8321R | [配置提取教程](https://github.com/QingNetwork/FuckingHuaweiHG8321R/blob/main/get-cfg.md)记录 `mycfg.xml` 中的 `$1`/`$2` 字段；[另一用户的帖子](https://www.chinadsl.net/thread-170934-1-1.html)最终确认其 `hw_ctree.xml` 无需解密，不能仅凭型号判断文件是否加密。 |
| HG8245H | [设备分析](https://www.elandsys.com/~sm/hg8245h-ont.html)记录加密、gzip 压缩的 `hw_ctree.xml`，并展示 XML 中的 `$2` 字段。 |
| HG8145V5 | [提问帖](https://reverseengineering.stackexchange.com/questions/31663/decrypt-pppoe-password-of-huawei-ont-hg8145v5)展示导出的 XML 中以 `$2` 开头的 PPPoE 密码。 |
| HG8247Q、HS8247W | [固件逆向帖](https://blog.fayaru.me/posts/huawei_router_config/)明确以这两款设备为例，记录加密配置文件及 XML 中的 `$2` 字段。 |
| HG8245H5 | [设备分析](https://github.com/minzique/huawei-hg8245h5/blob/main/README.md#password-storage)记录配置中的 `$2` 字段；不据此推断其整份配置文件可由本工具解密。 |

上述帖子只证明对应样本出现了相应现象，**不保证**其整份配置文件都采用本工具支持的 CRC/HMAC、AES 容器格式，也不保证所有 `$2` 字段解开后就是可直接使用的明文口令。请以实际文件格式和校验结果为准。

## 从源码重新生成单文件

使用 Node.js 26.15.1 和 [pnpm](https://pnpm.io/) 12.30.1。使用 fnm 时可在项目目录运行 `fnm use --install-if-missing` 切换 Node.js 版本，然后运行：

```sh
pnpm install --frozen-lockfile
pnpm typecheck
pnpm build
pnpm test
```

本地开发运行 `pnpm dev`，打开 `http://127.0.0.1:5173/`。修改 `src/` 后自动重新构建，刷新浏览器即可查看。按 `Ctrl+C` 停止。

打包脚本将 `src/` 和本地 `node_modules` 依赖内联到 `huawei-config-web.html`；HTML 底部包含三方许可证。加解密源码采用 `@noble/ciphers`、`@noble/hashes` 与 `fflate`，界面采用 Liquid Glass UI 的 MIT 授权组件；无需运行原始 Windows 可执行程序。相关逆向算法的来源见 HTML 底部链接。
