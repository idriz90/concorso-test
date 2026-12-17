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

function openDb(){return new Promise((resolve,reject)=>{const req=indexedDB.open('quizConcorsi',1);req.onupgradeneeded=()=>{const db=req.result;if(!db.objectStoreNames.contains('contests'))db.createObjectStore('contests',{keyPath:'id'});if(!db.objectStoreNames.contains('questions'))db.createObjectStore('questions',{keyPath:'contestId'});};req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});}
async function dbGetAllContests(){const db=await openDb();return new Promise((resolve,reject)=>{const req=db.transaction('contests').objectStore('contests').getAll();req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});}
async function dbSaveContest(contest,questions){const db=await openDb();await new Promise((resolve,reject)=>{const tx=db.transaction(['contests','questions'],'readwrite');tx.objectStore('contests').put(contest);tx.objectStore('questions').put({contestId:contest.id,questions});tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);});}
async function dbGetQuestions(id){const db=await openDb();return new Promise((resolve,reject)=>{const req=db.transaction('questions').objectStore('questions').get(id);req.onsuccess=()=>resolve(req.result?.questions||[]);req.onerror=()=>reject(req.error);});}

function makeId(){return `contest-${Date.now()}-${Math.random().toString(16).slice(2)}`;}
function cleanLine(text){return text.replace(/\s+/g,' ').trim();}
function sample(items,count){const a=[...items];for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a.slice(0,count);}

async function extractPdf(file,pdfjs){
  const bytes=new Uint8Array(await file.arrayBuffer());const pdf=await pdfjs.getDocument({data:bytes}).promise;const pages=[];
  for(let pageNumber=1;pageNumber<=pdf.numPages;pageNumber++){
    const page=await pdf.getPage(pageNumber);const content=await page.getTextContent();let lines=[],current=[],lastY=null;
    for(const item of content.items){const y=Math.round(item.transform?.[5]||0);if(lastY!==null&&Math.abs(y-lastY)>2&&current.length){lines.push(cleanLine(current.join(' ')));current=[];}current.push(item.str);lastY=y;}if(current.length)lines.push(cleanLine(current.join(' ')));pages.push({page:pageNumber,lines:lines.filter(Boolean)});
  }
  return {filename:file.name,pages};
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
  try{const pdfjs=await import('./vendor/pdfjs/pdf.min.mjs');pdfjs.GlobalWorkerOptions.workerSrc='./vendor/pdfjs/pdf.worker.min.mjs';const documents=[];for(const file of files)documents.push(await extractPdf(file,pdfjs));const id=makeId(),questions=buildQuestions(documents,id);if(!questions.length)throw new Error('Nessun testo utilizzabile trovato. Il PDF potrebbe essere una scansione.');const contest={id,name,questionCount:questions.length,sourceCount:files.length,createdAt:new Date().toISOString()};await dbSaveContest(contest,questions);state.contests.push(contest);$('#contestDialog').close();$('#contestForm').reset();await selectContest(id);}catch(error){alert(`Importazione non riuscita: ${error.message}`);}finally{progress.hidden=true;$('#contestForm .action-button').disabled=false;}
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
  $('#feedback').hidden=false;$('#feedback').innerHTML=ok?'✓ <strong>Risposta corretta.</strong> Apri “i” per verificare la riga originale.':'✕ <strong>Risposta errata.</strong> La risposta corretta è evidenziata. Apri “i” per la fonte.';
  $('#nextButton').textContent=state.index===state.session.length-1?'Vedi risultato':'Prossima domanda';
}

function showSource(){
  const q=state.session[state.index];if(!q)return;$('#sourceDocument').textContent=q.source.document;$('#sourcePage').textContent=`Pagina PDF ${q.source.page}`;$('#sourceLine').textContent=q.source.line;$('#sourceDialog').showModal();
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

async function checkUpdates(){
  const button = $('#updateButton');
  const status = $('#updateStatus');
  const worker = navigator.serviceWorker?.controller;
  status.hidden = false;
  if (!worker) {
    status.textContent = 'App offline in preparazione. Riaprila e riprova.';
    return;
  }
  button.disabled = true;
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
init().catch(err=>{document.body.innerHTML=`<main><h1>Errore di caricamento</h1><p>${err.message}</p></main>`;});
