// 빌드한 배포본에 런처와 Node.js를 더해 배포 ZIP을 만든다. 먼저 pnpm build가 필요하다.
import { execFileSync, execSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import pkg from '../package.json' with { type: 'json' }

const root = join(import.meta.dirname, '..')
const system = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32')
const compiler = join(process.env.SystemRoot ?? 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe')

// 버전을 올릴 때 package.json의 engines, CI의 Node.js 버전과 함께 바꾼다. 해시는 nodejs.org의 SHASUMS256.txt에 있다.
const NODE_NAME = 'node-v26.15.1-win-x64'
const NODE_URL = `https://nodejs.org/dist/v26.15.1/${NODE_NAME}.zip`
const NODE_SHA256 = 'd2547f11d5f9b9d227c73ae32ce7c47ea9acfdf1fe77421268909c5e0c37de1e'

/** 패키지에 라이선스 파일이 없어 해당 버전의 저장소에서 확인한 원문. 버전이 바뀌면 다시 확인해야 한다. */
const LICENSE_FILES: Record<string, string> = {
  '@iconify-json/lucide@1.2.170': 'lucide.txt',
  'drizzle-orm@0.45.4': 'drizzle-orm.txt',
  'embla-carousel@8.6.0': 'embla-carousel.txt',
  'embla-carousel-auto-height@8.6.0': 'embla-carousel.txt',
  'embla-carousel-auto-scroll@8.6.0': 'embla-carousel.txt',
  'embla-carousel-autoplay@8.6.0': 'embla-carousel.txt',
  'embla-carousel-class-names@8.6.0': 'embla-carousel.txt',
  'embla-carousel-fade@8.6.0': 'embla-carousel.txt',
  'embla-carousel-reactive-utils@8.6.0': 'embla-carousel.txt',
  'embla-carousel-vue@8.6.0': 'embla-carousel.txt',
  'embla-carousel-wheel-gestures@8.1.0': 'embla-carousel-wheel-gestures.txt',
  'vaul-vue@0.4.1': 'vaul-vue.txt',
}

/** 라이선스 파일이 없지만 배포 파일에 들어가지 않는 패키지와 그 이유 */
const NOT_SHIPPED: Record<string, string> = {
  '@cloudflare/kv-asset-handler': 'Cloudflare 배포에서만 사용',
  '@esbuild/win32-x64': '빌드 도구의 실행 파일',
  '@iconify/collections': '빌드할 때 아이콘 이름을 찾는 목록',
  '@parcel/watcher-wasm': '개발 서버의 파일 감시',
  '@rolldown/binding-win32-x64-msvc': '빌드 도구의 실행 파일',
  '@tailwindcss/oxide-wasm32-wasi': '빌드 도구의 실행 파일',
  'is-module': '빌드 도구(rollup 플러그인)의 의존성',
  'is-reference': '빌드 도구(rollup 플러그인)의 의존성',
  'isarray': '빌드 도구(압축)의 의존성',
  'tr46': '빌드 도구(node-fetch)의 의존성',
}

export interface InstalledPackage { name: string, version: string, license: string, path: string }

function verifyHash(data: Uint8Array, expected: string, label: string) {
  const actual = createHash('sha256').update(data).digest('hex')
  if (actual !== expected) throw new Error(`${label}의 SHA-256이 다릅니다.\n  예상: ${expected}\n  실제: ${actual}`)
}

/** 패키지마다 라이선스 원문을 찾는다. 하나라도 찾지 못하면 목록과 함께 중단한다. */
export function collectLicenses(packages: InstalledPackage[], licenseFiles = LICENSE_FILES, notShipped = NOT_SHIPPED) {
  const byText = new Map<string, string[]>()
  const missing: string[] = []
  for (const { name, version, license, path } of packages) {
    const id = `${name}@${version}`
    const files = readdirSync(path, { withFileTypes: true })
      .filter(file => file.isFile() && /^(?:licen[cs]e|copying|notice)(?:[-.](?!c?m?[jt]s$).*)?$/i.test(file.name))
      .map(file => join(path, file.name))
    if (!files.some(file => !/notice[^\\/]*$/i.test(file))) {
      const known = licenseFiles[id]
      if (known) files.push(join(root, 'scripts', 'licenses', known))
      else if (name in notShipped) continue
      else {
        missing.push(`${id} (${license})`)
        continue
      }
    }
    const text = files.map(file => readFileSync(file, 'utf8').replaceAll('\r\n', '\n').trim()).join('\n\n')
    byText.set(text, [...byText.get(text) ?? [], `${id} (${license})`])
  }
  if (missing.length) {
    throw new Error(`라이선스 원문을 확인하지 못한 패키지가 있습니다. scripts/package.ts에 원문이나 제외 이유를 추가하세요.\n  ${missing.join('\n  ')}`)
  }
  return [...byText].map(([text, names]) => ({ title: [...new Set(names)].sort().join('\n'), text }))
}

function installedPackages(): InstalledPackage[] {
  const output = execSync('pnpm licenses list --prod --json', { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  const groups = JSON.parse(output) as Record<string, { name: string, paths: string[] }[]>
  return Object.entries(groups).flatMap(([license, items]) => items.flatMap(({ name, paths }) => paths.map((path) => {
    const { version } = JSON.parse(readFileSync(join(path, 'package.json'), 'utf8')) as { version: string }
    return { name, version, license, path }
  })))
}

/** 캐시에 있으면 다시 사용한다. 내려받은 파일과 캐시 모두 해시가 다르면 중단한다. */
export async function downloadVerified(url: string, expected: string, file: string) {
  if (existsSync(file)) {
    verifyHash(readFileSync(file), expected, file)
    return file
  }
  const response = await fetch(url)
  if (!response.ok) throw new Error(`내려받지 못했습니다: ${response.status} ${url}`)
  const data = new Uint8Array(await response.arrayBuffer())
  verifyHash(data, expected, url)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, data)
  return file
}

function buildLauncher(target: string, work: string) {
  const launcher = join(root, 'launcher')
  const fileVersion = pkg.version.replace(/[-+].*$/, '')
  const info = join(work, 'AssemblyInfo.cs')
  writeFileSync(info, [
    'using System.Reflection;',
    '[assembly: AssemblyTitle("Ops Desk")]',
    '[assembly: AssemblyProduct("Ops Desk")]',
    `[assembly: AssemblyVersion("${fileVersion}")]`,
    `[assembly: AssemblyInformationalVersion("${pkg.version}")]`,
  ].join('\n'))
  const icon = join(launcher, 'OpsDesk.ico')
  execFileSync(compiler, [
    '/nologo', '/target:winexe', '/platform:x64', '/codepage:65001', '/optimize+', '/warn:4', '/warnaserror+',
    `/win32icon:${icon}`, `/resource:${icon},OpsDesk.ico`, `/win32manifest:${join(launcher, 'app.manifest')}`,
    `/out:${target}`, info,
    ...['Program.cs', 'TrayApp.cs', 'BrowserWindow.cs', 'ServerProcess.cs'].map(name => join(launcher, name)),
  ], { stdio: 'inherit' })
}

async function main() {
  if (!existsSync(join(root, '.output', 'server', 'index.mjs'))) {
    throw new Error('배포본이 없습니다. 먼저 pnpm build를 실행하세요.')
  }
  const work = mkdtempSync(join(tmpdir(), 'ops-desk-package-'))
  try {
    const app = join(work, 'OpsDesk')
    mkdirSync(join(app, 'runtime'), { recursive: true })
    buildLauncher(join(app, 'OpsDesk.exe'), work)

    // Git의 tar가 먼저 잡히지 않게 ZIP을 지원하는 Windows의 tar를 직접 지정한다.
    const tar = join(system, 'tar.exe')
    const node = await downloadVerified(NODE_URL, NODE_SHA256, join(root, '.cache', `${NODE_NAME}.zip`))
    execFileSync(tar, ['-xf', node, '-C', work, `${NODE_NAME}/node.exe`, `${NODE_NAME}/LICENSE`])
    cpSync(join(work, NODE_NAME, 'node.exe'), join(app, 'runtime', 'node.exe'))

    const notices = [
      { title: `Node.js (${NODE_NAME})`, text: readFileSync(join(work, NODE_NAME, 'LICENSE'), 'utf8').trim() },
      { title: 'Noto Sans KR', text: readFileSync(join(root, 'scripts', 'licenses', 'noto-sans-kr.txt'), 'utf8').trim() },
      ...collectLicenses(installedPackages()),
    ]
    const line = '='.repeat(80)
    writeFileSync(join(app, 'THIRD-PARTY-NOTICES.txt'), notices.map(({ title, text }) => `${line}\n${title}\n${line}\n\n${text}\n`).join('\n'))
    cpSync(join(root, 'LICENSE'), join(app, 'LICENSE'))
    cpSync(join(root, '.output'), join(app, '.output'), { recursive: true, dereference: true })

    const zip = join(root, 'dist', `ops-desk-v${pkg.version}-win-x64.zip`)
    mkdirSync(join(root, 'dist'), { recursive: true })
    rmSync(zip, { force: true })
    execFileSync(tar, ['-a', '-cf', zip, '-C', work, 'OpsDesk'])
    console.log(zip)
  }
  finally {
    rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  }
}

if (import.meta.main) await main()
