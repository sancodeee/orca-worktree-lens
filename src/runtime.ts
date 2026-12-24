import { stat } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { isAbsolute, posix, win32 } from 'node:path'
import { visibilityError } from './localization.ts'
import type { DetectedWorktree, VisibilitySettings } from './visibility.ts'

export type Repo = VisibilitySettings & {
  id: string
  path: string
  displayName: string
  kind?: string
  executionHostId?: string
  sshConnectionId?: string
  connectionId?: string
  importedExternalWorktreePaths?: string[]
  externalWorktreeInboxBaselinePaths?: string[]
}

type Runtime = {
  call(method: string, params?: object): Promise<{ result: unknown }>
}

let client: Runtime | undefined

export function runtimeModulePath(platform: NodeJS.Platform, execPath: string, resources?: string) {
  const clientPath = 'app.asar.unpacked/out/cli/runtime/client.js'
  if (platform === 'win32') {
    // Orca passes its resources directory to workers running outside the app folder.
    const directory =
      resources && win32.isAbsolute(resources)
        ? resources
        : win32.join(win32.dirname(execPath), 'resources')
    return win32.join(directory, clientPath)
  }
  if (platform === 'darwin') {
    const bundle = execPath.match(/^(.+?\.app)\/Contents\//)?.[1] || '/Applications/Orca.app'
    return posix.join(bundle, 'Contents/Resources', clientPath)
  }
  throw visibilityError('visibility_unsupported_platform')
}

function runtimeClient(): Runtime {
  if (client) return client
  const modulePath = runtimeModulePath(
    process.platform,
    process.execPath,
    process.env.ORCA_APP_RESOURCES_PATH
  )
  try {
    // Use the running Orca build's transport and its own profile resolution.
    const require = createRequire(modulePath)
    const { RuntimeClient } = require(modulePath)
    const connected: Runtime = new RuntimeClient(undefined, 6000, null, null)
    client = connected
    return connected
  } catch {
    throw visibilityError('visibility_incompatible_runtime')
  }
}

async function call<T>(method: string, params?: object): Promise<T> {
  return (await runtimeClient().call(method, params)).result as T
}

export function isLocalGit(repo: Repo): boolean {
  return (
    (repo.kind === 'git' || repo.kind === undefined) &&
    (!repo.executionHostId || repo.executionHostId === 'local') &&
    !repo.sshConnectionId &&
    !repo.connectionId
  )
}

export async function listProjects() {
  const { repos } = await call<{ repos: Repo[] }>('repo.list')
  return repos.filter(isLocalGit).map(repo => ({ id: repo.id, name: repo.displayName }))
}

export async function readWorkspaceProject(workspaceId: string): Promise<string | null> {
  if (typeof workspaceId !== 'string' || !workspaceId || workspaceId.length > 1024) return null
  const { worktree } = await call<{ worktree: { repoId: string; hostId?: string } }>(
    'worktree.show',
    {
      worktree: workspaceId.startsWith('identity:') ? workspaceId : 'id:' + workspaceId
    }
  )
  return !worktree.hostId || worktree.hostId === 'local' ? worktree.repoId : null
}

export async function readRepo(id: string): Promise<Repo> {
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(id)) throw visibilityError('visibility_invalid_project')
  const { repo } = await call<{ repo: Repo }>('repo.show', { repo: 'id:' + id })
  if (!repo || !isLocalGit(repo)) throw visibilityError('visibility_nonlocal_project')
  return repo
}

export async function detectWorktrees(id: string): Promise<DetectedWorktree[]> {
  const result = await call<{ authoritative: boolean; worktrees: DetectedWorktree[] }>(
    'worktree.detectedList',
    { repo: 'id:' + id }
  )
  if (!result.authoritative || !Array.isArray(result.worktrees)) {
    throw visibilityError('visibility_status_unconfirmed')
  }
  return result.worktrees
}

// Orca's external worktrees usually have no creation metadata.
export async function readCreatedAt(path: string): Promise<number | undefined> {
  if (typeof path !== 'string' || !isAbsolute(path)) return undefined
  try {
    const entry = await stat(path)
    return entry.isDirectory() && entry.birthtimeMs > 0 ? entry.birthtimeMs : undefined
  } catch {
    // A missing or inaccessible checkout must not prevent listing the others.
    return undefined
  }
}

export async function updateImports(
  repoId: string,
  imported: string[],
  baseline?: string[]
): Promise<void> {
  await call('repo.update', {
    repo: 'id:' + repoId,
    updates: {
      importedExternalWorktreePaths: imported,
      ...(baseline === undefined ? {} : { externalWorktreeInboxBaselinePaths: baseline })
    }
  })
}
