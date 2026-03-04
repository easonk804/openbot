# Contributing to OpenBot

感谢你为 OpenBot 做贡献！

## 开始之前

1. Fork 并克隆仓库
2. 安装依赖：

```bash
npm install
```

3. 运行本地验证：

```bash
npm test
npm run build
```

## 分支与提交建议

- 建议使用语义化分支名：`feat/*`、`fix/*`、`docs/*`、`chore/*`
- 提交信息尽量清晰描述“做了什么 + 为什么”
- 单个 PR 聚焦单一主题，避免混合大规模无关改动

## Pull Request 要求

在提交 PR 前，请确认：

- [ ] 相关代码已补充或更新测试
- [ ] `npm test` 通过
- [ ] `npm run build` 通过
- [ ] 文档（README/执行路径）已按需更新
- [ ] 不包含敏感信息（token、密钥、账号）

## Bug 反馈

请使用 Issue 模板提交，并尽量附带：

- 复现步骤
- 期望行为与实际行为
- 运行环境（Node 版本、OS）
- 关键日志或报错截图

## 安全问题

请不要在公开 Issue 中披露安全漏洞细节。
请参考 [SECURITY.md](./SECURITY.md) 进行私下披露。
