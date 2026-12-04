# Orca 工作树可见性

在 Orca 右侧栏按项目管理外部 Git 工作树。支持按名称或路径搜索、筛选已显示或已隐藏的工作树、逐条或批量操作，以及撤销最近一次操作。

插件与 Orca 原面板共用可见性设置。比如，在原面板单独显示一条工作树后，可以从插件中隐藏它，再到原面板的隐藏列表找到它。

## 加载插件

已在 macOS 上的 Orca 1.4.287 验证。克隆私有仓库需要该仓库的访问权限。

```sh
git clone https://github.com/sancodeee/orca-worktree-visibility.git
cd orca-worktree-visibility
orca plugin dev load .
```

首次加载时，按 Orca 的提示审阅并确认受信任 worker 权限。打开右侧栏的筛选图标，即可进入 **工作树可见性**。

## 使用

1. 选择本机 Git 项目。
2. 可按名称或路径搜索，也可用「全部」「已显示」「已隐藏」筛选。
3. 点某一行的「显示」或「隐藏」。批量操作时，先勾选条目，再使用「显示选中」或「隐藏选中」。
4. 操作成功后可点「撤销」。在其他面板修改可见性后，也可点「刷新」立即读取。

Orca 原面板在项目名旁的 **「…」→「显示隐藏的工作树」** 或 **「隐藏非 Orca 工作树」**。单条隐藏适用于来源默认隐藏、曾被单独显示的外部工作树。来源设为「显示」时，由 Orca 的来源规则决定可见性。

## 更新

在已加载的插件目录拉取更新。

```sh
git pull --ff-only
```

Orca 会重新加载开发插件。需要手动加载最新代码时，运行 `orca plugin dev reload .`。

## 开发与验证

```sh
node --test src/visibility.test.ts
orca plugin validate .
npx --yes prettier@3.9.6 --ignore-path .gitignore --check .
```

- `src/panel.tsx` 渲染侧栏面板并刷新项目状态。
- `src/worker.ts` 调用 Orca 共享设置，并在操作后确认实际结果。
- `src/runtime.ts` 使用 Orca 安装包附带的本机运行时客户端。升级 Orca 后可通过原面板和插件的双向显示、隐藏操作验证兼容性。
