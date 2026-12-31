// Builds the page Matt signs off a screen's redesign on: today, Hallmark's version and ours,
// labelled and compared part by part (docs/team/SCREEN_AUDIT.md).
//   node scripts/render-compare.mjs <spec.json> <out folder>
// Picture paths in the spec are relative to the spec. Publish the out folder as a private artifact.
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, extname, join, resolve } from 'node:path'

const VERSIONS = [
  { key: 'today', letter: 'A', name: 'Today', note: 'what people have now' },
  { key: 'hallmark', letter: 'B', name: 'Hallmark', note: "designed with Hallmark's guidance" },
  { key: 'ours', letter: 'C', name: 'Ours', note: 'designed with our own rules' },
]
const [specPath, out] = process.argv.slice(2)
if (!specPath || !out) {
  console.error('Usage: node scripts/render-compare.mjs <spec.json> <out folder>')
  process.exit(1)
}
const spec = JSON.parse(readFileSync(specPath, 'utf8'))
const esc = (text) => String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])

/** Every gap is an error: a page with a missing version or reason can't be signed off. */
const problems = []
const need = (value, where) => {
  if (typeof value !== 'string' || !value.trim()) problems.push(where)
  return value ?? ''
}
for (const field of ['screen', 'purpose', 'recommendation', 'limits']) need(spec[field], field)
if (!spec.parts?.length) problems.push('parts')
for (const [i, part] of (spec.parts ?? []).entries()) {
  const at = `parts[${i}]`
  need(part.name, `${at}.name`)
  need(part.why, `${at}.why`)
  if (!VERSIONS.some((v) => v.key === part.pick)) problems.push(`${at}.pick (today, hallmark or ours)`)
  for (const v of VERSIONS) {
    need(part[v.key]?.image, `${at}.${v.key}.image`)
    need(part[v.key]?.says, `${at}.${v.key}.says`)
  }
}
for (const [i, set] of (spec.full ?? []).entries()) {
  need(set.theme, `full[${i}].theme`)
  for (const v of VERSIONS) need(set[v.key], `full[${i}].${v.key}`)
}
if (problems.length) {
  console.error(`The spec is missing: ${problems.join(', ')}`)
  process.exit(1)
}

mkdirSync(out, { recursive: true })
const picture = (path, name) => {
  const file = `${name}${extname(path)}`
  copyFileSync(resolve(dirname(specPath), path), join(out, file))
  return file
}

const badge = (v) => `<span class="badge ${v.key}"><b>${v.letter}</b> ${v.name}</span>`
/** One group of three: side by side on a wide screen, one at a time under a switch on a phone. */
const trio = (id, cells, label) => `
<div class="trio" data-show="today">
  <div class="switch" role="group" aria-label="${esc(label)}: version shown">
    ${VERSIONS.map((v) => `<button type="button" class="${v.key}" data-to="${v.key}" aria-pressed="${v.key === 'today'}"><b>${v.letter}</b> ${v.name}</button>`).join('')}
  </div>
  <div class="cells">${VERSIONS.map((v) => cells(v, id)).join('')}</div>
</div>`

const parts = spec.parts.map((part, i) => {
  const n = i + 1
  const pick = VERSIONS.find((v) => v.key === part.pick)
  return `
<section class="part" aria-labelledby="part-${n}">
  <h2 id="part-${n}">${n}. ${esc(part.name)}</h2>
  <p class="why"><strong>I'd pick ${n}${pick.letter}, ${pick.name}.</strong> ${esc(part.why)}</p>
  ${trio(`p${n}`, (v) => `
    <figure class="cell ${v.key}">
      <figcaption>${badge(v)}<p>${esc(part[v.key].says)}</p></figcaption>
      <img src="${picture(part[v.key].image, `part-${n}-${v.key}`)}" alt="${esc(`${part.name}, ${v.name}: ${part[v.key].says}`)}">
      <label class="choose"><input type="radio" name="part-${n}" value="${n}${v.letter}"${v === pick ? ' checked' : ''}> Pick ${n}${v.letter}${v === pick ? ' <i>suggested</i>' : ''}</label>
    </figure>`, part.name)}
</section>`
}).join('')

const full = (spec.full ?? []).map((set, i) => `
<section class="part">
  <h2>Whole screen, ${esc(set.theme)} theme</h2>
  ${trio(`f${i}`, (v) => `
    <figure class="cell ${v.key}">
      <figcaption>${badge(v)}</figcaption>
      <img loading="lazy" src="${picture(set[v.key], `full-${i + 1}-${v.key}`)}" alt="${esc(`The whole ${spec.screen} screen in the ${set.theme} theme, ${v.name}`)}">
    </figure>`, `Whole screen, ${set.theme}`)}
</section>`).join('')

writeFileSync(join(out, 'index.html'), `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(spec.screen)}: pick the design</title>
<style>
:root{color-scheme:light;--ink:#1b1a1d;--dim:#5d5a62;--line:#dcd9df;--page:#f6f5f7;--today:#5b5a60;--hallmark:#1f5fae;--ours:#8a2f12}
*{box-sizing:border-box}
body{margin:0;background:var(--page);color:var(--ink);font:1rem/1.5 system-ui,sans-serif;padding-bottom:9rem}
main{max-width:76rem;margin:auto;padding:1.5rem 1rem}
h1{font-size:1.75rem;line-height:1.2;margin:0 0 .5rem}
h2{font-size:1.3rem;line-height:1.25;margin:0 0 .4rem}
p{margin:0 0 .75rem;max-width:44rem}
.key{list-style:none;margin:1rem 0;padding:0;display:grid;gap:.5rem}
.badge{display:inline-block;color:#fff;border-radius:6px;padding:.15rem .6rem;font-weight:600}
.badge.today,.switch .today[aria-pressed=true]{background:var(--today)}
.badge.hallmark,.switch .hallmark[aria-pressed=true]{background:var(--hallmark)}
.badge.ours,.switch .ours[aria-pressed=true]{background:var(--ours)}
.part{border-top:1px solid var(--line);margin-top:2rem;padding-top:1.5rem}
.switch{display:grid;grid-template-columns:repeat(3,1fr);gap:4px;position:sticky;top:0;z-index:1;background:var(--page);padding:.5rem 0}
.switch button{min-height:44px;border:1px solid var(--line);border-radius:8px;background:#fff;color:var(--ink);font:inherit;font-weight:600}
.switch button[aria-pressed=true]{color:#fff;border-color:transparent}
.cell{margin:0;display:none}
.trio[data-show=today] .cell.today,.trio[data-show=hallmark] .cell.hallmark,.trio[data-show=ours] .cell.ours{display:block}
figcaption p{margin:.4rem 0 .6rem}
img{display:block;width:100%;height:auto;border:3px solid;border-radius:14px}
.today img{border-color:var(--today)}.hallmark img{border-color:var(--hallmark)}.ours img{border-color:var(--ours)}
.choose{display:flex;align-items:center;gap:.6rem;min-height:44px;margin-top:.4rem;font-weight:600}
.choose input{width:1.3rem;height:1.3rem}
.choose i{font-style:normal;font-weight:400;color:var(--dim)}
.reply{position:fixed;inset:auto 0 0;background:#fff;border-top:1px solid var(--line);padding:.75rem 1rem calc(.75rem + env(safe-area-inset-bottom))}
.reply div{max-width:74rem;margin:auto;display:flex;flex-wrap:wrap;gap:.5rem 1rem;align-items:center;justify-content:space-between}
.reply output{font-weight:700}
.reply button{min-height:44px;border:0;border-radius:8px;background:var(--ink);color:#fff;font:inherit;font-weight:600;padding:0 1.1rem}
:focus-visible{outline:3px solid var(--hallmark);outline-offset:2px}
@media(min-width:760px){
.switch{display:none}
.cells{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:0 1.25rem;grid-template-rows:auto auto auto}
.trio .cell{display:grid!important;grid-row:span 3;grid-template-rows:subgrid;align-items:start}
}
</style>
</head>
<body>
<main>
<h1>${esc(spec.screen)}: pick the design</h1>
<p>${esc(spec.purpose)}</p>
<ul class="key">${VERSIONS.map((v) => `<li>${badge(v)} ${v.note}</li>`).join('')}</ul>
<p><strong>My recommendation:</strong> ${esc(spec.recommendation)}</p>
<p>${esc(spec.limits)}</p>
${parts}${full}
</main>
<div class="reply"><div><span>Your picks: <output id="picks"></output></span><button type="button" id="copy">Copy reply</button></div></div>
<script>
const picks=document.getElementById('picks'),copy=document.getElementById('copy')
const show=()=>{picks.textContent=[...document.querySelectorAll('.choose input:checked')].map(i=>i.value).join(', ')}
document.addEventListener('change',show);show()
document.addEventListener('click',e=>{const b=e.target.closest('[data-to]');if(!b)return
b.closest('.trio').dataset.show=b.dataset.to
for(const o of b.parentElement.children)o.setAttribute('aria-pressed',o===b)})
copy.addEventListener('click',async()=>{const text=${JSON.stringify(`${spec.screen}: `).replace(/</g, '\\u003c')}+picks.textContent
try{await navigator.clipboard.writeText(text);copy.textContent='Copied'}catch{getSelection().selectAllChildren(picks);copy.textContent='Select and copy'}
setTimeout(()=>{copy.textContent='Copy reply'},2500)})
</script>
</body>
</html>
`)
console.log(`${join(out, 'index.html')}: ${spec.parts.length} parts`)
