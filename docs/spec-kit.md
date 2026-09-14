# Driverless 的 Spec Kit 工作流

已接入 GitHub Spec Kit **1.0.4**，使用 Codex 项目级 skills 与 Bash 脚本。

- `.agents/skills/speckit-*`：Codex 工作流入口，随项目提交。
- `.specify/`：官方模板、脚本、工作流和版本配置。
- `.specify/memory/constitution.md`：根据现有项目文档整理的项目原则。
- `specs/`：开始具体功能时生成规格、方案与任务；接入本身不创建虚构功能。

## 使用

在 Driverless 目录重新打开 Codex 任务，使新安装的项目 skills 被发现，然后描述具体需求：

```text
$speckit-specify <需要新增或修改的功能及验收目标>
$speckit-clarify
$speckit-plan <技术约束>
$speckit-tasks
$speckit-implement
$speckit-converge
```

clarify 按需使用；converge 检查实现与规格是否一致，尚有任务时继续实现。原则已有初始内容，需要修订时使用 `$speckit-constitution`。这里使用 Codex skills 的 `$speckit-*` 名称。

## 安装与维护

本机已通过 uv 安装官方固定 tag；其他开发机可以执行：

```sh
uv tool install specify-cli --from git+https://github.com/github/spec-kit.git@v1.0.4
specify version
specify check
```

本次采用 `--integration codex --integration-options="--skills" --script sh` 生成官方文件，再加入已有仓库。没有启用可选 Git 扩展，因此初始化不创建提交或切换分支。升级前先查看差异并保留项目原则，避免直接强制覆盖自定义文件。

文档与配置变更无需启动应用；功能改动按项目原则执行对应验证，完整验证入口为 `npm run verify`。

[官方来源](https://github.com/github/spec-kit/tree/v1.0.4)
