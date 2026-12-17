const state={all:[],session:[],index:0,selected:null,answered:false,correct:0,mode:'quick',lastConfig:null,contests:[],currentContest:'santanna'};
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
let stats={attempts:0,correct:0,mistakes:[]};
const sourceNames={
  'Statuto':'Statuto',
  'Codice etico':'Codice etico',
  'Codice di comportamento':'Codice di comportamento',
  'Regolamento Istituto di Management':'Regolamento Istituto di Management',
  'Salute e sicurezza':'Sistema salute e sicurezza',
  'PIAO - Rischi corruttivi e trasparenza':'PIAO · capitolo 2.4'
};

function statsKey(){return `quizStats:${state.currentContest}`;}
function loadStats(){stats=JSON.parse(localStorage.getItem(statsKey())||'{"attempts":0,"correct":0,"mistakes":[]}');}
function saveStats(){localStorage.setItem(statsKey(),JSON.stringify(stats));}
function shuffle(items){return [...items].sort(()=>Math.random()-.5);}
function showView(id){$$('.view').forEach(v=>v.classList.toggle('active',v.id===id));$$('.nav-item').forEach(n=>n.classList.toggle('active',n.dataset.nav===id));$('.bottom-nav').style.display=id==='quizView'?'none':'';scrollTo(0,0);}
function accuracy(){return stats.attempts?Math.round(stats.correct/stats.attempts*100)+'%':'—';}

function renderHome(){
  $('#santannaPackArea').hidden=state.currentContest!=='santanna';
  $('#questionCount').textContent=state.all.length;
  $('#accuracyHome').textContent=accuracy();
  const categories=[...new Set(state.all.map(q=>q.category))];
  const counts=categories.map(category=>({category,label:sourceNames[category]||category,count:state.all.filter(q=>q.category===category).length}));
  $('#sourceCards').innerHTML=counts.map(x=>`<div class="source-card"><span class="source-badge">PDF</span><div class="source-copy"><strong>${x.label}</strong><small>${x.count} quesiti verificati</small></div><span class="coverage">Inclusa</span></div>`).join('');
  $('#categoryList').innerHTML=counts.map(x=>`<button class="category-button" data-category="${x.category}"><span class="source-badge">PDF</span><span class="source-copy"><strong>${x.label}</strong><small>Allenamento senza limite di tempo</small></span><span class="count">${x.count}</span></button>`).join('');
  $$('#categoryList [data-category]').forEach(b=>b.onclick=()=>startQuiz('category',b.dataset.category));
}

function renderContests(){
  $('#contestList').innerHTML=state.contests.map(c=>`<button class="contest-item ${c.id===state.currentContest?'active':''}" data-contest="${c.id}"><strong>${escapeHtml(c.name)}</strong><small>${c.questionCount} quesiti · ${c.sourceCount} PDF</small></button>`).join('');
  $$('#contestList [data-contest]').forEach(b=>b.onclick=()=>selectContest(b.dataset.contest));
}

function closeSidebar(){$('#contestSidebar').classList.remove('open');$('#sidebarBackdrop').classList.remove('show');}

function escapeHtml(value){const d=document.createElement('div');d.textContent=value;return d.innerHTML;}

async function selectContest(id){
  const contest=state.contests.find(c=>c.id===id);if(!contest)return;
  state.currentContest=id;
  state.all=id==='santanna'?window.SANTANNA_QUESTION_BANK.questions:await dbGetQuestions(id);
  state.all=state.all.filter(q=>q.verified);loadStats();renderContests();renderHome();showView('homeView');closeSidebar();
}

function openDb(){return new Promise((resolve,reject)=>{
  const req=indexedDB.open('quizConcorsi',2);
  req.onupgradeneeded=()=>{
    const db=req.result;
    if(!db.objectStoreNames.contains('contests'))db.createObjectStore('contests',{keyPath:'id'});
    if(!db.objectStoreNames.contains('questions'))db.createObjectStore('questions',{keyPath:'contestId'});
    if(!db.objectStoreNames.contains('pdfs'))db.createObjectStore('pdfs',{keyPath:['contestId','document']});
  };
  req.onsuccess=()=>{const db=req.result;db.onversionchange=()=>db.close();resolve(db);};
  req.onerror=()=>reject(req.error);
  req.onblocked=()=>reject(new Error('Chiudi le altre schede di Concorso test e riprova.'));
});}
async function dbGetAllContests(){const db=await openDb();return new Promise((resolve,reject)=>{const req=db.transaction('contests').objectStore('contests').getAll();req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});}
async function dbSaveContest(contest,questions,files){
  const db=await openDb();
  try {
    await new Promise((resolve,reject)=>{
      const tx=db.transaction(['contests','questions','pdfs'],'readwrite');
      tx.oncomplete=resolve;
      tx.onabort=()=>reject(tx.error || new Error('Salvataggio annullato.'));
      tx.objectStore('contests').put(contest);
      tx.objectStore('questions').put({contestId:contest.id,questions});
      for(const file of files)tx.objectStore('pdfs').put({contestId:contest.id,document:file.name,file});
    });
  }finally{db.close();}
}
async function sourceFile(contestId,document,file){
  const db=await openDb();
  try {
    return await new Promise((resolve,reject)=>{
      const tx=db.transaction('pdfs',file?'readwrite':'readonly');
      const store=tx.objectStore('pdfs');
      const request=file?store.put({contestId,document,file}):store.get([contestId,document]);
      tx.oncomplete=()=>resolve(file || request.result?.file);
      tx.onabort=()=>reject(tx.error || new Error('Accesso al PDF annullato.'));
    });
  }finally{db.close();}
}
async function unlockPack(bytes){
  const magic='CQENC001';
  const decoder=new TextDecoder();
  if(decoder.decode(bytes.slice(0,8))!==magic)return bytes;
  if(bytes.byteLength<53)throw new Error('Pacchetto cifrato incompleto.');
  const dialog=$('#packPasswordDialog');
  const field=$('#packPassword');
  field.value='';
  dialog.returnValue='';
  dialog.showModal();
  await new Promise(resolve=>dialog.addEventListener('close',resolve,{once:true}));
  const passphrase=field.value;
  field.value='';
  if(dialog.returnValue!=='unlock')return null;
  const material=await crypto.subtle.importKey('raw',new TextEncoder().encode(passphrase),'PBKDF2',false,['deriveKey']);
  const key=await crypto.subtle.deriveKey({
    name:'PBKDF2',hash:'SHA-256',salt:bytes.slice(8,24),iterations:600000,
  },material,{name:'AES-GCM',length:256},false,['decrypt']);
  try{
    return await crypto.subtle.decrypt({
      name:'AES-GCM',iv:bytes.slice(24,36),additionalData:bytes.slice(0,36),
    },key,bytes.slice(36));
  }catch{
    throw new Error('Passphrase errata o pacchetto cifrato danneggiato.');
  }
}

async function prepareSantannaPack(file,requireEncrypted=false){
  if(file.size<4 || file.size>25*1024*1024)throw new Error('Dimensione del pacchetto non valida.');
  const contents=await file.arrayBuffer();
  if(requireEncrypted && new TextDecoder().decode(contents.slice(0,8))!=='CQENC001'){
    throw new Error('Il file pubblicato non è il pacchetto cifrato previsto.');
  }
  const bytes=await unlockPack(contents);
  if(!bytes)return null;
  if(bytes.byteLength<4)throw new Error('Pacchetto Sant’Anna non valido.');
  const headerSize=new DataView(bytes).getUint32(0);
  if(headerSize<2 || headerSize>16384 || 4+headerSize>=bytes.byteLength)throw new Error('Pacchetto Sant’Anna non valido.');
  const {format,files}=JSON.parse(new TextDecoder().decode(bytes.slice(4,4+headerSize)));
  const expected=new Set(window.SANTANNA_QUESTION_BANK.questions.map(q=>q.source.document));
  if(format!=='santanna-pdf-v1' || !Array.isArray(files) || files.length!==expected.size)throw new Error('Il pacchetto non contiene i sei PDF attesi.');
  let offset=4+headerSize;
  const records=[];
  for(const entry of files){
    const {name,size,sha256}=entry;
    if(!expected.delete(name) || !Number.isSafeInteger(size) || size<5 || offset+size>bytes.byteLength)throw new Error('Elenco PDF non valido.');
    const content=bytes.slice(offset,offset+size);
    const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',content)),byte=>byte.toString(16).padStart(2,'0')).join('');
    if(hash!==sha256 || new TextDecoder().decode(content.slice(0,5))!=='%PDF-')throw new Error('Il pacchetto è danneggiato.');
    records.push({contestId:'santanna',document:name,file:new Blob([content],{type:'application/pdf'})});
    offset+=size;
  }
  if(expected.size || offset!==bytes.byteLength)throw new Error('Il pacchetto è incompleto o contiene dati inattesi.');
  return records;
}

async function saveSantannaPack(records){
  const db=await openDb();
  try{
    await new Promise((resolve,reject)=>{
      const tx=db.transaction('pdfs','readwrite');
      tx.oncomplete=resolve;
      tx.onabort=()=>reject(tx.error || new Error('Salvataggio dei PDF non riuscito.'));
      for(const record of records)tx.objectStore('pdfs').put(record);
    });
  }finally{db.close();}
  return records.length;
}
async function dbGetQuestions(id){const db=await openDb();return new Promise((resolve,reject)=>{const req=db.transaction('questions').objectStore('questions').get(id);req.onsuccess=()=>resolve(req.result?.questions||[]);req.onerror=()=>reject(req.error);});}

function makeId(){return `contest-${Date.now()}-${Math.random().toString(16).slice(2)}`;}
function cleanLine(text){return text.replace(/\s+/g,' ').trim();}
function sample(items,count){const a=[...items];for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a.slice(0,count);}

async function extractPdf(file,pdfjs){
  const bytes=new Uint8Array(await file.arrayBuffer());const task=pdfjs.getDocument({data:bytes,isEvalSupported:false});const pages=[];
  try{
  const pdf=await task.promise;
  for(let pageNumber=1;pageNumber<=pdf.numPages;pageNumber++){
    const page=await pdf.getPage(pageNumber);const content=await page.getTextContent();let lines=[],current=[],lastY=null;
    for(const item of content.items){const y=Math.round(item.transform?.[5]||0);if(lastY!==null&&Math.abs(y-lastY)>2&&current.length){lines.push(cleanLine(current.join(' ')));current=[];}current.push(item.str);lastY=y;}if(current.length)lines.push(cleanLine(current.join(' ')));pages.push({page:pageNumber,lines:lines.filter(Boolean)});
  }
  return {filename:file.name,pages};
  }finally{await task.destroy();}
}

function buildQuestions(documents,contestId){
  const numbers = ['zero','uno','due','tre','quattro','cinque','sei','sette','otto','nove','dieci'];
  const rules = [
    { pattern: /^(?:\d+[.)] )?([^,:;.!?]{4,90}?) dur(?:a|ano) in carica (\d{1,2}|un|uno|due|tre|quattro|cinque|sei|sette|otto|nove|dieci) (anni|anno|mesi|mese)[.]$/i,
      question: subject => `Qual è la durata del mandato indicata per «${subject}»?`, topic: 'Durata del mandato' },
    { pattern: /^(?:\d+[.)] )?([^,:;.!?]{4,90}?) (?:è composto|è composta|sono composti|sono composte) da (\d{1,2}|un|uno|due|tre|quattro|cinque|sei|sette|otto|nove|dieci) (componenti|componente|membri|membro)[.]$/i,
      question: subject => `Quante persone compongono «${subject}»?`, topic: 'Composizione degli organi' },
  ];
  const questions = [];
  for (const doc of documents) {
    const candidates = new Map();
    for (const page of doc.pages) {
      for (const line of page.lines) {
        for (const rule of rules) {
          const match = line.match(rule.pattern);
          if (!match) continue;
          const [, subject, amount, unit] = match;
          if (/^(?:esso|essa|essi|esse|il suddetto|la suddetta|i soggetti|quest[oaie]|tale|tali)\b/i.test(subject)) continue;
          const value = /^\d+$/.test(amount) ? Number(amount) : amount.toLowerCase() === 'un' ? 1 : numbers.indexOf(amount.toLowerCase());
          if (value < 1) continue;
          const key = `${rule.topic}:${subject.toLowerCase()}`;
          const previous = candidates.get(key);
          if (previous) {
            previous.ambiguous = true;
            continue;
          }
          const isYears = /^ann/i.test(unit);
          const isMonths = /^mes/i.test(unit);
          const label = n => `${n} ${isYears ? (n === 1 ? 'anno' : 'anni') : isMonths ? (n === 1 ? 'mese' : 'mesi') : (n === 1 ? 'persona' : 'persone')}`;
          const options = sample(Array.from({length: 4}, (_, i) => label(Math.max(1, value - 1) + i)), 4);
          candidates.set(key, {
            type: 'knowledge', macro: 'Fonti importate', category: doc.filename.replace(/\.pdf$/i, ''),
            subcategory: rule.topic, question: rule.question(subject), options,
            correctIndex: options.indexOf(label(value)),
            explanation: 'Il valore è indicato nel passaggio originale.',
            source: {document: doc.filename, page: page.page, line}, verified: true,
          });
        }
      }
    }
    for (const {ambiguous, ...question} of candidates.values()) {
      if (!ambiguous) questions.push({...question, id: `${contestId}-logica-${questions.length + 1}`});
    }
  }
  return questions;
}

async function importContest(event){
  event.preventDefault();const name=$('#contestName').value.trim(),files=[...$('#contestFiles').files];if(!name||!files.length)return;
  const progress=$('#importProgress');progress.hidden=false;$('#contestForm .action-button').disabled=true;
  try{if(new Set(files.map(file=>file.name)).size!==files.length)throw new Error('Rinomina i PDF con lo stesso nome.');const pdfjs=await loadPdfJs();const documents=[];for(const file of files)documents.push(await extractPdf(file,pdfjs));const id=makeId(),questions=buildQuestions(documents,id);if(!questions.length)throw new Error('Nessuna domanda verificabile trovata in questi PDF.');const contest={id,name,questionCount:questions.length,sourceCount:files.length,createdAt:new Date().toISOString()};await dbSaveContest(contest,questions,files);state.contests.push(contest);$('#contestDialog').close();$('#contestForm').reset();await selectContest(id);}catch(error){alert(`Importazione non riuscita: ${error.message}`);}finally{progress.hidden=true;$('#contestForm .action-button').disabled=false;}
}

function startQuiz(mode,category=null){
  let pool=[...state.all];
  let count=10;
  if(mode==='exam')count=30;
  if(mode==='category'){pool=pool.filter(q=>q.category===category);count=Math.min(30,pool.length);}
  if(mode==='mistakes'){pool=pool.filter(q=>stats.mistakes.includes(q.id));count=Math.min(20,pool.length);if(!pool.length){alert('Non ci sono ancora errori da ripassare.');return;}}
  state.session=shuffle(pool).slice(0,count);state.index=0;state.correct=0;state.mode=mode;state.lastConfig={mode,category};
  $('#quizModeLabel').textContent=mode==='exam'?'Simulazione':mode==='mistakes'?'Ripasso errori':mode==='category'?sourceNames[category]:'Test rapido';
  $('#totalNumber').textContent=state.session.length;showView('quizView');renderQuestion();
}

function renderQuestion(){
  const q=state.session[state.index];state.selected=null;state.answered=false;
  $('#currentNumber').textContent=state.index+1;$('#progressBar').style.width=`${state.index/state.session.length*100}%`;
  $('#categoryTag').textContent=sourceNames[q.category]||q.category;$('#sectionTag').textContent=q.subcategory.slice(0,55);
  $('#questionText').textContent=q.question;$('#feedback').hidden=true;$('#feedback').textContent='';
  $('#nextButton').disabled=true;$('#nextButton').textContent='Conferma risposta';
  $('#options').innerHTML=q.options.map((o,i)=>`<button class="option" data-index="${i}"><span class="option-letter">${String.fromCharCode(65+i)}</span><span>${o}</span></button>`).join('');
  $$('.option').forEach(btn=>btn.onclick=()=>selectOption(Number(btn.dataset.index)));
}

function selectOption(index){
  if(state.answered)return;state.selected=index;$$('.option').forEach((b,i)=>b.classList.toggle('selected',i===index));$('#nextButton').disabled=false;
}

function confirmOrNext(){
  if(state.answered){if(state.index<state.session.length-1){state.index++;renderQuestion();}else finishQuiz();return;}
  if(state.selected===null)return;
  const q=state.session[state.index],ok=state.selected===q.correctIndex;state.answered=true;stats.attempts++;
  if(ok){state.correct++;stats.correct++;stats.mistakes=stats.mistakes.filter(id=>id!==q.id);}else if(!stats.mistakes.includes(q.id))stats.mistakes.push(q.id);
  saveStats();$$('.option').forEach((b,i)=>{b.disabled=true;if(i===q.correctIndex)b.classList.add('correct');if(i===state.selected&&!ok)b.classList.add('wrong');});
  $('#feedback').hidden=false;$('#feedback').textContent=ok?'✓ Risposta corretta.':'✕ Risposta errata. La risposta corretta è evidenziata.';
  $('#nextButton').textContent=state.index===state.session.length-1?'Vedi risultato':'Prossima domanda';
}

async function loadPdfJs(){
  const pdfjs=await import('./vendor/pdfjs/pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc=new URL('./vendor/pdfjs/pdf.worker.min.mjs',location.href).href;
  return pdfjs;
}

function citationItems(items,quote){
  const normalise=text=>text.normalize('NFKC').replace(/[’‘]/g,"'").replace(/\s+/g,'').toLowerCase();
  let text='';
  const spans=[];
  for(const item of items){
    if(!item.str || !item.transform)continue;
    const start=text.length;
    text+=normalise(item.str);
    if(text.length>start)spans.push({start,end:text.length,item});
  }
  const parts=quote.split('\n').map(normalise).filter(Boolean);
  const found=new Set();
  for(const part of parts){
    const start=text.indexOf(part);
    if(start===-1 || text.indexOf(part,start+1)!==-1)continue;
    const end=start+part.length;
    for(const span of spans)if(span.start>=start && span.end<=end)found.add(span.item);
  }
  return [...found];
}

let sourceRequest=0;
async function showSource(){
  const q=state.session[state.index];
  if(!q)return;
  const contestId=state.currentContest;
  const source=q.source;
  const dialog=$('#sourceDialog');
  const status=$('#pdfStatus');
  const picker=$('#sourcePdfInput');
  const box=$('#pdfViewport');
  $('#sourceDocument').textContent=source.document;
  $('#sourcePage').textContent=`Pagina PDF ${source.page}`;
  $('#sourceLine').textContent=source.line;
  picker.value='';
  picker.disabled=false;
  box.hidden=true;
  box.replaceChildren();
  $('#attachPdf').hidden=true;
  status.textContent='Apertura della pagina…';
  dialog.showModal();
  dialog.scrollTop=0;
  const request=++sourceRequest;
  const current=()=>dialog.open && request===sourceRequest;

  async function render(file,attach=false){
    const pdfjs=await loadPdfJs();
    const task=pdfjs.getDocument({data:new Uint8Array(await file.arrayBuffer()),isEvalSupported:false});
    try {
      const pdf=await task.promise;
      const page=await pdf.getPage(source.page);
      const {items}=await page.getTextContent();
      const matches=citationItems(items,source.line).filter(item=>Math.abs(item.transform[1])<.01 && item.width>0);
      if(attach && !matches.length && file.name!==source.document)throw new Error('Seleziona il PDF originale indicato sopra.');
      if(!current())return;
      const view=page.getViewport({scale:1});
      const viewport=page.getViewport({scale:Math.min(3,1400/view.width)});
      const canvas=document.createElement('canvas');
      canvas.setAttribute('aria-label','Pagina originale del PDF');
      canvas.width=Math.ceil(viewport.width);
      canvas.height=Math.ceil(viewport.height);
      const context=canvas.getContext('2d');
      await page.render({canvasContext:context,viewport}).promise;
      context.globalCompositeOperation='multiply';
      context.fillStyle='rgba(255, 227, 41, 0.6)';
      let firstHighlight=viewport.height;
      for(const item of matches){
        const [,,,,x,y]=item.transform;
        const height=Math.abs(item.height)||Math.abs(item.transform[3]);
        const highlight=viewport.convertToViewportRectangle([
          x,y-height*.18,x+item.width,y+height*.82,
        ]);
        const left=Math.min(highlight[0],highlight[2]);
        const top=Math.min(highlight[1],highlight[3]);
        firstHighlight=Math.min(firstHighlight,top);
        context.fillRect(left,top,Math.abs(highlight[2]-highlight[0]),Math.abs(highlight[3]-highlight[1]));
      }
      context.globalCompositeOperation='source-over';
      if(!current())return;
      if(attach)await sourceFile(contestId,source.document,file);
      if(!current())return;
      box.replaceChildren(canvas);
      box.hidden=false;
      box.scrollTop=matches.length?Math.max(0,firstHighlight*canvas.clientHeight/canvas.height-box.clientHeight/3):0;
      $('#attachPdf').hidden=true;
      status.textContent=matches.length?'':'Pagina originale disponibile. Consulta la citazione sotto la pagina per individuare il passaggio.';
    } finally {await task.destroy();}
  }

  picker.onchange=async()=>{
    const file=picker.files[0];
    if(!file || !current())return;
    picker.disabled=true;
    try{await render(file,true);}
    catch(error){if(current())status.textContent=error.message;}
    finally{if(current()){picker.disabled=false;picker.value='';}}
  };
  try{
    const file=await sourceFile(contestId,source.document);
    if(!current())return;
    if(file){await render(file);return;}
    status.textContent='Collega il PDF una volta per vedere la pagina anche offline.';
    $('#attachPdf').hidden=false;
  }catch(error){
    if(!current())return;
    status.textContent=`Pagina non disponibile. ${error.message}`;
    $('#attachPdf').hidden=false;
  }
}

function finishQuiz(){
  const percent=Math.round(state.correct/state.session.length*100);$('#resultPercent').textContent=percent+'%';$('#resultRing').style.background=`conic-gradient(var(--red) ${percent}%,#dfe5e8 ${percent}%)`;
  $('#resultTitle').textContent=percent>=80?'Ottimo lavoro':percent>=60?'Buona base':'Continua il ripasso';$('#resultCopy').textContent=`${state.correct} risposte corrette su ${state.session.length}. Precisione complessiva: ${accuracy()}.`;renderHome();showView('resultView');
}

async function init(){
  const data=window.SANTANNA_QUESTION_BANK;
  if(!data)throw new Error('Banca dati locale non disponibile.');
  state.all=data.questions.filter(q=>q.verified);loadStats();
  const saved=await dbGetAllContests();state.contests=[{id:'santanna',name:"Sant'Anna · Funzionario",questionCount:state.all.length,sourceCount:6},...saved];renderContests();renderHome();
  if(location.protocol!=='file:'&&'serviceWorker'in navigator&&!navigator.serviceWorker.controller){
    await navigator.serviceWorker.register('./sw.js',{updateViaCache:'all'});
  }
}

let onlineMode=false;
function toggleOnline(){
  onlineMode=!onlineMode;
  const button=$('#networkButton');
  button.textContent=onlineMode?'Online':'Offline';
  button.setAttribute('aria-pressed',String(onlineMode));
  button.classList.toggle('online',onlineMode);
  $('#updateStatus').hidden=true;
}

async function checkUpdates(){
  const button = $('#updateButton');
  const status = $('#updateStatus');
  const worker = navigator.serviceWorker?.controller;
  status.hidden = false;
  if(!onlineMode){
    status.textContent='Prima rendi Online l’app dal tasto Offline.';
    return;
  }
  if (!worker) {
    status.textContent = 'App offline in preparazione. Riaprila e riprova.';
    return;
  }
  button.disabled = true;
  $('#networkButton').disabled=true;
  status.textContent = 'Controllo della versione pubblicata…';
  const channel = new MessageChannel();
  let timeout;
  try {
    const result = await new Promise((resolve, reject) => {
      timeout = setTimeout(() => reject(new Error('Il controllo impiega più del previsto. Riprova tra poco.')), 120000);
      channel.port1.onmessage = event => resolve(event.data);
      worker.postMessage({type: 'CHECK_UPDATE'}, [channel.port2]);
    });
    if (result.error) throw new Error(result.error);
    if (result.changed) {
      status.textContent = 'Aggiornamento pronto. Riapri l’app quando hai terminato il quiz.';
    } else {
      status.textContent = 'Hai già la versione più recente.';
    }
  } catch (error) {
    status.textContent = `Controllo non riuscito. ${error.message}`;
  } finally {
    clearTimeout(timeout);
    channel.port1.close();
    button.disabled = false;
    $('#networkButton').disabled=false;
  }
}

$$('[data-mode]').forEach(b=>b.onclick=()=>b.dataset.mode==='category'?showView('categoryView'):startQuiz(b.dataset.mode));
$$('[data-nav]').forEach(b=>b.onclick=()=>showView(b.dataset.nav));$$('[data-back]').forEach(b=>b.onclick=()=>showView('homeView'));
$('#nextButton').onclick=confirmOrNext;$('#infoButton').onclick=showSource;$('#closeQuiz').onclick=()=>showView('homeView');
$('#retryButton').onclick=()=>startQuiz(state.lastConfig.mode,state.lastConfig.category);$('#homeButton').onclick=()=>showView('homeView');
$('#themeButton').onclick=()=>{document.body.classList.toggle('dark');localStorage.setItem('santannaTheme',document.body.classList.contains('dark')?'dark':'light');};
if(localStorage.getItem('santannaTheme')==='dark')document.body.classList.add('dark');
$('#addContestButton').onclick=()=>{closeSidebar();$('#contestDialog').showModal();};
$('#closeContestDialog').onclick=()=>$('#contestDialog').close();$('#contestForm').onsubmit=importContest;
$('#sidebarToggle').onclick=()=>{const open=!$('#contestSidebar').classList.contains('open');$('#contestSidebar').classList.toggle('open',open);$('#sidebarBackdrop').classList.toggle('show',open);};
$('#sidebarBackdrop').onclick=closeSidebar;
$('#updateButton').onclick=checkUpdates;
$('#networkButton').onclick=toggleOnline;
const santannaPackUrl='https://raw.githubusercontent.com/idriz90/concorso-test/main/SantAnna-fonti-cifrato.concorso';
let pendingSantannaPack=null;
function setPackBusy(busy){
  for(const id of ['santannaDownloadButton','santannaPackButton','santannaSaveButton']){
    $('#'+id).disabled=busy;
  }
}
async function stageSantannaPack(getFile,download=false){
  const status=$('#santannaPackStatus');
  if(download&&!onlineMode){
    status.textContent='Prima rendi Online l’app dal tasto Offline.';
    return;
  }
  setPackBusy(true);
  pendingSantannaPack=null;
  $('#santannaSaveButton').hidden=true;
  status.textContent=download?'Download del pacchetto cifrato…':'Verifica del pacchetto…';
  try{
    const file=await getFile();
    status.textContent='Sblocco e verifica del pacchetto…';
    pendingSantannaPack=await prepareSantannaPack(file,download);
    if(pendingSantannaPack){
      $('#santannaSaveButton').hidden=false;
      status.textContent=`${pendingSantannaPack.length} PDF pronti. Tocca «Importa nell’app» per salvarli sul telefono.`;
    }else status.textContent='Sblocco annullato.';
  }catch(error){status.textContent=`Pacchetto non disponibile. ${error.message}`;}
  finally{setPackBusy(false);}
}
$('#santannaDownloadButton').onclick=()=>stageSantannaPack(async()=>{
  const controller=new AbortController();
  const timeout=setTimeout(()=>controller.abort(),90000);
  try{
    const response=await fetch(santannaPackUrl,{cache:'no-store',credentials:'omit',redirect:'error',signal:controller.signal});
    if(response.status===404)throw new Error('Verifica che SantAnna-fonti-cifrato.concorso sia nella cartella principale del ramo main.');
    if(!response.ok)throw new Error(`Download non riuscito (HTTP ${response.status}).`);
    return await response.blob();
  }finally{clearTimeout(timeout);}
},true);
$('#santannaPackButton').onclick=()=>$('#santannaPackInput').click();
$('#santannaPackInput').onchange=async event=>{
  const input=event.currentTarget;
  const file=input.files[0];
  if(!file)return;
  try{await stageSantannaPack(()=>file);}
  finally{input.value='';}
};
$('#santannaSaveButton').onclick=async()=>{
  if(!pendingSantannaPack)return;
  const status=$('#santannaPackStatus');
  setPackBusy(true);
  try{
    const count=await saveSantannaPack(pendingSantannaPack);
    pendingSantannaPack=null;
    $('#santannaSaveButton').hidden=true;
    status.textContent=`${count} PDF Sant’Anna disponibili offline.`;
  }catch(error){status.textContent=`Salvataggio non riuscito. ${error.message}`;}
  finally{setPackBusy(false);}
};
init().catch(err=>{document.body.innerHTML=`<main><h1>Errore di caricamento</h1><p>${err.message}</p></main>`;});
