import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import path from 'node:path'
import { after, test } from 'node:test'
import { createIsolatedRepo, fixtureCommit, fixtureEnv, runScript } from '../tools/isolated-vdo.mjs'
import { writeFakeBin } from './fake-bin.mjs'

// The healthcheck runs against stand-ins for curl and ssh that answer like a
// healthy host. The app page and SOURCE.txt they serve are files the tests
// rewrite, so each test controls what the source offer looks like.
const isolated = createIsolatedRepo()
after(() => isolated.remove())

const repoUrl = 'https://github.com/awarsing/showsignal-video-chat-relay'
const pageFile = path.join(isolated.root, 'page.html')
const sourceTxtFile = path.join(isolated.root, 'SOURCE.txt')
const fakeBin = writeFakeBin(isolated.root, {
  curl: [
    'for url in "$@"; do :; done',
    'auth=0',
    'code=0',
    'for arg in "$@"; do',
    '  case "$arg" in -u) auth=1 ;; -w) code=1 ;; esac',
    'done',
    'if [ "$code" -eq 0 ]; then',
    '  case "$url" in */SOURCE.txt) cat "$FAKE_SOURCE_TXT" ;; *) cat "$FAKE_PAGE" ;; esac',
    '  exit 0',
    'fi',
    'case "$url" in http://*:8000/) printf 200; exit 0 ;; esac',
    'if [ "$auth" -eq 0 ]; then printf 401; exit 0; fi',
    'case "$url" in',
    '  */ws) printf 101 ;;',
    '  */|*nope=*) printf 404 ;;',
    '  *) printf 200 ;;',
    'esac',
  ].join('\n'),
  ssh: 'case "$*" in *"systemctl is-active"*) echo active ;; *) echo 61 ;; esac',
})

/**
 * Serves an app page patched with the real patch script.
 * @param {string} linkRepoUrl
 * @param {string} commit
 */
function servePatchedPage(linkRepoUrl, commit) {
  writeFileSync(pageFile, '<html>\n<body>\n<div>app</div>\n</body>\n</html>\n')
  const script = path.join(isolated.repo, 'vdo', 'scripts', 'patch-frontend-source.mjs')
  const result = spawnSync(process.execPath, [script, pageFile, linkRepoUrl, commit], { encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr)
}

/** @param {string} commit */
function serveSourceTxt(commit) {
  writeFileSync(sourceTxtFile, `Relay repository at the deployed commit:\n  ${repoUrl}/tree/${commit}\n`)
}

function healthcheck() {
  const env = { ...fixtureEnv, FAKE_PAGE: pageFile, FAKE_SOURCE_TXT: sourceTxtFile }
  return runScript(isolated, 'healthcheck.sh', [], env, [fakeBin])
}

test('passes when the app page links to the repo commit that SOURCE.txt names', () => {
  servePatchedPage(repoUrl, fixtureCommit)
  serveSourceTxt(fixtureCommit)
  const result = healthcheck()
  assert.equal(result.status, 0, result.stdout + result.stderr)
  assert.match(result.stdout, /PASS {2}source-link +present/)
  assert.match(result.stdout, /PASS {2}source-txt-200 +200/)
  assert.match(result.stdout, /PASS {2}source-txt-anon-401 +401/)
  assert.match(result.stdout, /PASS {2}source-txt-commit +match/)
  assert.match(result.stdout, new RegExp(`INFO {2}deployed-commit +${fixtureCommit}`))
  assert.match(result.stdout, /PASS {2}anonymous-401 +401/)
  assert.match(result.stdout, /PASS {2}bare-root-404 +404/)
  assert.match(result.stdout, /PASS {2}icecast +200/)
  assert.ok(!result.stdout.includes('FAIL'))
  assert.match(result.stdout, /All checks passed\./)
})

test('fails when the app page has no Source link', () => {
  writeFileSync(pageFile, '<html>\n<body>\n<div>app</div>\n</body>\n</html>\n')
  serveSourceTxt(fixtureCommit)
  const result = healthcheck()
  assert.equal(result.status, 1)
  assert.match(result.stdout, /FAIL {2}source-link +expected present, got missing/)
  assert.match(result.stdout, /FAIL {2}source-txt-commit +expected match, got mismatch/)
  assert.ok(!result.stdout.includes('deployed-commit'))
})

test('fails when the Source link points at another repository', () => {
  servePatchedPage('https://github.com/example/other', fixtureCommit)
  serveSourceTxt(fixtureCommit)
  const result = healthcheck()
  assert.equal(result.status, 1)
  assert.match(result.stdout, /FAIL {2}source-link +expected present, got missing/)
})

test('fails when SOURCE.txt names a different commit than the Source link', () => {
  servePatchedPage(repoUrl, fixtureCommit)
  serveSourceTxt('f'.repeat(40))
  const result = healthcheck()
  assert.equal(result.status, 1)
  assert.match(result.stdout, /PASS {2}source-link +present/)
  assert.match(result.stdout, /FAIL {2}source-txt-commit +expected match, got mismatch/)
})
