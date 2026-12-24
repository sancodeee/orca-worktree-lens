function worktreeCount(count: number): string {
  return `${count} ${count === 1 ? 'worktree' : 'worktrees'}`
}

const english = {
  title: 'Worktree Lens',
  project: 'Project',
  chooseProject: 'Select a project',
  search: 'Search worktrees',
  searchPlaceholder: 'Search by name or path',
  copyName: 'Copy worktree name',
  nameCopied: 'Worktree name copied',
  copyFailed: 'Could not copy the worktree name. Try again.',
  sortBy: 'Sort by',
  createdAt: 'Created',
  committedAt: 'Last commit',
  noCommitTimes: 'No local commit times available.',
  switchToAscending: 'Newest first. Switch to oldest first',
  switchToDescending: 'Oldest first. Switch to newest first',
  visibility: 'Visibility',
  filters: { all: 'All', shown: 'Shown', hidden: 'Hidden' },
  lists: { all: 'Worktrees', shown: 'Shown worktrees', hidden: 'Hidden worktrees' },
  empty: {
    all: 'No external worktrees in this project',
    shown: 'No shown worktrees in this project',
    hidden: 'No hidden worktrees in this project'
  },
  noProjects: 'No local Git projects',
  noMatches: 'No matching worktrees',
  refresh: 'Refresh',
  refreshing: 'Refreshing',
  refreshingWorktrees: 'Refreshing worktrees',
  loadingWorktrees: 'Loading Orca worktrees',
  clearSearch: 'Clear search',
  viewAll: 'View all',
  selectAll: 'Select all',
  selectedCount: (count: number) => `${count} selected`,
  resultCount: (count: number) => `${count} ${count === 1 ? 'result' : 'results'}`,
  show: 'Show',
  hide: 'Hide',
  showSelected: 'Show selected',
  hideSelected: 'Hide selected',
  shownInSidebar: 'Shown in sidebar',
  hiddenInSidebar: 'Hidden in sidebar',
  shownBySource: 'Shown by Orca source settings',
  undo: 'Undo',
  feedback: {
    shown: (count: number) => `Shown ${worktreeCount(count)}`,
    hidden: (count: number) => `Hidden ${worktreeCount(count)}`,
    undone: (count: number) => `Undid changes to ${worktreeCount(count)}`,
    blocked: (count: number) =>
      `${worktreeCount(count)} unchanged. Check Orca’s source settings or refresh.`
  },
  updateFailed: 'Visibility update incomplete',
  readFailed: 'Could not read Orca worktrees',
  unknownError: 'The operation failed. Refresh and try again.',
  invalidResponse: 'The plugin returned an invalid response. Refresh and try again.',
  permissionError: 'Check the plugin permissions in Orca and try again.',
  errors: {
    visibility_unsupported_platform:
      'This plugin requires a local Orca installation on macOS or Windows.',
    visibility_incompatible_runtime:
      'This Orca installation does not support the local connection.',
    visibility_invalid_project: 'Invalid project ID.',
    visibility_nonlocal_project: 'Select a local Git project.',
    visibility_status_unconfirmed:
      'Orca could not confirm worktree visibility. Refresh and try again.',
    visibility_invalid_selection: 'Invalid worktree selection.',
    unknown_method: 'This version does not support the operation. Check for updates.',
    rate_limited: 'Too many requests. Try again in a moment.',
    conflict: 'The worktree state changed. Refresh and try again.',
    too_large: 'The request or response is too large. Try a smaller selection.',
    cancelled: 'The operation was cancelled.',
    timeout: 'The request timed out. Refresh and try again.',
    unavailable: 'The plugin worker is unavailable. Refresh and try again.'
  }
}

type PanelText = typeof english

const chinese: PanelText = {
  title: '工作树视图',
  project: '项目',
  chooseProject: '选择项目',
  search: '搜索工作树',
  searchPlaceholder: '搜索名称或路径',
  copyName: '复制工作树名称',
  nameCopied: '已复制工作树名称',
  copyFailed: '复制工作树名称失败，请重试。',
  sortBy: '排序依据',
  createdAt: '创建时间',
  committedAt: '提交时间',
  noCommitTimes: '暂无可用的本地提交时间。',
  switchToAscending: '当前倒序，点击切换为正序',
  switchToDescending: '当前正序，点击切换为倒序',
  visibility: '显示状态',
  filters: { all: '全部', shown: '已显示', hidden: '已隐藏' },
  lists: { all: '工作树', shown: '已显示的工作树', hidden: '已隐藏的工作树' },
  empty: {
    all: '当前项目没有外部工作树',
    shown: '当前项目没有已显示的工作树',
    hidden: '当前项目没有已隐藏的工作树'
  },
  noProjects: '没有本机 Git 项目',
  noMatches: '没有符合条件的工作树',
  refresh: '刷新',
  refreshing: '刷新中',
  refreshingWorktrees: '正在刷新工作树',
  loadingWorktrees: '正在读取 Orca 工作树',
  clearSearch: '清除搜索',
  viewAll: '查看全部',
  selectAll: '全选',
  selectedCount: count => `已选 ${count} 项`,
  resultCount: count => `${count} 个结果`,
  show: '显示',
  hide: '隐藏',
  showSelected: '显示选中',
  hideSelected: '隐藏选中',
  shownInSidebar: '侧栏已显示',
  hiddenInSidebar: '侧栏已隐藏',
  shownBySource: '由 Orca 来源设置显示',
  undo: '撤销',
  feedback: {
    shown: count => `已显示 ${count} 项`,
    hidden: count => `已隐藏 ${count} 项`,
    undone: count => `已撤销 ${count} 项`,
    blocked: count => `${count} 项未变更，请查看 Orca 来源设置或刷新工作树。`
  },
  updateFailed: '可见性变更未完成',
  readFailed: '无法读取 Orca 工作树',
  unknownError: '操作失败，请刷新后重试。',
  invalidResponse: '插件返回的数据格式无效，请刷新后重试。',
  permissionError: '请检查 Orca 中的插件权限后重试。',
  errors: {
    visibility_unsupported_platform: '请在本机 macOS 或 Windows 版 Orca 中使用此插件。',
    visibility_incompatible_runtime: '当前安装的 Orca 未提供兼容的本机连接。',
    visibility_invalid_project: '项目标识无效。',
    visibility_nonlocal_project: '请选择本机 Git 项目。',
    visibility_status_unconfirmed: 'Orca 暂时无法确认工作树状态，请刷新重试。',
    visibility_invalid_selection: '工作树选择无效。',
    unknown_method: '当前版本不支持此操作，请检查更新。',
    rate_limited: '请求过于频繁，请稍后重试。',
    conflict: '工作树状态已变化，请刷新后重试。',
    too_large: '请求或返回的数据量过大，请减少选中项后重试。',
    cancelled: '操作已取消。',
    timeout: '请求超时，请刷新重试。',
    unavailable: '插件的后台进程暂不可用，请刷新重试。'
  }
}

type ErrorCode = keyof PanelText['errors']

export function getText(locale: string): PanelText {
  return /^zh(?:-|$)/i.test(locale) ? chinese : english
}

export function visibilityError(code: Extract<ErrorCode, `visibility_${string}`>): Error {
  // Orca normalizes custom worker error codes to action_failed, but preserves the message.
  return new Error(`${code}: ${english.errors[code]}`)
}

export function localizeError(error: unknown, locale: string): string {
  const text = getText(locale)
  const details = typeof error === 'object' && error !== null ? error : {}
  const message = 'message' in details && typeof details.message === 'string' ? details.message : ''
  if (message.includes('answered with a non-JSON value')) return text.invalidResponse
  const workerCode = message.match(/^(visibility_[a-z_]+): /)?.[1]
  const code = workerCode ?? ('code' in details ? details.code : undefined)
  if (code === 'capability_denied' || code === 'consent_required' || code === 'not_permitted') {
    return text.permissionError
  }
  if (typeof code === 'string' && Object.hasOwn(text.errors, code)) {
    return text.errors[code as ErrorCode]
  }
  return text.unknownError
}
