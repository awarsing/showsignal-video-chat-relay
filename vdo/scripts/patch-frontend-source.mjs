#!/usr/bin/env node
// Add the AGPL source offer to the vendored VDO.Ninja front end: a small
// fixed-position "Source" link to the relay repository at the deployed commit.
// Idempotent: re-running replaces the block, so a redeploy updates the commit.
//
// The link is hidden when the page is an OBS Browser Source or a scene link.
// Those views are composited into the program picture, where a link cannot be
// followed and would be burned into the broadcast.
import fs from 'node:fs'

const [, , file, repoUrl, commit] = process.argv
if (!file || !repoUrl || !commit) {
  console.error('usage: patch-frontend-source.mjs <index.html> <repo-url> <commit>')
  process.exit(1)
}

// Both values are written into an HTML attribute, so they are held to shapes
// that need no escaping.
if (!/^https:\/\/[A-Za-z0-9.-]+(?:\/[A-Za-z0-9._~-]+)+$/.test(repoUrl)) {
  console.error('patch-frontend-source: repo URL must be an https URL without query or fragment, got ' + repoUrl)
  process.exit(1)
}
if (!/^[0-9a-f]{40}$/.test(commit)) {
  console.error('patch-frontend-source: commit must be a full 40-character SHA, got ' + commit)
  process.exit(1)
}

const begin = '<!-- relay-source:begin -->'
const end = '<!-- relay-source:end -->'
const href = repoUrl + '/tree/' + commit
const linkStyle =
  'position:fixed;left:6px;bottom:4px;z-index:2147483647;padding:2px 6px;border-radius:3px;' +
  'font:11px/1.2 sans-serif;color:#fff;background:rgba(0,0,0,.55);text-decoration:none'
const hideInProgramViews =
  '(function(){var p=new URLSearchParams(window.location.search);' +
  'if(window.obsstudio||p.has("scene")||p.has("scn")){' +
  'document.getElementById("relay-source-link").style.display="none"}})()'
const block = [
  begin,
  '<a id="relay-source-link" href="' +
    href +
    '" target="_blank" rel="noopener noreferrer" title="Source code of this deployment (AGPL-3.0)" style="' +
    linkStyle +
    '">Source</a>',
  '<script>' + hideInProgramViews + '</script>',
  end,
].join('\n')

const source = fs.readFileSync(file, 'utf8')
const beginAt = source.indexOf(begin)
const endAt = source.indexOf(end)

let patched
if (beginAt !== -1 && endAt > beginAt) {
  patched = source.slice(0, beginAt) + block + source.slice(endAt + end.length)
} else if (beginAt !== -1 || endAt !== -1) {
  console.error('patch-frontend-source: found a damaged source block in ' + file)
  process.exit(1)
} else {
  const bodyClose = source.lastIndexOf('</body>')
  if (bodyClose === -1) {
    console.error('patch-frontend-source: anchor </body> not found in ' + file)
    process.exit(1)
  }
  patched = source.slice(0, bodyClose) + block + '\n' + source.slice(bodyClose)
}

if (patched === source) {
  console.log('patch-frontend-source: already patched')
} else {
  fs.writeFileSync(file, patched)
  console.log('patch-frontend-source: Source link set to ' + href)
}
