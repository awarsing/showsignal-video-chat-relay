import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'

const repoRoot = path.resolve(import.meta.dirname, '..')

/** @param {string} file Repo-relative path. */
function read(file) {
  return readFileSync(path.join(repoRoot, file), 'utf8')
}

/**
 * @param {string} file Repo-relative path of a KEY=VALUE file.
 * @returns {Map<string, string>}
 */
function envEntries(file) {
  const entries = new Map()
  for (const line of read(file).split('\n')) {
    if (!line || line.startsWith('#')) continue
    const match = /^([A-Z][A-Z0-9_]*)=(.*)$/.exec(line)
    assert.ok(match, `${file}: not a KEY=VALUE line: ${line}`)
    entries.set(match[1], match[2])
  }
  return entries
}

const documented = envEntries('.env.example')
const pins = envEntries('vdo/pins.env')

test('.env.example documents keys and holds no values', () => {
  assert.ok(documented.size > 0)
  for (const [key, value] of documented) assert.equal(value, '', `${key} has a value in .env.example`)
})

test('every setting a script loads or a template renders is documented', () => {
  const known = new Set([...documented.keys(), ...pins.keys(), 'RELAY_COMMIT'])
  const used = new Set()
  for (const name of readdirSync(path.join(repoRoot, 'vdo/configs'))) {
    if (!name.endsWith('.tmpl')) continue
    for (const match of read(`vdo/configs/${name}`).matchAll(/\$\{([A-Z0-9_]+)\}/g)) used.add(match[1])
  }
  const exported = read('vdo/scripts/load-env.sh').matchAll(/^export ([A-Z0-9_ ]+)$/gm)
  for (const match of exported) for (const name of match[1].split(' ')) used.add(name)
  assert.ok(used.has('VDO_HOSTNAME') && used.has('TURN_STATIC_SECRET'))
  assert.deepEqual(
    [...used].filter((name) => !known.has(name)),
    [],
  )
})

test('NOTICE lists the pinned upstream commits', () => {
  assert.deepEqual([...pins.keys()].sort(), ['VDO_FRONTEND_COMMIT', 'VDO_SIGNAL_COMMIT'])
  const notice = read('NOTICE')
  for (const [key, commit] of pins) {
    assert.match(commit, /^[0-9a-f]{40}$/, key)
    assert.ok(notice.includes(commit), `NOTICE does not list ${key} ${commit}`)
  }
})

test('no setting or address of an earlier deployment remains in the repo', () => {
  const listed = spawnSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], {
    cwd: repoRoot,
    encoding: 'utf8',
  })
  assert.equal(listed.status, 0, listed.stderr)
  // Split so this file does not match itself.
  const leftover = new RegExp(['difficult', '\\s?opinions|178\\.104\\.', '192\\.179'].join(''), 'i')
  const files = listed.stdout.split('\n').filter((file) => file && existsSync(path.join(repoRoot, file)))
  assert.deepEqual(
    files.filter((file) => leftover.test(read(file))),
    [],
  )
})
