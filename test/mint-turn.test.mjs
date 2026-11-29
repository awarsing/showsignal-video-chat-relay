import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHmac } from 'node:crypto'
import path from 'node:path'
import { test } from 'node:test'

const script = path.resolve(import.meta.dirname, '../vdo/scripts/mint-turn.mjs')
const settings = { TURN_STATIC_SECRET: 'fixture-turn-secret', TURN_HOST: 'vdo.example.test', TURN_PORT: '3478' }

/**
 * @param {string[]} args
 * @param {Record<string, string>} env
 */
function mint(args, env) {
  return spawnSync(process.execPath, [script, ...args], {
    encoding: 'utf8',
    env: { PATH: process.env.PATH, NODE_V8_COVERAGE: process.env.NODE_V8_COVERAGE, ...env },
  })
}

test('mints the coturn REST credential and a link parameter that survives URL parsing', () => {
  const before = Math.floor(Date.now() / 1000)
  const result = mint(['7200', 'studio'], settings)
  assert.equal(result.status, 0, result.stderr)
  const minted = JSON.parse(result.stdout)

  const [expiry, label] = minted.username.split(':')
  assert.equal(label, 'studio')
  assert.ok(Number(expiry) >= before + 7200 && Number(expiry) <= before + 7205)
  assert.equal(minted.expiresAt, Number(expiry))
  assert.equal(
    minted.credential,
    createHmac('sha1', settings.TURN_STATIC_SECRET).update(minted.username).digest('base64'),
  )
  assert.deepEqual(minted.uris, ['turn:vdo.example.test:3478', 'turn:vdo.example.test:3478?transport=tcp'])

  // VDO.Ninja reads the parameter with URLSearchParams and splits it on ";".
  const parsed = new URLSearchParams(`room=show${minted.vdoParam}`).get('turn')
  assert.deepEqual(parsed?.split(';'), [minted.username, minted.credential, 'turn:vdo.example.test:3478'])
  assert.ok(!minted.vdoParam.includes('+'))
  assert.ok(!minted.vdoParam.includes(settings.TURN_STATIC_SECRET))
})

test('stops without a secret, a host, a lifetime, or a safe label', () => {
  const noSecret = { ...settings, TURN_STATIC_SECRET: '' }
  const noHost = { ...settings, TURN_HOST: ' ' }
  assert.match(mint(['7200', 'studio'], noSecret).stderr, /missing required env var TURN_STATIC_SECRET/)
  assert.match(mint(['7200', 'studio'], noHost).stderr, /missing required env var TURN_HOST/)

  for (const args of [[], ['7200'], ['soon', 'studio'], ['0', 'studio'], ['7200', 'a;b']]) {
    const result = mint(args, settings)
    assert.equal(result.status, 1, args.join(' '))
    assert.equal(result.stdout, '')
  }
})
