import { createHash } from 'node:crypto'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'

const SERVICE_WORKER = 'sw.js'

// Other fonts are left out: the worker saves them when a page first uses them.
const SAVED_FILE_PATTERNS = [
  /\.(?:js|css)$/,
  /-latin-\d+-[^/]*\.woff2$/,
  /^manifest\.webmanifest$/,
  /^favicon\.ico$/,
  /^icons\//,
]

async function listFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true })
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => relative(dir, join(entry.parentPath, entry.name)).split(sep).join('/'))
    .sort()
}

/** Must run before `sw.js` is filled in, so that the hash covers the template. */
async function hashFiles(dir: string, files: string[]): Promise<string> {
  const hash = createHash('sha256')
  for (const file of files) {
    const contents = await readFile(join(dir, file))
    // The length keeps bytes from moving between files without changing the hash.
    hash.update(`${file}\0${contents.length}\0`).update(contents)
  }
  return hash.digest('hex').slice(0, 16)
}

function fillTemplate(template: string, values: Record<string, unknown>): string {
  let filled = template
  for (const [placeholder, value] of Object.entries(values)) {
    const quoted = `'${placeholder}'`
    if (!filled.includes(quoted)) {
      throw new Error(`${SERVICE_WORKER}: placeholder ${quoted} is missing`)
    }
    filled = filled.replace(quoted, () => JSON.stringify(value))
  }

  const unfilled = filled.match(/__SW_\w+?__/)
  if (unfilled) throw new Error(`${SERVICE_WORKER}: placeholder ${unfilled[0]} was not filled in`)
  return filled
}

/** Fills in the version and saved-file placeholders of the `sw.js` copy in `publicDir`. */
export async function stampServiceWorker(publicDir: string): Promise<void> {
  const files = await listFiles(publicDir)
  const savedFiles = files
    .filter((file) => file !== SERVICE_WORKER && SAVED_FILE_PATTERNS.some((p) => p.test(file)))
    .map((file) => `/${file}`)

  const version = await hashFiles(publicDir, files)

  const path = join(publicDir, SERVICE_WORKER)
  const template = await readFile(path, 'utf8')
  await writeFile(
    path,
    fillTemplate(template, { __SW_VERSION__: version, __SW_FILES__: savedFiles }),
  )
}
