/**
 * Best-effort browser opener. Failures are always ignored: a headless host
 * or a missing opener must never crash the foreground server — the banner
 * already prints the URL.
 */

export function openBrowser(url: string): void {
  let command: string;
  let args: string[];

  switch (process.platform) {
    case 'darwin':
      command = 'open';
      args = [url];
      break;
    case 'win32':
      command = 'cmd';
      args = ['/c', 'start', '', url];
      break;
    default:
      command = 'xdg-open';
      args = [url];
      break;
  }

  try {
    Bun.spawn([command, ...args], { stdout: 'ignore', stderr: 'ignore', stdin: 'ignore' }).unref();
  } catch {
    // No opener available — printed URL is sufficient.
  }
}
