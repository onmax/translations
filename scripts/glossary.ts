// Merges the shared terminology decisions from Nuxt's GLOSSARY.md into <locale>/glossary.yml.
// Usage: node scripts/glossary.ts [--glossary <path>] [--check]
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import config from '../diglot.config.ts'

const DEFAULT_URL = 'https://raw.githubusercontent.com/onmax/nuxt/docs/glossary-analysis/GLOSSARY.md'

const root = resolve(import.meta.dirname, '..')
const { values } = parseArgs({
  options: {
    glossary: { type: 'string' },
    check: { type: 'boolean', default: false },
  },
})

const require = createRequire(import.meta.url)
const glosslintPkg = require.resolve('glosslint/package.json')
const glosslint = join(dirname(glosslintPkg), JSON.parse(readFileSync(glosslintPkg, 'utf8')).bin.glosslint)

async function readGlossary(): Promise<string> {
  if (values.glossary)
    return readFileSync(resolve(values.glossary), 'utf8')
  const url = process.env.NUXT_GLOSSARY_URL || DEFAULT_URL
  const res = await fetch(url)
  if (!res.ok)
    throw new Error(`Fetching ${url} failed: ${res.status} ${res.statusText}`)
  return res.text()
}

const tmp = mkdtempSync(join(tmpdir(), 'nuxt-glossary-'))
try {
  const glossaryFile = join(tmp, 'GLOSSARY.md')
  writeFileSync(glossaryFile, await readGlossary())

  // --check merges into copies, so the files in the repository stay as they are.
  const workdir = values.check ? join(tmp, 'work') : root
  const changed: string[] = []

  for (const locale of config.locales) {
    const file = join(locale, 'glossary.yml')
    if (values.check) {
      mkdirSync(join(workdir, locale), { recursive: true })
      copyFileSync(join(root, file), join(workdir, file))
    }
    const before = readFileSync(join(workdir, file), 'utf8')
    const result = spawnSync(process.execPath, [glosslint, 'export', '--diglot', locale, '--glossary', glossaryFile, '--merge', file], {
      cwd: workdir,
      stdio: ['ignore', 'inherit', 'inherit'],
    })
    if (result.status !== 0) {
      // glosslint has printed the reason; it writes nothing on error.
      process.exitCode = result.status || 1
      break
    }
    if (readFileSync(join(workdir, file), 'utf8') !== before)
      changed.push(file)
  }

  if (values.check && changed.length) {
    console.error(`These files are out of date with Nuxt's GLOSSARY.md; run \`pnpm glossary\`:`)
    for (const file of changed)
      console.error(`  ${file}`)
    process.exitCode = 1
  }
}
finally {
  rmSync(tmp, { recursive: true, force: true })
}
