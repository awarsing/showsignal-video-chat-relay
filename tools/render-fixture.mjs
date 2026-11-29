#!/usr/bin/env node
// The gate's build step. Renders every config template with fixture settings
// in an isolated copy of vdo/ and checks that each output exists and has no
// placeholder left. The real render happens in vdo/scripts/deploy-remote.sh.
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { createIsolatedRepo, fixtureCommit, runScript } from './isolated-vdo.mjs'

const outputs = [
  'nginx.vdo.conf',
  'nginx.vdo-bootstrap.conf',
  'vdo-limits.conf',
  'turnserver.conf',
  'vdo-signal.service',
  'SOURCE.txt',
  'htpasswd-vdo',
]

/**
 * @param {string} buildDir
 * @returns {string[]} One line per output that is missing or incomplete.
 */
function outputFindings(buildDir) {
  const findings = []
  for (const name of outputs) {
    const file = path.join(buildDir, name)
    if (!existsSync(file)) findings.push(`${name}: not rendered`)
    else if (/\$\{[A-Z0-9_]+\}/.test(readFileSync(file, 'utf8'))) findings.push(`${name}: placeholder left in output`)
  }
  return findings
}

const isolated = createIsolatedRepo()
try {
  const result = runScript(isolated, 'render-configs.sh', [fixtureCommit])
  const findings =
    result.status === 0
      ? outputFindings(path.join(isolated.repo, 'vdo', 'build'))
      : [`render-configs.sh failed: ${result.stderr.trim()}`]
  for (const finding of findings) console.error(finding)
  if (findings.length > 0) process.exitCode = 1
  else console.log(`Rendered ${outputs.length} config files from fixture settings.`)
} finally {
  isolated.remove()
}
