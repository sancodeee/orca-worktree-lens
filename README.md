# Worktree Lens / 工作树视图

在 Orca 右侧栏按项目管理外部 Git 工作树。支持按名称或路径搜索、筛选已显示或已隐藏的工作树、逐条或批量操作，以及撤销最近一次操作。

插件面板跟随 Orca 的界面语言，支持简体中文和英语。其他语言默认显示英语。

插件与 Orca 原面板共用可见性设置。比如，在原面板单独显示一条工作树后，可以从插件中隐藏它，再到原面板的隐藏列表找到它。

## 安装

适用于本机 macOS，需要 Orca 1.4.287 或更新版本。项目自动跟随已在 Orca 1.4.293 验证。

```sh
orca plugin install sancodeee/orca-worktree-lens
```

插件通过 Orca 随附的本机运行时读取 Git 项目并更新工作树可见性，因此安装时需要按 Orca 提示确认受信任 worker 权限。安装后，打开右侧栏的筛选图标即可进入 **工作树视图**。

## 使用

1. 面板自动选中 Orca 左侧当前工作区所属的本机 Git 项目。也可以从下拉框临时查看其他项目，切换左侧项目时面板会再次跟随。
2. 列表默认按本机工作树目录的创建时间倒序排列。有两条及以上结果时，点击列表右上角的排序字段可展开「创建时间」和「提交时间」两个选项。点击最右侧的箭头切换方向，向下表示倒序，向上表示正序。时间相同时保留 Orca 返回的顺序，时间未知的工作树始终排在末尾。
3. 用「全部」「已显示」或「已隐藏」页签切换当前项目的列表。可同时按名称或路径搜索。
4. 右键点击工作树所在行，选择「复制工作树名称」。即使有重名条目，也只复制这一行的名称，不含路径和状态。按 Esc 可取消。
5. 点某一行的「显示」或「隐藏」。勾选条目后，列表上方会显示选中数量和可用的批量操作。
6. 操作成功后可点「撤销」。点击「刷新」会收起操作提示，并显示旋转图标，直到重新读取完成。

「提交时间」取各工作树当前 `HEAD` 的提交者时间。插件在本地批量查询并按提交哈希缓存结果，无需扫描工作树内的文件。未提交的修改不会影响排序。

Orca 原面板在项目名旁的 **「…」→「显示隐藏的工作树」** 或 **「隐藏非 Orca 工作树」**。单条隐藏适用于来源默认隐藏、曾被单独显示的外部工作树。来源设为「显示」时，由 Orca 的来源规则决定可见性。

## 更新

更新已安装的插件。

```sh
orca plugin update sancodeee.worktree-visibility
```

从 v0.1.2 或更早版本升级时，Orca 会要求确认工作区读取权限。插件用这个权限识别左侧当前工作区并跟随切换项目。

如果使用开发目录加载插件，可在目录内拉取更新。

```sh
git pull --ff-only
```

Orca 会重新加载开发插件。需要手动加载最新代码时，运行 `orca plugin dev reload .`。

## 开发与验证

```sh
git clone https://github.com/sancodeee/orca-worktree-lens.git
cd orca-worktree-lens
orca plugin dev load .
```

```sh
orca plugin test .
orca plugin validate .
npx --yes prettier@3.9.6 --ignore-path .gitignore --check .
```

- `src/panel.html`、`src/panel.css` 和 `src/view.ts` 渲染侧栏及右键菜单，`src/panel.ts` 管理项目、筛选、排序和选择状态。
- `src/clipboard.ts` 在点击复制菜单项后通过 macOS 的 `pbcopy` 写入名称，不读取剪贴板。
- `src/worker.ts` 调用 Orca 共享设置，并在操作后确认实际结果。
- `src/runtime.ts` 使用 Orca 安装包附带的本机运行时客户端。升级 Orca 后可通过原面板和插件的双向显示、隐藏操作验证兼容性。

## 许可证

本插件采用 [MIT 许可证](LICENSE)。

## English

Worktree Lens manages external Git worktrees from Orca’s right sidebar and uses the same visibility settings as Orca. The panel follows Orca’s interface language and supports Simplified Chinese and English. Other languages use English.

On macOS with Orca 1.4.287 or later, run `orca plugin install sancodeee/orca-worktree-lens`. The plugin uses Orca’s bundled local runtime to read Git projects and update visibility. Approve the trusted worker when Orca prompts. When upgrading from v0.1.2 or earlier, approve workspace read access so the panel can follow the focused project.

Open the filter icon in the right sidebar. Worktree Lens selects the local Git project of the workspace focused in Orca. You can use the dropdown to temporarily view another project. Switching projects in Orca brings the panel back in sync. Use **All**, **Shown**, or **Hidden** to filter the list. You can search by name or path, show or hide worktrees individually or in batches, and undo your last change.

Right-click a row and choose **Copy worktree name** to copy only its name, without its path or status. Press Escape to dismiss the menu.

The default is newest first by local worktree directory creation time. When the list has at least two results, click the sort field at the top right to choose **Created** or **Last commit**. Click the arrow on the far right to switch between newest first (down) and oldest first (up). **Last commit** uses the committer timestamp of each worktree’s current `HEAD`. Uncommitted changes have no effect. Ties keep Orca’s order, and worktrees with unknown times always appear last.
