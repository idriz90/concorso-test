import {createHash} from 'node:crypto';
import {readFile, writeFile} from 'node:fs/promises';
import {join, resolve, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';

const [sources, destination] = process.argv.slice(2);
const app = dirname(fileURLToPath(import.meta.url));
if (!sources || !destination || dirname(resolve(destination)) === app) {
  throw new Error('Indica la cartella dei PDF e un file di destinazione fuori dalla cartella della PWA.');
}
const bank = JSON.parse(await readFile(join(app,'questions.json'),'utf8'));
const names = [...new Set(bank.questions.map(question=>question.source.document))];
const documents = await Promise.all(names.map(name=>readFile(join(sources,name))));
const files = documents.map((bytes,index)=>({
  name:names[index],size:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex'),
}));
const header = Buffer.from(JSON.stringify({format:'santanna-pdf-v1',files}));
const length = Buffer.alloc(4);
length.writeUInt32BE(header.length);
await writeFile(destination,Buffer.concat([length,header,...documents]));
console.log(`${files.length} PDF inclusi`);
