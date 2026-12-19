import {readFileSync,writeFileSync} from 'node:fs';
const read=name=>readFileSync(new URL('../node_modules/simple-liquid-glass/'+name,import.meta.url),'utf8');
const code='/*! simple-liquid-glass 6.0.0\n'+read('LICENSE')+'\n'+read('THIRD_PARTY_NOTICES.md')+'\n*/\n'+read('dist/webgl.esm.js').split('//# sourceMappingURL=')[0];
const file=new URL('../ui/slg-webgl.js',import.meta.url);
if(process.argv.includes('--check')){
  if(readFileSync(file,'utf8')!==code)throw Error('Run node scripts/sync-glass.mjs');
}else writeFileSync(file,code);
