/** 把网页放进鸿蒙工程。之后用 DevEco Studio 打开 native/harmony 编译运行。 */
import { cp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { buildNumber, buildPages, root, version } from './common.mjs';

const project = join(root, 'native/harmony');
const pages = join(project, 'entry/src/main/resources/rawfile/web');
const settings = join(project, 'AppScope/app.json5');

buildPages();
await rm(pages, { recursive: true, force: true });
await cp(join(root, 'dist'), pages, { recursive: true });

const text = await readFile(settings, 'utf8');
await writeFile(settings, text
  .replace(/"versionCode": \d+/, `"versionCode": ${buildNumber}`)
  .replace(/"versionName": "[^"]*"/, `"versionName": "${version}"`));
console.log(`完成。请用 DevEco Studio 打开 ${project}`);
