import { copyFile, cp, mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const source = resolve(projectRoot, 'node_modules/lucide/dist/umd/lucide.min.js');
const destination = resolve(projectRoot, 'www/admin/vendor/lucide.min.js');
const licenseSource = resolve(projectRoot, 'node_modules/lucide/LICENSE');
const licenseDestination = resolve(projectRoot, 'www/admin/vendor/LUCIDE-LICENSE');
const output = resolve(projectRoot, 'dist');

await mkdir(dirname(destination), { recursive: true });
await copyFile(source, destination);
await copyFile(licenseSource, licenseDestination);

// Netlify currently serves the root-level customer site. Keep that site intact
// and include the www admin app in a clean, explicit deploy directory.
await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
for (const file of ['index.html', 'script.js', 'styles.css', 'IMG-20261219-WA0002.jpg']) {
	await cp(resolve(projectRoot, file), resolve(output, file));
}
await cp(resolve(projectRoot, 'assets'), resolve(output, 'assets'), { recursive: true });
await cp(resolve(projectRoot, 'www/admin'), resolve(output, 'admin'), { recursive: true });
await cp(resolve(projectRoot, 'www/supabase.js'), resolve(output, 'supabase.js'));
await writeFile(resolve(output, '_redirects'), [
	'/admin/dashboard  /admin/dashboard.html  200!',
	'/admin/dashboard/  /admin/dashboard.html  200!',
	'/admin  /admin/index.html  200!',
	'/admin/  /admin/index.html  200!',
	'/admin/login  /admin/index.html  200!',
	''
].join('\n'), 'utf8');

console.log('Prepared a safe Netlify deploy directory with the customer site and /admin pages.');
