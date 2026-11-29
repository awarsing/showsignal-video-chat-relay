import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import vm from 'node:vm'

const scripts = path.resolve(import.meta.dirname, '../vdo/scripts')
const dir = mkdtempSync(path.join(tmpdir(), 'relay-patch-'))
after(() => rmSync(dir, { recursive: true, force: true }))

const repoUrl = 'https://github.com/example/relay'
const commitA = 'a'.repeat(40)
const commitB = 'b'.repeat(40)
const page = '<html>\n\t<body id="main">\n\t\t<div>app</div>\n\t</body>\n</html>\n'

/**
 * @param {string} script
 * @param {string[]} args
 */
function patch(script, args) {
  return spawnSync(process.execPath, [path.join(scripts, script), ...args], { encoding: 'utf8' })
}

/**
 * @param {string} name
 * @param {string} content
 * @returns {string} The fixture's path.
 */
function fixture(name, content) {
  const file = path.join(dir, name)
  writeFileSync(file, content)
  return file
}

/**
 * Runs the patched page's inline script against a stand-in window.
 * @param {string} html
 * @param {string} search The page URL's query string.
 * @param {boolean} inObs
 * @returns {string} The link's display style afterwards.
 */
function linkDisplay(html, search, inObs) {
  const script = /<script>(.*)<\/script>\n<!-- relay-source:end -->/.exec(html)?.[1]
  assert.ok(script, 'the source block carries its script')
  const link = { style: { display: '' } }
  vm.runInNewContext(script, {
    URLSearchParams,
    window: { location: { search }, ...(inObs ? { obsstudio: {} } : {}) },
    document: { getElementById: (/** @type {string} */ id) => (id === 'relay-source-link' ? link : null) },
  })
  return link.style.display
}

test('source patch adds one link to the repo at the commit, inside the body', () => {
  const file = fixture('source-add.html', page)
  const result = patch('patch-frontend-source.mjs', [file, repoUrl, commitA])
  assert.equal(result.status, 0, result.stderr)
  const html = readFileSync(file, 'utf8')
  assert.equal(html.split('id="relay-source-link"').length, 2)
  assert.ok(html.includes(`<a id="relay-source-link" href="${repoUrl}/tree/${commitA}"`))
  assert.match(html, />Source<\/a>/)
  assert.ok(html.indexOf('relay-source:end') < html.indexOf('</body>'))
  assert.ok(html.startsWith('<html>\n\t<body id="main">\n\t\t<div>app</div>\n'))
})

test('source patch is idempotent and a new commit replaces the old link', () => {
  const file = fixture('source-repeat.html', page)
  patch('patch-frontend-source.mjs', [file, repoUrl, commitA])
  const first = readFileSync(file, 'utf8')
  const again = patch('patch-frontend-source.mjs', [file, repoUrl, commitA])
  assert.equal(again.status, 0, again.stderr)
  assert.equal(readFileSync(file, 'utf8'), first)

  const moved = patch('patch-frontend-source.mjs', [file, repoUrl, commitB])
  assert.equal(moved.status, 0, moved.stderr)
  const html = readFileSync(file, 'utf8')
  assert.equal(html.split('id="relay-source-link"').length, 2)
  assert.ok(html.includes(`${repoUrl}/tree/${commitB}`))
  assert.ok(!html.includes(commitA))
  assert.equal(html.length, first.length)
})

test('source patch refuses values that are not a public https repo and a full commit', () => {
  const file = fixture('source-refuse.html', page)
  const refused = [
    [file, repoUrl, 'abc123'],
    [file, repoUrl, 'A'.repeat(40)],
    [file, 'http://github.com/example/relay', commitA],
    [file, 'https://github.com/example/relay"><script>', commitA],
    [file, repoUrl],
  ]
  for (const args of refused) {
    assert.equal(patch('patch-frontend-source.mjs', args).status, 1, args.slice(1).join(' '))
  }
  assert.equal(readFileSync(file, 'utf8'), page)
})

test('source patch fails when the page has no closing body tag or a damaged block', () => {
  const noBody = fixture('source-nobody.html', '<html><div>app</div></html>\n')
  const missing = patch('patch-frontend-source.mjs', [noBody, repoUrl, commitA])
  assert.equal(missing.status, 1)
  assert.match(missing.stderr, /anchor <\/body> not found/)

  const damaged = fixture('source-damaged.html', page.replace('</body>', '<!-- relay-source:begin -->\n</body>'))
  const result = patch('patch-frontend-source.mjs', [damaged, repoUrl, commitA])
  assert.equal(result.status, 1)
  assert.match(result.stderr, /damaged source block/)
})

test('source link shows on guest and director pages and hides in program views', () => {
  const file = fixture('source-views.html', page)
  patch('patch-frontend-source.mjs', [file, repoUrl, commitA])
  const html = readFileSync(file, 'utf8')
  assert.equal(linkDisplay(html, '?room=show&turn=x', false), '')
  assert.equal(linkDisplay(html, '?director=show', false), '')
  assert.equal(linkDisplay(html, '?view=abc', false), '')
  assert.equal(linkDisplay(html, '?scene&room=show', false), 'none')
  assert.equal(linkDisplay(html, '?scn=1&room=show', false), 'none')
  assert.equal(linkDisplay(html, '?view=abc', true), 'none')
})

test('wss patch points the front end at the given handshake server once', () => {
  const anchor = '\t\t\t// session.customWSS = true;'
  const file = fixture('wss.html', `<script>\n${anchor}\n\t\t\t//////\n</script>\n`)
  const result = patch('patch-frontend-wss.mjs', [file, 'wss://vdo.example.test/ws'])
  assert.equal(result.status, 0, result.stderr)
  const html = readFileSync(file, 'utf8')
  assert.ok(html.includes(`${anchor}\n\t\t\tsession.wss = "wss://vdo.example.test/ws";`))
  assert.match(html, /^\t\t\tsession\.customWSS = true;$/m)

  assert.equal(patch('patch-frontend-wss.mjs', [file, 'wss://vdo.example.test/ws']).status, 0)
  assert.equal(readFileSync(file, 'utf8'), html)
})

test('wss patch fails when upstream moved the anchor', () => {
  const file = fixture('wss-moved.html', '<script>\nsession.other = true;\n</script>\n')
  const result = patch('patch-frontend-wss.mjs', [file, 'wss://vdo.example.test/ws'])
  assert.equal(result.status, 1)
  assert.match(result.stderr, /anchor not found/)
})

test('signal patch moves the handshake server to plain HTTP on localhost', () => {
  const upstream = [
    'var https = require("https");',
    'const key = fs.readFileSync("/etc/letsencrypt/live/debug.vdo.ninja/privkey.pem"); /// UPDATE THIS PATH',
    'const cert = fs.readFileSync("/etc/letsencrypt/live/debug.vdo.ninja/fullchain.pem"); /// UPDATE THIS PATH',
    'var server = https.createServer({ key, cert }, app);',
    'server.listen(443, () => { console.log(`Server started on port 443`) });',
    '',
  ].join('\n')
  const file = fixture('vdoninja.js', upstream)
  const result = patch('patch-signal-server.mjs', [file, '3010'])
  assert.equal(result.status, 0, result.stderr)
  const source = readFileSync(file, 'utf8')
  assert.ok(source.includes('var server = require("http").createServer(app);'))
  assert.ok(source.includes('server.listen(3010, "127.0.0.1",'))
  assert.ok(!source.includes('privkey.pem'))
  assert.ok(!source.includes('fullchain.pem'))
  assert.ok(!source.includes('listen(443'))

  assert.equal(patch('patch-signal-server.mjs', [file, '3010']).status, 0)
  assert.equal(readFileSync(file, 'utf8'), source)
})
