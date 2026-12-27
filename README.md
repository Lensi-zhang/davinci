# 达芬奇 · AI 写作工作室

本地运行的 AI 写作工具。文档存在你自己的浏览器里，模型由你自己配置，没有中间服务器留存你的内容。

支持任意 OpenAI 兼容接口（MiMo、DeepSeek、通义千问、Kimi、智谱、OpenAI、本地 Ollama 等）。

## 功能

- **文档库**：搜索、重命名、删除、字数统计、自动保存
- **编辑器**：Markdown 写作 / 分屏预览 / 纯预览，导出 Markdown
- **AI 助手**：续写、润色、改写、扩写、精简、提炼、校对、大纲，以及自由指令
  - 选中文字只处理这一段，不选中则处理全文
  - 流式输出，可随时停止
  - 结果需要你点「替换 / 插入 / 追加」才会写进正文
  - 六种改写语气：保持原味、简洁有力、正式严谨、生动活泼、文学抒情、口语自然
- **选材库**：29 个题材卡（开篇钩子、核心冲突、人物组合、写作提示），支持「插入文档」与「用 AI 写」；可让模型生成当下热点题材
- **模板**：公众号、小红书、短视频脚本、周报、会议纪要、演讲稿、商务邮件、PRD、故事、读书笔记等
- 明暗双主题

## 快速开始

需要 Node.js 18 或更高版本。

### 方式一：下载发布包

从 Releases 下载 `davinci-<版本号>-portable.zip`（版本号取自 package.json），解压后双击 `start.cmd`，浏览器会自动打开 `http://localhost:5178`。

### 方式二：从源码运行

```bash
npm install
npm run build
npm start
```

也可以直接双击 `start.cmd`，它会自动完成安装与构建。

开发调试：

```bash
npm run dev     # 前端热更新 http://localhost:5177
npm start       # 本地服务（含 /api/chat 代理）http://localhost:5178
```

## 配置模型

打开右上角「设置」，选一个预设或手动填写：

| 项 | 说明 |
| --- | --- |
| Base URL | 例如 `https://api.xiaomimimo.com/v1` |
| API Key | 你自己在模型平台申请的 Key |
| 模型名称 | 例如 `mimo-v2.5-pro` |
| 上限字段 | MiMo 等用 `max_completion_tokens`，多数服务用 `max_tokens` |

点「测试连接」确认可用。默认开启「通过本地服务转发请求」，由 `server.mjs` 代理，避免浏览器跨域限制，Key 只在本机流转。

## 数据与隐私

- 文档、设置、AI 生成的题材全部保存在浏览器 localStorage
- API Key 只保存在本机，不会上传到任何第三方
- 设置里可以导出 / 导入 JSON 备份，也可以一键清空
- 选材库内置题材为整理的写作经验，不是任何平台的实时榜单数据

## 快捷键

`Ctrl + S` 保存　`Ctrl + ,` 设置　`Ctrl + B` 加粗选中　`Ctrl + A` 选中全文

## 技术栈

Vite + React + TypeScript，纯 Node.js 标准库实现的本地服务（静态托管 + OpenAI 兼容流式代理），无数据库、无后端依赖。
