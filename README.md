<div align="center">
  <img src="extension/assets/helper-128.png" width="72" height="72" alt="BOSS AI 筛选助手图标">
  <h1>BOSS AI 筛选助手</h1>
  <p>在招聘列表里搜经历、对比候选人，把简历里没说清的地方变成面试追问。</p>
  <p><strong><a href="https://hyperaigc.com/boss/">官网免费下载</a></strong>　·　<a href="https://hyperaigc.com/boss/#search">免安装体验</a>　·　<a href="https://hyperaigc.com/boss/#video">48 秒演示</a>　·　<a href="https://hyperaigc.com/boss/#install">安装教程</a></p>
  <p>HyperEncore　 /　 Chrome 扩展　 /　 v0.7.3　 /　 MIT</p>
</div>

## 两份简历都写了投放，谁管过预算？

试试在[官网互动案例](https://hyperaigc.com/boss/#search)里搜「直通车」。三份虚构资料里有两份命中。把原文放在一起看，就能分别准备追问。

| 简历原文 | 面试时可以问 |
| --- | --- |
| 独立管理直通车预算，按周复盘转化率。 | 上一次投放没达标时，你怎么调整预算？调整后哪项指标变了？ |
| 协助直通车投放，整理每周广告数据。 | 你发现过哪些异常？团队根据你的分析做了什么调整？ |

[![在虚构测试页中查看筛选工具栏和人选卡片](docs/preview.png)](https://hyperaigc.com/boss/#video)

## 能做什么

- **本地筛选**　输入用逗号分隔的关键词，匹配当前已加载的经历、项目和技能。下滑后会更新列表和人数。
- **标记和对比**　勾选 2 至 4 人并排核对，可导出 CSV 和个人 HTML 报告。
- **可选 AI 评分**　按岗位要求查看五项分数、依据和待核实的问题。自动补评默认关闭，开启后可限制新增人数和请求次数。
- **简历分析**　在本机解析选中的 PDF 或 DOCX。提交 AI 分析前请先确认资料处理权限和服务商。

**插件完全免费。** 本地筛选、标记、对比和导出无需 API 密钥。选用 AI 时需自备密钥，模型服务商可能收费。请人工核对原文并自行作出招聘判断。插件不会自动打招呼。

## 安装

1. 用电脑打开 [HyperEncore 官网](https://hyperaigc.com/boss/)，点击「免费下载插件」，解压到固定文件夹。
2. 在 Chrome 地址栏打开 `chrome://extensions/`，开启开发者模式，点击「加载已解压的扩展程序」，选择包含 `manifest.json` 的文件夹。请保留文件夹。
3. 点击插件图标，打开「使用教程」练习。完成相应授权后，可在招聘端「推荐牛人」页面使用。更新时请先导出需要保留的结果，再按[安装与更新教程](https://hyperaigc.com/boss/#install)操作。

开发者可以直接加载本仓库的 [extension](extension/) 目录，无须安装 Node.js。用官网安装包时，可以对照[文件校验值](https://hyperaigc.com/boss/SHA256SUMS.txt)或[逐文件核对源码](CONTRIBUTING.md)。

## 使用边界与反馈

这是 HyperEncore 独立开发的工具，与 BOSS 直聘官方无隶属关系。请遵守[平台协议](https://about.zhipin.com/agreement?id=registerprotocol)，在获得许可和资料处理授权后使用。项目的 MIT 许可只涉及本项目代码和文档。

[数据与权限说明](docs/privacy.md) · [使用说明](extension/README.md) · [本地开发与测试](CONTRIBUTING.md)

欢迎通过本仓库的 Issues 反馈问题或建议。请用虚构资料复现，避免上传真实简历、后台截图、密钥和联系方式。

## 许可证

原创部分采用 [MIT License](LICENSE)。[PDF.js](extension/vendor/LICENSE.pdfjs-dist) 和 [Mammoth](extension/vendor/LICENSE.mammoth) 分别沿用 Apache-2.0 和 BSD-2-Clause 许可。分发时请保留相应版权和许可声明。
