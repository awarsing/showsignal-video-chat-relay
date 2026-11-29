import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { after, test } from 'node:test'
import { createIsolatedRepo, fixtureEnv, runScript } from '../tools/isolated-vdo.mjs'
import { writeFakeBin } from './fake-bin.mjs'

// One isolated checkout taken through the states a deploy can meet, in order:
// uncommitted work, a commit that is on main of the public repository, and a
// commit that is not. ssh and scp are stand-ins that log their arguments.
const isolated = createIsolatedRepo()
after(() => isolated.remove())

const remote = path.join(isolated.root, 'public.git')
const sshLog = path.join(isolated.root, 'ssh.log')
const fakeBin = writeFakeBin(isolated.root, {
  ssh: 'printf \'ssh %s\\n\' "$*" >> "$FAKE_LOG"',
  scp: 'printf \'scp %s\\n\' "$*" >> "$FAKE_LOG"',
})
const secrets = [fixtureEnv.TURN_STATIC_SECRET, fixtureEnv.VDO_SITE_PASSWORD, fixtureEnv.VDO_OPERATOR_TOKEN]

/**
 * @param {string} cwd
 * @param {string[]} args
 * @returns {string} Trimmed stdout.
 */
function git(cwd, args) {
  const identity = ['-c', 'user.name=Relay Test', '-c', 'user.email=relay@example.test', '-c', 'commit.gpgsign=false']
  const result = spawnSync('git', [...identity, ...args], { cwd, encoding: 'utf8' })
  assert.equal(result.status, 0, `git ${args.join(' ')}: ${result.stderr}`)
  return result.stdout.trim()
}

/** @param {Record<string, string>} [overrides] */
function deploy(overrides = {}) {
  const env = { ...fixtureEnv, RELAY_REPO_URL: remote, FAKE_LOG: sshLog, ...overrides }
  return runScript(isolated, 'deploy-remote.sh', [], env, [fakeBin])
}

/** @returns {string[]} The logged ssh and scp calls since the last read. */
function takeLog() {
  if (!existsSync(sshLog)) return []
  const lines = readFileSync(sshLog, 'utf8').trimEnd().split('\n')
  writeFileSync(sshLog, '')
  return lines.filter(Boolean)
}

git(isolated.root, ['init', '--quiet', '--bare', '--initial-branch=main', remote])
git(isolated.repo, ['init', '--quiet', '--initial-branch=main'])
writeFileSync(path.join(isolated.repo, '.gitignore'), 'build/\n')

test('refuses a working tree with uncommitted changes before contacting the host', () => {
  const result = deploy()
  assert.equal(result.status, 1)
  assert.match(result.stderr, /uncommitted or untracked changes/)
  assert.deepEqual(takeLog(), [])
})

test('deploys a commit that is on main of the public repository, with the commit in the source offer', () => {
  git(isolated.repo, ['add', '--all'])
  git(isolated.repo, ['commit', '--quiet', '-m', 'published'])
  git(isolated.repo, ['push', '--quiet', remote, 'HEAD:refs/heads/main'])
  const commit = git(isolated.repo, ['rev-parse', 'HEAD'])

  const result = deploy()
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, new RegExp(`Deployed ${commit}\\.`))

  const [prepare, copy, install] = takeLog()
  assert.match(prepare, /^ssh .* root@192\.0\.2\.10 rm -rf '\/tmp\/showsignal-relay' && mkdir -p/)
  assert.match(
    copy,
    /^scp .*\/vdo\/build .*\/vdo\/configs .*\/vdo\/scripts root@192\.0\.2\.10:\/tmp\/showsignal-relay\/$/,
  )
  assert.match(install, / root@192\.0\.2\.10 env REMOTE_TMP='\/tmp\/showsignal-relay' /)
  assert.ok(install.includes(`RELAY_COMMIT='${commit}'`))
  assert.ok(install.includes(`RELAY_REPO_URL='${remote}'`))
  assert.ok(install.includes("VDO_HOSTNAME='vdo.example.test'"))
  assert.ok(install.includes("VDO_LE_EMAIL='ops@example.test'"))
  assert.ok(install.endsWith(' bash /tmp/showsignal-relay/scripts/install-remote.sh'))
  for (const secret of secrets) assert.ok(!install.includes(secret), 'no credential on the ssh command line')

  const build = path.join(isolated.repo, 'vdo', 'build')
  const sourceTxt = readFileSync(path.join(build, 'SOURCE.txt'), 'utf8')
  assert.ok(sourceTxt.includes(`${remote}/tree/${commit}`))
  assert.match(sourceTxt, /steveseguin\/vdo\.ninja\/tree\/[0-9a-f]{40}$/m)
  assert.match(sourceTxt, /Dishwasha\/websocket_server\/tree\/[0-9a-f]{40}$/m)
  assert.match(readFileSync(path.join(build, 'turnserver.conf'), 'utf8'), /^realm=example\.test$/m)
  assert.match(readFileSync(path.join(build, 'htpasswd-vdo'), 'utf8'), /^vdo:\$apr1\$/)
})

test('a login other than root runs the installer through sudo with the settings intact', () => {
  const result = deploy({ SSH_USER: 'deploy' })
  assert.equal(result.status, 0, result.stderr)
  const install = takeLog()[2]
  assert.match(install, / deploy@192\.0\.2\.10 sudo env REMOTE_TMP='\/tmp\/showsignal-relay' .* bash \/tmp\//)
})

test('refuses a commit that is not on main of the public repository', () => {
  git(isolated.repo, ['commit', '--quiet', '--allow-empty', '-m', 'local only'])
  const commit = git(isolated.repo, ['rev-parse', 'HEAD'])
  const result = deploy()
  assert.equal(result.status, 1)
  assert.match(result.stderr, new RegExp(`${commit} is not on main of `))
  assert.deepEqual(takeLog(), [])
})

test('refuses when the public repository cannot be reached', () => {
  const result = deploy({ RELAY_REPO_URL: path.join(isolated.root, 'missing.git') })
  assert.equal(result.status, 1)
  assert.match(result.stderr, /could not fetch main from /)
  assert.deepEqual(takeLog(), [])
})

test('stops before any check when a required setting is missing', () => {
  const result = deploy({ VDO_LE_EMAIL: '' })
  assert.equal(result.status, 1)
  assert.match(result.stderr, /Missing required env var: VDO_LE_EMAIL/)
  assert.deepEqual(takeLog(), [])
})
