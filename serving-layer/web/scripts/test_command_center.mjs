// Run the browser contract against the production bundle on an isolated port.
// Fixtures are test-only; no MongoDB or AviationStack calls. Server always exits.
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
const cwd = fileURLToPath(new URL('..', import.meta.url))
const origin = 'http://127.0.0.1:3100'
const server = spawn(
  process.execPath,
  [
    'node_modules/vite/bin/vite.js',
    'preview',
    '--host',
    '127.0.0.1',
    '--port',
    '3100',
    '--strictPort',
  ],
  { cwd, stdio: 'pipe' },
)
let output = ''
server.stdout.on('data', (d) => {
  output += d
})
server.stderr.on('data', (d) => {
  output += d
})
let tests
const isolated = process.argv.includes('--fresh-browser')
const args = process.argv.slice(2).filter((value) => value !== '--fresh-browser')
const cli = ['node_modules/@playwright/test/cli.js', 'test', 'tests/command-center.spec.ts']
async function capture(extra) {
  tests = spawn(process.execPath, [...cli, ...extra], {
    cwd,
    stdio: 'pipe',
    env: { ...process.env, AERO_WEB_URL: origin },
  })
  let stdout = '',
    stderr = ''
  tests.stdout.on('data', (data) => {
    stdout += data
  })
  tests.stderr.on('data', (data) => {
    stderr += data
  })
  const code = await new Promise((resolve, reject) => {
    tests.on('error', reject)
    tests.on('exit', (value) => resolve(value ?? 1))
  })
  return { code, stdout, stderr }
}
const stop = () => {
  tests?.kill()
  server.kill()
}
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
try {
  let ready = false
  for (let i = 0; i < 150; i++) {
    if (server.exitCode !== null) throw new Error(output || 'Preview stopped before tests')
    try {
      if ((await fetch(origin)).ok) {
        ready = true
        break
      }
    } catch {
      /* server starting */
    }
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  if (!ready) throw new Error('Preview did not start: ' + output)
  if (isolated) {
    // Managed Windows Chromium can stall navigation after reusing its first
    // context. Keep the exact same assertions, but start a fresh process per case.
    const listed = await capture([...args, '--list', '--reporter=json'])
    if (listed.code) throw new Error(listed.stderr || listed.stdout)
    const specs = []
    function collect(suite) {
      specs.push(...(suite.specs || []))
      for (const child of suite.suites || []) collect(child)
    }
    for (const suite of JSON.parse(listed.stdout).suites) collect(suite)
    if (!specs.length) throw new Error('No browser checks selected')
    const report = []
    for (const spec of specs) {
      const slash = String.fromCharCode(92)
      const special = '.*+?^${}()|[]' + slash
      const pattern =
        [...spec.title].map((char) => (special.includes(char) ? slash + char : char)).join('') + '$'
      const result = await capture(['--grep', pattern, '--reporter=json'])
      const payload = JSON.parse(result.stdout)
      const item = {
        title: spec.title,
        exit_code: result.code,
        stats: payload.stats,
        errors: payload.errors,
        suites: result.code ? payload.suites : undefined,
      }
      report.push(item)
      console.log(
        `${result.code ? 'FAIL' : 'PASS'} ${spec.title} (${Math.round(payload.stats.duration / 1000)}s)`,
      )
    }
    const folder = path.resolve(cwd, '../evidence/glass_dashboard')
    mkdirSync(folder, { recursive: true })
    writeFileSync(
      path.join(folder, 'isolated-browser-results.json'),
      JSON.stringify(
        { mode: 'fresh Chromium per case', upstream_requests: 0, checks: report },
        null,
        2,
      ),
    )
    process.exitCode = report.some((item) => item.exit_code) ? 1 : 0
    console.log(
      `${report.filter((item) => !item.exit_code).length}/${report.length} browser checks passed`,
    )
  } else {
    tests = spawn(
      process.execPath,
      ['node_modules/@playwright/test/cli.js', 'test', 'tests/command-center.spec.ts', ...args],
      { cwd, stdio: 'inherit', env: { ...process.env, AERO_WEB_URL: origin } },
    )
    process.exitCode = await new Promise((resolve, reject) => {
      tests.on('error', reject)
      tests.on('exit', (code) => resolve(code ?? 1))
    })
  }
} catch (error) {
  console.error(error)
  process.exitCode = 1
} finally {
  server.kill()
}
