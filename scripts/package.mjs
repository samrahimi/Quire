import { packager } from '@electron/packager'
import { Resvg } from '@resvg/resvg-js'
import { readFileSync, writeFileSync, mkdirSync, cpSync, rmSync, existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join, resolve } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { Feather } from 'lucide-react'

const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
const stage = resolve('.stage')
rmSync(stage, { recursive: true, force: true })
mkdirSync(stage)
mkdirSync(join(stage, 'build'))
for (const file of ['main.cjs', 'preload.cjs']) cpSync(join('build', file), join(stage, 'build', file))
cpSync('dist', join(stage, 'dist'), { recursive: true })
writeFileSync(
  join(stage, 'package.json'),
  JSON.stringify({
    name: pkg.name,
    productName: pkg.productName,
    version: pkg.version,
    main: pkg.main,
    description: pkg.description,
  }),
)
const set = 'build/Quire.iconset'
const icon = 'build/Quire.icns'
const feather = renderToStaticMarkup(
  createElement(Feather, { size: 556, strokeWidth: 1.45, color: '#fff9e8', x: 234, y: 226 }),
)
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024"><defs><linearGradient id="bg" x2="0.85" y2="1"><stop stop-color="#328875"/><stop offset="1" stop-color="#0c433b"/></linearGradient></defs><rect width="840" height="840" x="92" y="99" rx="190" fill="#112e27" opacity=".21"/><rect width="840" height="840" x="92" y="88" rx="190" fill="url(#bg)"/>${feather}<path d="M444 752H740" stroke="#e9c98e" stroke-width="31" stroke-linecap="round"/></svg>`
if (process.platform === 'darwin') {
  mkdirSync(set, { recursive: true })
  for (const size of [16, 32, 128, 256, 512])
    for (const scale of [1, 2]) {
      const png = new Resvg(svg, { fitTo: { mode: 'width', value: size * scale } }).render().asPng()
      writeFileSync(join(set, `icon_${size}x${size}${scale === 2 ? '@2x' : ''}.png`), png)
    }
  execFileSync('iconutil', ['-c', 'icns', set, '-o', icon])
}
const electronVersion = JSON.parse(readFileSync('node_modules/electron/package.json')).version
const [folder] = await packager({
  dir: stage,
  out: resolve(process.env.QUIRE_RELEASE_DIR || 'release'),
  name: 'Quire',
  arch: process.arch,
  platform: process.platform,
  electronVersion,
  asar: true,
  overwrite: true,
  prune: false,
  appBundleId: 'com.quire.writingstudio',
  appCategoryType: 'public.app-category.productivity',
  icon: existsSync(icon) ? resolve(icon) : undefined,
  extendInfo:
    process.platform === 'darwin'
      ? {
          NSLocalNetworkUsageDescription:
            'Share a temporary reading link with your phone on this network.',
        }
      : undefined,
})
if (process.platform === 'darwin') {
  const path = join(folder, 'Quire.app')
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', path], { stdio: 'inherit' })
  execFileSync('codesign', ['--verify', '--deep', '--strict', path], { stdio: 'inherit' })
}
console.log(folder)
