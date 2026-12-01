import {GEMINI_DEFAULT_MODEL} from './config.js';
export const $=(s,r=document)=>r.querySelector(s);
export const $$=(s,r=document)=>[...r.querySelectorAll(s)];
// حالة التطبيق المشتركة
export const S={pub:{},user:null,profile:null,role:'out',guestName:'',cfg:{geminiKey:'',geminiModel:GEMINI_DEFAULT_MODEL}};
export const isMember=()=>S.role==='student'||S.role==='admin';
export function h(t,p={},...k){
  const e=document.createElement(t);
  for(const[a,v]of Object.entries(p||{})){
    if(v==null||v===false)continue;
    if(a==='class')e.className=v;
    else if(a.startsWith('on'))e.addEventListener(a.slice(2),v);
    else if(a==='style'&&typeof v==='string')e.style.cssText=v;
    else if(a in e&&a!=='list')try{e[a]=v}catch(_){e.setAttribute(a,v)}
    else e.setAttribute(a,v);
  }
  k.flat(9).forEach(c=>{if(c!=null&&c!==false)e.append(c.nodeType?c:document.createTextNode(String(c)))});
  return e;
}
let tt;
export function toast(m,ms=2600){const t=$('#toast');t.textContent=m;t.hidden=false;clearTimeout(tt);tt=setTimeout(()=>t.hidden=true,ms)}
export const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,7);
export const shuffle=a=>{a=[...a];for(let i=a.length-1;i>0;i--){const j=Math.random()*(i+1)|0;[a[i],a[j]]=[a[j],a[i]]}return a};
export function fmtTime(ms){
  if(!ms)return '';const d=new Date(ms),n=new Date();
  const t=d.toLocaleTimeString('ar-EG',{hour:'numeric',minute:'2-digit'});
  if(d.toDateString()===n.toDateString())return t;
  return d.toLocaleDateString('ar-EG',{day:'numeric',month:'short'})+' '+t;
}
export async function sha256(str){
  const b=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(str));
  return [...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('');
}
export function speak(t,l,rate){
  if(!('speechSynthesis' in window))return toast('متصفحك لا يدعم النطق الصوتي');
  try{
    const p=prefs();l=l||(/[\u0600-\u06FF]/.test(t)?'ar-SA':p.ttsLang);
    speechSynthesis.cancel();const u=new SpeechSynthesisUtterance(t);u.lang=l.startsWith('en')?p.ttsLang:l;u.rate=rate||p.rate;speechSynthesis.speak(u);
  }catch(e){}
}
export const deviceId=()=>{let d=localStorage.getItem('wf_device');if(!d){d=(crypto.randomUUID?crypto.randomUUID():uid()+uid()+uid());localStorage.setItem('wf_device',d)}return d};
export const errMsg=e=>{
  const c=(e&&e.code)||'';
  if(c.includes('network'))return 'فيه مشكلة في الإنترنت، جرّب تاني';
  if(c.includes('too-many'))return 'محاولات كتير، استنى شوية وجرّب تاني';
  if(c.includes('permission-denied'))return 'مفيش صلاحية للعملية دي';
  return 'حصلت مشكلة، جرّب تاني';
};

// تشفير كلمة السر (PBKDF2) - الـ hash بس هو اللي بيتخزن ويتقارن في قواعد قاعدة البيانات
export async function pbkdf(pw,salt){
  const k=await crypto.subtle.importKey('raw',new TextEncoder().encode(pw),'PBKDF2',false,['deriveBits']);
  const b=await crypto.subtle.deriveBits({name:'PBKDF2',salt:new TextEncoder().encode(salt),iterations:60000,hash:'SHA-256'},k,256);
  return [...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('');
}
export const hashUser=(phone,pw)=>pbkdf(pw,'wf|'+phone);
export const hashAdmin=pw=>pbkdf(pw,'wf|admin');

/* ===== التفضيلات: الثيم واللون والهدف اليومي والأصوات ===== */
export const ACCENTS={indigo:['#4F46E5','#7C3AED'],emerald:['#059669','#0D9488'],rose:['#E11D48','#DB2777'],amber:['#D97706','#EA580C'],sky:['#0284C7','#4F46E5']};
const PDEF={theme:'auto',accent:'indigo',goal:10,sfx:true,vib:true,font:'md',motion:true,rate:.85,ttsLang:'en-US',momoTts:false,notifNews:true,notifReply:true,qCount:0,hints:true};
export const prefs=()=>{try{return {...PDEF,...JSON.parse(localStorage.getItem('wf_prefs')||'{}')}}catch(e){return {...PDEF}}};
export function setPref(k,v){const p=prefs();p[k]=v;try{localStorage.setItem('wf_prefs',JSON.stringify(p))}catch(e){}applyPrefs()}
const FONTS={sm:'14.5px',md:'16px',lg:'17.5px',xl:'19px'};
export function applyPrefs(){
  const p=prefs(),r=document.documentElement,[a,b]=ACCENTS[p.accent]||ACCENTS.indigo;
  r.dataset.theme=p.theme;r.dataset.motion=p.motion?'on':'off';r.style.fontSize=FONTS[p.font]||'16px';
  r.style.setProperty('--acc',a);r.style.setProperty('--acc2',b);
  const m=document.querySelector('meta[name=theme-color]');if(m)m.content=a;
}
let _ac;
export function sfx(kind){
  const pf=prefs();
  try{
    if(pf.vib&&navigator.vibrate&&!pf.sfx)navigator.vibrate(kind==='bad'?[40,30,40]:18);
    if(!pf.sfx)return;
    _ac=_ac||new (window.AudioContext||window.webkitAudioContext)();
    const o=_ac.createOscillator(),g=_ac.createGain(),t=_ac.currentTime,f=kind==='ok'?[660,880]:kind==='done'?[523,659,784]:[220,170];
    o.type='sine';o.connect(g);g.connect(_ac.destination);
    f.forEach((x,i)=>o.frequency.setValueAtTime(x,t+i*.11));
    g.gain.setValueAtTime(.0001,t);g.gain.exponentialRampToValueAtTime(.18,t+.02);g.gain.exponentialRampToValueAtTime(.0001,t+.12*f.length+.05);
    o.start(t);o.stop(t+.12*f.length+.08);
    if(prefs().vib&&navigator.vibrate)navigator.vibrate(kind==='bad'?[40,30,40]:18);
  }catch(e){}
}
export const fnv=str=>{let h=2166136261;for(const c of String(str)){h^=c.charCodeAt(0);h=Math.imul(h,16777619)}return (h>>>0).toString(36)};
export const dayKey=(off=0)=>new Date(Date.now()+off*864e5).toLocaleDateString('sv');

export const getGroups=()=>{const g=S.pub&&S.pub.groups;return g?(Array.isArray(g)?g.filter(Boolean):Object.values(g)):(window.WF_CONFIG.groups||[])};

/* ===== الدروس (عنوان لكل مجموعة كلمات) ===== */
export const NOLESSON='بدون عنوان';
export const lessonOf=w=>(w&&w.lesson&&String(w.lesson).trim())||NOLESSON;
export function groupLessons(words){
  const m=new Map();
  words.forEach(w=>{const t=lessonOf(w);if(!m.has(t))m.set(t,{title:t,words:[],at:w.at||0});const g=m.get(t);g.words.push(w);g.at=Math.min(g.at,w.at||g.at)});
  return [...m.values()].sort((a,b)=>((a.title===NOLESSON)-(b.title===NOLESSON))||a.at-b.at);
}
export const lessonTitles=words=>groupLessons(words).map(g=>g.title).filter(t=>t!==NOLESSON);
const ORD=['الأول','الثاني','الثالث','الرابع','الخامس','السادس','السابع','الثامن','التاسع','العاشر'];
export const nextLessonName=words=>{const n=lessonTitles(words).length;return 'الدرس '+(ORD[n]||(n+1))};
export const byLesson=(list,lesson)=>!lesson||lesson==='all'?list:list.filter(w=>lessonOf(w)===(lesson==='__none'?NOLESSON:lesson));
