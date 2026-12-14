# Smiley Agent

Smiley Agent 是一个本地终端 Agent。当前版本 **v0.4.1** 默认接入 DeepSeek。

## 独立运行

独立版只有一个可执行文件 `smiley`，需要 Node.js 22.13 或更新版本，推荐 Node.js 24。无需安装 pnpm、TypeScript 或项目依赖。构建产物可复制到开发仓库外，保留可执行权限即可。以下示例假定文件位于 `~/Documents/smiley-agent/smiley`。

```sh
~/Documents/smiley-agent/smiley --demo --no-save
```

键入 `/help` 查看命令。正常使用时先在终端进入需要处理的项目，再运行 `~/Documents/smiley-agent/smiley`。工作区取决于启动时的目录，与可执行文件放在哪里无关。

独立版通过环境变量或 `~/.smiley/config.env` 读取模型配置，环境变量优先。配置文件可使用下方的示例，建议权限为 0600。独立版不自动加载启动目录的 `.env.local`。会话记录单独保存在用户目录，`--no-save` 可关闭记录。

[图解工具调用循环](docs/architecture.md) · 跟随一次免邮修复，查看模型请求、本地执行、失败回传和最终答复。

## 源码项目

`smiley-agent/` 是工作区中的独立项目，包含自己的 Git 仓库和开发配置。从上层工作区执行 `cd smiley-agent` 后再运行开发命令。源码与辅助材料分目录维护，独立运行时只需取出 `artifacts/smiley`。

```text
smiley-agent/
├── src/                终端应用源码
│   ├── cli.ts          命令行入口
│   ├── tui.tsx         交互界面
│   ├── core/           任务循环、上下文与会话
│   ├── models/         模型适配
│   └── tools/          本地工具与权限
├── scripts/            构建和联调
├── test/               测试
├── docs/               文档和架构图
├── package.json        项目配置与开发命令
├── dist/               开发构建产物
└── artifacts/smiley    独立版可执行文件
```

## 自主检索

构建后在目标项目中运行 `pnpm smiley "定位 Session.ask 的定义，给出文件和行号"`。从其他目录启动时使用编译后的 CLI 绝对路径。模型可按需使用 List、Glob、Grep 和 Read。Grep 按字面值匹配，区分大小写。当前目录为工作区，读取的片段会发送给所选模型。

跳过隐藏路径、依赖和构建目录、链接及常见私钥文件。没有完整解析 .gitignore，普通文件中的秘密仍需自行隔离。单文件限 512 KiB，单次最多遍历 5000 项，搜索最多 100 条或 16 MiB，工具输出最多 12000 个字符。

## 修改和验证

在交互模式下可以要求“先跑 node check.cjs 复现问题，只改实现，再运行同一命令验证”。每次 Edit、Write 或 Shell 都会显示预览。按 y 仅允许这一次，n 或回车拒绝。单次提问始终只读。取消请求不会撤销已经执行的操作。

Write 仅新建文件，Edit 只替换唯一匹配的原文。Shell 仅适用于带 sandbox-exec 的 macOS，使用精简的 PATH，不提供网络，限时 30 秒。获准的命令可修改或删除工作区文件，运行脚本前需了解其内容。沙箱限制写入和部分目录的读取，并非独立虚拟机。

## 项目约定与会话

在启动目录放置 UTF-8 的 `HARNESS.md`，写入项目的测试命令、代码风格等约定（最多 8000 字符）。启动时读取一次，随请求发给模型。规则不能直接批准工具操作。

默认把已完成的用户问题和最终文本回复以明文 JSONL 保存在 `~/.smiley/sessions/`，按工作区真实路径和模型名隔离。中间工具输出不会独立持久化，最终答复可能包含源码。退出后用 `pnpm smiley --resume` 恢复最近一次会话。恢复后继续提问会创建新分支，不改写旧会话。使用 `pnpm smiley --no-save` 禁用历史读写。

上下文输入预算默认约 24000 tokens，可通过进程环境变量 `SMILEY_CONTEXT_BUDGET` 调整，最低 4096。估算值不等于服务商计费量。超限会自动提取问答首尾，细节可能丢失。

## 从源码开发

开发环境使用 Node.js 24 和 pnpm 11。首次运行先构建项目。开发版使用 `dist/`，单文件版由 `pnpm build:cli` 独立生成。

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm build:cli
pnpm demo
```

演示模式不联网。试着输入两句话，第二次回复会复述上一轮输入。它只用于检查终端交互和会话历史。

## 连接模型

开发版兼容原有的 `.env.local`，读取优先级为环境变量、启动目录的 `.env.local`、用户配置。请勿将密钥写入源码或提交到 Git。

```dotenv
DEEPSEEK_API_KEY=
SMILEY_MODEL=deepseek-flash
```

默认通过 [DeepSeek Messages API](https://api-docs.deepseek.com/zh-cn/api/create-message/) 发送对话，关闭思考模式。模型名以 `deepseek-` 开头时只使用 DeepSeek 的密钥和地址。使用 Claude 时显式指定以 `claude-` 开头的模型名，并设置 `ANTHROPIC_API_KEY`。两者都通过 Messages 协议访问各自服务，网络请求包含项目规则、已保留的上下文和当前问题，使用工具时还会传入相应结果。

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
| /help | 显示会话命令 |
| /context | 查看当前会话 ID、估算用量、规则与摘要长度 |
| /compact | 将较早的问答压缩为摘录，保留最近一轮 |
| /sessions | 列出同一工作区与模型的最近 20 个会话 |
| /resume 或 /resume ID前缀 | 恢复最近或指定会话的上下文 |
| /clear | 开始空白会话，不删除旧记录 |
| /exit | 退出客户端 |

## 开发与验证

- `pnpm test` 重新编译并运行离线测试，无需密钥。
- `pnpm test:cli` 构建单文件版，将其复制到临时目录，验证演示、配置隔离和工具调用。
- `pnpm build:cli` 生成 `artifacts/smiley`。只需复制这个文件，`scripts/`、`test/`、`docs/` 和整个开发环境都留在仓库。
- `pnpm smoke:deepseek` 在构建后显式运行，会消耗 API 额度。发送两轮随机代号问答，检查流式文本和上下文，不输出密钥。
- [架构与设计决策](docs/architecture.md) · [迭代计划](docs/roadmap.md) · [变更记录](CHANGELOG.md) · [协作约定](AGENTS.md)
