import { build } from 'esbuild'
import { readFileSync, readdirSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const read = file => readFileSync(file, 'utf8')
const { version } = JSON.parse(read(join(root, 'package.json')))
const output = join(root, 'artifacts', 'smiley')

const { outputFiles, metafile } = await build({
  absWorkingDir: root,
  entryPoints: ['src/cli.ts'],
  outfile: output,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  bundle: true,
  minify: true,
  write: false,
  metafile: true,
  legalComments: 'eof',
  define: {
    SMILEY_BUILD_VERSION: JSON.stringify(version),
    'process.env.NODE_ENV': '"production"',
  },
  // Ink imports devtools dynamically. Exclude that entry even when DEV is set in the host shell.
  plugins: [{
    name: 'ink-production',
    setup(builder) {
      builder.onLoad({filter: /[/\\]ink[/\\]build[/\\]utils\.js$/}, () => ({contents: 'export const isDev = () => false'}))
      builder.onLoad({filter: /[/\\]ink[/\\]build[/\\]devtools\.js$/}, () => ({contents: 'export {}'}))
    },
  }],
  banner: { js: "import { createRequire as nodeRequire } from 'node:module'; const require = nodeRequire(import.meta.url);" },
})

// Include notices only for dependencies actually bundled, not the development tree.
const packages = new Set()
for (const input of Object.keys(metafile.inputs)) {
  const parts = relative(root, resolve(root, input)).split(sep)
  const start = parts.lastIndexOf('node_modules') + 1
  if (start) packages.add(join(root, ...parts.slice(0, start + (parts[start].startsWith('@') ? 2 : 1))))
}
const notices = []
for (const dir of packages) {
  const meta = JSON.parse(read(join(dir, 'package.json')))
  const licenses = readdirSync(dir).filter(name => /^(licen[sc]e|copying|notice)/i.test(name))
  const texts = licenses.map(name => read(join(dir, name)))
  // Two upstream tarballs omit their MIT notice. Keep copies in the build tree.
  if (!texts.length) texts.push(read(join(root, 'scripts', 'licenses', meta.name + '.txt')))
  notices.push(meta.name + '@' + meta.version + '\n' + texts.join('\n'))
}
if (outputFiles.length !== 1 || !outputFiles[0].text.startsWith('#!/usr/bin/env node')) {
  throw new Error('Expected one executable Node.js entry point')
}
const legal = notices.sort().join('\n\n').replaceAll('*/', '* /')
mkdirSync(dirname(output), {recursive:true})
writeFileSync(output, outputFiles[0].text + '\n/* Third-party notices\n' + legal + '\n*/\n', {mode:0o755})
console.log('Smiley Agent ' + version + ' → ' + relative(root, output))
