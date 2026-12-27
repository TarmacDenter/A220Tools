// @vitest-environment node
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { stampServiceWorker } from '../../build/serviceWorker'

const TEMPLATE = "const VERSION = '__SW_VERSION__'\nconst FILES = '__SW_FILES__'\n"

let publicDir: string

async function writePublicFiles(files: Record<string, string>) {
  for (const [name, contents] of Object.entries(files)) {
    const path = join(publicDir, name)
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, contents)
  }
}

async function stamp(files: Record<string, string>) {
  await rm(publicDir, { recursive: true, force: true })
  await writePublicFiles(files)
  await stampServiceWorker(publicDir)
  const source = await readFile(join(publicDir, 'sw.js'), 'utf8')
  return new Function(`${source}\nreturn { version: VERSION, files: FILES }`)() as {
    version: string
    files: string[]
  }
}

beforeEach(async () => {
  publicDir = await mkdtemp(join(tmpdir(), 'service-worker-build-'))
})

afterEach(async () => {
  await rm(publicDir, { recursive: true, force: true })
})

describe('service worker build step', () => {
  it('lists the scripts, styles, Latin woff2 fonts, manifest and icons to save', async () => {
    const { files } = await stamp({
      'sw.js': TEMPLATE,
      'manifest.webmanifest': '{}',
      'favicon.ico': 'icon',
      'icons/apple-touch-icon.png': 'icon',
      '_nuxt/entry.abc.css': 'css',
      '_nuxt/Bp8pd_Bi.js': 'js',
      '_nuxt/plex-latin-400-normal.a.woff2': 'font',
      '_nuxt/plex-latin-400-normal.b.woff': 'font',
      '_nuxt/plex-latin-ext-400-normal.c.woff2': 'font',
      '_nuxt/plex-greek-400-normal.d.woff2': 'font',
      'robots.txt': 'text',
    })

    expect(files).toEqual([
      '/_nuxt/Bp8pd_Bi.js',
      '/_nuxt/entry.abc.css',
      '/_nuxt/plex-latin-400-normal.a.woff2',
      '/favicon.ico',
      '/icons/apple-touch-icon.png',
      '/manifest.webmanifest',
    ])
  })

  it('keeps the version for unchanged files and changes it for any name, content or template change', async () => {
    const base = { 'sw.js': TEMPLATE, 'a.js': 'one', 'photo.jpg': 'two' }
    const { version } = await stamp(base)

    expect(version).toMatch(/^[0-9a-f]{16}$/)
    expect((await stamp({ 'photo.jpg': 'two', 'a.js': 'one', 'sw.js': TEMPLATE })).version).toBe(
      version,
    )

    const changed = [
      { ...base, 'a.js': 'changed' },
      { ...base, 'photo.jpg': 'changed' },
      { ...base, 'sw.js': `${TEMPLATE}// changed` },
      { 'sw.js': TEMPLATE, 'b.js': 'one', 'photo.jpg': 'two' },
      { 'sw.js': TEMPLATE, 'a.js': 'onetwo', 'photo.jpg': '' },
    ]
    for (const files of changed) expect((await stamp(files)).version).not.toBe(version)
  })

  it.each([
    ['the version placeholder is missing', "const FILES = '__SW_FILES__'", /__SW_VERSION__/],
    ['the file list placeholder is missing', "const VERSION = '__SW_VERSION__'", /__SW_FILES__/],
    ['a placeholder is left unfilled', `${TEMPLATE}const EXTRA = '__SW_EXTRA__'`, /__SW_EXTRA__/],
    ['a placeholder appears twice', `${TEMPLATE}const AGAIN = '__SW_VERSION__'`, /__SW_VERSION__/],
  ])('stops the build when %s', async (_reason, template, message) => {
    await writePublicFiles({ 'sw.js': template })

    await expect(stampServiceWorker(publicDir)).rejects.toThrow(message)
  })
})
