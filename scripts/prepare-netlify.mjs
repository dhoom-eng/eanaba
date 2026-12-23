import { copyFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const source = resolve(projectRoot, 'node_modules/lucide/dist/umd/lucide.min.js');
const destination = resolve(projectRoot, 'www/admin/vendor/lucide.min.js');
const licenseSource = resolve(projectRoot, 'node_modules/lucide/LICENSE');
const licenseDestination = resolve(projectRoot, 'www/admin/vendor/LUCIDE-LICENSE');

await mkdir(dirname(destination), { recursive: true });
await copyFile(source, destination);
await copyFile(licenseSource, licenseDestination);
console.log('Prepared local Lucide icons for the static Netlify publish directory.');
