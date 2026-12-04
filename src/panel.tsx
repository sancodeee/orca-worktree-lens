import {
  atom,
  Box,
  Button,
  Checkbox,
  EmptyState,
  Input,
  List,
  ListItem,
  plugin,
  RadioGroup,
  read,
  Row,
  Select,
  Separator,
  set,
  Spinner,
  Stack,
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

async function changeVisibility(paths: string[], show: boolean, isUndo = false): Promise<void> {
  if (read(busy) || !paths.length) return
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
    if (read(ctx.visible)) void refresh()
  }, 2500)
  return () => clearInterval(timer)
}

export default function Panel() {
  const snapshot = read(worktrees)
  const rows = snapshot ?? []
  const failure = read(actionError) || read(readError)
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
  const selectedRows = displayed.filter(row => selection.has(row.path))
  const selectable = displayed.filter(row => row.action)
  const nameCounts = new Map<string, number>()
  for (const row of rows) nameCounts.set(row.name, (nameCounts.get(row.name) ?? 0) + 1)
  const locked = read(busy)
  const undoAction = read(undo)
  const options = read(projects).map(item => ({ value: item.id, label: item.name }))
  const counts = { all: rows.length, shown, hidden: rows.length - shown }
  const listLabel =
    mode === 'all' ? '工作树' : mode === 'shown' ? '已显示的工作树' : '已隐藏的工作树'
  const emptyTitle = !options.length
    ? '没有本机 Git 项目'
    : query
      ? '没有符合条件的工作树'
      : '当前项目没有' + listLabel

  return (
    <Stack gap="sm">
      <Row gap="xs" align="end">
        <Select
          label="项目"
          value={read(project)}
          options={options}
          disabled={locked}
          onChange={chooseProject}
        />
        <Button variant="ghost" size="sm" icon="refresh" disabled={locked} onPress={loadProjects}>
          刷新
        </Button>
      </Row>
      <RadioGroup
        label="显示状态"
        orientation="horizontal"
        value={mode}
        options={visibilityFilters.map(({ value, label }) => ({
          value,
          label: `${label} ${counts[value]}`
        }))}
        onChange={value => {
          const option = visibilityFilters.find(candidate => candidate.value === value)
          if (option) {
            set(filter, option.value)
            set(selected, [])
          }
        }}
      />
      <Input
        label="搜索工作树"
        labelHidden
        type="search"
        placeholder="搜索名称或路径"
        value={read(search)}
        onChange={value => {
          set(search, value)
          set(selected, [])
        }}
      />
      {selectable.length > 0 && (
        <Checkbox
          label="全选结果"
          checked={selectable.every(row => selection.has(row.path))}
          disabled={locked}
          onChange={checked => set(selected, checked ? selectable.map(row => row.path) : [])}
        />
      )}
      {selectedRows.length > 0 && (
        <Row gap="xs" wrap>
          <Text muted size="sm">
            已选 {selectedRows.length} 项
          </Text>
          <Button
            size="sm"
            disabled={locked || !selectedRows.some(row => row.action === 'show')}
            onPress={() =>
              changeVisibility(
                selectedRows.filter(row => row.action === 'show').map(row => row.path),
                true
              )
            }
          >
            显示选中
          </Button>
          <Button
            size="sm"
            disabled={locked || !selectedRows.some(row => row.action === 'hide')}
            onPress={() =>
              changeVisibility(
                selectedRows.filter(row => row.action === 'hide').map(row => row.path),
                false
              )
            }
          >
            隐藏选中
          </Button>
        </Row>
      )}
      {failure && (
        <Text tone="danger" size="sm">
          {failure}
        </Text>
      )}
      {(feedback || undoAction) && (
        <Row gap="xs" wrap>
          <Text size="sm">{feedback}</Text>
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
        </Row>
      )}
      <Separator />
      {snapshot === null ? (
        read(readError) ? null : (
          <Spinner label="正在读取 Orca 工作树" />
        )
      ) : displayed.length === 0 ? (
        <EmptyState title={emptyTitle} />
      ) : (
        <List label={listLabel}>
          {displayed.map(row => (
            <ListItem key={row.path}>
              <Box direction="row" align="center" gap="sm" width="100%">
                <Box grow minWidth={0} gap="xs">
                  {row.action ? (
                    <Checkbox
                      label={row.name}
                      description={row.visible ? '侧栏已显示' : '侧栏已隐藏'}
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
      )}
    </Stack>
  )
}
