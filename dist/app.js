import {defaults,exercises,dayKey,validSettings,signature,plan,proposal,eligible,fresh,dailyExerciseProgress,validExerciseOrder,remainingExerciseIds,preparationSeconds,exerciseLog,mergeExerciseHistory,sessionCompletionDate} from './model.js';
import {parseBackup,mergeHistory,restoreDraft,estimatedSeconds,formatDuration} from './storage.js';
import {SoundPlayer} from './sound.js';
import {BadgeController} from './badge.js';
import {poseAssets,exercisePose,poseOptions,allPoses} from './poses.js';
const $=s=>document.querySelector(s), app=$('#app'),KEY='rehab-johan-v1';let state=fresh(),session=null,timer=null,deadline=0,remaining=0,running=false,lock=null,current='home',cancelPrompt=false,unreadStorage=null;
const DRAFT_KEY=KEY+'-pass';
let completed=null,savedDraft=null,unreadDraft=null,elapsedMs=0,activeSince=null,passPaused=false,importPreview=null,importRead=0;
let duration=0,lastSecond=-1;
let soundState='idle',soundTestMessage='',soundTesting=false,audioPreparing=false,soundAction=0,soundTestAction=0,soundPreferenceAction=0;
const sounds=new SoundPlayer({onState:status=>{soundState=status;if(['blocked','unsupported'].includes(status))soundTestMessage='';updateSoundUI()}});
const BADGE_KEY=KEY+'-icon-badge';
let badgeEnabled=false,badgePreferenceError=false;
try{badgeEnabled=localStorage.getItem(BADGE_KEY)==='true'}catch{}
const iconBadge=new BadgeController({enabled:badgeEnabled,
  installed:()=>navigator.standalone===true||globalThis.matchMedia?.('(display-mode: standalone)').matches===true,
  save:enabled=>{try{localStorage.setItem(BADGE_KEY,String(enabled));badgePreferenceError=false}catch{badgePreferenceError=true}},
  onChange:()=>updateBadgeUI()});
function badgeStatusText(){
  if(badgePreferenceError)return 'Valet kunde inte sparas på enheten. Försök igen.';
  return {install:'Lägg Rehab på hemskärmen och öppna appen därifrån för att aktivera siffran.',
    unsupported:'Den här versionen stöder inte siffran på appikonen. På iPhone behövs iOS 16.4 eller senare och appen på hemskärmen.',
    requesting:'Väntar på ditt val i iPhones notisfråga…',
    denied:'Notiser är blockerade. Tillåt notiser och brickor för Rehab i iPhones inställningar och försök igen.',
    enabled:'Siffran på appikonen är aktiverad. Kontrollera att Brickor är på i iPhones notisinställningar om den inte syns.',
    disabled:'iPhone kräver tillåtelse för notiser för att visa siffran. Appen skickar inga påminnelser.',
    error:'Siffran kunde inte uppdateras. Försök igen; dagsräknaren i appen fungerar ändå.'}[iconBadge.status];
}
function badgePanel(){return `<section class="card"><h2>Siffra på appikonen</h2><p>Visa antalet övningar som är kvar i dag på Rehab-ikonen på hemskärmen.</p><p id="badge-status" class="note" role="status">${badgeStatusText()}</p><div class="actions">${button('enable-badge','Aktivera siffran','primary')}${button('disable-badge','Stäng av')}</div><p class="note">Siffran uppdateras när du öppnar appen och tränar. Den tas bort när alla övningar är klara. Vid en ny dag uppdateras den nästa gång du öppnar appen.</p></section>`}
function updateBadgeUI(){
  const status=$('#badge-status'),enable=$('#enable-badge'),disable=$('#disable-badge');
  if(status)status.textContent=badgeStatusText();
  if(enable){enable.disabled=['install','unsupported','requesting','enabled'].includes(iconBadge.status);enable.textContent=iconBadge.status==='enabled'?'Siffran är aktiverad':iconBadge.status==='error'?'Försök igen':'Aktivera siffran'}
  if(disable){disable.hidden=!iconBadge.enabled;disable.disabled=iconBadge.requesting}
}
function bindBadgeControls(){
  if($('#enable-badge'))$('#enable-badge').onclick=()=>iconBadge.enable(dailyProgress().remaining);
  if($('#disable-badge'))$('#disable-badge').onclick=()=>iconBadge.disable();
  updateBadgeUI();iconBadge.sync(dailyProgress().remaining);
}
function resumePass(){
  if(!session||!passPaused)return;
  return runWithSound(()=>{
    passPaused=false;wake();startClock();
    if(['up','down','hold','rest','squat','exerciseEnd','transition'].includes(session.phase))resume();
    else if(session.phase==='ready')startCurrentPart();
    else if(session.phase==='done'&&session.steps[session.index+1]?.ei!==step().ei&&session.steps[session.index+1])finishExerciseEnd();
    else if(session.phase==='done')nextPart();else{persistDraft();renderSession()}
  });
}
function manualPause(){pause()}
function pauseForBackground(){if(session)pause()}
function notice(t){$('#notice').hidden=!t;$('#notice').textContent=t}
try{const raw=localStorage.getItem(KEY);unreadStorage=raw;if(raw){const v=JSON.parse(raw);if(v.version!==1||!Array.isArray(v.history)||v.history.some(x=>!x||typeof x.at!=='string'||typeof x.day!=='string'))throw Error();state={...fresh(),...v,settings:validSettings(v.settings)}}unreadStorage=null;}catch{notice('Tidigare uppgifter kunde inte läsas. Ingenting skrivs över automatiskt. Exportera det som går att återställa eller ladda om sidan innan du sparar nya uppgifter.');}
if(unreadStorage===null)state.exerciseHistory=exerciseLog(state);
// New sessions use timed squats; existing draft snapshots keep their old mode.
if(state.settings.squatSeconds===0)state.settings.squatSeconds=10;
function save(value=state){if(unreadStorage!==null){notice('Tidigare lagring kunde inte läsas. Exportera originalet via knappen nedan innan du ersätter det.');showRecovery();return false}try{localStorage.setItem(KEY,JSON.stringify(value));notice('');return true}catch{notice('Det gick inte att spara på enheten. Behåll sidan öppen och exportera historiken under Framsteg.');return false}}
function showRecovery(){const box=$('#notice');if(!box.querySelector('button')){const b=document.createElement('button');b.textContent='Exportera original och använd den nya historiken';b.onclick=()=>{const a=document.createElement('a'),u=URL.createObjectURL(new Blob([unreadStorage],{type:'application/json'}));a.href=u;a.download='rehab-original.json';a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);unreadStorage=null;save()};box.append(document.createElement('br'),b)}}
function esc(t){return String(t).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function button(id,text,cls='secondary'){return `<button id="${id}" class="${cls}">${text}</button>`}
function illustrationPath(e){return `assets/illustrations/1950s/exercise-${e.img}.png`}
const posePreloads=new Map();
function preloadPoses(){
  for(const src of poseAssets){if(posePreloads.has(src))continue;const img=new Image();img.src=src;posePreloads.set(src,img)}
}
function poseMarkup(e,pose){
  return `<span class="pose-frames ${pose.frames.length>1?'pose-pair':''}" style="--pose-count:${pose.frames.length}" role="img" aria-label="${esc(e.name+': '+pose.label)}">${pose.frames.map(frame=>`<span class="pose-frame"><img class="pose-image" src="${pose.src}" alt="" decoding="sync" style="width:${pose.columns*100}%;transform:translateX(-${100*frame/pose.columns}%)"></span>`).join('')}</span>`;
}
function imageButton(e,inSession=false){
  if(inSession){const pose=exercisePose(e,session.phase==='ready'||shortSetRest()?'transition':session.phase,previewPhase());return `<button type="button" id="enlarge-image" class="image-preview pose-preview" data-image="${e.img}" data-pose="${pose.frames.join(',')}" aria-label="Förstora illustration: ${esc(e.name+', '+pose.label)}">${poseMarkup(e,pose)}<span class="pose-caption">${pose.label}</span><span>Förstora ↗</span></button>`}

  const pose=allPoses(e);
  return `<button type="button" class="image-preview pose-preview" data-image="${e.img}" aria-label="Visa alla bildlägen: ${esc(e.name)}">${poseMarkup(e,pose)}<span class="pose-caption">${pose.label}</span><span>Förstora och välj läge ↗</span></button>`;
}
function imageDialog(){
  return `<dialog id="image-dialog" aria-labelledby="image-title"><div class="row"><h2 id="image-title"></h2>${button('close-image','Stäng')}</div><div id="dialog-pose" hidden></div><div id="pose-controls" class="pose-controls" role="group" aria-label="Bildläge"></div><p id="pose-label" class="note"></p><img class="dialog-image" id="dialog-image" alt=""><p class="note" id="image-credit"></p>${button('show-original','Visa originalbild')}</dialog>`;
}
function setDialogImage(original){
  const dialog=$('#image-dialog'),e=exercises[Number(dialog.dataset.exercise)];
  if(!e)return;
  const credit=e.img===0?'The Finnish Weightlifting Federation':e.img===7?'Joanne Elphinston':'Physiotools';
  dialog.dataset.original=String(original);
  $('#image-title').textContent=e.name;
  const options=poseOptions(e),selection=dialog.dataset.frame;
  const selected=selection==='all'?allPoses(e):options[Number(selection)]??allPoses(e);
  $('#dialog-pose').hidden=original;$('#dialog-image').hidden=!original;
  $('#dialog-pose').innerHTML=original?'':poseMarkup(e,selected);
  $('#pose-label').textContent=original?'':selected.label;
  const controls=$('#pose-controls');controls.hidden=original;
  controls.innerHTML=original?'':[{value:'all',label:'Alla lägen'},...options.map((p,i)=>({value:String(i),label:p.label}))].map(p=>`<button type="button" class="secondary" data-frame="${p.value}" aria-pressed="${selection===p.value}">${p.label}</button>`).join('');
  controls.querySelectorAll('[data-frame]').forEach(b=>b.onclick=()=>{dialog.dataset.frame=b.dataset.frame;setDialogImage(false);controls.querySelector(`[data-frame="${dialog.dataset.frame}"]`)?.focus({preventScroll:true})});
  bindPoseFallbacks();
  $('#dialog-image').src=original?`assets/exercise-${e.img}.png`:illustrationPath(e);
  $('#dialog-image').alt=(original?'Originalbild: ':'Illustration: ')+e.name;
  $('#image-credit').textContent=original?`Originalbild © ${credit}`:'AI-illustration utifrån övningsbeskrivningen.';
  $('#show-original').textContent=original?'Visa illustration':'Visa originalbild';
}
function bindPoseFallbacks(){
  // A missing sheet falls back to the existing exercise overview.
  app.querySelectorAll('.pose-image').forEach(img=>img.onerror=()=>{
    img.onerror=null;const e=exercises[Number(img.closest('[data-image]')?.dataset.image??$('#image-dialog')?.dataset.exercise)];
    if(e){img.src=illustrationPath(e);img.style.width='100%';img.style.transform='none';img.classList.add('pose-fallback')}
  });
}
function bindImages(){
  bindPoseFallbacks();
  const dialog=$('#image-dialog');if(!dialog)return;
  app.querySelectorAll('[data-image]').forEach(b=>b.onclick=()=>{
    const index=Number(b.dataset.image);
    // Pausing rebuilds the training view; use the newly rendered dialog.
    if(session)pause();
    const currentDialog=$('#image-dialog');currentDialog.dataset.exercise=String(index);
    const pose=session?exercisePose(exercises[index],session.phase,session.nextPhase):null;
    currentDialog.dataset.frame=pose?.frames.length===1?String(pose.frames[0]):'all';
    setDialogImage(false);currentDialog.showModal();
  });
  $('#show-original').onclick=()=>setDialogImage(dialog.dataset.original!=='true');
  $('#close-image').onclick=()=>dialog.close();
  dialog.onclose=()=>app.querySelector(`[data-image="${dialog.dataset.exercise}"]`)?.focus({preventScroll:true});
}
function heading(k,t,p=''){return `<p class="eyebrow">${k}</p><h1 tabindex="-1">${t}</h1>${p?`<p class="lead">${p}</p>`:''}`}
function dateLabel(d){return new Date(d+'T12:00:00').toLocaleDateString('sv-SE',{day:'numeric',month:'short'})}
function dailyProgress(){return dailyExerciseProgress(state,{active:session??savedDraft?.session,completed})}
function dailyCountText(){const n=dailyProgress().remaining;return `${n} av ${exercises.length} övningar kvar i dag`}
function dailyCounter(){return `<p class="daily-counter" data-daily-count role="status">${dailyCountText()}</p>`}
let displayedDay=dayKey();
function refreshDailyCounter(){
  iconBadge.sync(dailyProgress().remaining);
  const today=dayKey();
  if(today!==displayedDay){displayedDay=today;if(!session&&!completed&&current==='home'){render('home');return}}
  app.querySelectorAll('[data-daily-count]').forEach(el=>{const text=dailyCountText();if(el.textContent!==text)el.textContent=text});
}
function rememberCompletedExercises(){
  const t=step(),next=session.steps[session.index+1];
  if(next?.ei===t.ei)return;
  const progress=dailyProgress();
  // Also handle a session crossing midnight: the exercise finishes today.
  if(!progress.done.includes(t.ei))progress.done.push(t.ei);
  state.exerciseHistory=mergeExerciseHistory(exerciseLog(state),[{day:progress.day,done:progress.done}]);
  state.dailyExercises={day:progress.day,done:progress.done.sort((a,b)=>a-b),reopened:state.dailyExercises?.day===progress.day?(Array.isArray(state.dailyExercises.reopened)?state.dailyExercises.reopened:[]).filter(ei=>ei!==t.ei):[]};
  save();
}
function pending(){return state.history.filter(x=>x.day<dayKey()&&!x.next)}
function week(){
  const log=exerciseLog(state);let h='';
  for(let i=6;i>=0;i--){
    const d=new Date();d.setDate(d.getDate()-i);const key=dayKey(d),count=log.find(row=>row.day===key)?.done.length??0;
    h+=`<div class="day ${count===exercises.length?'done':count>0?'partial':''} ${i===0?'today':''}" data-day="${key}" aria-label="${d.toLocaleDateString('sv-SE',{day:'numeric',month:'long'})}: ${count} av ${exercises.length} övningar genomförda">${d.toLocaleDateString('sv-SE',{weekday:'short'})}<b>${count===exercises.length?'✓':count>0?count:d.getDate()}</b></div>`;
  }
  return `<div class="week" aria-label="De senaste sju dagarna">${h}</div><p class="week-legend note"><span>Gul ring: några klara</span><span>Grön ring med bock: alla klara</span></p>`;
}
function exerciseHistoryList(log){
  return log.length?log.slice().reverse().map(row=>`<details class="exercise-log-entry ${row.done.length===exercises.length?'complete':'partial'}"><summary><span class="exercise-log-count">${row.done.length===exercises.length?'✓':row.done.length}</span><span>${dateLabel(row.day)}<small>${row.done.length} av ${exercises.length} övningar genomförda</small></span></summary><ul>${row.done.map(ei=>`<li>✓ ${esc(exercises[ei].name)}</li>`).join('')}</ul></details>`).join(''):'<p class="muted">Här visas dina övningar när alla set och sidor i en övning är klara.</p>';
}
function todayRemaining(){return remainingExerciseIds(state,{active:session??savedDraft?.session,completed})}
function exerciseChoice(ei){const blocked=!!savedDraft||unreadDraft!==null;return `<li class="daily-exercise-row"><span>${esc(exercises[ei].name)}</span><button type="button" data-start-exercise="${ei}" class="secondary" ${blocked?'disabled':''} aria-label="Gör ${esc(exercises[ei].name)}">Gör övningen</button></li>`}
function dailyExerciseList(){
  const todo=todayRemaining(),done=dailyProgress().done,blocked=!!savedDraft||unreadDraft!==null;
  return `<details class="daily-exercises"><summary>Välj en övning · ${todo.length} kvar</summary><p class="note">En övning bockas av när alla set och sidor är klara. Starta återstående hoppar över det du redan gjort. Alla klara övningar sparas under Framsteg, även om du bara gör en i taget.</p>${blocked?'<p class="note">Fortsätt eller avsluta ditt påbörjade pass innan du väljer en annan övning.</p>':''}<ul>${todo.map(exerciseChoice).join('')}</ul>${done.length?`<details><summary>Klara i dag · ${done.length}</summary><ul>${state.settings.order.filter(ei=>done.includes(ei)).map(ei=>`<li class="daily-exercise-row"><span>✓ ${esc(exercises[ei].name)}</span><button type="button" class="secondary" data-reopen-exercise="${ei}" ${blocked?'disabled':''} aria-label="Lägg tillbaka ${esc(exercises[ei].name)}">Lägg tillbaka</button></li>`).join('')}</ul></details>`:''}</details>`;
}
function reopenExercise(ei){
  if(session||savedDraft||unreadDraft!==null||!dailyProgress().done.includes(ei))return;
  const progress=dailyProgress(),old=state.dailyExercises?.day===progress.day&&Array.isArray(state.dailyExercises.reopened)?state.dailyExercises.reopened:[];
  const updated={...state,dailyExercises:{day:progress.day,done:progress.done.filter(id=>id!==ei),reopened:[...new Set([...old,ei])]}};
  if(!save(updated))return;state=updated;render('home');
  app.querySelector('.daily-exercises').open=true;
  app.querySelector(`[data-start-exercise="${ei}"]`)?.focus({preventScroll:true});
}
function bindExerciseChoices(){
  app.querySelectorAll('[data-start-exercise]').forEach(b=>b.onclick=()=>start([Number(b.dataset.startExercise)]));
  app.querySelectorAll('[data-reopen-exercise]').forEach(b=>b.onclick=()=>reopenExercise(Number(b.dataset.reopenExercise)));
}
function home(){const s=savedDraft?.session.settings??state.settings,ids=savedDraft?savedDraft.session.exerciseIds??null:todayRemaining(),done=dailyProgress().remaining===0;return `<div class="home-view">`+heading('Ditt dagliga pass',done?'Dagens övningar är klara.':'Redo för dagens pass?')+`<section class="card hero"><div class="row"><span class="pill">${savedDraft?'Påbörjat pass':done?'✓ Genomfört i dag':'Ditt nästa pass'}</span><span class="note">8 övningar</span></div>${dailyCounter()}<p class="pass-summary">${s.stretch} s stretch · 3 × ${s.reps} repetitioner · ${Math.ceil(estimatedSeconds(s,ids)/60)}+ min</p>${savedDraft||unreadDraft!==null?draftCard():button('start',done?'Dagens övningar är klara':todayRemaining().length<8?'Starta återstående övningar':'Starta mitt pass','primary')}${dailyExerciseList()}<details class="home-preparation"><summary>Inför passet och ljud</summary>${soundControls()}<p class="note"><a href="#settings">Aktivera siffra på appikonen →</a></p><p class="note">Ta fram en boll, en stadig stol och ett trappsteg. Set, vila och sidbyten går automatiskt. Mellan övningar startar du nästa med ett tryck.</p><p class="note">Beräknad tid för tidsstyrda övningar, övergångspauser och inställd vila. ${s.squatSeconds===0?'Knäböj i eget tempo och byten mellan övningar tillkommer.':'Byten mellan övningar tillkommer.'}</p><p class="note">Övningar och intervall från ditt Physiotools-program. Antalet pass är ditt val. Öka en sak i taget och stäm av progressionen med fysioterapeuten.</p></details></section>${pending().length?`<section class="card"><p class="eyebrow">Följ upp</p><h2>Hur kändes kroppen dagen efter?</h2><p class="muted">Svara för tidigare pass innan du tar ställning till en ökning.</p>${button('follow','Följ upp senaste pass')}</section>`:''}${eligible(state)?`<section class="card"><p class="eyebrow">Du bestämmer</p><h2>Vill du ta nästa steg?</h2><p>Tre pass på olika dagar har känts bra, även dagen efter.</p><p><strong>${proposal(s).label}</strong></p><p class="note">Detta är appens förslag, inte en progressionsplan från fysioterapeuten.</p><div class="actions">${button('increase','Godkänn ökningen','primary')}${button('stay','Behåll nivån')}</div></section>`:''}<section class="card week-card"><div class="row"><h2>Din vecka</h2><a href="#progress" class="note">Visa framsteg →</a></div>${week()}</section></div>`}
function program(){return heading('Ditt upplägg','Åtta övningar. Din ordning.','Öppna en övning för att se rörelsens olika lägen och instruktion.')+`<p class="note">Illustrationerna har tagits fram från övningsbeskrivningarna. Du kan visa originalbilden när du förstorar en illustration. Instruktionerna kommer från programmet. Du kan göra övningarna tillsammans eller välja en enskild övning från Hem. För ensidiga övningar utom vadstretch med rakt ben är båda sidor ett val i appen; PDF:en anger inte sida.</p>`+state.settings.order.map(ei=>exercises[ei]).map((e,i)=>`<details><summary><span class="num">${i+1}</span>${e.name}</summary><div class="instruction program-instruction">${imageButton(e)}<div><p>${e.text}</p><p class="note">${e.dose}</p>${e.side?'<p class="note">Bilden visar positionen som exempel. Följ passets sidangivelse för vilket ben du ska träna.</p>':''}${e.video?`<a class="button" href="${esc(e.video)}" target="_blank" rel="noopener">Visa originalvideo ↗</a>`:''}</div></div></details>`).join('')+`<section class="card"><h2>Progression i din takt</h2><p>Börja med 45 sekunder stretch och 3 × 10 repetitioner. Appen erbjuder en ökning efter tre pass på olika dagar på samma nivå, om du markerat att både passet och dagen efter kändes bra.</p><p>Först ökas stretchtiden med 5 sekunder till högst 60. Sedan ökas repetitionerna en i taget till 15, och sist sänkningen i tåhävningarna till högst 5 sekunder. Du godkänner varje ändring.</p><p class="note">Regeln är ett appupplägg som behöver stämmas av med fysioterapeuten. Missade dagar ger ingen ökning. Avbrutna pass räknas inte. Vila mellan set och sidval är appinställningar, inte en angiven ordination.</p></section>`+imageDialog()}
function progress(){
  const log=exerciseLog(state),weekKeys=[];for(let i=0;i<7;i++){const d=new Date();d.setDate(d.getDate()-i);weekKeys.push(dayKey(d))}
  const weekly=log.filter(row=>weekKeys.includes(row.day)).reduce((n,row)=>n+row.done.length,0);
  return heading('Översikt','Din träning hittills.')+`<div class="card"><div class="metrics"><div><strong>${log.reduce((n,row)=>n+row.done.length,0)}</strong><span>genomförda övningar</span></div><div><strong>${weekly}</strong><span>övningar senaste veckan</span></div><div><strong>${log.length}</strong><span>träningsdagar</span></div></div>${week()}</div><h2>Genomförda övningar</h2><p class="note">Öppna en dag för att se vilka övningar du gjort.</p>${exerciseHistoryList(log)}<h2>Pass med uppföljning</h2>${state.history.length?state.history.slice().reverse().map(x=>`<div class="history"><div><strong>${dateLabel(x.day)}</strong><small>${esc(x.settings.stretch)} s · 3 × ${esc(x.settings.reps)}</small><small>${x.durationMs===undefined?'Passtid saknas':formatDuration(x.durationMs)}</small></div><div>${x.feel==='good'?'Kändes bra':x.feel==='hard'?'Ansträngande':'Besvär'}<small>${x.next?(x.next==='good'?'Bra dagen efter':x.next==='hard'?'Trött dagen efter':'Besvär dagen efter'):'Uppföljning återstår'}</small></div></div>`).join(''):'<p class="muted">Inga hela pass är sparade ännu.</p>'}<section class="card"><h2>Säkerhetskopiera och flytta</h2><div class="actions wrap">${button('export','Exportera historik')}${button('choose-import','Importera historik')}</div><input id="import-file" type="file" accept=".json,application/json" hidden><p id="import-status" role="status" class="note"></p><div id="import-preview">${importPreview?importMarkup():''}</div></section><p class="note">Sparas enbart i den här webbläsaren. Exportera en säkerhetskopia om du vill behålla dina uppgifter.</p><p class="note">Passtiden inkluderar vila och byten mellan övningarna. Pauser och tiden utanför appen räknas inte. Äldre pass saknar uppmätt tid.</p>`}
function orderRows(order){return order.map((ei,i)=>`<li class="exercise-order-row" data-order-exercise="${ei}"><span class="order-name" tabindex="-1">${i+1}. ${esc(exercises[ei].name)}</span><button type="button" data-move="${ei}" data-direction="-1" aria-label="Flytta ${esc(exercises[ei].name)} upp" ${i===0?'disabled':''}>↑</button><button type="button" data-move="${ei}" data-direction="1" aria-label="Flytta ${esc(exercises[ei].name)} ned" ${i===order.length-1?'disabled':''}>↓</button></li>`).join('')}
function orderControls(order){return `<fieldset class="exercise-order"><legend>Övningsordning</legend><p class="note">Flytta övningarna med pilarna. Alla åtta ingår. Ändringarna gäller nästa pass.</p><input type="hidden" name="order" value="${order.join(',')}"><ol id="exercise-order-list">${orderRows(order)}</ol><button type="button" data-order-reset>Återställ ordningen</button><p class="note" id="order-status" role="status"></p></fieldset>`}
function restPresets(rest){return `<div class="rest-presets" role="group" aria-label="Snabbval för vila mellan set">${[0,15,30,60,90].map(n=>`<button type="button" data-rest="${n}" aria-pressed="${rest===n}">${n===0?'Ingen vila':n+' s'}</button>`).join('')}</div>`}
function bindTrainingSettings(){
  const form=$('#settings-form');if(!form)return;
  const input=form.elements.namedItem('order'),rest=form.elements.namedItem('rest');
  const updateRest=()=>form.querySelectorAll('[data-rest]').forEach(b=>b.setAttribute('aria-pressed',String(Number(b.dataset.rest)===Number(rest.value))));
  rest.oninput=updateRest;
  form.addEventListener('click',event=>{
    const b=event.target.closest('button');if(!b)return;
    if(b.hasAttribute('data-rest')){rest.value=b.dataset.rest;updateRest();return}
    const reset=b.hasAttribute('data-order-reset');if(!reset&&!b.hasAttribute('data-move'))return;
    const order=validExerciseOrder(input.value.split(',').map(Number)),ei=Number(b.dataset.move),from=order.indexOf(ei),to=from+Number(b.dataset.direction);
    if(reset)order.splice(0,order.length,...validExerciseOrder());
    else{if(from<0||to<0||to>=order.length)return;[order[from],order[to]]=[order[to],order[from]]}
    input.value=order.join(',');$('#exercise-order-list').innerHTML=orderRows(order);
    $('#order-status').textContent=reset?'Ordningen är återställd. Spara för nästa pass.':`${exercises[ei].name} är nu på plats ${to+1}. Spara för nästa pass.`;
    if(!reset)form.querySelector(`[data-order-exercise="${ei}"] .order-name`)?.focus({preventScroll:true});
  });
}
function settings(){const s=state.settings;return heading('Ditt upplägg','Gör det till ditt.','Justera inom intervallen från ditt program.')+`<form id="settings-form" class="card">${[['stretch','Stretchtid (sekunder)',45,60],['reps','Repetitioner per set · 3 set',10,15],['lower','Sänkning i tåhävning (sekunder)',3,5],['rounds','Omgångar där PDF:en anger 1–2',1,2],['rest','Vila mellan set (sekunder)',0,120],['squatSeconds','Tid per knäböj (sekunder)',1,60]].map(([k,l,min,max])=>`<label><span>${l}</span><input name="${k}" type="number" min="${min}" max="${max}" step="1" value="${s[k]}" required></label>${k==='rest'?restPresets(s.rest)+'<p class="note">Vilan gäller mellan set och omgångar i samma övning. Nästa set och sidbyten går automatiskt. Du kan välja 0–120 sekunder.</p>':''}`).join('')}<p class="note">Knäböj: 10 sekunder per repetition som standard. Välj 1–60 sekunder. Förberedelsepausen är 5 sekunder inför moment längre än 30 sekunder, annars 1 sekund. Tiden är ett appval och gäller nästa pass.</p><label class="check"><span>Ljud som stöd</span><input name="sound" type="checkbox" ${s.sound?'checked':''}></label>${soundControls(false)}<label class="check"><span>Båda sidor för ensidiga övningar</span><input name="both" type="checkbox" ${s.both?'checked':''}></label><p class="note">Vadstretch med rakt ben görs alltid på båda sidor enligt PDF:en. Sidval för övriga övningar och 30 sekunders standardvila är appval; anpassa efter fysioterapeutens råd.</p>${orderControls(s.order)}${button('save-settings','Spara mitt upplägg','primary')}<p id="settings-saved" role="status" class="note"></p></form>${badgePanel()}<section class="card"><h2>På mobilen</h2><p>Lägg sidan på hemskärmen via webbläsarens meny. Håll appen synlig under passet. Om du lämnar den pausas passet och du fortsätter själv när du kommer tillbaka. Påbörjade pass sparas automatiskt på den här enheten, även om du laddar om sidan.</p><p class="note">Använd Testa ljud före passet. Om provet är tyst, kontrollera telefonens medievolym och vald ljudutgång, till exempel hörlurar. Ljud hörs varje sekund under rörelse, hålläge och vila. Upp har ett ljust pip, sänkning ett lägre, hålläge ett mjukt mellanläge och vila ett mörkt pip. Två toner markerar att en del eller vilan är klar.</p></section>`}
function render(view=location.hash.slice(1)||'home',focus=false){if(completed&&!session)view='complete';if(view==='complete'&&!completed)view='home';if(session){renderSession();return}app.classList.remove('session-view');current=['home','program','progress','settings','follow','complete'].includes(view)?view:'home';$('#nav').hidden=false;app.innerHTML=current==='program'?program():current==='progress'?progress():current==='settings'?settings():current==='follow'?follow():current==='complete'?complete():home();$('#nav').querySelectorAll('a').forEach(a=>{if(a.hash==='#'+current)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current')});bind();if(focus)app.querySelector('h1')?.focus()}
function follow(){const x=pending().at(-1);return heading('Uppföljning',x?'Hur kändes dagen efter?':'Alla pass är uppföljda.',x?`Passet ${dateLabel(x.day)}. Ditt svar hjälper dig att bedöma nästa steg.`:'')+(x?choices('next'):'<a href="#home" class="button">Till hem</a>')}
function choices(prefix){return `<div class="choices">${button(prefix+'-good','Kändes bra')}${button(prefix+'-hard','Trött eller ansträngd')}${button(prefix+'-pain','Besvär eller mer ont')}</div><p class="note divider">Vid besvär föreslår appen ingen ökning. Anpassa träningen och kontakta din fysioterapeut om du är osäker på hur du ska fortsätta.</p>`}
function complete(){return heading('Ett pass genomfört','Passet är klart.',`Passet ${dateLabel(completed.day)}. Hur kändes det?`)+dailyCounter()+`<section class="card"><p>Du genomförde alla åtta övningar. Välj ett svar för att spara passet.</p>${choices('feel')}</section>`}
function bind(){bindExerciseChoices();bindTrainingSettings();bindBadgeControls();bindImport();bindImages();bindSoundControls();function on(id,fn){const el=document.getElementById(id);if(el)el.onclick=fn}on('resume-saved',resumeSaved);on('recover-draft',()=>{download(unreadDraft,'rehab-olast-pass.json');unreadDraft=null;try{localStorage.removeItem(DRAFT_KEY);notice('');render('home')}catch{notice('Det gick inte att ta bort den oläsbara passkopian.')}});on('start',()=>{if(dailyProgress().remaining===0||savedDraft||unreadDraft!==null)return;start()});if((dailyProgress().remaining===0||savedDraft||unreadDraft!==null)&&$('#start'))$('#start').disabled=true;on('export',()=>{const blob=new Blob([JSON.stringify(state,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='rehab-historik-'+dayKey()+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)});on('follow',()=>{location.hash='follow'});on('increase',()=>{if(!eligible(state))return;const p=proposal(state.settings);state.settings[p.key]=p.value;state.progressAfter=new Date().toISOString();save();render('home')});on('stay',()=>{state.progressAfter=new Date().toISOString();save();render('home')});for(const v of ['good','hard','pain']){on('next-'+v,()=>{const x=pending().at(-1);if(x){x.next=v;if(v!=='good')state.progressAfter=new Date().toISOString();save()}render('follow')});on('feel-'+v,()=>{if(!completed)return;const nextState={...state,history:state.history.some(x=>x.id===completed.id)?state.history:[...state.history,{...completed,feel:v}],progressAfter:v!=='good'?new Date().toISOString():state.progressAfter};if(!save(nextState))return;state=nextState;completed=null;persistDraft();location.hash='home';render('home')})}const f=$('#settings-form');if(f)f.onsubmit=e=>{e.preventDefault();const d=new FormData(f),s={...defaults};for(const k of ['stretch','reps','lower','rounds','rest','squatSeconds'])s[k]=Number(d.get(k));if(s.squatSeconds===0)s.squatSeconds=10;s.sound=d.has('sound');s.both=d.has('both');s.order=validExerciseOrder(String(d.get('order')??'').split(',').map(Number));state.settings=validSettings(s);sounds.stop();soundTestMessage='';updateSoundUI();state.progressAfter=new Date().toISOString();if(save())$('#settings-saved').textContent='Ditt upplägg är sparat och gäller nästa pass.'}}
function soundEnabled(){return session?.settings.sound??state.settings.sound}
function soundControls(toggle=true){return `<div class="sound-panel" aria-label="Ljudstöd"><div class="sound-actions">${toggle?`<button type="button" id="sound" class="secondary" aria-pressed="${soundEnabled()}">${soundEnabled()?'Ljud på':'Ljud av'}</button>`:''}<button type="button" id="test-sound" class="secondary">Testa ljud</button></div><p id="sound-status" class="note" role="status">${esc(soundStatusText())}</p><p class="note">Sekundljud: upp · sänk · håll · vila har olika toner. Provljudet spelar dem i den ordningen och avslutas med klarsignalen.</p></div>`}
function updateSoundUI(){
  const enabled=soundEnabled(),toggle=$('#sound'),test=$('#test-sound'),status=$('#sound-status');
  if(toggle){toggle.textContent=enabled?'Ljud på':'Ljud av';toggle.setAttribute('aria-pressed',String(enabled))}
  if(test){test.disabled=soundTesting||audioPreparing;test.textContent=soundTesting?'Testar ljud…':'Testa ljud'}
  for(const id of ['go','resume-pass','pause'])if($('#'+id))$('#'+id).disabled=audioPreparing;
  const message=soundStatusText();if(status&&status.textContent!==message)status.textContent=message;
}
function soundStatusText(){const enabled=soundEnabled();return soundTesting?'Startar provljudet…':soundTestMessage||
    (soundState==='unsupported'?'Den här webbläsaren stöder inte ljuden. Timern fungerar ändå.':
      !enabled?'Ljuden är av. Testknappen spelar bara ett prov.':
        audioPreparing||soundState==='starting'?'Startar ljudet…':
          soundState==='blocked'?'Ljudet kunde inte startas. Tryck Testa ljud igen.':
            soundState==='ready'?'Ljudstöd är på.':'Ljuden aktiveras när du startar eller fortsätter.');
}
function cancelSoundTest(){soundTestAction++;soundTesting=false;soundTestMessage='';sounds.stop()}
async function testSound(){
  if(session)pause();
  cancelSoundTest();const token=++soundTestAction;soundTesting=true;updateSoundUI();
  const ready=await sounds.unlock();
  if(token!==soundTestAction)return;
  soundTesting=false;if(document.hidden){updateSoundUI();return}
  const played=ready&&sounds.play('test');
  soundTestMessage=played?`Provljudet har startats.${soundEnabled()?'':' Slå på ljudstöd för signaler under passet.'}`:
    soundState==='unsupported'?'Den här webbläsaren stöder inte ljuden.':'Provljudet kunde inte startas. Försök igen.';
  updateSoundUI();
}
function bindSoundControls(){
  if($('#sound'))$('#sound').onclick=()=>{
    const enabled=!soundEnabled(),token=++soundPreferenceAction;cancelSoundTest();
    state.settings.sound=enabled;if(session)session.settings.sound=enabled;save();
    if(savedDraft){savedDraft.session.settings.sound=enabled;try{localStorage.setItem(DRAFT_KEY,JSON.stringify({version:1,...savedDraft}))}catch{notice('Ljudvalet i det sparade passet kunde inte sparas.')}}
    if(session)persistDraft();updateSoundUI();
    if(enabled)return sounds.unlock().then(ready=>{if(ready&&token===soundPreferenceAction&&soundEnabled()&&!document.hidden)sounds.play('start')});
  };
  if($('#test-sound'))$('#test-sound').onclick=testSound;
  updateSoundUI();
}
function runWithSound(action){
  if(audioPreparing)return;
  cancelSoundTest();const active=session,token=++soundAction;
  const commit=()=>{if(session===active&&token===soundAction&&!document.hidden)action()};
  if(!soundEnabled()||sounds.ready){commit();return}
  audioPreparing=true;const preparation=sounds.unlock();updateSoundUI();
  return preparation.then(()=>{if(token!==soundAction||session!==active)return;audioPreparing=false;commit();updateSoundUI()});
}
function beep(cue='tick'){if(soundEnabled()&&!document.hidden&&!passPaused)sounds.play(cue)}
async function wake(){try{lock=await navigator.wakeLock?.request('screen')}catch{}}
function release(){lock?.release().catch(()=>{});lock=null}
function start(selection=null){
  if(session||savedDraft||unreadDraft!==null||completed)return;
  const exerciseIds=selection??todayRemaining();
  if(!exerciseIds.length||exerciseIds.some(ei=>!todayRemaining().includes(ei)))return;
  const settings={...state.settings,squatSeconds:state.settings.squatSeconds||10,order:[...state.settings.order]};
  const steps=plan(settings,exerciseIds);
  cancelSoundTest();elapsedMs=0;activeSince=null;passPaused=false;session={settings,steps,exerciseIds:[...exerciseIds],index:0,rep:1,phase:'ready',started:new Date().toISOString()};cancelPrompt=false;startClock();persistDraft();renderSession();window.scrollTo(0,0)}
function step(){return session.steps[session.index]}
function passTime(){return elapsedMs+(activeSince===null?0:Math.max(0,performance.now()-activeSince))}
function startClock(){if(activeSince===null&&!document.hidden)activeSince=performance.now()}
function stopClock(){elapsedMs=passTime();activeSince=null}
function clearDraft(){
  try{localStorage.removeItem(DRAFT_KEY);savedDraft=null;return true}
  catch{notice('Det sparade passet kunde inte tas bort. Försök igen.');return false}
}
function persistDraft(){
  if(unreadDraft!==null)return false;
  try{
    if(completed)localStorage.setItem(DRAFT_KEY,JSON.stringify({version:1,completed}));
    else if(session)localStorage.setItem(DRAFT_KEY,JSON.stringify({version:1,
      session:{settings:session.settings,...(session.finishedAt?{finishedAt:session.finishedAt,finishedDay:session.finishedDay}:{}),...(session.skippedExerciseIds?.length?{skippedExerciseIds:session.skippedExerciseIds}:{}),...(session.exerciseIds?{exerciseIds:session.exerciseIds}:{}),index:session.index,rep:session.rep,phase:session.phase,...(session.phase==='transition'?{nextPhase:session.nextPhase}:{}),started:session.started},
      remaining:running?Math.max(0,deadline-performance.now()):remaining,duration,elapsedMs:passTime()}));
    else return clearDraft();
    return true;
  }catch{notice('Passet kunde inte sparas på enheten. Behåll sidan öppen tills du har avslutat och exporterat historiken.');return false}
}
function loadDraft(){
  try{
    const raw=localStorage.getItem(DRAFT_KEY);
    if(!raw)return;
    unreadDraft=raw;
    const draft=restoreDraft(raw);
    if(draft.completed){
      if(state.history.some(x=>x.id===draft.completed.id))clearDraft();
      else completed=draft.completed;
    }else savedDraft=draft;
    unreadDraft=null;
  }catch{notice('Ett sparat pass kunde inte läsas. Du kan hämta originalkopian på Hem innan du börjar ett nytt pass.')}
}
function draftCard(){
  if(unreadDraft!==null)return `<section class="card"><h2>Sparat pass kunde inte läsas</h2><p>Hämta en kopia innan du börjar om.</p>${button('recover-draft','Exportera oläsbart pass och börja om')}</section>`;
  if(!savedDraft)return '';
  const draft=savedDraft.session,t=draft.steps[draft.index];
  return `<div class="resume-card"><p>${partLabel(t)}</p><p class="note">Passtid hittills: ${formatDuration(savedDraft.elapsedMs)} · timern är pausad.</p>${button('resume-saved',draft.exerciseIds?.length===1?'Fortsätt övningen':'Fortsätt passet','primary')}</div>`;
}
function resumeSaved(){
  if(!savedDraft)return;
  session=savedDraft.session;remaining=savedDraft.remaining;duration=savedDraft.duration;elapsedMs=savedDraft.elapsedMs;
  savedDraft=null;activeSince=null;passPaused=true;cancelPrompt=false;running=false;
  renderSession();window.scrollTo(0,0);
}
function download(text,filename){
  const url=URL.createObjectURL(new Blob([text],{type:'application/json'})),a=document.createElement('a');
  a.href=url;a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function importMarkup(){
  const before=exerciseLog(state),merged=mergeExerciseHistory(before,importPreview.exerciseHistory);
  const addedExercises=merged.reduce((n,r)=>n+r.done.length,0)-before.reduce((n,r)=>n+r.done.length,0);
  const result=mergeHistory(state.history,importPreview.history);
  return `<div class="import-summary"><h3>Förhandsvisning</h3><p>${addedExercises} nya avklarade övningar läggs till i dagsloggen.</p><p>${importPreview.history.length} pass i filen: <strong>${result.added} nya</strong>, ${result.duplicates} dubbletter. ${result.updated} uppföljningar kompletteras.</p><p class="note">Befintliga pass och besvarade uppföljningar behålls. Saknad passtid fylls i om den finns i filen.</p><label class="check"><span>Återställ även upplägget från filen<br><small>${importPreview.settings.stretch} s stretch · 3 × ${importPreview.settings.reps} repetitioner</small></span><input id="import-settings" type="checkbox"></label><div class="actions">${button('confirm-import','Importera de här uppgifterna','primary')}${button('cancel-import','Avbryt')}</div></div>`;
}
function bindImport(){
  const file=$('#import-file');if(!file)return;
  $('#choose-import').onclick=()=>{file.value='';file.click()};
  file.onchange=async()=>{
    const read=++importRead;importPreview=null;$('#import-preview').innerHTML='';$('#import-status').textContent='';const selected=file.files[0];if(!selected)return;
    try{
      if(selected.size>5*1024*1024)throw Error('Filen är för stor. Välj en säkerhetskopia på högst 5 MB.');
      const backup=parseBackup(await selected.text());
      if(current!=='progress'||read!==importRead)return;
      importPreview=backup;$('#import-status').textContent='Filen är läst. Granska innehållet innan du importerar.';
      $('#import-preview').innerHTML=importMarkup();bindImportActions();
    }catch(error){if(read===importRead&&$('#import-status'))$('#import-status').textContent=error.message}
  };
  bindImportActions();
}
function bindImportActions(){
  if(!$('#confirm-import'))return;
  $('#cancel-import').onclick=()=>{importRead++;importPreview=null;$('#import-preview').innerHTML='';$('#import-status').textContent='Importen avbröts.'};
  $('#confirm-import').onclick=()=>{
    if(!importPreview)return;
    const result=mergeHistory(state.history,importPreview.history),restoreSettings=$('#import-settings').checked;
    const nextState={...state,history:result.history,exerciseHistory:mergeExerciseHistory(exerciseLog(state),importPreview.exerciseHistory),
      ...(restoreSettings?{settings:{...importPreview.settings},progressAfter:new Date().toISOString()}: {})};
    if(!save(nextState))return;
    state=nextState;importPreview=null;render('progress');
    $('#import-status').textContent=`Import klar. ${result.added} nya pass, ${result.duplicates} dubbletter och ${result.updated} kompletterade uppföljningar.${restoreSettings?' Upplägget har återställts.':''}`;
  };
}
function partLabel(t){const e=exercises[t.ei];return `${e.name}${t.side?' · '+t.side.toLowerCase():''} · ${t.kind==='stretch'?'omgång':'set'} ${t.set} av ${t.sets}`}
function shortSetRest(){return session.phase==='rest'&&duration<=5}
function previewPhase(){return session.phase==='transition'?session.nextPhase:step().kind==='heel'?'up':step().kind==='squat'?(session.settings.squatSeconds>0?'squat':'manual'):'hold'}
function phaseSeconds(phase){return phase==='up'?1:phase==='down'?step().lower:phase==='squat'?session.settings.squatSeconds:phase==='hold'?step().seconds:session.rep}
// Update the live tree in place: detaching a decoded image can blank it in iOS.
function syncSessionAttributes(live,next){
  for(const attr of [...live.attributes])if(!next.hasAttribute(attr.name))live.removeAttribute(attr.name);
  for(const attr of next.attributes)if(live.getAttribute(attr.name)!==attr.value)live.setAttribute(attr.name,attr.value);
}
function updateSessionImage(live,next){
  const key=`${next.dataset.image}:${next.dataset.pose}`;
  live.visiblePoseKey??=`${live.dataset.image}:${live.dataset.pose}`;
  syncSessionAttributes(live,next);
  if(live.pendingPoseKey===key||(!live.pendingPoseKey&&live.visiblePoseKey===key))return;
  // Template content has an inert ownerDocument. Its images cannot reliably
  // load/decode on iOS: import into the active document before decoding.
  const incoming=document.importNode(next.querySelector('.pose-frames'),true),version=(live.poseVersion??0)+1;
  live.pendingPoseKey=key;
  live.poseVersion=version;
  const show=()=>{
    if(!live.isConnected||live.poseVersion!==version)return;
    live.visiblePoseKey=key;live.pendingPoseKey=null;
    const outgoing=live.querySelector('.pose-frames:not(.pose-outgoing)');
    live.querySelectorAll('.pose-outgoing').forEach(node=>node.remove());
    if(!outgoing||window.matchMedia?.('(prefers-reduced-motion: reduce)').matches){live.replaceChildren(incoming);return}
    outgoing.classList.remove('pose-incoming');outgoing.classList.add('pose-outgoing');
    outgoing.setAttribute('aria-hidden','true');outgoing.removeAttribute('role');outgoing.removeAttribute('aria-label');
    incoming.classList.add('pose-incoming');live.append(incoming);
    incoming.addEventListener('animationend',()=>{outgoing.remove();incoming.classList.remove('pose-incoming')},{once:true});
  };
  const images=[...incoming.querySelectorAll('img')];
  // Decode before replacing anything visible, even when the sprite is cached.
  if(images.some(img=>typeof img.decode==='function')){
    Promise.all(images.map(async img=>{
      try{await img.decode()}catch{
        img.src=illustrationPath(exercises[Number(next.dataset.image)]);img.style.width='100%';img.style.transform='none';img.classList.add('pose-fallback');
        await img.decode();
      }
    })).then(show).catch(()=>{
      // Keep the visible pose, but permit a later render to retry this target.
      if(live.poseVersion===version)live.pendingPoseKey=null;
    });
  }else show();
}
function syncSessionDOM(live,next){
  const children=[...next.childNodes];
  for(let i=0;i<children.length;i++){
    const wanted=children[i],current=live.childNodes[i];
    if(!current){live.append(wanted);continue}
    if(current.nodeType!==wanted.nodeType||current.nodeName!==wanted.nodeName){current.replaceWith(wanted);continue}
    if(current.nodeType===Node.TEXT_NODE){if(current.textContent!==wanted.textContent)current.textContent=wanted.textContent;continue}
    if(current.nodeType!==Node.ELEMENT_NODE)continue;
    if(wanted.id==='enlarge-image'&&current.id==='enlarge-image'){updateSessionImage(current,wanted);continue}
    syncSessionAttributes(current,wanted);syncSessionDOM(current,wanted);
  }
  while(live.childNodes.length>children.length)live.lastChild.remove();
}
function renderSession(){
  const t=step(),e=exercises[t.ei],next=session.steps[session.index+1];
  preloadPoses();
  $('#nav').hidden=true;app.classList.add('session-view');
  const displayPhase=session.phase==='transition'||shortSetRest()?previewPhase():session.phase;
  const phase=passPaused?'Pausat':{ready:'Gör dig redo',up:'Upp',down:'Sänk långsamt',hold:'Håll kvar',manual:'Ditt eget tempo',squat:'En hel knäböj',rest:'Vila',exerciseEnd:'Övning slut',done:'Övning slut'}[displayPhase];
  const exerciseDone=['done','exerciseEnd'].includes(session.phase)&&next?.ei!==t.ei;
  const exerciseIds=[...new Set(session.steps.map(s=>s.ei))];
  const moment={up:'Upp',down:'Sänk långsamt',hold:'Håll kvar',squat:'En hel knäböj',manual:'Ditt eget tempo',rest:'Vila',exerciseEnd:'Övning slut',done:'Övning slut'}[displayPhase==='ready'?previewPhase():displayPhase];
  const ringId=passPaused?'resume-pass':session.phase==='ready'?'go':session.phase==='done'?'next':session.phase==='manual'?'rep':'pause';
  const ringLabel=passPaused?'Fortsätt passet':session.phase==='ready'?'Starta övningen':session.phase==='done'?((session.exerciseIds?.length??8)===8&&!session.skippedExerciseIds?.length?'Avsluta och följ upp':'Till dagens övningar'):session.phase==='manual'?'Klar med repetitionen':'Pausa passet';
  const ringAction=passPaused||session.phase==='ready'?'▶':session.phase==='done'?'✓':session.phase==='manual'?'✓':'Ⅱ';
  const view=document.createElement('template');
  view.innerHTML=`<h1 tabindex="-1">${esc(e.name)}</h1>`+`
    <div class="session-workspace">${imageButton(e,true)}<p class="phase" id="phase" role="status">${phase}</p>
    <section class="session-data" aria-label="Övningens framsteg">
      <table class="session-table"><tbody>
      <tr><th scope="row">Övning</th><td>${exerciseIds.indexOf(t.ei)+1} av ${exerciseIds.length}</td></tr>
      <tr><th scope="row">${t.kind==='stretch'?'Omgång':'Set'}</th><td>${t.set} av ${t.sets}</td></tr>
      ${t.reps?`<tr><th scope="row">Repetition</th><td id="count"><span class="sr">Repetition </span>${session.rep} av ${t.reps}</td></tr>`:'<tr hidden><th>Repetition</th><td id="count"></td></tr>'}
      ${t.side?`<tr><th scope="row">Sida</th><td>${t.side}</td></tr>`:''}
      <tr><th scope="row">Moment</th><td>${moment}</td></tr>
      </tbody></table>
      <button type="button" class="ring" id="${ringId}" aria-label="${ringLabel}"><span class="ring-inner"><strong id="digits">${phaseSeconds(previewPhase())}</strong><span id="pause-indicator" class="pause-indicator" aria-hidden="true" hidden>•••</span><span id="timer-unit">${previewPhase()==='manual'?'repetitioner':'sekunder'}</span><span class="ring-action" aria-hidden="true">${ringAction}</span></span></button>
    </section></div>
    <div class="session-primary" id="session-controls"></div>
    <div class="exercise-guide"><details class="session-instructions"><summary>Instruktioner</summary><p>${e.text}</p><p class="note">${e.dose}</p>${e.side?'<p class="note">Bilden visar positionen som exempel. Följ passets sidangivelse för vilket ben du ska träna.</p>':''}${e.video?`<a href="${esc(e.video)}" target="_blank" rel="noopener">Visa originalvideo ↗</a>`:''}</details></div>
    ${exerciseDone?'':`<div class="session-skip">${button('skip-exercise','Hoppa över övningen')}</div>`}
    <details class="session-options"><summary>Fler alternativ och ljud</summary>${dailyCounter()}<p class="note">Passtid <strong id="elapsed">${formatDuration(passTime())}</strong></p>${soundControls()}<div class="actions wrap">${button('cancel','Avbryt pass','danger')}</div></details>
    <div id="cancel-prompt">${cancelPrompt?`<div class="card"><p>Avbryta passet? Det räknas då inte som genomfört.</p><div class="actions">${button('confirm-cancel','Ja, avbryt','danger')}${button('keep','Stanna kvar')}</div></div>`:''}</div>
    ${imageDialog()}`;
  syncSessionDOM(app,view.content);
  bindSession();paint();iconBadge.sync(dailyProgress().remaining);
}
function bindSession(){
  bindImages();bindSoundControls();const on=(id,f)=>{if($('#'+id))$('#'+id).onclick=f};
  on('skip-exercise',skipExercise);
  on('resume-pass',resumePass);
  on('go',()=>runWithSound(()=>{wake();startCurrentPart()}));
  on('pause',()=>{if(passPaused)return resumePass();if(running)manualPause();else return runWithSound(()=>{wake();resume()})});
  on('rep',()=>runWithSound(()=>{if(session.rep<step().reps){session.rep++;begin('manual')}else finishPart()}));
  on('next',()=>runWithSound(()=>{if(session.steps[session.index+1]&&session.steps[session.index+1].ei!==step().ei)finishExerciseEnd();else{wake();nextPart()}}));
  on('cancel',()=>{pause();cancelPrompt=true;renderSession()});
  on('keep',()=>{cancelPrompt=false;renderSession()});
  on('confirm-cancel',()=>{if(!clearDraft())return;clearInterval(timer);running=false;stopClock();cancelSoundTest();soundAction++;audioPreparing=false;session=null;passPaused=false;release();render('home')});
}
function skipExercise(){
  if(!session)return;
  const ei=step().ei,next=session.steps.findIndex((t,index)=>index>session.index&&t.ei!==ei);
  if(['done','exerciseEnd'].includes(session.phase)&&session.steps[session.index+1]?.ei!==ei)return;
  pause();
  const old={index:session.index,rep:session.rep,phase:session.phase,nextPhase:session.nextPhase,skippedExerciseIds:session.skippedExerciseIds};
  session.skippedExerciseIds=[...new Set([...(session.skippedExerciseIds??[]),ei])];
  if(next<0){
    if(!save()||!clearDraft()){Object.assign(session,old);renderSession();return}
    stopClock();release();session=null;passPaused=false;cancelPrompt=false;render('home');
    notice('Övningen hoppades över och finns kvar bland dagens återstående.');window.scrollTo(0,0);return;
  }
  session.index=next;session.rep=1;session.phase='ready';delete session.nextPhase;
  if(!persistDraft()){Object.assign(session,old);renderSession();return}
  cancelPrompt=false;passPaused=false;renderSession();window.scrollTo(0,0);
}
// A persisted timed phase keeps the one-second cue readable and resumable.
function begin(phase,seconds){
  if(phase==='rest'){activatePhase(phase,seconds);return}
  session.nextPhase=phase;session.phase='transition';duration=preparationSeconds(phase,session.settings);remaining=duration*1000;resume();
}
function startCurrentPart(){
  startClock();
  if(step().kind==='squat')begin(session.settings.squatSeconds>0?'squat':'manual');
  else begin(step().kind==='heel'?'up':'hold',step().kind==='heel'?1:step().seconds);
}
function activatePhase(phase,seconds){
  delete session.nextPhase;session.phase=phase;
  if(phase==='manual'){running=false;duration=0;remaining=0;persistDraft();beep('start');renderSession();return}
  duration=seconds;remaining=seconds*1000;resume();
}
function finishTransition(){
  const phase=session.nextPhase;
  activatePhase(phase,phase==='up'?1:phase==='down'?step().lower:phase==='hold'?step().seconds:phase==='squat'?session.settings.squatSeconds:0);
}
function resume(){passPaused=false;startClock();deadline=performance.now()+remaining;running=true;lastSecond=Math.ceil(remaining/1000);clearInterval(timer);timer=setInterval(tick,60);persistDraft();renderSession();if(!['transition','exerciseEnd'].includes(session.phase))beep(['up','down','hold','rest','squat'].includes(session.phase)?session.phase:'start')}
function pause(){soundAction++;audioPreparing=false;cancelSoundTest();passPaused=true;stopClock();if(running){remaining=Math.max(0,deadline-performance.now());running=false}clearInterval(timer);release();persistDraft();if(session)renderSession()}
function paint(){
  if(!session)return;
  const end=['exerciseEnd','done'].includes(session.phase),preview=session.phase==='transition'||session.phase==='ready'||shortSetRest();
  $('#digits').hidden=end;$('#timer-unit').hidden=end;$('#pause-indicator').hidden=!end;
  $('.ring').classList.toggle('is-preparing',!passPaused&&['transition','rest','exerciseEnd'].includes(session.phase));
  $('.ring').classList.toggle('is-paused',passPaused);
  $('.ring').setAttribute('data-state',passPaused?'paused':['transition','rest','exerciseEnd'].includes(session.phase)?'automatic-pause':'active');
  if(end){$('.ring').style.setProperty('--sweep','0%');return}
  if(preview){const target=previewPhase();$('#digits').textContent=phaseSeconds(target);$('#timer-unit').textContent=target==='manual'?'repetitioner':'sekunder';$('.ring').style.setProperty('--sweep','0%');return}
  if(['up','down','hold','rest','squat'].includes(session.phase)){
    const left=Math.max(0,running?deadline-performance.now():remaining);
    $('#digits').textContent=Math.ceil(left/1000);$('#timer-unit').textContent='sekunder';
    $('.ring').style.setProperty('--sweep',Math.min(100,100*(1-left/(duration*1000)))+'%');
  }
}

function tick(){if(!session||!running)return;if(performance.now()>=deadline){running=false;clearInterval(timer);remaining=0;if(session.phase==='exerciseEnd')finishExerciseEnd();else if(session.phase==='transition')finishTransition();else if(session.phase==='up')begin('down',step().lower);else if(session.phase==='down'&&session.rep<step().reps){session.rep++;begin('up',1)}else if(session.phase==='squat'&&session.rep<step().reps){session.rep++;begin('squat')}else if(session.phase==='rest'){beep('restEnd');startCurrentPart()}else finishPart()}else{const second=Math.ceil(Math.max(0,deadline-performance.now())/1000);if(second!==lastSecond){lastSecond=second;if(['up','down','hold','rest','squat'].includes(session.phase)&&second>0)beep(session.phase+'Tick')}paint()}}
function finishPart(){
  running=false;clearInterval(timer);session.phase='done';
  const next=session.steps[session.index+1],sameExercise=next?.ei===step().ei;
  if(!next&&!session.finishedAt){session.finishedAt=new Date().toISOString();session.finishedDay=dayKey()}
  rememberCompletedExercises();persistDraft();
  // The rest tone replaces the finish cue at automatic set boundaries.
  if(!(sameExercise&&next.set!==step().set&&session.settings.rest>0))beep('complete');
  if(sameExercise){nextPart();return}
  activatePhase('exerciseEnd',3);
}
function finishExerciseEnd(){
  running=false;clearInterval(timer);remaining=0;duration=0;release();
  const next=session.steps[session.index+1];
  if(next){session.index++;session.rep=1;session.phase='ready';delete session.nextPhase}
  else session.phase='done';
  persistDraft();renderSession();window.scrollTo(0,0);
}
function nextPart(){startClock();const old=step();session.index++;session.rep=1;if(session.index>=session.steps.length){
    if((session.exerciseIds?.length??8)<8||session.skippedExerciseIds?.length){
      if(!save()||!clearDraft()){session.index--;session.phase='done';persistDraft();renderSession();return}
      stopClock();release();session=null;passPaused=false;render('home');window.scrollTo(0,0);return;
    }
    completed={id:crypto.randomUUID(),...sessionCompletionDate(session),settings:session.settings,signature:signature(session.settings),next:null,durationMs:passTime()};stopClock();session=null;persistDraft();release();location.hash='complete';render('complete');return}if(step().ei===old.ei&&step().set!==old.set&&session.settings.rest>0)begin('rest',session.settings.rest);else{startCurrentPart();window.scrollTo(0,0)}}
document.addEventListener('visibilitychange',()=>{
  if(document.hidden){cancelSoundTest();pauseForBackground()}
  else{refreshDailyCounter();}
});
window.addEventListener('pagehide',()=>{cancelSoundTest();pauseForBackground()});
window.addEventListener('beforeunload',e=>{if((session||completed)&&!persistDraft()){e.preventDefault();e.returnValue=''}});
window.addEventListener('hashchange',()=>{if(!session)render(undefined,true)});
// Keep the completion questionnaire until it is answered, even if navigation changes.
window.addEventListener('hashchange',()=>{if(completed&&!session)render('complete')});

loadDraft();
setInterval(()=>{refreshDailyCounter();if(session&&activeSince!==null){persistDraft();if($('#elapsed'))$('#elapsed').textContent=formatDuration(passTime())}},1000);
render();if(unreadStorage!==null)showRecovery();
if('serviceWorker' in navigator)navigator.serviceWorker.register('./sw.js',{type:'module'}).catch(()=>{});
