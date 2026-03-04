# 12-P7 搜索工具多 Provider 扩展

## 目标

将 `search` 工具从单 provider（Brave）扩展为多 provider 能力，支持：

1. 按顺序回退（fallback）
2. 多 provider 独立配置
3. 兼容旧版单 provider 配置
4. 返回可诊断的尝试轨迹（attempts）

---

## 已完成内容

### 1) 配置模型升级（含向后兼容）

- 扩展 `src/config/types.ts`：
  - 新增 `SearchProviderConfig`
  - `SearchToolConfig` 新增：
    - `strategy`
    - `providerOrder`
    - `providers`
  - 保留旧字段：`provider/apiKey/baseUrl/defaultLimit/timeoutMs`

- 升级 `src/config/load.ts`：
  - 默认生成 `providers.brave/tavily/serpapi`
  - 支持 `providerOrder`
  - 若仅有旧配置，自动映射为可运行的多 provider 配置

### 2) 搜索工具实现升级

- 重构 `src/tools/search.ts`：
  - provider 适配实现：`brave`、`tavily`、`serpapi`
  - 统一结果归一化：`title/url/snippet/publishedAt/source`
  - 支持策略：
    - `fallback`：按 `providerOrder` 串行回退
    - `single`：只尝试一次
  - 支持请求级覆盖：`provider/providerOrder/strategy/apiKey/baseUrl`
  - 支持 `includeRaw` 调试返回
  - 返回 `attempts` 轨迹，包含每次 provider 的成功/失败与错误信息

### 3) 测试补齐

- 扩展 `src/tools/search.test.ts`：
  - 兼容旧配置
  - Brave 正常返回
  - Brave 失败后 Tavily 回退成功
  - `single` 策略不回退
  - SerpAPI 路径
  - 不支持 provider 报错
  - includeRaw 返回
  - 全部失败时错误聚合

- 扩展 `src/config/load.test.ts`：
  - 验证多 provider 默认配置与回退策略默认值

### 4) 文档与样例配置更新

- 更新 `config/openclaw.json`：
  - 增加 `strategy/providerOrder/providers`

- 更新 `README.md`：
  - 搜索工具章节改为多 provider 说明
  - 补充 API key 优先级与常用调用参数

---

## 验证结果

- `npm test -- src/tools/search.test.ts src/config/load.test.ts` ✅
- `npm run build` ✅

---

## 使用示例

```json
{
  "tools": {
    "search": {
      "strategy": "fallback",
      "providerOrder": ["brave", "tavily", "serpapi"],
      "providers": {
        "brave": { "enabled": true, "apiKey": "${BRAVE_SEARCH_API_KEY}" },
        "tavily": { "enabled": true, "apiKey": "${TAVILY_API_KEY}" },
        "serpapi": { "enabled": true, "apiKey": "${SERPAPI_API_KEY}" }
      }
    }
  }
}
```

调用参数（tool args）可覆盖：

- `provider`: 强制单 provider
- `providerOrder`: 覆盖回退顺序
- `strategy`: `fallback` / `single`
- `includeRaw`: 返回 provider 原始 payload（调试）
