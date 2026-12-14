# Smiley Agent 架构

## v0.1.0 的一次请求

```mermaid
flowchart LR
    CLI[命令行参数] --> UI[Ink 交互或单次提问]
    UI --> Session[Session]
    Session --> Model[Model.stream]
    Model --> API[Messages 协议适配器]
    Model --> Demo[本地演示]
    API -->|文本增量| UI
    Demo -->|文本增量| UI
```

- [cli.ts](../src/cli.ts) 解析启动参数，按需加载交互界面或模型配置。离线演示不会读取密钥。
- [tui.tsx](../src/tui.tsx) 控制终端输入、增量显示和中止信号。每次只允许一个请求。
- [session.ts](../src/core/session.ts) 维护完整的问答对。它把历史和新问题一起交给模型，等流正常结束才同时追加新问题和答案。被取消、截断、报错的内容不参与下一轮。
- [config.ts](../src/config.ts) 按模型名前缀选择固定的服务地址及对应密钥。[messages.ts](../src/models/messages.ts) 使用 SDK 读取 SSE 事件，向上层只返回文本增量。当前单轮最大输出 4096 tokens。

## 为什么先做文本流

先验证客户端能否稳定地向模型发送多轮历史，避免把流式输出、上下文和工具执行的问题混在一起。v0.1 尚未实现自主检索。对话能记住上一轮，是因为客户端重发了历史，退出后不会保存。

## 下一步

v0.2 要让模型返回工具调用。届时将文本流接口扩展为包含工具请求和停止原因的事件流，保留消息内容块和调用 ID。执行器按工作区边界校验只读请求，将结果或失败信息按 ID 回传，主循环设置取消和轮数限制。首个验收任务是在陌生仓库里给出带路径和行号的证据。
