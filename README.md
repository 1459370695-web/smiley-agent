# Smiley Agent

Smiley Agent 是一个从零开发的本地终端 Agent。当前版本 **v0.3.0** 默认接入 DeepSeek。

## 自主检索

构建后在目标项目中运行 `pnpm smiley "定位 Session.ask 的定义，给出文件和行号"`。从其他目录启动时使用编译后的 CLI 绝对路径。模型可按需使用 List、Glob、Grep 和 Read。Grep 按字面值匹配，区分大小写。当前目录为工作区，读取的片段会发送给所选模型。

跳过隐藏路径、依赖和构建目录、链接及常见私钥文件。没有完整解析 .gitignore，普通文件中的秘密仍需自行隔离。单文件限 512 KiB，单次最多遍历 5000 项，搜索最多 100 条或 16 MiB，工具输出最多 12000 个字符。

## 修改和验证

在交互模式下可以要求“先跑 node check.cjs 复现问题，只改实现，再运行同一命令验证”。每次 Edit、Write 或 Shell 都会显示预览。按 y 仅允许这一次，n 或回车拒绝。单次提问始终只读。取消请求不会撤销已经执行的操作。

Write 仅新建文件，Edit 只替换唯一匹配的原文。Shell 仅适用于带 sandbox-exec 的 macOS，使用精简的 PATH，不提供网络，限时 30 秒。获准的命令可修改或删除工作区文件，运行脚本前需了解其内容。沙箱限制写入和部分目录的读取，并非独立虚拟机。

## 快速开始

开发环境使用 Node.js 24 和 pnpm 11。首次运行先构建项目。

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm demo
```

演示模式不联网。试着输入两句话，第二次回复会复述上一轮输入。它只用于检查终端交互和会话历史。

## 连接模型

在启动命令所在目录创建 `.env.local`（可参考 [.env.example](.env.example)），填入自己的密钥。环境变量优先于文件配置。请勿将密钥写入源码或提交到 Git。

```dotenv
DEEPSEEK_API_KEY=
SMILEY_MODEL=deepseek-flash
```

默认通过 [DeepSeek Messages API](https://api-docs.deepseek.com/zh-cn/api/create-message/) 发送对话，关闭思考模式。模型名以 `deepseek-` 开头时只使用 DeepSeek 的密钥和地址。使用 Claude 时显式指定以 `claude-` 开头的模型名，并设置 `ANTHROPIC_API_KEY`。两者都通过 Messages 协议访问各自服务，网络请求包含当前问题及本会话已完成的对话。

```sh
pnpm smiley
pnpm smiley "用一句话解释什么是上下文窗口"
pnpm smiley --help
```

本地用 `pnpm smiley` 或 `./dist/cli.js` 启动。项目声明了 `smiley` 命令，默认不做全局安装。

| 交互方式 | 效果 |
| --- | --- |
| Enter | 发送当前输入 |
| Ctrl+C | 回复时取消本轮，空闲时退出 |
| /clear | 清空后续请求使用的历史，保留屏幕上的旧消息 |
| /exit | 退出并丢弃内存中的会话 |

## 开发与验证

- `pnpm test` 重新编译并运行离线测试，无需密钥。
- `pnpm smoke:deepseek` 在构建后显式运行，会消耗 API 额度。发送两轮随机代号问答，检查流式文本和上下文，不输出密钥。
- [架构与设计决策](docs/architecture.md) · [迭代计划](docs/roadmap.md) · [变更记录](CHANGELOG.md) · [协作约定](AGENTS.md)
