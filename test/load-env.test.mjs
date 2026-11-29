import assert from 'node:assert/strict'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { after, test } from 'node:test'
import { createIsolatedRepo, fixtureCommit, fixtureEnv, runScript } from '../tools/isolated-vdo.mjs'

const isolated = createIsolatedRepo()
after(() => isolated.remove())

const workspaceEnv = path.join(isolated.platformRoot, '.env.local')
const localEnv = path.join(isolated.repo, '.env')

// Prints the named variables as the loader leaves them, one per line.
writeFileSync(
  path.join(isolated.repo, 'vdo', 'scripts', 'probe.sh'),
  [
    '#!/usr/bin/env bash',
    'source "$(dirname "$0")/load-env.sh"',
    'for name in "$@"; do printf \'%s=[%s]\\n\' "$name" "$(printenv "$name" || true)"; done',
    '',
  ].join('\n'),
)

/**
 * @param {string[]} names
 * @param {Record<string, string>} [env]
 */
function probe(names, env = {}) {
  return runScript(isolated, 'probe.sh', names, env)
}

test('reads values literally and never executes the env file', () => {
  const marker = path.join(isolated.root, 'executed')
  writeFileSync(
    workspaceEnv,
    [
      '# operator values',
      'SSH_HOST=192.0.2.10   # inline comment',
      `VDO_SITE_PASSWORD="pa ss#word $(touch ${marker}) $HOME"`,
      "TURN_STATIC_SECRET='single #quoted'",
      'export VDO_HOSTNAME=vdo.example.test',
      'TURN_REALM=example.test\r',
      'this line is prose, not a setting',
      `touch ${marker}`,
      '9BAD=ignored',
      '',
    ].join('\n'),
  )
  const result = probe(['SSH_HOST', 'VDO_SITE_PASSWORD', 'TURN_STATIC_SECRET', 'VDO_HOSTNAME', 'TURN_REALM'])
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(result.stdout.trimEnd().split('\n'), [
    'SSH_HOST=[192.0.2.10]',
    `VDO_SITE_PASSWORD=[pa ss#word $(touch ${marker}) $HOME]`,
    'TURN_STATIC_SECRET=[single #quoted]',
    'VDO_HOSTNAME=[vdo.example.test]',
    'TURN_REALM=[example.test]',
  ])
  assert.ok(!existsSync(marker))
})

test('a .env in the repo wins over the workspace file, and both are reported', () => {
  writeFileSync(workspaceEnv, 'VDO_HOSTNAME=workspace.example.test\nTURN_REALM=example.test\n')
  writeFileSync(localEnv, 'VDO_HOSTNAME=local.example.test\n')
  const result = probe(['VDO_HOSTNAME', 'TURN_REALM'])
  assert.equal(result.stdout, 'VDO_HOSTNAME=[local.example.test]\nTURN_REALM=[example.test]\n')
  assert.match(result.stderr, /^env: .*platform\/\.env\.local, .*apps\/relay\/\.env, .*vdo\/pins\.env$/m)
})

test('host settings get their documented defaults; identity settings get none', () => {
  writeFileSync(workspaceEnv, '')
  writeFileSync(localEnv, '')
  const names = ['SSH_PORT', 'VDO_WWW_ROOT', 'VDO_SIGNAL_PORT', 'VDO_SITE_USER', 'TURN_PORT', 'RELAY_REPO_URL']
  const identity = ['VDO_HOSTNAME', 'VDO_LE_EMAIL', 'TURN_REALM', 'TURN_HOST', 'SSH_HOST', 'SSH_USER']
  const result = probe([...names, ...identity])
  assert.deepEqual(result.stdout.trimEnd().split('\n'), [
    'SSH_PORT=[22]',
    'VDO_WWW_ROOT=[/var/www/vdo]',
    'VDO_SIGNAL_PORT=[3010]',
    'VDO_SITE_USER=[vdo]',
    'TURN_PORT=[3478]',
    'RELAY_REPO_URL=[https://github.com/awarsing/showsignal-video-chat-relay]',
    ...identity.map((name) => `${name}=[]`),
  ])
})

test('rendering stops and names each required setting that is missing', () => {
  const partial = { ...fixtureEnv, VDO_HOSTNAME: '', TURN_REALM: '' }
  const result = runScript(isolated, 'render-configs.sh', [fixtureCommit], partial)
  assert.equal(result.status, 1)
  assert.match(result.stderr, /Missing required env var: VDO_HOSTNAME/)
  assert.match(result.stderr, /Missing required env var: TURN_REALM/)
  assert.ok(!existsSync(path.join(isolated.repo, 'vdo', 'build')))
})

test('rendering refuses a relay commit that is not a full SHA', () => {
  const result = runScript(isolated, 'render-configs.sh', ['main'])
  assert.equal(result.status, 1)
  assert.match(result.stderr, /full 40-character SHA/)
})

test('the upstream pins come from vdo/pins.env and cannot be overridden', () => {
  const pins = readFileSync(path.join(isolated.repo, 'vdo', 'pins.env'), 'utf8')
  const frontend = /^VDO_FRONTEND_COMMIT=([0-9a-f]{40})$/m.exec(pins)?.[1]
  const signal = /^VDO_SIGNAL_COMMIT=([0-9a-f]{40})$/m.exec(pins)?.[1]
  assert.ok(frontend && signal)

  const tracked = probe(['VDO_FRONTEND_COMMIT', 'VDO_SIGNAL_COMMIT'])
  assert.equal(tracked.stdout, `VDO_FRONTEND_COMMIT=[${frontend}]\nVDO_SIGNAL_COMMIT=[${signal}]\n`)

  writeFileSync(localEnv, `VDO_FRONTEND_COMMIT=${'c'.repeat(40)}\n`)
  const overridden = probe(['VDO_FRONTEND_COMMIT'])
  assert.equal(overridden.status, 1)
  assert.match(overridden.stderr, /VDO_FRONTEND_COMMIT is set outside vdo\/pins\.env/)
  assert.equal(overridden.stdout, '')

  // A script that re-sources the loader inherits the exported pins.
  writeFileSync(localEnv, '')
  assert.equal(probe(['VDO_SIGNAL_COMMIT'], { VDO_SIGNAL_COMMIT: signal }).status, 0)
})
