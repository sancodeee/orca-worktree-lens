import { execFile } from 'node:child_process'

function writeClipboard(name: string): Promise<void> {
  // The isolated panel cannot rely on browser clipboard permissions. Send only
  // plain UTF-8 text to the macOS pasteboard, never a shell command or a path.
  return new Promise((resolve, reject) => {
    const child = execFile(
      '/usr/bin/pbcopy',
      { env: { LC_ALL: 'en_US.UTF-8' }, timeout: 3000 },
      error => (error ? reject(error) : resolve())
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
