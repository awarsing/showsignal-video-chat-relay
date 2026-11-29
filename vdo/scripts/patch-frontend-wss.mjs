#!/usr/bin/env node
// Point the vendored VDO.Ninja frontend at our own handshake server instead of
// wss.vdo.ninja. Idempotent: re-running is a no-op.
import fs from 'node:fs'

const [, , file, wssUrl] = process.argv
if (!file || !wssUrl) {
  console.error('usage: patch-frontend-wss.mjs <index.html> <wss-url>')
  process.exit(1)
}

const anchor = '// session.customWSS = true;'
let source = fs.readFileSync(file, 'utf8')

if (source.includes(wssUrl)) {
  console.log('patch-frontend-wss: already patched')
  process.exit(0)
}

const index = source.indexOf(anchor)
if (index === -1) {
  console.error('patch-frontend-wss: anchor not found in ' + file)
  process.exit(1)
}

const insertAt = index + anchor.length
const insert =
  '\n\t\t\tsession.wss = "' + wssUrl + '"; // self-hosted handshake server\n\t\t\tsession.customWSS = true;'
source = source.slice(0, insertAt) + insert + source.slice(insertAt)
fs.writeFileSync(file, source)
console.log('patch-frontend-wss: set default signaling to ' + wssUrl)
