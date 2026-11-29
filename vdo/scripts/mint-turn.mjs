#!/usr/bin/env node
// Mint a short-lived TURN credential pair (TURN REST API, coturn use-auth-secret).
// Run it through mint-turn.sh, which loads TURN_STATIC_SECRET, TURN_HOST and
// TURN_PORT. The secret never goes to a browser; only the minted pair does.
//
//   vdo/scripts/mint-turn.sh <ttlSeconds> <label>
import crypto from 'node:crypto'

/**
 * @param {string} message
 * @returns {never}
 */
function fail(message) {
  console.error('mint-turn: ' + message)
  process.exit(1)
}

/**
 * @param {string} name
 * @returns {string}
 */
function requireEnv(name) {
  const value = (process.env[name] || '').trim()
  if (!value) fail('missing required env var ' + name)
  return value
}

const [, , ttlArg, label] = process.argv
const ttl = Number(ttlArg)
if (!Number.isInteger(ttl) || ttl <= 0 || !label) fail('usage: mint-turn.sh <ttlSeconds> <label>')
// The label is part of the TURN username, which sits unencoded in the link
// between ";" separators.
if (!/^[A-Za-z0-9_-]+$/.test(label)) fail('label may hold only letters, digits, "_" and "-"')

const secret = requireEnv('TURN_STATIC_SECRET')
const host = requireEnv('TURN_HOST')
const port = requireEnv('TURN_PORT')

const expiresAt = Math.floor(Date.now() / 1000) + ttl
const username = expiresAt + ':' + label
const credential = crypto.createHmac('sha1', secret).update(username).digest('base64')
const uri = 'turn:' + host + ':' + port

console.log(
  JSON.stringify(
    {
      username,
      credential,
      ttl,
      expiresAt,
      uris: [uri, uri + '?transport=tcp'],
      // VDO.Ninja reads turn= through URLSearchParams, which turns a literal
      // "+" into a space. The base64 credential is therefore percent-encoded.
      vdoParam: '&turn=' + username + ';' + encodeURIComponent(credential) + ';' + uri,
    },
    null,
    2,
  ),
)
