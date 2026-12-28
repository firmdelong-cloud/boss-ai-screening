# 开发与测试

扩展是原生 JavaScript、HTML 和 CSS，使用 Manifest V3。直接加载 `extension/` 即可。仅使用虚构测试数据，勿提交个人资料、密钥、服务配置或线上页面存档。

## 离线测试

需要 Node.js 20 或更高版本、npm 和 Bash。首次安装依赖和下载 Chromium 时需要联网。下面的测试在临时浏览器配置中运行，使用模拟页面与模拟模型，运行测试无需真实账号或 API 密钥。

```sh
npm ci --ignore-scripts
npx playwright install chromium
npm test
```

如已安装 Chromium 或 Chrome for Testing，可设置环境变量 `BROWSER_PATH` 指向其可执行文件。测试脚本会在终端打印临时目录，截图仅包含虚构资料。纯逻辑测试可直接执行 `node tests/scope.cjs` 和 `node tests/parts.cjs`。

## 打包与校验

使用 Python 3.9 或更高版本。执行以下命令会按 [文件清单](scripts/runtime-files.txt) 打包到 `dist/`。添加运行时文件时请同步更新清单。重新分发时请随附根目录的 LICENSE，保留各第三方声明。

```sh
python3 scripts/package.py
python3 scripts/package.py --verify dist/BOSS-AI-Screening-0.7.3.zip
```

把第二条命令中的文件路径替换为从[官网](https://hyperaigc.com/boss/)下载的同版本 ZIP，即可比较每个文件的路径与字节。不同系统的压缩实现可能导致 ZIP 整体哈希不同。

## 提交改动

- 一个改动解决一个问题，注明复现方式与测试结果。
- 列表、补评和缓存变更应覆盖岗位或账号切换、资料更新、人数和请求上限。
- 新增外部请求、存储或浏览器权限时，同步更新数据说明。
- 请勿在公开 Issue 中附上真实简历或含密钥的日志。若密钥已经外泄，请先在服务商后台撤销。
