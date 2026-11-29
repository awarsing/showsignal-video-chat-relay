// A copy of vdo/ in a temporary directory, laid out like a checkout under a
// platform root, with fixture settings and no operator env file in reach. The
// gate and the tests run the shell scripts there, so they never read the
// workspace .env.local and never see a real credential.
import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

/**
 * @typedef {object} IsolatedRepo
 * @property {string} root The temporary directory holding everything.
 * @property {string} platformRoot Stands in for the platform checkout root.
 * @property {string} repo The copy of this repo, holding vdo/ only.
 * @property {() => void} remove Deletes the temporary directory.
 */

const repoRoot = path.resolve(import.meta.dirname, '..')

export const fixtureCommit = '0123456789abcdef0123456789abcdef01234567'

/** Settings every script needs, with reserved documentation addresses. */
export const fixtureEnv = Object.freeze({
  SSH_HOST: '192.0.2.10',
  SSH_USER: 'root',
  VDO_HOSTNAME: 'vdo.example.test',
  VDO_LE_EMAIL: 'ops@example.test',
  VDO_SITE_PASSWORD: 'fixture-site-password',
  VDO_OPERATOR_TOKEN: 'fixture-operator-token',
  TURN_STATIC_SECRET: 'fixture-turn-secret',
  TURN_REALM: 'example.test',
  TURN_HOST: 'vdo.example.test',
})

/** @returns {IsolatedRepo} */
export function createIsolatedRepo() {
  const root = mkdtempSync(path.join(tmpdir(), 'relay-'))
  const platformRoot = path.join(root, 'platform')
  const repo = path.join(platformRoot, 'apps', 'relay')
  mkdirSync(repo, { recursive: true })
  cpSync(path.join(repoRoot, 'vdo'), path.join(repo, 'vdo'), {
    recursive: true,
    filter: (source) => path.basename(source) !== 'build',
  })
  return { root, platformRoot, repo, remove: () => rmSync(root, { recursive: true, force: true }) }
}

/**
 * Runs one of the copied vdo/scripts with only the given settings in its
 * environment.
 * @param {IsolatedRepo} isolated
 * @param {string} script File name under vdo/scripts.
 * @param {string[]} [args]
 * @param {Record<string, string>} [env] Settings; defaults to the fixture set.
 * @param {string[]} [pathPrefix] Directories searched before the real PATH.
 */
export function runScript(isolated, script, args = [], env = fixtureEnv, pathPrefix = []) {
  return spawnSync('bash', [path.join(isolated.repo, 'vdo', 'scripts', script), ...args], {
    encoding: 'utf8',
    env: {
      PATH: [...pathPrefix, process.env.PATH ?? ''].join(path.delimiter),
      HOME: process.env.HOME ?? '',
      TTM_PLATFORM_ROOT: isolated.platformRoot,
      ...env,
    },
  })
}
