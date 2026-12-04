import {
  atom,
  Box,
  Button,
  Callout,
  Checkbox,
  EmptyState,
  Heading,
  Input,
  List,
  ListItem,
  plugin,
  read,
  Row,
  Select,
  Separator,
  set,
  Skeleton,
  Spinner,
  Stack,
  Tab,
  Tabs,
  Text,
  type PanelContext
} from 'orca'
import type { Project } from './protocol.ts'
import type { Worktree } from './visibility.ts'

const visibilityFilters = [
  { value: 'all', label: '全部' },
  { value: 'shown', label: '已显示' },
  { value: 'hidden', label: '已隐藏' }
] as const

type Filter = (typeof visibilityFilters)[number]['value']
type Undo = { paths: string[]; show: boolean }
const projects = atom<Project[]>([])
const project = atom('')
const worktrees = atom<Worktree[] | null>(null)
const search = atom('')
const filter = atom<Filter>('all')
const selected = atom<string[]>([])
const busy = atom(false)
const refreshing = atom(false)
const message = atom('')
const actionError = atom('')
const readError = atom('')
const undo = atom<Undo | null>(null)
let refreshId = 0
let pendingRefresh = 0

async function refresh(force = false): Promise<void> {
  const repoId = read(project)
  if (!repoId || (!force && (read(busy) || pendingRefresh))) return
  const id = ++refreshId
  pendingRefresh = id
  try {
    const result = await plugin.request('visibility.list', { repoId })
    if (id !== refreshId || repoId !== read(project)) return
    if (JSON.stringify(read(worktrees)) !== JSON.stringify(result)) set(worktrees, result)
    set(readError, '')
  } catch (cause) {
    if (id === refreshId && repoId === read(project)) set(readError, errorText(cause))
  } finally {
    if (pendingRefresh === id) pendingRefresh = 0
  }
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : '无法读取 Orca 状态。'
}

async function chooseProject(id: string): Promise<void> {
  set(project, id)
  set(worktrees, null)
  set(search, '')
  set(filter, 'all')
  set(selected, [])
  set(undo, null)
  set(message, '')
  set(actionError, '')
  set(readError, '')
  await refresh(true)
}

async function loadProjects(): Promise<void> {
  try {
    const available = await plugin.request('visibility.projects')
    set(projects, available)
    const active = read(project)
    if (available.some(item => item.id === active)) await refresh(true)
    else if (available.length) await chooseProject(available[0].id)
    else set(worktrees, [])
  } catch (cause) {
    set(readError, errorText(cause))
  }
}

async function refreshProjects(): Promise<void> {
  if (read(busy) || read(refreshing)) return
  set(refreshing, true)
  set(message, '')
  set(undo, null)
  set(actionError, '')
  try {
    // Keep the indicator visible even when the local request returns immediately.
    await Promise.all([loadProjects(), new Promise<void>(resolve => setTimeout(resolve, 450))])
  } finally {
    set(refreshing, false)
  }
}

async function changeVisibility(paths: string[], show: boolean, isUndo = false): Promise<void> {
  if (read(busy) || read(refreshing) || !paths.length) return
  const repoId = read(project)
  if (!repoId) return
  ++refreshId
  set(busy, true)
  set(actionError, '')
  set(message, '')
  try {
    const result = await plugin.request('visibility.set', { repoId, paths, show })
    set(worktrees, result.worktrees)
    set(readError, '')
    set(selected, [])
    if (isUndo) set(undo, result.blocked.length ? { paths: result.blocked, show } : null)
    else if (result.changed.length) set(undo, { paths: result.changed, show: !show })
    if (result.changed.length)
      set(
        message,
        (isUndo ? '已撤销 ' : show ? '已显示 ' : '已隐藏 ') + result.changed.length + ' 项'
      )
    if (result.blocked.length)
      set(actionError, result.blocked.length + ' 项未变更，请查看 Orca 来源设置或刷新工作树。')
  } catch (cause) {
    await refresh(true)
    set(actionError, errorText(cause))
  } finally {
    set(busy, false)
  }
}

export function setup(ctx: PanelContext): () => void {
  void loadProjects()
  const timer = setInterval(() => {
    if (read(ctx.visible) && !read(refreshing)) void refresh()
  }, 2500)
  return () => clearInterval(timer)
}

function chooseFilter(value: string): void {
  const option = visibilityFilters.find(candidate => candidate.value === value)
  if (!option || option.value === read(filter)) return
  set(filter, option.value)
  set(selected, [])
}

function updateSearch(value: string): void {
  set(search, value)
  set(selected, [])
}

export default function Panel() {
  const snapshot = read(worktrees)
  const rows = snapshot ?? []
  const actionFailure = read(actionError)
  const readFailure = read(readError)
  const failure = actionFailure || readFailure
  const feedback = read(message)
  const query = read(search).trim().toLowerCase()
  const mode = read(filter)
  const shown = rows.filter(row => row.visible).length
  const displayed = rows.filter(
    row =>
      (mode === 'all' || row.visible === (mode === 'shown')) &&
      (row.name.toLowerCase().includes(query) || row.path.toLowerCase().includes(query))
  )
  const selection = new Set(read(selected))
  const selectable = displayed.filter(row => row.action)
  const selectedRows = selectable.filter(row => selection.has(row.path))
  const pathsToShow = selectedRows.filter(row => row.action === 'show').map(row => row.path)
  const pathsToHide = selectedRows.filter(row => row.action === 'hide').map(row => row.path)
  const nameCounts = new Map<string, number>()
  for (const row of rows) nameCounts.set(row.name, (nameCounts.get(row.name) ?? 0) + 1)
  const isRefreshing = read(refreshing)
  const locked = read(busy) || isRefreshing
  const undoAction = read(undo)
  const options = read(projects).map(item => ({ value: item.id, label: item.name }))
  const counts = { all: rows.length, shown, hidden: rows.length - shown }
  const listLabel =
    mode === 'all' ? '工作树' : mode === 'shown' ? '已显示的工作树' : '已隐藏的工作树'
  const emptyTitle = !options.length
    ? '没有本机 Git 项目'
    : query
      ? '没有符合条件的工作树'
      : mode === 'all'
        ? '当前项目没有外部工作树'
        : '当前项目没有' + listLabel

  const results = (
    <Stack gap="sm">
      {failure && (
        <Callout tone="danger" title={actionFailure ? '可见性变更未完成' : '无法读取 Orca 工作树'}>
          <Text size="sm">{failure}</Text>
        </Callout>
      )}
      {(feedback || undoAction) && (
        <Box
          direction="row"
          align="center"
          justify="between"
          gap="xs"
          paddingX="sm"
          paddingY="xs"
          radius="md"
          background={feedback ? 'success' : 'muted'}
        >
          {feedback && (
            <Text tone="success" size="sm" weight="medium">
              {feedback}
            </Text>
          )}
          {undoAction && (
            <Button
              size="sm"
              variant="ghost"
              disabled={locked}
              onPress={() => changeVisibility(undoAction.paths, undoAction.show, true)}
            >
              撤销
            </Button>
          )}
        </Box>
      )}
      {snapshot === null ? (
        !readFailure && <Skeleton label="正在读取 Orca 工作树" lines={3} />
      ) : displayed.length === 0 ? (
        <EmptyState title={emptyTitle} icon={query ? 'search' : 'folder'}>
          {query ? (
            <Button size="sm" onPress={() => updateSearch('')}>
              清除搜索
            </Button>
          ) : rows.length > 0 && mode !== 'all' ? (
            <Button size="sm" onPress={() => chooseFilter('all')}>
              查看全部
            </Button>
          ) : null}
        </EmptyState>
      ) : (
        <>
          {(selectable.length > 0 || query) && (
            <Box
              gap="xs"
              paddingX="md"
              paddingY="xs"
              radius="md"
              background={selectedRows.length > 0 ? 'accent' : 'none'}
            >
              <Row gap="xs" align="center" justify="between" wrap>
                {selectable.length > 0 && (
                  <Checkbox
                    label="全选结果"
                    checked={selectable.every(row => selection.has(row.path))}
                    disabled={locked}
                    onChange={checked =>
                      set(selected, checked ? selectable.map(row => row.path) : [])
                    }
                  />
                )}
                {selectedRows.length > 0 ? (
                  <Text size="sm" tone="accent" weight="medium">
                    {`已选 ${selectedRows.length} 项`}
                  </Text>
                ) : (
                  query && <Text muted size="sm">{`${displayed.length} 个结果`}</Text>
                )}
              </Row>
              {selectedRows.length > 0 && (
                <Row gap="xs" wrap>
                  {pathsToShow.length > 0 && (
                    <Button
                      size="sm"
                      tone="accent"
                      disabled={locked}
                      onPress={() => changeVisibility(pathsToShow, true)}
                    >
                      显示选中
                    </Button>
                  )}
                  {pathsToHide.length > 0 && (
                    <Button
                      size="sm"
                      tone="accent"
                      disabled={locked}
                      onPress={() => changeVisibility(pathsToHide, false)}
                    >
                      隐藏选中
                    </Button>
                  )}
                </Row>
              )}
            </Box>
          )}
          <Separator />
          <List label={listLabel}>
            {displayed.map(row => (
              <ListItem key={row.path}>
                <Box
                  direction="row"
                  align="center"
                  gap="xs"
                  width="100%"
                  minHeight={32}
                  paddingX="xs"
                  radius="md"
                  background={row.action && selection.has(row.path) ? 'accent' : 'none'}
                >
                  <Box grow minWidth={0} gap="xs">
                    {row.action ? (
                      <Checkbox
                        label={row.name}
                        description={
                          mode === 'all' ? (row.visible ? '侧栏已显示' : '侧栏已隐藏') : undefined
                        }
                        checked={selection.has(row.path)}
                        disabled={locked}
                        onChange={checked => {
                          set(
                            selected,
                            checked
                              ? [...new Set([...read(selected), row.path])]
                              : read(selected).filter(path => path !== row.path)
                          )
                        }}
                      />
                    ) : (
                      <Stack gap="xs">
                        <Text weight="semibold">{row.name}</Text>
                        <Text muted size="xs">
                          由 Orca 来源设置显示
                        </Text>
                      </Stack>
                    )}
                    {(nameCounts.get(row.name) ?? 0) > 1 && (
                      <Text muted size="xs" truncate>
                        {row.path}
                      </Text>
                    )}
                  </Box>
                  {row.action && (
                    <Box shrink={false}>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={locked}
                        tooltip={row.path}
                        onPress={() => changeVisibility([row.path], row.action === 'show')}
                      >
                        {row.action === 'show' ? '显示' : '隐藏'}
                      </Button>
                    </Box>
                  )}
                </Box>
              </ListItem>
            ))}
          </List>
        </>
      )}
    </Stack>
  )

  return (
    <Stack gap="md">
      <Row gap="sm" align="center" justify="between" wrap>
        <Heading level={2}>工作树可见性</Heading>
        <Row gap="none" align="center">
          {isRefreshing && <Spinner label="正在刷新工作树" labelHidden />}
          <Button
            key="refresh"
            variant="ghost"
            size="sm"
            icon={isRefreshing ? undefined : 'refresh'}
            disabled={locked}
            onPress={refreshProjects}
          >
            {isRefreshing ? '刷新中' : '刷新'}
          </Button>
        </Row>
      </Row>
      <Box background="muted" border radius="lg" padding="sm" gap="sm">
        <Select
          label="项目"
          placeholder="选择项目"
          value={read(project)}
          options={options}
          disabled={locked || options.length === 0}
          onChange={chooseProject}
        />
        <Input
          label="搜索工作树"
          labelHidden
          type="search"
          placeholder="搜索名称或路径"
          value={read(search)}
          disabled={options.length === 0}
          onChange={updateSearch}
        />
      </Box>
      <Tabs label="显示状态" value={mode} onChange={chooseFilter}>
        {visibilityFilters.map(({ value, label }) => (
          <Tab
            key={value}
            value={value}
            label={snapshot === null ? label : `${label} ${counts[value]}`}
          >
            {value === mode && results}
          </Tab>
        ))}
      </Tabs>
    </Stack>
  )
}
