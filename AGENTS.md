# Smiley Agent 开发约定

项目名为 Smiley Agent，命令名为 `smiley`。采用 TypeScript、Node.js 和 pnpm，独立实现 Harness。

以 `smiley-agent/` 为项目根目录。应用源码统一放在 `src/`，开发脚本、测试、文档与架构图分别放在 `scripts/`、`test/`、`docs/`。从项目根目录开发和构建，不在上层工作区分散放置项目文件。修改应用后运行 `pnpm test:cli` 验证单文件版，不直接编辑构建产物。

每次迭代都必须同步更新项目文档。功能与文档在同一次迭代交付。

1. 在 CHANGELOG.md 记录变化、验证结果和未完成项，包括尚未实测的外部接口。
2. 功能、配置或命令变化时更新 README.md。架构或模块边界变化时更新 docs/architecture.md。
3. 同步 docs/roadmap.md 中的里程碑状态，明确下一阶段的验收条件。
4. 运行 pnpm test，交互变化要在真实终端检查。使用模拟服务时明确标注。真实模型测试仅使用用户指定的服务，密钥留在环境或被忽略的 .env.local 中。
5. 里程碑验收完成后再打对应的 Git 标签。已发布标签不移动。
