# OpenBot — 轻量级多渠道 AI 助手

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Node.js Version](https://img.shields.io/badge/node-%3E%3D20.0.0-brightgreen)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.6+-blue)](https://www.typescriptlang.org/)

轻量级多渠道 AI 助手，支持 WebChat、Telegram、Slack、Discord 等多种聊天平台，内置丰富的工具系统和完整的管理面板。核心代码仅 **~2.3k LOC**，部署简单，性能优异。

## 🚀 快速开始

```bash
# 克隆仓库
git clone https://github.com/easonk804/openbot.git
cd openbot

# 安装依赖
npm install

# 生成默认配置（若无）
node openbot.mjs onboard

# 设置 API Key（可选，也可写入配置文件）
# set OPENAI_API_KEY=sk-...

# 启动 Gateway
node openbot.mjs gateway
```

浏览器打开 `http://127.0.0.1:8765` 即可使用 WebChat。

## 📋 功能特性

### 🌐 多渠道支持
- **WebChat** - 内置网页聊天
- **Telegram** - 机器人集成
- **Slack** - Socket Mode 支持
- **Discord** - 服务器集成
- **LINE** - Webhook + Push API
- **飞书/Feishu** - 企业协作
- **WhatsApp** - Cloud API (占位)
- **Google Chat** - 企业聊天
- **Microsoft Teams** - 团队协作
- **Matrix** - 去中心化聊天
- **Signal** - 安全通讯

### 🛠️ 工具系统
- **session** - 会话历史读取
- **browser** - 网页抓取 + 分页 + 重试
- **search** - 多搜索引擎 + 健康评分
- **http** - 受控 HTTP 请求
- **cron** - 定时任务调度
- **run** - 命令执行 + 审计日志
- **skills** - 技能管理

### 📊 管理与可观测性
- **控制面板** - `http://127.0.0.1:8765/panel`
- **AI 员工管理** - 雇佣/派活/暂停/恢复
- **渠道健康卡** - 成功率/失败追踪
- **搜索 Provider 健康** - 动态回退顺序
- **命令审计日志** - 完整执行记录
- **任务模板** - 日报/竞品/告警自动化
- **工具调用日志** - 详细调用记录
- **Doctor 诊断** - 系统健康检查

## 🏗️ 架构概览

```
┌─────────────────┐
│   Gateway       │  HTTP + WebSocket
│   /ws           │  Panel API
└─────────┬───────┘
          │
┌─────────▼───────┐
│ ChannelManager  │  多渠道适配器
└─────────┬───────┘
          │
┌─────────▼───────┐
│ Session Router │  会话路由
└─────────┬───────┘
          │
┌─────────▼───────┐
│ Agent Client   │  OpenAI 兼容 API
│ + Tools         │  流式 + tool_calls
└─────────────────┘
```

## 📈 项目特点

| 特性 | 说明 |
|------|------|
| 核心代码 | **~2.3k LOC** - 极简架构 |
| 冷启动 | **<1秒** - 快速启动 |
| 内存占用 | **极低** - 轻量运行 |
| 渠道支持 | **11个** - 主流聊天平台 |
| 工具系统 | **7种** - 浏览器/搜索/命令等 |
| 部署复杂度 | **极简** - npm install 即可 |

## 📖 文档

- [执行文档](./执行文档.md) - 详细实现方案
- [配置说明](./config/) - 配置文件详解
- [API 参考](./docs/api.md) - Panel API 文档

## 🧪 测试

```bash
# 运行所有测试
npm test

# 监视模式
npm run test:watch
```

## 🤝 贡献

欢迎提交 Issue 和 Pull Request！

## � 许可证

本项目采用 [MIT 许可证](./LICENSE)。
