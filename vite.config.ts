import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { validateAll } from './src/utils/puzzleGenerator'

// Data gate: fail the build if any puzzle bank entry is invalid
const res = validateAll()
if (res.olErrors > 0 || res.fmErrors > 0) {
  console.error(`Puzzle data validation FAILED: orderle errors=${res.olErrors}, fermi errors=${res.fmErrors}`)
  process.exit(1)
}

// Per game: the last date that still plays a puzzle nobody has had before. The
// Android app carries its own copy of the puzzles, so it uses these dates to say
// "new puzzles come with the next update" (src/utils/supply.ts). Worked out by
// the same script as the supply report, so the two can never disagree.
function freshUntil(): Record<string, string> {
  const script = fileURLToPath(new URL('./scripts/sustain/runway.mjs', import.meta.url))
  const report = JSON.parse(execFileSync(process.execPath, [script, '--json'], { encoding: 'utf8' }))
  const dates: Record<string, string> = {}
  for (const g of report.games as { key: string; freshUntil: string }[]) dates[g.key] = g.freshUntil
  return dates
}

// The Android app's version name, shown at the bottom of Settings. Read from the
// one place it is set, so the screen can never show another number than the store.
function appVersion(): string {
  try {
    const gradle = readFileSync(fileURLToPath(new URL('./android/app/build.gradle', import.meta.url)), 'utf8')
    return /versionName\s+"([^"]+)"/.exec(gradle)?.[1] ?? ''
  } catch {
    return ''
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss()],
  define: {
    __FRESH_UNTIL__: JSON.stringify(freshUntil()),
    __APP_VERSION__: JSON.stringify(appVersion()),
  },
  // base defaults to '/' — correct for web hosting
})
