import type { Worktree } from './visibility.ts'

export type Project = { id: string; name: string }
export type VisibilityResult = { worktrees: Worktree[]; changed: string[]; blocked: string[] }

declare module 'orca' {
  interface PluginRequests {
    'visibility.projects': { output: Project[] }
    'visibility.projectForWorkspace': { input: { workspaceId: string }; output: string | null }
    'visibility.list': { input: { repoId: string }; output: Worktree[] }
    'visibility.copyName': { input: { name: string }; output: null }
    'visibility.set': {
      input: { repoId: string; paths: string[]; show: boolean }
      output: VisibilityResult
    }
  }
}
