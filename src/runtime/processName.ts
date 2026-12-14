/**
 * OS-visible process identity.
 *
 * `process.title` alone is not enough under Bun 1.4.x on Linux: it updates the
 * JS-visible value but leaves /proc/<pid>/comm and /proc/<pid>/stat at "bun",
 * so `ps`, `top`, `pgrep` and system monitors still show the runtime. This
 * module keeps `process.title` (portable, cheap) and then asks the Linux kernel
 * to rename the task via prctl(PR_SET_NAME) through Bun's FFI.
 *
 * Rules:
 *  - Linux: prctl sets comm (15-char kernel limit; "subalchemy" = 10). glibc's
 *    libc.so.6 first, musl's libc.so second, and a silent no-op if neither
 *    loads. Never throws: a missing libc must not stop the server.
 *  - Windows: the image name is the executable file name. An installer must
 *    ship the binary as `subalchemy.exe`; no runtime call can rename it.
 *  - macOS: the name follows the .app bundle / LaunchAgent label
 *    (`subalchemy`), not the inner Mach-O.
 *
 * The name is fixed at boot, before Bun.serve and before any child process
 * inherits argv — see src/desktop-entry.ts.
 */

import { PROCESS_NAME } from '../config/constants';

/** Linux PR_SET_NAME. */
const PR_SET_NAME = 15;

type PrctlFn = (
  option: number,
  arg2: number,
  arg3: number,
  arg4: number,
  arg5: number,
) => number;

/**
 * Rename the Linux task. Returns true only when the kernel accepted the name
 * (i.e. /proc/<pid>/comm now reads `name`). Any failure is a soft miss.
 */
async function setLinuxComm(name: string): Promise<boolean> {
  try {
    const { dlopen, FFIType, ptr } = await import('bun:ffi');
    // glibc ships libc.so.6; musl (Alpine) exposes libc.so.
    for (const libName of ['libc.so.6', 'libc.so']) {
      try {
        const lib = dlopen(libName, {
          prctl: {
            args: [FFIType.i32, FFIType.u64, FFIType.u64, FFIType.u64, FFIType.u64],
            returns: FFIType.i32,
          },
        });
        const symbols = lib.symbols as unknown as { prctl: PrctlFn };
        const buffer = new TextEncoder().encode(`${name}\0`);
        // arg2 is the char* for PR_SET_NAME — not arg3.
        const rc = symbols.prctl(PR_SET_NAME, ptr(buffer), 0, 0, 0);
        if (rc === 0) return true;
      } catch {
        // Try the next libc name.
      }
    }
  } catch {
    // bun:ffi unavailable (hardened build, unsupported target): keep title only.
  }
  return false;
}

/**
 * Apply the app identity. Always sets `process.title`; on Linux it also sets
 * the kernel comm. Returns true when the OS-visible name is confirmed applied
 * (prctl success on Linux, `process.title` elsewhere).
 */
export async function setProcessName(name: string = PROCESS_NAME): Promise<boolean> {
  try {
    process.title = name;
  } catch {
    // Some runtimes freeze process.title; the FFI path below still applies.
  }
  if (process.platform === 'linux') return setLinuxComm(name);
  // Windows image names and macOS bundle names are packaging concerns.
  return process.title === name;
}
