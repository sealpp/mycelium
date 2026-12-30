# mycelium

Mycelium（脉络）是一个以项目代码为锚点的探索式理解助手。它从仓库、提交、Diff、文件、符号或运行现象开始，把代码事实、AI 探索路径和经过审核的个人概念连接起来。

Mycelium 自己拥有图、记忆和上下文编排。Codex app-server、Paseo provider、ACP agent 或其它后端只提供执行环境和工具能力。

## 项目目标

- 从一条对话或具体代码点进入有限的局部探索。
- 用源码、提交、设计文档、测试和运行观察约束回答。
- 将回答拆成可审核的结论、问题、证据和关系。
- 区分项目中的具体实现与跨项目复用的抽象概念。
- 在用户确认后沉淀概念，保留分叉、返回、合并候选和证据状态。

仓库目前包含一个可运行的前端 MVP 原型。完整需求、初始设计、研究资料、架构摘要、决策记录和 Prompt 设计在独立的私有资料仓库中维护，公开仓库不复制内部研究内容。

## 当前 MVP

Mycelium 直接复用 Codex Agent Runtime。用户在 Mycelium 内聊天、修改代码、运行测试和创建分支，Mycelium 同时提供主线、分支、回顾、掌握状态和代码证据入口。Codex 负责 Agent 行为，Mycelium 负责阅读图和工作区界面。

当前工作区支持连续追问留在同一节点、显式引出分支、选中文本分支、项目作用域继承、只读和比较模式、跨项目概念注册表、命令和文件变更证据节点，以及 Codex 命令审批。审批可以在 Mycelium 内选择允许一次、本次会话允许或拒绝。

## 仓库结构

- AGENTS.md 保存公开仓库的边界和协作约定。
- .agents/ 保存项目级代理能力说明。
- me_mycelium/ 是被忽略的私有资料仓库，用于需求、设计、研究和决策。

## 运行前端 MVP

    npm install
    npm run dev

打开 Vite 输出的本地地址即可体验 Mycelium 工作台。启动后没有内置项目和样例，会先显示项目导航。选择本地项目目录后，再创建或恢复入口对话。聊天、对话分叉图、主线回顾、分支清单、搜索、作用域上下文、概念候选、审批和代码证据都在同一工作区内。点击 Codex bridge 可以直接启动本机 Codex app-server。

参考仓库只存放在被忽略的 refs/ 目录，不会进入公开仓库历史或发布资产。

## 桌面版

桌面版使用 Tauri 2，负责原生目录选择和 Codex app-server 进程管理。

    npm run desktop:dev
    npm run desktop:build

Windows 可执行文件输出在 src-tauri/target/release/mycelium.exe。安装包构建还需要 WiX 网络下载，无法下载时可以直接使用这个 exe。

快速迭代使用固定的本地制品目录，不制作安装包：

    npm run desktop:build-latest
    npm run desktop:run-latest

最终运行文件固定为 artifacts/latest/Mycelium.exe。每次 build-latest 会停止正在运行的 Mycelium，重新构建桌面程序并覆盖这个文件。

## 本地准备

    git clone git@github.com:sealpp/mycelium.git
    cd mycelium

公开代码采用 AGPL-3.0-only，详见 LICENSE。
