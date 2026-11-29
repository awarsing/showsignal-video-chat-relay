#!/usr/bin/env node
// Syntax check for every script in the repo: the shell named by the shebang
// with -n for .sh files, node --check for .mjs files. Nothing is executed.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'

/** @returns {string[]} Tracked and untracked, non-ignored files that exist. */
function repoFiles() {
  const result = spawnSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8' })
  if (result.status !== 0) throw new Error(`git ls-files failed: ${result.stderr.trim()}`)
  // A tracked file deleted in the working tree is already gone.
  return result.stdout.split('\n').filter((file) => file && existsSync(file))
}

/**
 * @param {string} file
 * @returns {string} The shell the script's shebang names.
 */
function shellFor(file) {
  const shebang = readFileSync(file, 'utf8').split('\n', 1)[0]
  if (shebang === '#!/usr/bin/env bash') return 'bash'
  if (shebang === '#!/bin/sh') return 'sh'
  throw new Error(`${file}: expected a "#!/usr/bin/env bash" or "#!/bin/sh" shebang, found ${shebang}`)
}

/**
 * @param {string} file
 * @returns {{ command: string, args: string[] } | null} Null for a file that is not a script.
 */
function syntaxCheck(file) {
  if (file.endsWith('.sh')) return { command: shellFor(file), args: ['-n', file] }
  if (file.endsWith('.mjs')) return { command: process.execPath, args: ['--check', file] }
  return null
}

let checked = 0
let failed = 0
for (const file of repoFiles()) {
  const check = syntaxCheck(file)
  if (!check) continue
  checked += 1
  if (spawnSync(check.command, check.args, { stdio: 'inherit' }).status !== 0) {
    console.error(`syntax error: ${file}`)
    failed += 1
  }
}

if (checked === 0) {
  console.error('No scripts found to check.')
  process.exit(1)
}
if (failed > 0) process.exit(1)
console.log(`Syntax check passed for ${checked} scripts.`)
