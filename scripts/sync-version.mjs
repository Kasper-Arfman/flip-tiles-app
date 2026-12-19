// The app's version, in one place: "version" in package.json (e.g. "1.2.3"). This writes it into
// the native projects, where the stores read it (run by `npm run sync`, so by `npm run android`,
// `npm run ios` and `npm run release`):
//   Android  android/app/build.gradle   versionName "1.2.3", versionCode (the build number)
//   iOS      the Xcode project          MARKETING_VERSION 1.2.3, CURRENT_PROJECT_VERSION (its build number)
// Two numbers: the version, which players see and you choose (it changes when you release), and
// the build number, which the stores compare: every upload needs a higher one than the last. On
// GitHub the build number comes from the workflow's run, so the same version can be uploaded as
// often as needed (tests, then the release) and players only ever see the version you released:
//   Android  ANDROID_RUN (the run's number, e.g. 15) -> versionCode 20000 + 15 = 20015. Every run
//            of the workflow has a higher number, test or release. (20000: above the codes of the
//            versions before, which were 10000 x major + 100 x minor + patch: 1.1.2 was 10102.)
//   iOS      IOS_BUILD (the run, e.g. "12.1") after the version's code: 10203.12.1.
// Built on this computer (no run): the old code, 10000 x major + 100 x minor + patch (for builds
// you try in Android Studio or Xcode; an upload goes through GitHub).
import { readFileSync, writeFileSync } from "node:fs";

const version = JSON.parse(readFileSync("package.json", "utf8")).version;
const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
if (!match) throw new Error(`package.json: version "${version}" must be three numbers, like 1.2.3`);
const [major, minor, patch] = match.slice(1).map(Number);
if (minor > 99 || patch > 99) throw new Error(`version ${version}: minor and patch go up to 99`);
const code = major * 10000 + minor * 100 + patch;

const run = process.env.IOS_BUILD;
if (run && !/^\d+\.\d+$/.test(run)) throw new Error(`IOS_BUILD "${run}" must be two numbers, like 12.1`);
const iosCode = run ? `${code}.${run}` : String(code);

const androidRun = process.env.ANDROID_RUN;
if (androidRun && !/^\d+$/.test(androidRun)) throw new Error(`ANDROID_RUN "${androidRun}" must be a number, like 15`);
const androidCode = androidRun ? 20000 + Number(androidRun) : code;

const edit = (file, changes) => {
  let text = readFileSync(file, "utf8");
  for (const [pattern, replacement] of changes) {
    if (!pattern.test(text)) throw new Error(`${file}: ${pattern} not found`);
    text = text.replace(pattern, replacement);
  }
  writeFileSync(file, text);
};

// A build pointed at the test server (VITE_SERVER_URL, the test branch's builds:
// docs/developer/testing/test-branch.md) is named "1.2.3-test.15" on Android, with the run's
// number (ANDROID_RUN), so Google Play shows it as a test build and each test build has a name of
// its own, ending in the same number as its build number (20015). The home screen shows the same
// name (vite.config.ts). (Only the name: the code must stay a number, and iOS wants numbers only.)
const testBuild = Boolean(process.env.VITE_SERVER_URL);
const testName = testBuild ? `-test${androidRun ? `.${androidRun}` : ""}` : "";
edit("android/app/build.gradle", [
  [/versionCode \d+/, `versionCode ${androidCode}`],
  [/versionName "[^"]*"/, `versionName "${version}${testName}"`],
]);
edit("ios/App/App.xcodeproj/project.pbxproj", [
  [/MARKETING_VERSION = [^;]+;/g, `MARKETING_VERSION = ${version};`],
  [/CURRENT_PROJECT_VERSION = [^;]+;/g, `CURRENT_PROJECT_VERSION = ${iosCode};`],
]);
console.log(`Version ${version}${testName} (Android build ${androidCode}, iOS ${iosCode}) written to Android and iOS`);
