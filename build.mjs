// Builds the web app into www/ (used by both Firebase Hosting and the Android app).
import {build} from 'esbuild';
import {cpSync,mkdirSync,rmSync} from 'node:fs';
rmSync('www',{recursive:true,force:true});mkdirSync('www');
for(const f of ['index.html','manifest.webmanifest','sw.js','icon-192.png','icon-512.png'])cpSync('src/'+f,'www/'+f);
mkdirSync('www/poker');cpSync('src/poker/index.html','www/poker/index.html');
await build({entryPoints:['src/app.js'],bundle:true,format:'esm',target:'es2020',minify:true,outfile:'www/app.js'});
await build({entryPoints:['src/poker/app.js'],bundle:true,format:'esm',target:'es2020',minify:true,outfile:'www/poker/app.js'});
console.log('Built www/');
