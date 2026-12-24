import type { OrcaWorkerApi } from 'orca/worker'
import { copyWorktreeName } from './clipboard.ts'
import { readCommitTimes } from './commitTimes.ts'
import { visibilityError } from './localization.ts'
import type { VisibilityResult } from './protocol.ts'
import {
  detectWorktrees,
  listProjects,
  readCreatedAt,
  readRepo,
  readWorkspaceProject,
  updateImports
} from './runtime.ts'
import {
  changeBaseline,
  changeImports,
  createActionResolver,
  isExternalWorktree,
  pathKey,
  type Worktree
} from './visibility.ts'

const pending = new Map<string, Promise<VisibilityResult>>()
const worktreeData = { readRepo, detectWorktrees, readCommitTimes, readCreatedAt, updateImports }

export async function snapshot(repoId: string, data = worktreeData) {
  const repo = await data.readRepo(repoId)
  const actionFor = createActionResolver(repo)
  const rows = (await data.detectWorktrees(repoId)).filter(isExternalWorktree)
  const commitTimes = await data.readCommitTimes(
    repo.path,
    rows.map(row => row.head)
  )
  return Promise.all(
    rows.map(async row => {
      const worktree: Worktree = {
        path: row.path,
        name: row.displayName,
        visible: row.visible,
        action: actionFor(row)
      }
      const createdAt = await data.readCreatedAt(row.path)
      const committedAt = row.head ? commitTimes.get(row.head) : undefined
      // Orca validates JSON before serialization, so unknown times must be absent.
      if (createdAt !== undefined) worktree.createdAt = createdAt
      if (committedAt !== undefined) worktree.committedAt = committedAt
      return worktree
    })
  )
}

export async function setVisibility(
  repoId: string,
  paths: string[],
  show: boolean,
  data = worktreeData
): Promise<VisibilityResult> {
  if (
    !Array.isArray(paths) ||
    paths.length > 500 ||
    paths.some(path => typeof path !== 'string') ||
    typeof show !== 'boolean'
  ) {
    throw visibilityError('visibility_invalid_selection')
  }

  const before = await snapshot(repoId, data)
  const requestedPaths = new Map(paths.map(path => [pathKey(path), path]))
  const selected = before.filter(row => requestedPaths.has(pathKey(row.path)))
  const action = show ? 'show' : 'hide'
  const targets: string[] = []
  const blocked: string[] = []
  for (const row of selected) {
    requestedPaths.delete(pathKey(row.path))
    if (row.action === action) targets.push(row.path)
    else if (row.visible !== show) blocked.push(row.path)
  }
  blocked.push(...requestedPaths.values())
  if (!targets.length) return { worktrees: before, changed: [], blocked }

  // Re-read the shared settings directly before the full-list patch.
  const latest = await data.readRepo(repoId)
  const previous = latest.importedExternalWorktreePaths ?? []
  await data.updateImports(
    repoId,
    changeImports(previous, targets, show),
    changeBaseline(latest.externalWorktreeInboxBaselinePaths ?? [], targets, show)
  )

  let after = await snapshot(repoId, data)
  const effective = new Map(after.map(row => [pathKey(row.path), row.visible]))
  const changed = targets.filter(path => effective.get(pathKey(path)) === show)
  const failed = targets.filter(path => effective.get(pathKey(path)) !== show)

  if (!show && failed.length) {
    // A source-level Show can override removal of a manual import. Keep those
    // records if Orca confirms the worktrees are still visible through the source.
    const previousKeys = new Set(previous.map(pathKey))
    const restore = failed.filter(path => {
      const key = pathKey(path)
      return effective.get(key) === true && previousKeys.has(key)
    })
    if (restore.length) {
      const current = await data.readRepo(repoId)
      await data.updateImports(
        repoId,
        changeImports(current.importedExternalWorktreePaths ?? [], restore, true)
      )
      after = await snapshot(repoId, data)
    }
  }
  return { worktrees: after, changed, blocked: [...blocked, ...failed] }
}

export default function activate(orca: OrcaWorkerApi): void {
  orca.panels.handle('visibility.projects', listProjects)
  orca.panels.handle('visibility.projectForWorkspace', ({ workspaceId }) =>
    readWorkspaceProject(workspaceId)
  )
  orca.panels.handle('visibility.list', ({ repoId }) => snapshot(repoId))
  orca.panels.handle('visibility.copyName', input => copyWorktreeName(input?.name))
  orca.panels.handle('visibility.set', ({ repoId, paths, show }) => {
    if (typeof repoId !== 'string') throw visibilityError('visibility_invalid_project')
    const previous = pending.get(repoId)
    const operation = (previous ? previous.catch(() => undefined) : Promise.resolve()).then(() =>
      setVisibility(repoId, paths, show)
    )
    pending.set(repoId, operation)
    const clear = () => {
      if (pending.get(repoId) === operation) pending.delete(repoId)
    }
    void operation.then(clear, clear)
    return operation
  })
}
