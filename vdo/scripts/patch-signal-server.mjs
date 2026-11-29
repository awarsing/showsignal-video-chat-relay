#!/usr/bin/env node
// Convert the upstream handshake server from HTTPS-on-443 to plain HTTP on
// localhost, because nginx terminates TLS and proxies /ws to it.
import fs from 'node:fs'

const [, , file, port = '3010'] = process.argv
if (!file) {
  console.error('usage: patch-signal-server.mjs <vdoninja.js> [port]')
  process.exit(1)
}

let source = fs.readFileSync(file, 'utf8')
const before = source

source = source.replace(
  /^const key = fs\.readFileSync\(.*privkey\.pem.*$/gm,
  '// cert loading removed: TLS terminates at nginx',
)
source = source.replace(/^const cert = fs\.readFileSync\(.*fullchain\.pem.*$/gm, '')
source = source.replace(
  /var server = https\.createServer\(\{ key, cert \}, app\);/,
  'var server = require("http").createServer(app);',
)
source = source.replace(
  /server\.listen\(443[^\n]*\n/,
  'server.listen(' + port + ', "127.0.0.1", () => { console.log("handshake server on 127.0.0.1:' + port + '"); });\n',
)

if (source === before) {
  console.log('patch-signal-server: no changes (already patched)')
} else {
  fs.writeFileSync(file, source)
  console.log('patch-signal-server: patched ' + file)
}
