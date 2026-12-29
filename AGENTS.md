# Mycelium 项目约定

mycelium 是面向项目代码的探索式理解助手。公开仓库只保存可以公开发布的代码、构建文件和使用说明。用户思路、需求、设计、研究、工程决策和实验记录放在同级目录 me_mycelium，该目录是独立的私有 Git 仓库，并由根目录 .gitignore 忽略。

## 仓库边界

- 项目名称固定为 **mycelium**，GitHub 公开仓库为 sealpp/mycelium。
- 内部资料仓库固定为 **me_mycelium**，GitHub 仓库为 sealpp/me_mycelium，保持私有。
- 两个仓库分别执行 git status、暂存、提交和推送。公开仓库不得把 me_mycelium 作为 submodule、gitlink、归档附件或发布资产。
- 公开仓库的 AGENTS.md 只保留这里的边界和工作约定，不复制私有设计全文。

## 产品方向

- 从一条外部 AI 对话、代码仓库、分支、提交、Diff、文件、符号或运行现象开始探索。
- 第一阶段优先维护对话分叉树。ChatGPT Desktop、Codex、Claude、Gemini 或其他客户端负责回答，Mycelium 负责捕获、分支、回顾和掌握状态。
- 区分代码事实、跨项目复用的概念和探索轨迹。
- 让结论、关系和概念候选带有源码、提交、文档、测试、运行观察或对话证据。
- 用户确认后才把候选沉淀为长期知识，并保留合并、分叉和返回路径。
- 设计文档中的能力属于规划内容，只有在代码和验证记录支持时才能写成已实现能力。

## 开发约定

- 先阅读 me_mycelium/docs/initial-design.md、me_mycelium/docs/architecture.md 和 me_mycelium/docs/decisions.md，再修改跨模块行为。
- 代码事实、设计推断、模型生成内容和待验证假设必须分开记录。
- 不在仓库中保存令牌、密码、个人登录资料或含敏感参数的命令输出。
- 复杂工作按单一行为或架构层组织提交，避免把无关改动混在一起。
- .agents/ 用于项目级代理能力和自动化说明。没有明确需求时，不添加未使用的技能或脚本。
- 用户在中国大陆。访问国外网站时按实际连通性决定是否使用本机 127.0.0.1:7890 代理，不把代理设为所有请求的默认值。

本地桌面迭代统一使用 artifacts/latest/Mycelium.exe，通过 npm run desktop:build-latest 覆盖，不制作安装包。

## 当前状态

仓库当前包含一个基于 React、TypeScript、Vite 和 React Flow 的 Fork Explorer 前端 MVP 原型。公开仓库的 README 只描述可运行的项目边界，内部仓库维护需求基线、技术方案、研究资料、集成架构、Prompt 和路线图。
