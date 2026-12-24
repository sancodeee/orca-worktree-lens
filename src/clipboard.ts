import { execFile } from 'node:child_process'
import { win32 } from 'node:path'
import { visibilityError } from './localization.ts'

export function clipboardCommand(platform: NodeJS.Platform, systemRoot?: string) {
  if (platform === 'darwin') {
    return { file: '/usr/bin/pbcopy', args: [], env: { LC_ALL: 'en_US.UTF-8' } }
  }
  if (platform !== 'win32') throw visibilityError('visibility_unsupported_platform')
  if (!systemRoot || !win32.isAbsolute(systemRoot))
    throw new Error('Missing Windows system directory')

  // Read UTF-8 bytes directly so the console code page cannot corrupt a branch name.
  const command =
    'Set-Clipboard -Value ([IO.StreamReader]::new([Console]::OpenStandardInput(), [Text.Encoding]::UTF8, $false).ReadToEnd()) -ErrorAction Stop'
  return {
    file: win32.join(systemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe'),
    args: ['-NoProfile', '-NonInteractive', '-STA', '-Command', command]
  }
}

function writeClipboard(name: string): Promise<void> {
  // Keep user-controlled names out of executable paths and command arguments.
  const { file, args, env } = clipboardCommand(process.platform, process.env.SystemRoot)
  return new Promise((resolve, reject) => {
    const child = execFile(file, args, { env, timeout: 5000, windowsHide: true }, error =>
      error ? reject(error) : resolve()
    )
    child.stdin!.on('error', reject).end(name, 'utf8')
  })
}

export async function copyWorktreeName(name: unknown, write = writeClipboard): Promise<null> {
  if (typeof name !== 'string' || !name.trim() || name.length > 4096 || /[\0\r\n]/.test(name)) {
    throw new TypeError('Invalid worktree name')
  }
  await write(name)
  return null
}
