import { chmodSync, mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'

/**
 * Writes bash stand-ins for network commands (ssh, scp, curl) so a script can
 * run end to end without leaving the machine.
 * @param {string} dir Directory to create the bin directory in.
 * @param {Record<string, string>} commands Command name to bash body.
 * @returns {string} The directory to put in front of PATH.
 */
export function writeFakeBin(dir, commands) {
  const bin = path.join(dir, 'fake-bin')
  mkdirSync(bin, { recursive: true })
  for (const [name, body] of Object.entries(commands)) {
    const file = path.join(bin, name)
    writeFileSync(file, `#!/usr/bin/env bash\n${body}\n`)
    chmodSync(file, 0o755)
  }
  return bin
}
