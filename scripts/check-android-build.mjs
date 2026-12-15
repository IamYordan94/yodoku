// check-android-build.mjs — is this Android build the app we mean to ship?
//   node scripts/check-android-build.mjs <app-release.aab> <app-release.apk>
// Fails when a file is unsigned or signed with a test key, when the website
// inside it is not byte for byte the one in dist/, or when its Google AdMob ids
// are not both real (admob-ids.mjs). With TEST_ADS=1, two test ids only warn.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { adIdsVerdict, adUnitIn, appIdIn } from './admob-ids.mjs';

const files = process.argv.slice(2);
if (!files.length) { console.error('Give the .aab and .apk files to check.'); process.exit(1); }
const javaHome = (process.env.JAVA_HOME || 'C:/Program Files/Android/Android Studio/jbr').replace(/^\/([a-z])\//i, '$1:/');
const keytool = join(javaHome, 'bin', process.platform === 'win32' ? 'keytool.exe' : 'keytool');
const allowTestKey = process.env.ALLOW_TEST_KEY === '1'; // for trying things on an emulator
const testAds = process.env.TEST_ADS === '1'; // a build that may carry Google's test ad ids
const sha = (buf) => createHash('sha1').update(buf).digest('hex');

/** Read a zip's contents: name -> bytes. */
function unzip(file) {
  const b = readFileSync(file);
  let end = b.length - 22;
  while (end >= 0 && b.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw new Error(`${file} is not a zip file`);
  const out = new Map();
  let p = b.readUInt32LE(end + 16);
  for (let i = b.readUInt16LE(end + 10); i > 0; i--) {
    const method = b.readUInt16LE(p + 10);
    const size = b.readUInt32LE(p + 20);
    const nameLen = b.readUInt16LE(p + 28);
    const at = b.readUInt32LE(p + 42);
    const name = b.toString('utf8', p + 46, p + 46 + nameLen);
    const start = at + 30 + b.readUInt16LE(at + 26) + b.readUInt16LE(at + 28);
    out.set(name, () => (method === 0 ? b.subarray(start, start + size) : inflateRawSync(b.subarray(start, start + size))));
    p += 46 + nameLen + b.readUInt16LE(p + 30) + b.readUInt16LE(p + 32);
  }
  return out;
}

/** Who signed it? An .aab is signed like a Java file, an .apk in Android's own way. */
function signer(file) {
  const run = (exe, args) => {
    try { return execFileSync(exe, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }); } catch { return ''; }
  };
  if (file.endsWith('.apk')) {
    const sdk = process.env.ANDROID_HOME || join(process.env.LOCALAPPDATA || '', 'Android/Sdk');
    const tools = readdirSync(join(sdk, 'build-tools')).sort((x, y) => x.localeCompare(y, 'en', { numeric: true })).pop();
    const java = join(javaHome, 'bin', process.platform === 'win32' ? 'java.exe' : 'java');
    return /certificate DN: (.*)/.exec(run(java, ['-jar', join(sdk, 'build-tools', tools, 'lib/apksigner.jar'), 'verify', '--print-certs', file]))?.[1]?.trim();
  }
  return /Owner: (.*)/.exec(run(keytool, ['-J-Duser.language=en', '-printcert', '-jarfile', file]))?.[1]?.trim();
}

function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
}

const web = new Map(walk('dist').map((f) => [relative('dist', f).replaceAll('\\', '/'), sha(readFileSync(f))]));
const gradle = readFileSync('android/app/build.gradle', 'utf8');
const version = `${/versionName "([^"]+)"/.exec(gradle)[1]} (number ${/versionCode (\d+)/.exec(gradle)[1]})`;
const problems = [];
const warnings = new Set();

for (const file of files) {
  if (!existsSync(file)) { problems.push(`${file} was not made`); continue; }
  const zip = unzip(file);
  const prefix = [...zip.keys()].some((n) => n.startsWith('base/assets/public/')) ? 'base/assets/public/' : 'assets/public/';
  // Capacitor adds these two itself.
  const inside = [...zip.keys()].filter((n) => n.startsWith(prefix) && !n.endsWith('/')).map((n) => n.slice(prefix.length)).filter((n) => !/^cordova(_plugins)?\.js$/.test(n));
  for (const n of inside) if (!web.has(n)) problems.push(`${file}: has an old file, ${n}`);
  for (const [n, h] of web) {
    // Android's packer leaves out files and folders whose name starts with a dot.
    if (n.split('/').some((part) => part.startsWith('.'))) continue;
    const got = zip.get(prefix + n);
    if (!got) problems.push(`${file}: ${n} is missing`);
    else if (sha(got()) !== h) problems.push(`${file}: ${n} is not the tested version`);
  }

  const owner = signer(file);
  if (!owner) problems.push(`${file} is not signed`);
  else if (/CN=Android Debug/i.test(owner) && !allowTestKey) problems.push(`${file} is signed with the test key, not yours`);

  // Google AdMob: the app id in the manifest, the ad unit id in the app's scripts.
  const manifest = zip.get(prefix === 'base/assets/public/' ? 'base/manifest/AndroidManifest.xml' : 'AndroidManifest.xml');
  const appId = manifest ? appIdIn(manifest()) : null;
  const unitId = adUnitIn(inside.filter((n) => n.endsWith('.js')).map((n) => zip.get(prefix + n)().toString('latin1')));
  const ads = adIdsVerdict({ appId, unitId, testAds });
  if (ads.problem) problems.push(`${file}: ${ads.problem}`);
  if (ads.warning) warnings.add(ads.warning);
  console.log(`${file}: version ${version}, ${inside.length} website files, ${owner ? 'signed' : 'NOT signed'}, AdMob app id ${appId ?? 'none'}, ad unit ${unitId ?? 'none'}`);
}

if (problems.length) { for (const p of problems.slice(0, 20)) console.error(`PROBLEM  ${p}`); process.exit(1); }
for (const w of warnings) console.log(w);
console.log('ALL CHECKS PASSED');
