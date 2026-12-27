import { cpSync, rmSync } from 'node:fs';
rmSync('dist', { recursive: true, force: true });
cpSync('public', 'dist', { recursive: true });
// Preview deployments never receive production credentials or call the records endpoint.
if (process.env.VERCEL_ENV === 'preview') {
    const {readFileSync,writeFileSync}=await import('node:fs')
    const client=readFileSync('public/app.js','utf8').replace('const preview = false','const preview = true')
    writeFileSync('dist/app.js',client+'\n'+readFileSync('scripts/seed.txt','utf8'))
}
