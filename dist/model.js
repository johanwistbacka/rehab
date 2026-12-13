export const defaults={stretch:45,reps:10,lower:3,rounds:1,rest:30,squatSeconds:10,sound:false,both:true,order:[0,1,2,3,4,5,6,7]};
export const exercises=[
{name:'Tåhävningar',kind:'heel',text:'Stå på ett trappsteg enligt bilden. Ha en boll mellan fotknölarna. Gå upp på 1 sekund och sänk på 3–5 sekunder.',dose:'3 × 10–15 repetitioner · 1 sekund upp, 3–5 ner',img:0,video:"https://pt006a.physiotoolsonline.com/physiotools/video.aspx?VCheck=-1212245469&type=HTML5&id=8391&iid=0&actualId=12851454.14298004&&ck=20130606&ts=20130606"},
{name:'Vadstretch med rakt ben',kind:'stretch',side:true,round:true,text:'Stå i gångställning med benet du ska tänja bakom det andra. Håll främre benet böjt och bakre benet rakt. Ta stöd mot en vägg eller stol. Luta framåt och neråt tills du känner tänjningen i vaden.',dose:'45–60 sekunder · 1–2 omgångar · båda sidor',img:1,video:"https://pt006a.physiotoolsonline.com/physiotools/video.aspx?VCheck=-1212245469&type=HTML5&id=435&iid=0&actualId=12851454.14298010&&ck=20130606&ts=20130606"},
{name:'Vadstretch på trappsteg',kind:'stretch',round:true,text:'Stå på ett trappsteg med båda hälarna utanför kanten. Stöd mot en vägg. Låt din vikt tänja hälarna ner mot golvet.',dose:'45–60 sekunder · 1–2 omgångar',img:2,video:"https://pt006a.physiotoolsonline.com/physiotools/video.aspx?VCheck=-1212245469&type=HTML5&id=434&iid=0&actualId=12851454.14298014&&ck=20130606&ts=20130606"},
{name:'Sittande stretch för plantarfascian',kind:'stretch',side:true,text:'Sitt med underbenet på det andra knät. Vristen är böjd; håll med ena handen om hälen. Böj med den andra handen tårna uppåt mot skenbenet.',dose:'45–60 sekunder',img:3,video:"https://pt006a.physiotoolsonline.com/physiotools/video.aspx?VCheck=-1212245469&type=HTML5&id=42300&iid=0&actualId=12851454.14298011&&ck=20130606&ts=20130606"},
{name:'Stretch mot vägg',kind:'stretch',side:true,round:true,text:'Stå vänd mot en vägg. Placera fotsulan mot väggen med hälen på golvet. För bäckenet framåt och känn tänjningen i vaden. Fokusera på stortån.',dose:'45–60 sekunder · 1–2 omgångar',img:4,video:"https://pt006a.physiotoolsonline.com/physiotools/video.aspx?VCheck=-1212245469&type=HTML5&id=1533&iid=0&actualId=12851454.14298013&&ck=20130606&ts=20130606"},
{name:'Fotledsrörlighet på stol',kind:'stretch',side:true,text:'Stå och lägg foten på en stol med hälen vid stolens framkant. Ta stöd i stolryggen. För knäet långsamt mot ryggstödet och håll hela foten på sitsen.',dose:'45–60 sekunder, alternativt 10–20 repetitioner. Appen använder hålltiden.',img:5,video:"https://pt006a.physiotoolsonline.com/physiotools/video.aspx?VCheck=-1212245469&type=HTML5&id=1541&iid=0&actualId=12851454.14298030&&ck=20130606&ts=20130606"},
{name:'Stretch för lår och vrister',kind:'stretch',text:'Börja med att sitta på knä. Sänk stussen ner till hälarna. Låt inte hälarna röra sig åt sidan.',dose:'45–60 sekunder · Tibialis anterior enligt PDF:en',img:6},
{name:'Knäböj · Natural squat',kind:'squat',text:'Stå med fötterna höftbrett och kroppstyngden centrerad. Korsa armarna framför dig i axelhöjd och tryck armbågarna lite bortåt. Sänk långsamt kroppen som om du skulle sätta dig. Tryck ifrån med fötterna för att komma upp.',dose:'3 × 10–15 repetitioner · valfritt eget tempo',img:7}
];
export function dayKey(date=new Date()){return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`}
export function validExerciseOrder(value){
  const valid=Array.isArray(value)&&value.length===exercises.length&&new Set(value).size===exercises.length&&value.every(i=>Number.isInteger(i)&&i>=0&&i<exercises.length);
  return valid?[...value]:exercises.map((_,i)=>i);
}
export function validSettings(s={}){const o={...defaults,order:validExerciseOrder(s.order)};for(const [k,lo,hi] of [['stretch',45,60],['reps',10,15],['lower',3,5],['rounds',1,2],['rest',0,120],['squatSeconds',0,60]]){if(Number.isFinite(+s[k]))o[k]=Math.min(hi,Math.max(lo,Math.round(+s[k])))}for(const k of ['sound','both'])if(typeof s[k]==='boolean')o[k]=s[k];return o}
export function preparationSeconds(phase,settings){
  const seconds=phase==='hold'?settings.stretch:phase==='squat'?settings.squatSeconds:phase==='down'?settings.lower:phase==='up'?1:0;
  return seconds>30?5:1;
}
export function signature(s){return [s.stretch,s.reps,s.lower,s.rounds].join('-')}
export function plan(s,selection=null){
  if(selection!==null&&(!Array.isArray(selection)||selection.length>exercises.length||new Set(selection).size!==selection.length||selection.some(ei=>!Number.isInteger(ei)||ei<0||ei>=exercises.length)))throw Error('Felaktigt övningsval.');
  const a=[];validExerciseOrder(s.order).filter(ei=>selection===null||selection.includes(ei)).forEach(ei=>{const e=exercises[ei];const sets=e.kind==='stretch'?(e.round?s.rounds:1):3;for(let set=1;set<=sets;set++){const sides=e.side?(ei===1||s.both?['Vänster','Höger']:['Vald sida']):[''];for(const side of sides)a.push({ei,set,sets,side,kind:e.kind,seconds:s.stretch,reps:s.reps,lower:s.lower,...(e.kind==='squat'?{squatSeconds:s.squatSeconds??10}:{})});}});return a}
export function proposal(s){if(s.stretch<60)return {key:'stretch',value:Math.min(60,s.stretch+5),label:`Stretch: ${s.stretch} → ${Math.min(60,s.stretch+5)} sekunder`};if(s.reps<15)return {key:'reps',value:s.reps+1,label:`Repetitioner per set: ${s.reps} → ${s.reps+1}`};if(s.lower<5)return {key:'lower',value:s.lower+1,label:`Tåhävning, sänkning: ${s.lower} → ${s.lower+1} sekunder`};return null}
export function eligible(state,today=dayKey()){const h=state.history.filter(x=>x.signature===signature(state.settings)&&(!state.progressAfter||x.at>state.progressAfter));const days=new Set(h.filter(x=>x.feel==='good'&&x.next==='good'&&x.day<today).map(x=>x.day));return days.size>=3&&!!proposal(state.settings)}
export function fresh(){return {version:1,settings:{...defaults,order:[...defaults.order]},history:[],exerciseHistory:[],progressAfter:null}}

// Count complete exercises, never individual sets or sides. Daily progress is
// separate from pass history: an interrupted pass still is not a completed pass.
export function dailyExerciseProgress(state,{active=null,completed=null,today=dayKey()}={}){
  const done=new Set();
  const stored=state.dailyExercises;
  for(const entry of state.exerciseHistory??[])if(entry?.day===today&&Array.isArray(entry.done))for(const ei of entry.done)if(Number.isInteger(ei)&&ei>=0&&ei<exercises.length)done.add(ei);
  if(stored?.day===today&&Array.isArray(stored.done)){
    for(const ei of stored.done)if(Number.isInteger(ei)&&ei>=0&&ei<exercises.length)done.add(ei);
  }
  if(state.history.some(record=>record.day===today)||completed?.day===today){
    exercises.forEach((_,ei)=>done.add(ei));
  }else if(active&&dayKey(new Date(active.started))===today){
    const boundary=active.index+(['done','exerciseEnd'].includes(active.phase)?1:0);
    const skipped=new Set(Array.isArray(active.skippedExerciseIds)?active.skippedExerciseIds:[]);
    active.steps.forEach((step,index)=>{
      if(!skipped.has(step.ei)&&index<boundary&&!active.steps.slice(index+1).some(next=>next.ei===step.ei))done.add(step.ei);
    });
  }
  if(stored?.day===today&&Array.isArray(stored.reopened))for(const ei of stored.reopened)done.delete(ei);
  return {day:today,done:[...done].sort((a,b)=>a-b),remaining:exercises.length-done.size};
}

export function remainingExerciseIds(state,options={}){
  const {done}=dailyExerciseProgress(state,options);
  return validExerciseOrder(state.settings.order).filter(ei=>!done.includes(ei));
}

// One row per local calendar day. Repeating an exercise never inflates its
// daily count, and re-adding work does not erase the fact it was performed.
export function mergeExerciseHistory(existing=[],incoming=[]){
  const days=new Map();
  for(const row of [...(Array.isArray(existing)?existing:[]),...(Array.isArray(incoming)?incoming:[])]){
    if(!row||typeof row.day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(row.day)||!Number.isFinite(Date.parse(row.day+'T12:00:00'))||dayKey(new Date(row.day+'T12:00:00'))!==row.day||!Array.isArray(row.done))continue;
    const done=days.get(row.day)??new Set();
    row.done.forEach(ei=>{if(Number.isInteger(ei)&&ei>=0&&ei<exercises.length)done.add(ei)});
    if(done.size)days.set(row.day,done);
  }
  return [...days].sort(([a],[b])=>a.localeCompare(b)).map(([day,done])=>({day,done:[...done].sort((a,b)=>a-b)}));
}
export function exerciseLog(state){
  const legacy=state.dailyExercises;
  return mergeExerciseHistory(state.exerciseHistory,[...(legacy?[legacy]:[]),...(state.history??[]).map(record=>({day:record.day,done:exercises.map((_,ei)=>ei)}))]);
}

// Follow-up answers may arrive days later. Never use the response date as
// the training date. Legacy terminal drafts only have their original start.
export function sessionCompletionDate(session){
  if(session.finishedAt&&session.finishedDay)return {at:session.finishedAt,day:session.finishedDay};
  return {at:session.started,day:dayKey(new Date(session.started))};
}
