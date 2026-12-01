'use strict';
import {auth,db,onAuthStateChanged,signInAnonymously,signOut,dbGet,dbSet,dbRemove,
  collection,doc,getDoc,setDoc,addDoc,updateDoc,deleteDoc,onSnapshot,query,orderBy,limit,increment,writeBatch} from './fb.js';
import {S,$,$$,h,toast,uid,shuffle,fmtTime,sha256,speak,deviceId,errMsg,isMember,hashUser,hashAdmin,getGroups,NOLESSON,lessonOf,groupLessons,lessonTitles,nextLessonName,byLesson,prefs,setPref,applyPrefs,sfx,fnv,dayKey,ACCENTS} from './core.js';
import {ADMIN_NAME,SAVE_PLAIN_PW,GROUPS,RECOVERY,GEMINI_DEFAULT_MODEL} from './config.js';
import {normAny,validPhone,validName,toEnDigits,judge,splitS,cloze,levelOf,levelBounds} from './pure.js';
import * as AI from './ai.js';
import {typedAdd,photoAdd,lessonList} from './ui.js';
let adminMod=null,adminSumFn=null;const loadAdmin=()=>adminMod||(adminMod=import('./admin.js').then(m=>{adminSumFn=m.adminSummary;return m}));

document.documentElement.dataset.ready='1';
applyPrefs();
const W={admin:[],mine:[],texts:[],news:[],board:[],assign:[]};S.subs={};      // بيانات حية
let unsubs=[],Q=null,deferredInstall=null,swReg=null;
const lsGet=(k,d)=>{try{const v=JSON.parse(localStorage.getItem(k));return v==null?d:v}catch(e){return d}};
const lsSet=(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v))}catch(e){}};
const setErr=(id,m)=>{$('#'+id).textContent=m||''};
const busy=(btn,on,txt)=>{if(!btn)return;btn.disabled=on;if(on){btn._t=btn.textContent;btn.textContent=txt||'لحظة…'}else if(btn._t)btn.textContent=btn._t};

/* ================= الدخول والجلسة ================= */
function showAuth(v='login'){
  $('#splash').hidden=true;$('#app').hidden=true;$('#adminRoot').hidden=true;$('#overlay').hidden=true;$('#auth').hidden=false;
  authView(v);updateFab();
}
function authView(v){
  $$('.av').forEach(s=>s.hidden=s.dataset.v!==v);
  $('#authTabs').hidden=!['login','signup','guest'].includes(v);
  $$('#authTabs button').forEach(b=>b.classList.toggle('on',b.dataset.tab===v));
  ['eLogin','eSignup','eGuest','eAdmin','eForgot'].forEach(i=>setErr(i,''));
  if(v==='admin')checkAdmin();
}
$$('#authTabs button').forEach(b=>b.onclick=()=>authView(b.dataset.tab));
S.pub=S.pub||{};
function paintPub(){
  const sel=$('#sGroup'),cur=sel.value;
  sel.replaceChildren(h('option',{value:''},'اختر ميعاد الحصة'),...getGroups().map(g=>h('option',{value:g,selected:g===cur},g)));
  const reg=S.pub.regOpen!==false,gst=S.pub.guestsOpen!==false;
  $('#fSignup .btn').disabled=!reg;$('#fGuest .btn').disabled=!gst;
  $('#tSignupNote').textContent=reg?'':'التسجيل مقفول حاليًا. كلّم الأدمن.';
  $('#tGuestNote').textContent=gst?'':'دخول الضيوف مقفول حاليًا.';
}
async function loadPub(){try{const p=await dbGet('config/pub');if(p)S.pub=p}catch(e){}paintPub();renderBanner&&0}
paintPub();loadPub();

// زرار الأدمن يظهر لما الاسم يطابق اسم الأدمن
[['sName','adminHint1'],['gName','adminHint2']].forEach(([i,b])=>{
  $('#'+i).addEventListener('input',()=>{$('#'+b).hidden=normAny($('#'+i).value)!==normAny(ADMIN_NAME)});
  $('#'+b).onclick=()=>{authView('admin');$('#aPass').focus()};
});

const ensureAuth=async()=>auth.currentUser||(await signInAnonymously(auth)).user;
const denied=e=>!!e&&e.code==='permission-denied';
const netMsg=e=>{
  const c=(e&&e.code)||'';
  if(c==='auth/operation-not-allowed'||c==='auth/admin-restricted-operation')return 'فعّل Anonymous من Firebase ← Authentication ← Sign-in method';
  if(c.includes('network'))return 'مفيش إنترنت أو الاتصال ضعيف، جرّب تاني';
  if(/databaseURL|database/i.test((e&&e.message)||''))return 'رابط قاعدة البيانات (databaseURL) في config.js غلط. انسخه من Firebase Console ← Realtime Database.';
  return errMsg(e)+(c?` (${c})`:'');
};
const finish=async ok=>{S.authBusy=false;if(ok)await session(auth.currentUser)};

$('#fLogin').onsubmit=async e=>{
  e.preventDefault();setErr('eLogin','');
  const p=toEnDigits($('#lPhone').value),pw=$('#lPass').value,btn=$('#fLogin .btn');
  if(!validPhone(p))return setErr('eLogin','رقم الهاتف لازم يكون 11 رقم مصري يبدأ بـ 01');
  if(!pw)return setErr('eLogin','اكتب كلمة السر');
  busy(btn,true,'بدخّلك…');S.authBusy=true;let ok=false;
  try{const u=await ensureAuth(),hs=await hashUser(p,pw);await dbSet('sessions/'+u.uid,{role:'student',phone:p,h:hs,at:Date.now()});ok=true}
  catch(er){setErr('eLogin',denied(er)?'رقم الهاتف أو كلمة السر غلط':netMsg(er))}
  busy(btn,false);await finish(ok);
};

$('#fSignup').onsubmit=async e=>{
  e.preventDefault();setErr('eSignup','');
  const name=$('#sName').value.trim().replace(/\s+/g,' '),p=toEnDigits($('#sPhone').value),pw=$('#sPass').value,pw2=$('#sPass2').value,g=$('#sGroup').value,btn=$('#fSignup .btn');
  if(!validName(name))return setErr('eSignup','خطأ: لازم تكتب اسمك رباعي (4 أسماء على الأقل)');
  if(!validPhone(p))return setErr('eSignup','رقم الهاتف لازم يكون 11 رقم مصري يبدأ بـ 010 أو 011 أو 012 أو 015');
  if(pw.length<6)return setErr('eSignup','كلمة السر لازم تكون 6 حروف أو أرقام على الأقل');
  if(pw!==pw2)return setErr('eSignup','كلمتا السر مش متطابقتين');
  if(!g)return setErr('eSignup','اختر ميعاد الحصة');
  busy(btn,true,'بنعمل الحساب…');S.authBusy=true;let ok=false;
  try{
    const u=await ensureAuth(),hs=await hashUser(p,pw);
    try{await dbSet('users/'+p,{name,phone:p,group:g,status:'pending',role:'student',h:hs,...(SAVE_PLAIN_PW?{pw}:{}),createdAt:Date.now(),lastSeen:Date.now(),stats:{c:0,w:0,xp:0}})}
    catch(er){if(denied(er))throw {m:'الرقم ده مسجل بالفعل. ادخل من تبويب "دخول".'};throw er}
    await dbSet('sessions/'+u.uid,{role:'student',phone:p,h:hs,at:Date.now()});
    addDoc(collection(db,'adminNotifs'),{type:'signup',text:`طلب تسجيل جديد: ${name}`,uid:p,name,at:Date.now(),read:false}).catch(()=>{});
    ok=true;
  }catch(er){setErr('eSignup',er.m||netMsg(er))}
  busy(btn,false);await finish(ok);
};

$('#fGuest').onsubmit=async e=>{
  e.preventDefault();setErr('eGuest','');
  const n=$('#gName').value.trim().replace(/\s+/g,' ');
  if(n.length<2)return setErr('eGuest','اكتب اسمك');
  if(normAny(n)===normAny(ADMIN_NAME))return setErr('eGuest','دوس على زرار "دخول الأدمن"');
  guestIn(n,$('#fGuest .btn'));
};
async function guestIn(n,btn){
  busy(btn,true,'لحظة…');S.authBusy=true;let ok=false;
  try{const u=await ensureAuth();localStorage.setItem('wf_guest',n);await dbSet('sessions/'+u.uid,{role:'guest',name:n.slice(0,50),at:Date.now()});ok=true}
  catch(er){setErr('eGuest',netMsg(er))}
  busy(btn,false);await finish(ok);
}
$('#pendGuest').onclick=()=>{
  if(S.role==='pending'){S.pendingGate=false;enter()}
  else guestIn($('#pendName').dataset.name||'ضيف',$('#pendGuest'));
};
$('#pendOut').onclick=()=>logout();

/* --- الأدمن --- */
let adminState='unknown';
const aFails=()=>+localStorage.getItem('wf_afail')||0;
function syncAdminLinks(){$('#aForgotLink').hidden=aFails()<3}
async function checkAdmin(){
  adminState='unknown';paintAdmin();
  try{adminState=(await dbGet('meta/ready'))?'ok':'empty'}
  catch(e){adminState=denied(e)?'rules':'net'}
  paintAdmin();
}
function paintAdmin(){
  const info=$('#aInfo');
  info.className='info '+({empty:'warn',rules:'bad',net:'warn'}[adminState]||'');
  info.textContent=({empty:'قاعدة البيانات لسه فاضية. استورد ملف database-seed.json في Realtime Database (شوف README).',
    rules:'⚠️ قواعد Realtime Database مش منشورة. انسخ ملف database.rules.json في Rules واضغط Publish، وبعدين حدّث الصفحة.',
    net:'تعذر الاتصال بقاعدة البيانات. اتأكد من الإنترنت ومن رابط databaseURL في config.js.'})[adminState]||'';
}
$('#fAdmin').onsubmit=async e=>{
  e.preventDefault();setErr('eAdmin','');
  const pw=$('#aPass').value,btn=$('#aSubmit');
  if(!pw)return setErr('eAdmin','اكتب كلمة السر');
  busy(btn,true,'لحظة…');S.authBusy=true;let ok=false;
  try{
    const u=await ensureAuth(),hs=await hashAdmin(pw);
    await dbSet('sessions/'+u.uid,{role:'admin',h:hs,at:Date.now()});
    localStorage.removeItem('wf_afail');$('#aPass').value='';ok=true;
  }catch(er){
    if(denied(er)){localStorage.setItem('wf_afail',aFails()+1);setErr('eAdmin',adminState==='ok'?'كلمة السر غلط':'كلمة السر غلط، أو قاعدة البيانات لسه مش جاهزة. راجع الرسالة اللي فوق.')}
    else setErr('eAdmin',netMsg(er));
    syncAdminLinks();
  }
  busy(btn,false);await finish(ok);
};
$('#aBack').onclick=()=>authView('login');
$('#aForgotLink').onclick=()=>{
  fgStage=1;$('#fNewBox').hidden=true;$('#fqBox').hidden=false;$('#fSubmit').textContent='تأكيد الإجابات';
  $('#fqBox').replaceChildren(...RECOVERY.questions.map((q,i)=>h('label',{},q,h('input',{id:'fq'+i,autocomplete:'off'}))));
  authView('forgot');
};
$('#fBack').onclick=()=>authView('admin');
let fgFails=0,fgLock=0,fgStage=1;
$('#fForgot').onsubmit=async e=>{
  e.preventDefault();setErr('eForgot','');
  if(Date.now()<fgLock)return setErr('eForgot','محاولات كتير. استنى دقيقة وحاول تاني.');
  S.authBusy=true;
  try{
    const u=await ensureAuth();
    if(fgStage===1){
      const proof={};
      for(let i=0;i<3;i++)proof['a'+i]=await sha256(RECOVERY.salt+normAny($('#fq'+i).value));
      try{await dbSet('resets/'+u.uid,proof)}
      catch(er){if(denied(er)){if(++fgFails>=3){fgLock=Date.now()+60000;fgFails=0}throw {m:'الإجابات غير صحيحة'}}throw er}
      fgStage=2;$('#fqBox').hidden=true;$('#fNewBox').hidden=false;$('#fSubmit').textContent='حفظ كلمة السر الجديدة';
    }else{
      const np=$('#fNew').value;
      if(np.length<8)throw {m:'كلمة السر لازم تكون 8 حروف على الأقل'};
      if(np!==$('#fNew2').value)throw {m:'كلمتا السر مش متطابقتين'};
      await dbSet('admin/hash',await hashAdmin(np));
      await dbRemove('resets/'+u.uid).catch(()=>{});
      localStorage.removeItem('wf_afail');fgStage=1;toast('تم تغيير كلمة السر ✅ ادخل بيها دلوقتي',4500);authView('admin');
    }
  }catch(er){setErr('eForgot',er.m||netMsg(er))}
  S.authBusy=false;
};

/* --- الجلسة --- */
async function loadCfg(){
  try{const c=await dbGet('config/main');if(c)Object.assign(S.cfg,c)}catch(e){}
  if(!S.cfg.geminiModel)S.cfg.geminiModel=GEMINI_DEFAULT_MODEL;
}
function stopWatch(){unsubs.forEach(u=>{try{u()}catch(e){}});unsubs=[];if(adminMod)adminMod.then(m=>m.unwatchAdmin());}
// خروج مع رسالة: بيضمن إن الرسالة تفضل ظاهرة بعد ما Firebase يبلّغ بالخروج
async function kick(view,errId,msg){
  S.flash={view,errId,msg};stopWatch();
  try{if(auth.currentUser)await dbRemove('sessions/'+auth.currentUser.uid)}catch(e){}
  try{await signOut(auth)}catch(e){}
  setTimeout(()=>{if(S.flash)applyFlash()},400);
}
function applyFlash(){const f=S.flash;S.flash=null;if(!f)return showAuth();showAuth(f.view);setErr(f.errId,f.msg)}
async function session(user){
  if(S.authBusy||S.signingUp)return;
  stopWatch();Q=null;
  if(!user){S.role='out';S.user=null;S.id='';S.profile=null;W.mine=[];W.texts=[];W.board=[];applyFlash();return}
  S.user=user;
  let ss=null;
  try{ss=await dbGet('sessions/'+user.uid)}catch(e){}
  try{
    if(ss&&ss.role==='guest'){S.id=user.uid;S.guestName=ss.name||localStorage.getItem('wf_guest')||'ضيف';S.role='guest';S.profile=null;loadCfg();enter();return}
    if(ss&&ss.role==='admin')return await adminSession(user);
    if(ss&&ss.role==='student'&&ss.phone)return await memberSession(ss.phone);
  }catch(er){console.error(er);showAuth('login');setErr('eLogin',netMsg(er));return}
  S.role='out';applyFlash();
}
async function adminSession(user){
  try{await dbGet('adminCheck')}catch(e){return kick('admin','eAdmin','الجلسة انتهت أو كلمة السر اتغيرت. ادخل تاني.')}
  S.id='admin';S.role='admin';S.profile={name:ADMIN_NAME,status:'approved',role:'admin'};
  loadCfg();enter();
}
async function memberSession(phone){
  S.id=phone;let first=true;
  const ref=doc(db,'users',phone),gone='الحساب مش موجود أو اتحذف أو كلمة السر اتغيرت. ادخل تاني أو كلّم الأدمن.';
  let snap;
  try{snap=await getDoc(ref)}catch(e){return kick('login','eLogin',gone)}
  if(!snap.exists())return kick('login','eLogin',gone);
  loadCfg();
  const apply=p=>{
    S.profile=p;
    if(p.status==='rejected'){kick('login','eLogin','تم رفض طلب التسجيل أو إيقاف الحساب. كلّم الأدمن.');return}
    const role=p.status==='approved'?'student':'pending';
    const was=S.role;S.role=role;
    if(first){
      first=false;
      if(role==='pending'){S.pendingGate=true;$('#pendName').textContent=`أهلاً ${p.name.split(' ')[0]} 👋 تم إنشاء حسابك`;$('#pendName').dataset.name=p.name.split(' ')[0];showAuth('pending')}
      else enter();
    }else if(was!==role){
      if(role==='student'){toast('✅ تمت الموافقة على حسابك!',4000);notify('WordFlow','تمت الموافقة على حسابك ✅');S.pendingGate=false;enter()}
      else renderChrome();
    }else if(!S.pendingGate)softRefresh();
  };
  apply(snap.data());
  unsubs.push(onSnapshot(ref,s=>{
    if(!s.exists()){kick('login','eLogin',gone);return}
    apply(s.data());
  },e=>{if(denied(e)&&!S.changingPw)kick('login','eLogin',gone)}));
}
onAuthStateChanged(auth,u=>{session(u)});
async function logout(){
  const u=auth.currentUser;
  if(S.role==='guest')localStorage.removeItem('wf_guest');
  stopWatch();
  try{if(u)await dbRemove('sessions/'+u.uid)}catch(e){}
  try{await signOut(auth)}catch(e){}
}

/* ================= دخول التطبيق ================= */
function enter(){
  $('#splash').hidden=true;$('#auth').hidden=true;$('#adminRoot').hidden=true;$('#app').hidden=false;
  W.admin=lsGet('wf_c_aw',[]);W.news=[];W.mine=isMember()?lsGet('wf_c_mw_'+S.id,[]):[];S.cm=null;
  startWatchers();renderChrome();updateFab();
  if(S.role==='student')registerDevice();
  go('home');
  if(!localStorage.getItem('wf_onb'))setTimeout(onboard,500);
}
function renderChrome(){
  $('#btnAdmin').hidden=S.role!=='admin';
  renderBanner();
  if(['library','home','account'].includes(S.page))render();
}
const canSave=()=>S.role==='student';
const name=()=>S.role==='guest'?S.guestName:(S.profile&&S.profile.name)||'';
function startWatchers(){
  let firstNews=true,lastUnread=-1;
  unsubs.push(onSnapshot(doc(db,'config','pub'),s=>{S.pub=s.data()||{};paintPub();renderBanner();softRefresh()},()=>{}));
  unsubs.push(onSnapshot(query(collection(db,'adminWords'),orderBy('at','desc')),s=>{W.admin=s.docs.map(d=>({id:d.id,...d.data()}));lsSet('wf_c_aw',W.admin);softRefresh()},()=>{}));
  unsubs.push(onSnapshot(query(collection(db,'news'),orderBy('at','desc'),limit(50)),s=>{
    if(!firstNews)s.docChanges().forEach(c=>{if(c.type==='added'&&newsVisible(c.doc.data()))notify(c.doc.data().title||'خبر جديد',c.doc.data().body||'','news')});
    firstNews=false;W.news=s.docs.map(d=>({id:d.id,...d.data()}));updateNewsBadge();if(S.page==='news')render();
  },()=>{}));
  if(isMember()){
    unsubs.push(onSnapshot(query(collection(db,'userWords',S.id),orderBy('at','desc')),s=>{W.mine=s.docs.map(d=>({id:d.id,...d.data()}));lsSet('wf_c_mw_'+S.id,W.mine);softRefresh()},()=>{}));
    if(canSave()){
      unsubs.push(onSnapshot(collection(db,'assignments'),s=>{W.assign=s.docs.map(d=>({id:d.id,...d.data()}));softRefresh()},()=>{}));
      unsubs.push(onSnapshot(collection(db,'userSubs',S.id),s=>{S.subs=Object.fromEntries(s.docs.map(d=>[d.id,d.data()]));softRefresh()},()=>{}));
    }
    unsubs.push(onSnapshot(query(collection(db,'userTexts',S.id),orderBy('at','desc')),s=>{W.texts=s.docs.map(d=>({id:d.id,...d.data()}));softRefresh()},()=>{}));
  }
  if(S.role!=='out'){
    unsubs.push(onSnapshot(doc(db,'complaints',S.id),s=>{
      const was=S.cm;S.cm=s.exists()?s.data():null;
      const un=S.cm&&S.cm.unreadUser||0;
      if(lastUnread>=0&&un>lastUnread&&!S.chatOpen)notify('رد جديد من الأدمن','افتح لو فيه مشكلة لقراءة الرد','reply');
      lastUnread=un;if(S.page==='home')render();
    },()=>{}));
  }
  if(S.role==='admin')loadAdmin().then(m=>m.watchAdmin());
}
function softRefresh(){if(['home','library','account'].includes(S.page)&&!S.editing)render()}
function updateNewsBadge(){
  const seen=+localStorage.getItem('wf_news_seen')||0,n=NV().filter(x=>x.at>seen).length,b=$('#newsBadge');
  b.hidden=!n||S.page==='news';b.textContent=n;
}
async function registerDevice(){
  try{
    const me=S.id,acc=lsGet('wf_accts',[]);
    if(!acc.includes(me)){acc.push(me);lsSet('wf_accts',acc)}
    await setDoc(doc(db,'devices',deviceId()),{uids:{[me]:true},names:{[me]:name()},last:Date.now()},{merge:true});
    if(acc.length>1){
      S.multi=true;renderBanner();
      const k='wf_multi_'+[...acc].sort().join('_');
      if(!localStorage.getItem(k)){localStorage.setItem(k,'1');addDoc(collection(db,'adminNotifs'),{type:'multi',text:`تم تسجيل أكتر من حساب على نفس الجهاز (${acc.length} حسابات) — آخر حساب: ${name()}`,uid:me,name:name(),at:Date.now(),read:false}).catch(()=>{})}
    }
    updateDoc(doc(db,'users',me),{lastSeen:Date.now()}).catch(()=>{});
  }catch(e){}
}

/* ================= الإشعارات والتثبيت ================= */
if('serviceWorker' in navigator)navigator.serviceWorker.register('sw.js').then(r=>swReg=r).catch(()=>{});
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();deferredInstall=e;renderBanner()});
window.addEventListener('appinstalled',()=>{deferredInstall=null;renderBanner()});
function notify(title,body,kind){
  try{
    if(kind==='news'&&!prefs().notifNews)return;if(kind==='reply'&&!prefs().notifReply)return;
    if(!('Notification' in window)||Notification.permission!=='granted')return;
    if(document.visibilityState==='visible'&&!document.hidden&&S.page!=='home'&&false)return;
    if(swReg&&swReg.showNotification)swReg.showNotification(title,{body,icon:'icon-192.png',badge:'icon-192.png',dir:'rtl',lang:'ar'});
    else new Notification(title,{body,icon:'icon-192.png'});
  }catch(e){}
}
const isStandalone=()=>matchMedia('(display-mode: standalone)').matches||navigator.standalone;
function renderBanner(){
  const b=$('#banner');b.replaceChildren();
  const add=(txt,btns,cls='')=>b.append(h('div',{class:'bn '+cls},h('span',{},txt),...btns));
  if(navigator.onLine===false)add('📡 مفيش إنترنت. بعض الميزات مش هتشتغل لحد ما ترجع.',[],'warn');
  if(S.pub&&S.pub.announcement&&S.role!=='out')add('📢 '+S.pub.announcement,[],'info');
  if(S.role==='pending')add('⏳ حسابك مستني موافقة الأدمن. لحد كده تقدر تستخدم كلمات مس خديجة.',[],'warn');
  if(S.multi)add('تم تسجيل أكتر من حساب على الجهاز ده، وتم إبلاغ الأدمن.',[],'warn');
  if(!isStandalone()&&S.role!=='out'){
    if(deferredInstall)add('📲 ثبّت التطبيق على جهازك',[h('button',{class:'btn sm primary',onclick:async()=>{deferredInstall.prompt();await deferredInstall.userChoice.catch(()=>{});deferredInstall=null;renderBanner()}},'تثبيت التطبيق')]);
    else if(/iphone|ipad/i.test(navigator.userAgent)&&!localStorage.getItem('wf_ios_x'))add('📲 للتثبيت على الآيفون: اضغط مشاركة ثم "إضافة إلى الشاشة الرئيسية"',[h('button',{class:'btn sm',onclick:()=>{localStorage.setItem('wf_ios_x','1');renderBanner()}},'تمام')]);
  }
  if('Notification' in window&&Notification.permission==='default'&&S.role!=='out'&&!localStorage.getItem('wf_notif_x'))
    add('🔔 فعّل الإشعارات عشان توصلك أخبار مس خديجة والردود',[
      h('button',{class:'btn sm primary',onclick:async()=>{try{await Notification.requestPermission()}catch(e){}renderBanner();if(Notification.permission==='granted')notify('WordFlow','تم تفعيل الإشعارات ✅. ثبّت التطبيق للحصول على أفضل تجربة.')}},'تفعيل'),
      h('button',{class:'btn sm',onclick:()=>{localStorage.setItem('wf_notif_x','1');renderBanner()}},'لاحقًا')]);
}

/* ================= التنقل ================= */
const MAIN=['home','news','library','account'];
S.page='home';S.stack=[];
const P={};
function go(page,arg){
  stopQuizSafe();if(S.cleanup){S.cleanup();S.cleanup=null}
  if(MAIN.includes(page))S.stack=[];else if(S.page!==page&&S.page)S.stack.push(S.page);
  S.page=page;S.arg=arg;S.editing=false;render();scrollTo(0,0);
  const mn=$('#main');mn.classList.add('enter');clearTimeout(go.t);go.t=setTimeout(()=>mn.classList.remove('enter'),900);
}
function back(){stopQuizSafe();if(S.cleanup){S.cleanup();S.cleanup=null}const p=S.stack.pop()||'home';S.page=p;S.editing=false;render()}
function render(){
  const main=$('#main');
  $$('#nav button').forEach(b=>b.classList.toggle('on',b.dataset.page===(MAIN.includes(S.page)?S.page:S.parent||'home')));
  $('#btnBack').hidden=MAIN.includes(S.page);
  if(S.page==='news'){localStorage.setItem('wf_news_seen',String(Math.max(0,...NV().map(x=>x.at))));}
  updateNewsBadge();
  main.replaceChildren();
  (P[S.page]||P.home)(main);
  [...main.children].forEach((c,i)=>c.style.setProperty('--i',i));updateFab();
}
$$('#nav button').forEach(b=>b.onclick=()=>go(b.dataset.page));
$('#btnBack').onclick=back;
$('#btnAdmin').onclick=()=>loadAdmin().then(m=>m.openAdmin({exit:()=>{$('#adminRoot').hidden=true;$('#app').hidden=false}}));
const locked=()=>toast(S.role==='pending'?'حسابك لسه مستني موافقة الأدمن ⏳':isMember()?'الأدمن قفل الميزة دي على حسابك 🔒':'لازم تسجّل دخول الأول عشان تستخدم ده 🔒',3200);
function openOverlay(node){const o=$('#overlay');o.replaceChildren(node);o.hidden=false;document.body.classList.add('noscroll');S.momoOpen=false}
function closeOverlay(){const o=$('#overlay');o.hidden=true;o.replaceChildren();document.body.classList.remove('noscroll');S.chatOpen=false;S.momoOpen=false;if(S.chatUnsub){S.chatUnsub();S.chatUnsub=null}updateFab()}

/* ---- الإحصائيات ---- */
function stats(){
  if(canSave()&&S.profile)return {c:0,w:0,xp:0,...(S.profile.stats||{}),wp:S.profile.wp||{},hist:S.profile.hist||{}};
  return {c:0,w:0,xp:0,...lsGet('wf_lstats',{}),wp:{},hist:lsGet('wf_lhist',{})};
}
function streak(){
  const sk=canSave()&&S.profile?S.profile.streak:lsGet('wf_lstreak',null);
  return sk&&(sk.last===dayKey()||sk.last===dayKey(-1))?sk.n:0;
}
const accOf=s=>{const t=s.c+s.w;return t?Math.round(s.c/t*100)+'%':'—'};
function bump(ok,it,o={}){
  const xpv=o.xp==null?10:o.xp;
  if(canSave()){
    const up={lastSeen:Date.now(),[ok?'stats.c':'stats.w']:increment(1)};
    if(ok&&xpv)up['stats.xp']=increment(xpv);
    const today=dayKey(),sk=S.profile.streak||{n:0,last:''};
    if(sk.last!==today){up.streak={n:sk.last===dayKey(-1)?sk.n+1:1,last:today};S.profile.streak=up.streak}
    if(it.wid){
      up[`wp.${it.wid}.${ok?'ok':'bad'}`]=increment(1);
      const cur=(S.profile.srs||{})[it.wid]||{b:0,d:0},nb=ok?Math.min(5,cur.b+1):1,nd=dnum()+(ok?SRS_DAYS[nb]:0);
      up[`srs.${it.wid}`]={b:nb,d:nd};S.profile.srs={...(S.profile.srs||{}),[it.wid]:{b:nb,d:nd}};
    }
    up[`hist.${today}.t`]=increment(1);if(ok)up[`hist.${today}.c`]=increment(1);
    updateDoc(doc(db,'users',S.id),up).catch(()=>{});
  }else{
    const s=lsGet('wf_lstats',{c:0,w:0,xp:0});if(ok){s.c++;s.xp+=xpv}else s.w++;lsSet('wf_lstats',s);
    const hs=lsGet('wf_lhist',{}),dk=dayKey();hs[dk]=hs[dk]||{t:0,c:0};hs[dk].t++;if(ok)hs[dk].c++;lsSet('wf_lhist',hs);
    const sk=lsGet('wf_lstreak',{n:0,last:''}),today=dayKey();if(sk.last!==today){lsSet('wf_lstreak',{n:sk.last===dayKey(-1)?sk.n+1:1,last:today})}
  }
}

/* ================= الرئيسية ================= */
const weekData=hist=>Array.from({length:7},(_,i)=>{const o=i-6,k=dayKey(o),d=new Date(Date.now()+o*864e5);return {k,c:((hist||{})[k]||{}).c||0,t:((hist||{})[k]||{}).t||0,l:d.toLocaleDateString('ar-EG',{weekday:'short'})}});
function weekChart(hist){
  const w=weekData(hist),mx=Math.max(5,...w.map(x=>x.c));
  return h('div',{class:'wk'},...w.map((x,i)=>h('div',{class:'wkc'+(i===6?' today':''),title:`${x.c} إجابة صحيحة`},h('em',{},x.c?String(x.c):''),h('i',{style:`height:${Math.max(5,x.c/mx*100)}%`}),h('small',{},x.l))));
}
function wordOfDay(){
  const pool=W.admin.length?W.admin:(isMember()?W.mine:[]);
  return pool.length?pool[Math.floor(Date.now()/864e5)%pool.length]:null;
}
P.home=m=>{
  const st=stats(),pf=prefs(),lv=levelOf(st.xp),[a,b]=levelBounds(lv),pct=Math.max(2,Math.round((st.xp-a)/(b-a)*100));
  const mastered=Object.values(st.wp||{}).filter(x=>x.ok>=3).length,total=W.admin.length+(isMember()?W.mine.length:0);
  const un=S.cm&&S.cm.unreadUser||0,today=(st.hist[dayKey()]||{}).c||0,goal=pf.goal,gp=Math.min(100,Math.round(today/goal*100));
  const wod=wordOfDay(),sk=streak();
  const tile=(ic,t,sub,ok,fn,col)=>h('button',{class:'tile'+(ok?'':' locked'),style:`--tc:${col}`,onclick:ok?fn:locked},h('span',{class:'ti'},ic),h('b',{},t),h('small',{},ok?sub:'🔒 للمسجّلين'));
  m.append(h('div',{class:'dash'},
    h('div',{class:'col-a'},
      h('p',{class:'hello'},'أهلاً ',h('b',{},(name()||'').split(' ')[0]||'بيك'),' 👋',h('small',{},new Date().toLocaleDateString('ar-EG',{weekday:'long',day:'numeric',month:'long'}))),
      h('div',{class:'lvl card2'},
        h('div',{class:'ring',style:`--p:${pct}`},h('b',{},String(lv)),h('small',{},'المستوى')),
        h('div',{class:'lvl-info'},
          h('div',{class:'lt'},'مستواك في الكلمات'),
          h('div',{class:'lvl-nums'},h('span',{},h('b',{},String(mastered)),' محفوظة'),h('span',{},h('b',{},String(total)),' متاحة'),sk?h('span',{class:'fire'},'🔥 ',h('b',{},String(sk)),' يوم'):null),
          h('div',{class:'xp'},h('i',{style:`width:${pct}%`})),
          h('small',{class:'muted'},`${st.xp} نقطة · باقي ${Math.max(0,b-st.xp)} للمستوى الجاي`))),
      h('div',{class:'goal card2'},
        h('div',{class:'ring sm'+(gp>=100?' done':''),style:`--p:${gp}`},h('b',{},gp>=100?'✓':String(today))),
        h('div',{class:'lvl-info'},h('div',{class:'lt'},'هدف النهارده'),h('small',{class:'muted'},gp>=100?'🎉 حققت هدفك! كمّل براحتك':`${today} من ${goal} إجابة صحيحة`))),
      (()=>{const oa=openAssign();return oa.length?h('div',{class:'card2 hwc'},h('div',{class:'lt'},`📋 واجبات مطلوبة (${oa.length})`),...oa.slice(0,2).map(a=>h('div',{class:'hwr'},h('b',{},a.title),h('small',{class:a.due<Date.now()?'warn':'muted'},dueText(a.due)))),h('button',{class:'btn sm primary',onclick:()=>go('homework')},'فتح الواجبات')):null})(),
      h('div',{class:'card2'},h('div',{class:'lt'},'نشاطك آخر 7 أيام'),weekChart(st.hist))),
    h('div',{class:'col-b'},
      h('button',{class:'hero',onclick:()=>go('setup')},h('span',{class:'play'},'▶'),h('span',{class:'ht'},'ابدأ اختبار',h('small',{},'اختار النوع والكلمات وابدأ'))),
      wod?h('div',{class:'wod card2'},h('div',{class:'wl'},'💡 كلمة اليوم'),h('div',{class:'ww',dir:'ltr'},wod.en),h('div',{class:'wm',dir:'rtl'},wod.ar||''),h('button',{class:'m',onclick:()=>speak(wod.en)},'🔊 استمع')):null,
      h('div',{class:'grid'},
        tile('⭐','كلمات مس خديجة',`${W.admin.length} كلمة`,true,()=>go('adminWords'),'#F59E0B'),
        tile('🃏','مذاكرة بالبطاقات','قلّب وحفّظ',true,()=>go('study',{src:'admin'}),'#8B5CF6'),
        tile('🎯','تحدي اليوم','10 كلمات + مكافأة',true,()=>startDaily(),'#EF4444'),
        tile('🎮','ألعاب الكلمات','ذاكرة · حروف · سرعة',true,()=>go('games',{src:'admin'}),'#14B8A6'),
        (()=>{const t=tile('📋','الواجبات',openAssign().length?`${openAssign().length} مطلوب`:'مفيش واجب',canSave(),()=>go('homework'),'#F43F5E');if(openAssign().length)t.append(h('i',{class:'badge'},String(openAssign().length)));return t})(),
        (()=>{const n=dueWords().length,t=tile('🔁','مراجعة اليوم',n?`${n} كلمة مستحقة`:'مفيش مراجعة',canSave(),startReview,'#0891B2');if(n)t.append(h('i',{class:'badge'},String(n)));return t})(),
        tile('📝','كلماتي',`${W.mine.length} كلمة`,isMember(),()=>go('library'),'#0EA5E9'),
        tile('🧠','مراجعة الضعيفة','كلمات بتغلط فيها',isMember(),()=>{S.preSrc='weak';go('setup')},'#EC4899'),
        tile('🧩','نص من كلمات','اعمل نص بكلماتك',isMember()&&can('ai'),()=>go('wordsText'),'#10B981'),
        tile('✨','نص بالذكاء الاصطناعي','اكتب موضوع واحصل على نص',isMember()&&can('ai'),()=>go('aiText'),'#6366F1'),
        h('button',{class:'tile help',style:'--tc:#F97316',onclick:()=>openMomo({menu:true})},h('span',{class:'ti'},'🤖'),h('b',{},'لو فيه مشكلة'),h('small',{},'مساعدة سريعة'),un?h('i',{class:'badge'},String(un)):null)))));
};

/* كلمات الأدمن (عرض + اختبار) */
P.adminWords=m=>{
  S.parent='home';
  m.append(h('h2',{},'⭐ كلمات مس خديجة'),
    h('p',{class:'muted'},`${W.admin.length} كلمة`),
    h('button',{class:'btn primary',onclick:()=>{S.preSrc='admin';S.preLesson='all';go('setup')}},'اختبرني بكل الكلمات'));
  m.append(lessonList(W.admin,w=>h('div',{class:'prow ro'},h('b',{dir:'ltr',class:'wd',title:'تفاصيل الكلمة',onclick:()=>openWord(w)},w.en),h('span',{dir:'rtl'},w.ar||'—'),h('button',{class:'m','aria-label':'استمع',onclick:()=>speak(w.en)},'🔊')),
    {empty:'مفيش كلمات لسه. هتظهر هنا أول ما مس خديجة تضيفها.',onEdit:v=>S.editing=v,mastered:w=>(((stats().wp||{})[w.id])||{}).ok>=3,
     tools:g=>{const v=g.title===NOLESSON?'__none':g.title;return [['▶',()=>{S.preSrc='admin';S.preLesson=v;go('setup')}],['🃏',()=>go('study',{src:'admin',lesson:v})],['🎮',()=>go('games',{src:'admin',lesson:v})]]}}));
};

/* ================= إعداد الاختبار ================= */
P.setup=m=>{
  S.parent='home';
  const s=lsGet('wf_settings',{time:10,timer:true,auto:false});
  const mem=isMember(),src0=S.preSrc==='weak'&&mem?'weak':S.preSrc==='admin'?'admin':(mem&&W.mine.length?'mine':'admin');S.preSrc=null;
  m.innerHTML=`<h2>بدء الاختبار</h2>
  <h3>الكلمات من</h3>
  <div class="modes">
   <label><input type="radio" name="src" value="admin" ${src0==='admin'?'checked':''}><span><b>كلمات مس خديجة</b>الكلمات اللي رفعها الأدمن</span></label>
   <label class="${mem?'':'locked'}"><input type="radio" name="src" value="mine" ${mem?'':'disabled'} ${src0==='mine'?'checked':''}><span><b>كلماتي</b>${mem?'الكلمات اللي أضفتها':'🔒 للمسجّلين فقط'}</span></label>
   <label class="${mem?'':'locked'}"><input type="radio" name="src" value="weak" ${mem?'':'disabled'} ${src0==='weak'?'checked':''}><span><b>الكلمات الضعيفة 🧠</b>${mem?'الكلمات اللي بتغلط فيها أكتر':'🔒 للمسجّلين فقط'}</span></label>
  </div>
  <div id="lessonBox"><h3>الدرس</h3><select id="lessonSel"></select></div>
  <h3>نوع الاختبار</h3>
  <div class="modes">
   <label><input type="radio" name="mode" value="w-ar2en" checked><span><b>كلمات: من العربية</b>يظهر المعنى وتقول الكلمة بالإنجليزية</span></label>
   <label><input type="radio" name="mode" value="w-en2ar"><span><b>كلمات: من الإنجليزية</b>تظهر الكلمة وتقول معناها بالعربية</span></label>
   <label><input type="radio" name="mode" value="pron"><span><b>النطق</b>ينطق التطبيق الكلمة وتكررها بصوتك</span></label>
   <label><input type="radio" name="mode" value="choice"><span><b>اختيار من متعدد</b>اختار المعنى الصح من 4 اختيارات (بدون صوت)</span></label>
   <label><input type="radio" name="mode" value="type"><span><b>اكتب الكلمة</b>يظهر المعنى وتكتب الإملاء الصحيح</span></label>
   <label><input type="radio" name="mode" value="dictate"><span><b>إملاء: استمع واكتب</b>بتسمع الكلمة وتكتبها بالإنجليزي</span></label>
   <label class="${mem?'':'locked'}"><input type="radio" name="mode" value="text" ${mem?'':'disabled'}><span><b>النصوص</b>${mem?'جملة بعد جملة بالترجمة أو الإكمال':'🔒 للمسجّلين فقط'}</span></label>
  </div>
  <select id="textSel" hidden></select>
  <div class="panel">
   <label for="tRange">وقت الإجابة: <output id="tOut">${s.time}</output> ثانية</label>
   <input type="range" id="tRange" min="3" max="30" step="1" value="${s.time}">
   <label class="chk"><input type="checkbox" id="tOn" ${s.timer?'checked':''}> تفعيل المؤقت</label>
   <label class="chk"><input type="checkbox" id="autoNext" ${s.auto?'checked':''}> الانتقال التلقائي للسؤال التالي</label>
   <label for="qCnt">عدد الأسئلة</label>
   <select id="qCnt">${[[0,'كل الكلمات'],[10,'10 أسئلة'],[20,'20 سؤال'],[30,'30 سؤال'],[50,'50 سؤال']].map(([v,t])=>`<option value="${v}" ${prefs().qCount===v?'selected':''}>${t}</option>`).join('')}</select>
  </div>
  <p id="setupMsg" class="warn"></p>
  <button id="startQ" class="btn primary wide">ابدأ</button>`;
  const sel=$('#textSel');
  sel.replaceChildren(h('option',{value:'all'},'كل النصوص'),...W.texts.map(t=>h('option',{value:t.id},t.title)));
  const mode=()=>$('input[name=mode]:checked').value,src=()=>$('input[name=src]:checked').value;
  const preL=S.preLesson||'all';S.preLesson=null;
  const fillL=()=>{
    const sc=src(),box=$('#lessonBox');if(sc==='weak'){box.hidden=true;return}
    box.hidden=false;const ws=sc==='mine'?W.mine:W.admin,cur=$('#lessonSel').value||preL;
    $('#lessonSel').replaceChildren(h('option',{value:'all'},`كل الدروس (${ws.length})`),...groupLessons(ws).map(g=>{const v=g.title===NOLESSON?'__none':g.title;return h('option',{value:v},`${g.title} (${g.words.length})`)}));
    $('#lessonSel').value=[...$('#lessonSel').options].some(o=>o.value===cur)?cur:'all';
  };
  $$('input[name=src]').forEach(r=>r.onchange=()=>{$('#lessonSel').value='';fillL()});fillL();
  const sync=()=>{sel.hidden=mode()!=='text'};
  $$('input[name=mode]').forEach(r=>r.onchange=sync);sync();
  $('#tRange').oninput=e=>$('#tOut').textContent=e.target.value;
  $('#startQ').onclick=()=>{
    lsSet('wf_settings',{time:+$('#tRange').value,timer:$('#tOn').checked,auto:$('#autoNext').checked});
    const md=mode();let items=buildItems(md,src(),sel.value,$('#lessonSel').value);const cn=+$('#qCnt').value;setPref('qCount',cn);if(cn>0)items=items.slice(0,cn);
    if(!items.length){
      $('#setupMsg').textContent=md==='text'?'لا توجد نصوص محفوظة. أضف نصًا من مكتبتي.':
        (src()==='admin'?'مفيش كلمات من مس خديجة لسه.':src()==='weak'?'مفيش كلمات ضعيفة لحد دلوقتي 👏 اختبر نفسك الأول.':'مفيش كلمات عندك لسه. أضف كلمات من مكتبتي.')+(md==='pron'?'':md==='choice'?' (محتاج 4 كلمات على الأقل ليها معاني مختلفة)':' (الكلمات اللي لها معنى عربي فقط تظهر في هذا النوع)');
      return;
    }
    go('quiz',{items,mode:md});
  };
};
function choiceItems(list,pool){
  const first=w=>w.ar.split(/[،,\/؛;]+/)[0].trim();
  const ars=[...new Set(pool.map(first).filter(Boolean))];
  if(ars.length<4)return [];
  return list.map(w=>{const right=first(w);
    return {kind:'choice',wid:w.id,lang:'en-US',prompt:w.en,pdir:'ltr',hint:'اختار المعنى الصحيح',answers:[right],show:right,adir:'rtl',speak:w.en,canSpeak:true,
      options:shuffle([right,...shuffle(ars.filter(x=>x!==right)).slice(0,3)])}});
}
function buildItems(md,src,tid,lesson){
  if(md==='text'){
    const ts=tid==='all'?W.texts:W.texts.filter(t=>t.id===tid),out=[];
    ts.forEach(t=>t.sentences.forEach(s=>out.push(s.ar?
      {kind:'sent',lang:'en-US',prompt:s.ar,pdir:'rtl',hint:'قل الجملة بالإنجليزية',answers:[s.en],show:s.en,adir:'ltr',speak:s.en}:
      {kind:'sent',lang:'en-US',prompt:cloze(s.en),pdir:'ltr',hint:'أكمل الجملة وقلها كاملة',answers:[s.en],show:s.en,adir:'ltr',speak:s.en})));
    return out;
  }
  const wp=stats().wp||{};
  const base=src==='weak'?[...W.admin,...W.mine].filter(w=>((wp[w.id]||{}).bad||0)>((wp[w.id]||{}).ok||0)):byLesson(src==='mine'?W.mine:W.admin,lesson);
  const pool=base.filter(w=>md==='pron'||md==='dictate'||w.ar);
  if(md==='choice')return choiceItems(shuffle(pool),pool);
  if(md==='dictate')return shuffle(pool).map(w=>({kind:'type',dictate:true,wid:w.id,lang:'en-US',prompt:'🔊',pdir:'ltr',hint:'استمع واكتب الكلمة اللي سمعتها',answers:[w.en],show:w.en,adir:'ltr',speak:w.en,canSpeak:true,auto:true}));
  if(md==='type')return shuffle(pool).map(w=>({kind:'type',wid:w.id,lang:'en-US',prompt:w.ar,pdir:'rtl',hint:'اكتب الكلمة بالإنجليزية',answers:[w.en],show:w.en,adir:'ltr',speak:w.en}));
  return shuffle(pool).map(w=>md==='w-ar2en'?{wid:w.id,lang:'en-US',prompt:w.ar,pdir:'rtl',hint:'قل الكلمة بالإنجليزية',answers:[w.en],show:w.en,adir:'ltr',speak:w.en}
    :md==='w-en2ar'?{wid:w.id,lang:'ar-SA',prompt:w.en,pdir:'ltr',hint:'قل معنى الكلمة بالعربية',answers:w.ar.split(/[،,\/؛;]+/).map(x=>x.trim()).filter(Boolean),show:w.ar,adir:'rtl',speak:w.en,canSpeak:true}
    :{wid:w.id,lang:'en-US',prompt:'🔊',pdir:'ltr',hint:'استمع ثم كرر الكلمة بصوتك',answers:[w.en],show:w.en,adir:'ltr',speak:w.en,canSpeak:true,auto:true});
}

/* ================= الاختبار ================= */
const isVk=it=>it.kind==='choice'||it.kind==='type';
function drawChoices(it){
  $('#choices').replaceChildren(...it.options.map(o=>h('button',{class:'choice',dir:'auto',onclick:e=>{
    if(!Q||Q.answered)return;
    const good=o===it.answers[0];Q.answered=true;
    $$('#choices .choice').forEach(b=>{b.disabled=true;if(b.textContent===it.answers[0])b.classList.add('right')});
    e.currentTarget.classList.add(good?'right':'wrong');
    if(good)Q.c++;else Q.missed.add(Q.i);bump(good,it);sfx(good?'ok':'bad');
    setRes(good?'ok':'bad',good?'إجابة صحيحة':'إجابة خاطئة');reveal();autoNext();
  }},o)));
}
function submitType(){
  if(!Q||Q.answered||Q.busy)return;
  const it=Q.items[Q.i],v=$('#typeIn').value.trim();if(!v)return;
  heard(it,[v],null,'كتبتَ: ');
}
const voiceMode=()=>AI.hasKey()&&AI.canRecord()?'ai':AI.SR?'sr':'none';
P.quiz=m=>{
  S.parent='home';
  const a=S.arg;if(!a||!a.items){go('setup');return}
  Q={items:a.items,i:0,c:0,mode:a.mode,daily:!!a.daily,assign:a.assign||null,missed:new Set()};
  m.innerHTML=`<div class="bar"><i id="prog"></i></div>
  <div class="qmeta"><span id="qCount"></span><span id="clock" class="clock"></span></div>
  <div class="qcard"><p id="qHint" class="muted"></p><div id="qPrompt" class="prompt"></div>
   <div class="spk"><button id="qSpeak" class="ghost">🔊 استمع للنطق</button><button id="qSlow" class="ghost" hidden>🐢 بطيء</button></div><div id="qAnswer" class="answer" hidden></div></div>
  <div id="qRes" class="res" role="status" aria-live="polite"></div>
  <div id="choices" class="choices" hidden></div>
  <div id="typeBox" class="typebox" hidden><input id="typeIn" dir="ltr" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="اكتب الكلمة بالإنجليزية"><button id="typeGo" class="btn primary">تحقق</button></div>
  <button id="mic" class="mic" aria-label="تحدث"><svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="9" y="3" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg></button>
  <p id="micNote" class="muted center"></p>
  <div id="selfGrade" class="row" hidden><button class="btn" data-g="1">عرفتها</button><button class="btn" data-g="0">لم أعرفها</button></div>
  <div class="row"><button id="pause" class="btn">إيقاف مؤقت</button><button id="reveal" class="btn">إظهار الإجابة</button><button id="next" class="btn primary">التالي</button></div>`;
  $('#mic').onclick=listen;$('#next').onclick=nextQ;
  $('#typeGo').onclick=submitType;$('#typeIn').onkeydown=e=>{if(e.key==='Enter')submitType()};
  $('#reveal').onclick=()=>{if(Q)reveal()};
  $('#qSpeak').onclick=()=>{if(Q)speak(Q.items[Q.i].speak,'en-US')};
  $('#qSlow').onclick=()=>{if(Q)speak(Q.items[Q.i].speak,'en-US',.5)};
  $('#pause').onclick=()=>{
    if(!Q||Q.answered)return;
    Q.paused=!Q.paused;$('#pause').textContent=Q.paused?'استئناف':'إيقاف مؤقت';
    if(Q.paused)abortListen();
    setRes(Q.paused?'warn':'',Q.paused?'المؤقت متوقف':'');
  };
  $$('#selfGrade [data-g]').forEach(b=>b.onclick=()=>{
    if(!Q||Q.answered)return;
    const ok=b.dataset.g==='1',it=Q.items[Q.i];
    Q.answered=true;Q.graded=true;if(ok)Q.c++;else Q.missed.add(Q.i);bump(ok,it);
    $('#selfGrade').hidden=true;sfx(ok?'ok':'bad');setRes(ok?'ok':'bad',ok?'أحسنت':'راجعها لاحقًا');autoNext();
  });
  renderQ();
};
function stopQuizSafe(){
  if(!Q)return;
  clearInterval(Q.tid);abortListen();
  try{speechSynthesis.cancel()}catch(e){}
  Q=null;
}
function abortListen(){
  if(!Q)return;
  if(Q.rec){const r=Q.rec;Q.rec=null;Q.aborted=true;try{r.stop()}catch(e){}}
  AI.abortRecognize();
  const mic=$('#mic');if(mic)mic.classList.remove('on');
}
function setRes(k,t,s){const r=$('#qRes');if(!r)return;r.className='res '+k;r.replaceChildren(t?h('b',{},t):'',s?h('small',{},s):'')}
function renderQ(){
  const it=Q.items[Q.i],set=lsGet('wf_settings',{time:10,timer:true,auto:false});
  Object.assign(Q,{tips:0,answered:false,timedOut:false,paused:false,busy:false,graded:false,rec:null,aborted:false,set});
  $('#qCount').textContent=`${Q.i+1} / ${Q.items.length}`;
  $('#prog').style.width=(Q.i/Q.items.length*100)+'%';
  $('#qHint').textContent=it.hint;$('#qHint').hidden=!prefs().hints;
  const p=$('#qPrompt');p.textContent=it.prompt;p.dir=it.pdir;p.className='prompt '+(it.pdir==='rtl'?'ar':'en');
  $('#qSpeak').hidden=!(it.canSpeak||it.kind==='sent');$('#qSlow').hidden=!it.dictate;
  $('#qAnswer').hidden=true;$('#selfGrade').hidden=true;setRes('','');
  $('#pause').textContent='إيقاف مؤقت';
  $('#next').textContent=Q.i+1<Q.items.length?'التالي':'إنهاء';
  const vm=voiceMode(),mic=$('#mic'),vk=isVk(it);
  mic.disabled=vm==='none';mic.classList.remove('on');mic.hidden=vk;$('#micNote').hidden=vk;
  $('#choices').hidden=it.kind!=='choice';$('#typeBox').hidden=it.kind!=='type';
  if(it.kind==='choice')drawChoices(it);
  if(it.kind==='type'){$('#typeIn').value='';setTimeout(()=>{try{$('#typeIn').focus()}catch(e){}},50)}
  $('#micNote').textContent=vm==='ai'?'اضغط الميكروفون وتكلم (عربي أو إنجليزي). اضغط تاني لو خلصت.':vm==='sr'?'اضغط الميكروفون وتكلم.':'متصفحك لا يدعم التسجيل. اظهر الإجابة وقيّم نفسك.';
  if(vm==='none'&&!vk)$('#selfGrade').hidden=false;
  startTimer();
  if(it.auto)speak(it.speak,'en-US');
}
function startTimer(){
  clearInterval(Q.tid);Q.left=Q.set.time;
  const c=$('#clock');c.hidden=!Q.set.timer;if(!Q.set.timer)return;
  const draw=()=>{c.textContent=Q.left;c.className='clock'+(Q.left<=3?' low':'')};draw();
  const q=Q;
  q.tid=setInterval(()=>{
    if(q.paused||q.answered||q.busy||q.rec)return;
    q.left--;draw();if(q.left<=0)timeUp();
  },1000);
}
function timeUp(){
  clearInterval(Q.tid);if(Q.answered)return;
  Q.timedOut=true;Q.missed.add(Q.i);abortListen();Q.answered=true;sfx('bad');reveal();
  setRes('warn','انتهى الوقت');autoNext();
}
function reveal(){
  const it=Q.items[Q.i],a=$('#qAnswer');
  a.textContent=it.show;a.dir=it.adir;a.hidden=false;
  if(voiceMode()==='none'&&!Q.graded&&!Q.answered&&!isVk(it))$('#selfGrade').hidden=false;
}
function autoNext(){if(Q&&Q.set.auto){const i=Q.i,q=Q;setTimeout(()=>{if(Q===q&&Q.i===i)nextQ()},1800)}}
async function listen(){
  if(!Q||Q.answered||Q.busy||Q.paused)return;
  if(Q.rec){Q.rec.stop();return}                       // ضغطة تانية = خلصت كلام
  const q=Q,it=q.items[q.i],vm=voiceMode(),mic=$('#mic');
  try{speechSynthesis.cancel()}catch(e){}
  if(vm==='none')return setRes('warn','متصفحك لا يدعم التسجيل','اظهر الإجابة وقيّم نفسك.');
  setRes('','');
  if(vm==='sr'){
    mic.classList.add('on');setRes('','بسمعك… اتكلم');q.listening=true;
    try{const alts=await AI.recognize(it.lang);mic.classList.remove('on');q.listening=false;if(Q===q&&!q.answered)heard(it,alts,null)}
    catch(e){mic.classList.remove('on');q.listening=false;if(Q===q&&!q.answered&&!q.aborted&&!q.timedOut)setRes('warn','لم أسمعك',AI.micError(e))}
    return;
  }
  // وضع الذكاء الاصطناعي: تسجيل ثم تفريغ بـ Gemini
  let r;
  try{r=await AI.record({onLevel:l=>{mic.style.setProperty('--lvl',l.toFixed(2))}})}
  catch(e){return setRes('warn','تعذر تشغيل الميكروفون',AI.micError(e))}
  q.rec=r;q.aborted=false;mic.classList.add('on');setRes('','بسمعك… اتكلم');
  let blob;
  try{blob=await r.done}catch(e){q.rec=null;mic.classList.remove('on');return setRes('warn','حصل خطأ في التسجيل',AI.micError(e))}
  q.rec=null;mic.classList.remove('on');mic.style.removeProperty('--lvl');
  if(Q!==q||q.answered||q.aborted)return;
  if(!r.heardAnything()||blob.size<1200)return setRes('warn','مسمعتكش','قرّب من الميكروفون وحاول تاني.');
  q.busy=true;setRes('','بحلل صوتك…');
  let alts;
  try{alts=await AI.transcribe(blob,it.lang)}
  catch(e){q.busy=false;if(Q===q){
    if(AI.SR&&String(e.message)!=='BAD_KEY'&&String(e.message)!=='NO_KEY')setRes('warn','تعذر تحليل الصوت',AI.aiError(e)+' جرّب تاني.');
    else setRes('warn','تعذر تحليل الصوت',AI.aiError(e));}return}
  q.busy=false;
  if(Q!==q||q.answered)return;
  if(!alts.length)return setRes('warn','مسمعتكش','قرّب من الميكروفون وحاول تاني.');
  heard(it,alts,blob);
}
function heard(it,alts,blob,lbl='سمعتُ: '){
  const ok=judge(it,alts);
  if(blob&&canSave()&&shouldRecord(it))saveRecording(it,alts[0],ok,blob);
  if(ok){Q.answered=true;Q.c++;bump(true,it);sfx('ok');reveal();setRes('ok','إجابة صحيحة',lbl+alts[0]);autoNext()}
  else{
    Q.missed.add(Q.i);bump(false,it);sfx('bad');setRes('bad','حاول مرة أخرى',lbl+alts[0]);
    if(blob&&AI.hasKey()&&it.lang==='en-US'&&(Q.tips||0)<2&&alts[0].length<40){
      Q.tips=(Q.tips||0)+1;const q=Q,i=Q.i;
      AI.pronTip(it.show,alts[0]).then(t=>{if(Q===q&&q.i===i&&t&&$('#qRes'))$('#qRes').append(h('small',{class:'tip'},'💡 '+t))}).catch(()=>{});
    }
  }
}
const recKey=it=>it.wid||('t'+fnv(it.show+it.lang));
const recPending=new Set();
const shouldRecord=it=>{const k=recKey(it);return S.cfg.recordVoice!==false&&S.profile&&!(S.profile.rec&&S.profile.rec[k])&&!recPending.has(k)};
// بنسجّل أول محاولة بس لكل كلمة. لو الأدمن مسح التسجيل بيتسجل تاني.
async function saveRecording(it,said,ok,blob){
  const key=recKey(it);recPending.add(key);
  try{
    if(blob.size>700000)return;
    const data=await new Promise((res,rej)=>{const r=new FileReader();r.onload=()=>res(String(r.result).split(',')[1]);r.onerror=rej;r.readAsDataURL(blob)});
    let stored=true;
    try{await setDoc(doc(db,'recordings',S.id,key),{name:name(),phone:S.profile.phone||'',prompt:String(it.prompt),expected:it.show,heard:said,ok,lang:it.lang,mime:(blob.type||'audio/webm').split(';')[0],data,at:Date.now()})}
    catch(e){stored=denied(e)}      // denied = موجود بالفعل
    if(stored){S.profile.rec={...(S.profile.rec||{}),[key]:1};updateDoc(doc(db,'users',S.id),{['rec.'+key]:1}).catch(()=>{})}
  }catch(e){}
  recPending.delete(key);
}
function nextQ(){
  if(!Q)return;
  abortListen();clearInterval(Q.tid);
  if(Q.i+1<Q.items.length){Q.i++;renderQ();return}
  const r={c:Q.c,total:Q.items.length,daily:Q.daily,mode:Q.mode,missed:[...Q.missed].map(i=>Q.items[i])};
  if(Q.daily&&canSave()&&r.c>=Math.ceil(r.total*.7)&&!((((S.profile.hist||{})[dayKey()])||{}).ch)){r.bonus=50;updateDoc(doc(db,'users',S.id),{'stats.xp':increment(50),['hist.'+dayKey()+'.ch']:1}).catch(()=>{})}
  if(Q.assign&&canSave()){
    const a=Q.assign,pct=r.total?Math.round(r.c/r.total*100):0,prev=S.subs[a.id]||{},best=Math.max(prev.best||0,pct),done=best>=a.minScore,first=done&&!prev.done;
    r.assign={a,pct,done,first};
    const rec={pct,score:r.c,total:r.total,at:Date.now(),attempts:(prev.attempts||0)+1,best,done,...(done?{doneAt:prev.doneAt||Date.now(),late:prev.doneAt?!!prev.late:Date.now()>a.due}:{})};
    S.subs[a.id]=rec;setDoc(doc(db,'userSubs',S.id,a.id),rec).catch(()=>{});
    if(first)award(30);
  }
  Q=null;S.page='done';S.arg=r;render();
}
function confetti(){
  const box=h('div',{class:'confetti','aria-hidden':'true'},...Array.from({length:46},(_,i)=>h('i',{style:`--x:${Math.random()*100}vw;--d:${(Math.random()*.8).toFixed(2)}s;--r:${Math.round(Math.random()*360)}deg;--c:hsl(${Math.round(Math.random()*360)} 85% 60%)`})));
  document.body.append(box);setTimeout(()=>box.remove(),3600);
}
P.done=m=>{
  S.parent='home';const r=S.arg||{c:0,total:0},pc=r.total?Math.round(r.c/r.total*100):0;
  if(pc>=80&&r.total>=3){confetti();sfx('done')}
  m.append(h('div',{class:'done'},h('div',{class:'trophy'},pc>=80?'🏆':pc>=50?'👏':'💪'),h('h2',{},'انتهى الاختبار'),
    r.assign?h('div',{class:'card2 hwres '+(r.assign.done?'ok':'no')},h('b',{},r.assign.done?(r.assign.first?'✅ تم تسليم الواجب! +30 نقطة':'✅ الواجب متسلّم بنجاح'):`الواجب لسه ماتحسبش: لازم ${r.assign.a.minScore}% (نتيجتك ${r.assign.pct}%)`),h('small',{},r.assign.a.title)):null,
    r.bonus?h('p',{class:'bonus'},'🎁 مكافأة التحدي اليومي: +50 نقطة'):(r.daily&&!canSave()?h('p',{class:'muted'},'سجّل حساب عشان تاخد مكافأة التحدي اليومي'):null),
    h('div',{class:'stats'},stat(r.c,'صحيحة'),stat(r.total,'عدد الأسئلة'),stat(pc+'%','النتيجة'))),
    r.missed&&r.missed.length?h('div',{class:'panel missed'},h('b',{},`📌 كلمات محتاجة مراجعة (${r.missed.length})`),
      ...r.missed.slice(0,30).map(it=>h('div',{class:'prow ro'},h('b',{dir:'auto'},it.prompt==='🔊'?it.speak:it.prompt),h('span',{dir:'auto'},it.show))),
      h('button',{class:'btn primary wide',onclick:()=>go('quiz',{items:r.missed.map(it=>it.kind==='choice'?{...it,options:shuffle(it.options)}:it),mode:r.mode})},'🔁 اختبرني على الغلط بس')):null,
    h('div',{class:'row'},h('button',{class:'btn primary',onclick:()=>go('setup')},'اختبار جديد'),h('button',{class:'btn',onclick:()=>go('home')},'الرئيسية')));
};
const stat=(n,l)=>h('div',{},h('strong',{},String(n)),l);

/* ================= مكتبتي ================= */
const lockedPanel=(t)=>h('div',{class:'lockpanel'},h('div',{class:'big'},'🔒'),h('h3',{},t||'الصفحة دي للمسجّلين'),
  h('p',{class:'muted'},S.role==='pending'?'حسابك لسه مستني موافقة الأدمن.':isMember()?'الأدمن قفل الميزة دي على حسابك. كلّمه لو محتاجها.':'سجّل حساب جديد عشان تقدر تضيف كلماتك وتصوّرها وتعمل نصوص.'),
  (S.role==='pending'||isMember())?null:h('button',{class:'btn primary',onclick:()=>{logout();setTimeout(()=>authView('signup'),50)}},'إنشاء حساب'));
let libTab='w';
P.library=m=>{
  if(!isMember())return m.append(h('h2',{},'مكتبتي'),lockedPanel());
  m.append(h('h2',{},'مكتبتي'),
    h('div',{class:'grid g2'},
      h('button',{class:'tile'+(can('library')?'':' locked'),onclick:can('library')?()=>go('addWords'):locked},h('span',{class:'ti'},'✍️'),'إضافة كلمات'),
      h('button',{class:'tile'+(can('library')&&can('photo')?'':' locked'),onclick:can('library')&&can('photo')?()=>go('photo'):locked},h('span',{class:'ti'},'📷'),'تصوير الكلمات'),
      h('button',{class:'tile'+(can('library')?'':' locked'),onclick:can('library')?()=>go('addText'):locked},h('span',{class:'ti'},'📄'),'إضافة نص'),
      h('button',{class:'tile'+(can('ai')?'':' locked'),onclick:can('ai')?()=>go('wordsText'):locked},h('span',{class:'ti'},'🧩'),'نص من كلمات'),
      h('button',{class:'tile'+(can('ai')?'':' locked'),onclick:can('ai')?()=>go('aiText'):locked},h('span',{class:'ti'},'✨'),'نص بالذكاء الاصطناعي')),
    h('div',{class:'tabs'},h('button',{class:libTab==='w'?'on':'',onclick:()=>{libTab='w';render()}},`الكلمات (${W.mine.length})`),h('button',{class:libTab==='t'?'on':'',onclick:()=>{libTab='t';render()}},`النصوص (${W.texts.length})`)));
  const box=h('div',{class:'plist'});m.append(box);
  if(libTab==='w'){
    if(!W.mine.length)box.append(h('p',{class:'muted'},'لا توجد كلمات بعد. ابدأ من "إضافة كلمات" أو "تصوير الكلمات".'));
    if(W.mine.length)box.replaceWith(lessonList(W.mine,w=>h('div',{class:'prow'},
      h('b',{dir:'ltr',class:'wd',title:'تفاصيل الكلمة',onclick:()=>openWord(w)},w.en),
      h('input',{dir:'rtl',value:w.ar||'',placeholder:'أضف المعنى','aria-label':'المعنى',onfocus:()=>S.editing=true,onblur:()=>S.editing=false,onchange:e=>updateDoc(doc(db,'userWords',S.id,w.id),{ar:e.target.value.trim()}).catch(()=>toast('تعذر الحفظ'))}),
      h('span',{},h('button',{class:'m','aria-label':'استمع',onclick:()=>speak(w.en)},'🔊'),
        can('library')?h('button',{class:'x','aria-label':'حذف',onclick:()=>deleteDoc(doc(db,'userWords',S.id,w.id)).catch(()=>toast('تعذر الحذف'))},'×'):null)),
      {empty:'لا توجد كلمات.',onEdit:v=>S.editing=v,mastered:w=>(((stats().wp||{})[w.id])||{}).ok>=3,
       tools:g=>[['▶',()=>{S.preSrc='mine';S.preLesson=g.title===NOLESSON?'__none':g.title;go('setup')}],['🎮',()=>go('games',{src:'mine',lesson:g.title===NOLESSON?'__none':g.title})],...(can('library')?[['✏️',()=>renameLessonMine(g)],['🗑',()=>deleteLessonMine(g)]]:[])]}));
  }else{
    if(!W.texts.length)box.append(h('p',{class:'muted'},'لا توجد نصوص بعد.'));
    W.texts.forEach(t=>box.append(h('details',{},h('summary',{},`${t.title} (${t.sentences.length} جملة)`),
      ...t.sentences.map(s=>h('p',{dir:'ltr'},s.en,s.ar?h('small',{class:'muted',dir:'rtl'},' — '+s.ar):null)),
      h('div',{class:'row'},
        h('button',{class:'btn primary',onclick:()=>{S.preSrc='mine';go('setup');const r=$('input[name=mode][value=text]');r.checked=true;r.dispatchEvent(new Event('change'));$('#textSel').value=t.id}},'اختبرني'),
        h('button',{class:'btn',onclick:()=>{if(confirm('حذف هذا النص؟'))deleteDoc(doc(db,'userTexts',S.id,t.id)).catch(()=>toast('تعذر الحذف'))}},'حذف')))));
  }
  const file=h('input',{type:'file',accept:'application/json,.json',hidden:true,onchange:async e=>{
    const f=e.target.files[0];e.target.value='';if(!f)return;
    try{
      const d=JSON.parse(await f.text());if(!Array.isArray(d.words))throw 0;
      const n=await saveMine(d.words.map(w=>({en:String(w.en||''),ar:String(w.ar||'')})));
      for(const t of (d.texts||[]))if(t&&Array.isArray(t.sentences))await addDoc(collection(db,'userTexts',S.id),{title:String(t.title||'نص'),full:String(t.full||''),sentences:t.sentences.map(s=>({en:String(s.en||''),ar:String(s.ar||'')})),at:Date.now()});
      toast(`تم استيراد ${n} كلمة`);
    }catch(er){toast('الملف غير صالح')}
  }});
  m.append(h('div',{class:'panel'},h('b',{},'نسخة احتياطية'),h('div',{class:'row'},
    h('button',{class:'btn',onclick:()=>{
      const b=new Blob([JSON.stringify({words:W.mine.map(({en,ar})=>({en,ar})),texts:W.texts.map(({title,full,sentences})=>({title,full,sentences}))},null,1)],{type:'application/json'});
      const a=h('a',{href:URL.createObjectURL(b),download:'wordflow-backup-'+new Date().toISOString().slice(0,10)+'.json'});document.body.append(a);a.click();a.remove();}},'تصدير'),
    h('button',{class:'btn',onclick:()=>file.click()},'استيراد')),file));
};
async function renameLessonMine(g){
  const nt=prompt('اسم الدرس الجديد:',g.title===NOLESSON?'':g.title);if(!nt||!nt.trim())return;
  const b=writeBatch(db);g.words.forEach(w=>b.update(doc(db,'userWords',S.id,w.id),{lesson:nt.trim()}));
  try{await b.commit();toast('تم تغيير اسم الدرس')}catch(e){toast(errMsg(e))}
}
async function deleteLessonMine(g){
  if(!confirm(`حذف «${g.title}» وكل كلماته (${g.words.length})؟`))return;
  const b=writeBatch(db);g.words.forEach(w=>b.delete(doc(db,'userWords',S.id,w.id)));
  try{await b.commit();toast('تم حذف الدرس')}catch(e){toast(errMsg(e))}
}
async function saveMine(list,lesson){
  const b=writeBatch(db);let n=0;const seen=new Set(),L=(lesson||'').trim();
  list.forEach(w=>{
    const en=w.en.trim(),ar=(w.ar||'').trim(),k=en.toLowerCase();if(!en||seen.has(k))return;seen.add(k);
    const old=W.mine.find(x=>x.en.toLowerCase()===k);
    if(old){const up={};if(ar)up.ar=ar;if(L)up.lesson=L;if(Object.keys(up).length)b.update(doc(db,'userWords',S.id,old.id),up)}
    else b.set(doc(collection(db,'userWords',S.id)),{en,ar,lesson:L,at:Date.now()});
    n++;
  });
  await b.commit();return n;
}
const mineOpts=()=>({lessons:()=>lessonTitles(W.mine),suggest:()=>nextLessonName(W.mine)});
P.addWords=m=>{S.parent='library';S.editing=true;if(!isMember()||!can('library'))return m.append(lockedPanel());m.append(h('h2',{},'إضافة كلمات'));const b=h('div');m.append(b);typedAdd(b,saveMine,mineOpts())};
P.photo=m=>{S.parent='library';S.editing=true;if(!isMember()||!can('library')||!can('photo'))return m.append(lockedPanel());m.append(h('h2',{},'📷 تصوير الكلمات'));const b=h('div');m.append(b);photoAdd(b,saveMine,mineOpts())};
P.addText=m=>{
  S.parent='library';S.editing=true;if(!isMember()||!can('library'))return m.append(lockedPanel());
  let ps=[];
  const title=h('input',{placeholder:'عنوان النص (اختياري)'}),ta=h('textarea',{dir:'ltr',rows:7,placeholder:'Paste an English paragraph here.'});
  const list=h('div',{class:'plist'}),save=h('button',{class:'btn primary',hidden:true},'حفظ النص');
  const draw=()=>{
    list.replaceChildren();
    ps.forEach((s,i)=>list.append(h('div',{class:'prow sent'},h('div',{class:'col'},
      h('textarea',{dir:'ltr',rows:2,value:s.en,oninput:e=>s.en=e.target.value}),
      h('input',{dir:'rtl',value:s.ar,placeholder:'الترجمة العربية (اختياري)',oninput:e=>s.ar=e.target.value}),
      i<ps.length-1?h('button',{class:'m',onclick:()=>{s.en=(s.en+' '+ps[i+1].en).trim();ps.splice(i+1,1);draw()}},'دمج مع الجملة التالية'):null),
      h('button',{class:'x','aria-label':'حذف',onclick:()=>{ps.splice(i,1);draw()}},'×'))));
    save.hidden=!ps.length;
  };
  save.onclick=async()=>{
    const sentences=ps.map(s=>({en:s.en.trim(),ar:s.ar.trim()})).filter(s=>s.en);if(!sentences.length)return;
    save.disabled=true;
    try{await addDoc(collection(db,'userTexts',S.id),{title:title.value.trim()||sentences[0].en.slice(0,30),full:ta.value.trim(),sentences,at:Date.now()});toast('تم حفظ النص');ps=[];ta.value='';title.value='';draw()}
    catch(e){toast('تعذر الحفظ')}save.disabled=false;
  };
  m.append(h('h2',{},'إضافة نص'),title,ta,h('button',{class:'btn',onclick:()=>{ps=splitS(ta.value).map(en=>({en,ar:''}));if(!ps.length)toast('الصق نصًا أولًا');draw()}},'تقسيم إلى جمل'),list,save);
};
P.aiText=m=>{
  S.parent='home';S.editing=true;if(!isMember()||!can('ai'))return m.append(lockedPanel('إنشاء النصوص بالذكاء الاصطناعي'));
  let res=null;
  const topic=h('input',{placeholder:'موضوع النص، مثلًا: My daily routine'}),lvl=h('select',{},h('option',{value:'easy (A1-A2)'},'سهل'),h('option',{value:'medium (B1)'},'متوسط'),h('option',{value:'hard (B2)'},'صعب'));
  const out=h('div',{class:'plist'}),save=h('button',{class:'btn primary',hidden:true},'حفظ في مكتبتي'),gen=h('button',{class:'btn primary'},'✨ إنشاء النص');
  gen.onclick=async()=>{
    if(!topic.value.trim())return toast('اكتب موضوع النص');
    busy(gen,true,'بكتب النص…');out.replaceChildren();save.hidden=true;
    try{res=await AI.genText(topic.value.trim(),lvl.value);
      out.append(h('h3',{dir:'ltr'},res.title),...res.sentences.map(s=>h('div',{class:'prow sent'},h('div',{class:'col'},h('p',{dir:'ltr'},s.en),h('p',{class:'muted',dir:'rtl'},s.ar)))));save.hidden=!res.sentences.length;
    }catch(e){toast(AI.aiError(e),4200)}
    busy(gen,false);
  };
  save.onclick=async()=>{
    if(!res)return;save.disabled=true;
    try{await addDoc(collection(db,'userTexts',S.id),{title:res.title,full:res.sentences.map(s=>s.en).join(' '),sentences:res.sentences,at:Date.now()});toast('تم الحفظ في مكتبتي');res=null;out.replaceChildren();save.hidden=true}
    catch(e){toast('تعذر الحفظ')}save.disabled=false;
  };
  m.append(h('h2',{},'✨ إنشاء نص بالذكاء الاصطناعي'),h('p',{class:'muted'},'اكتب موضوع واختار المستوى، والنص هيتحفظ مع ترجمته وتقدر تختبر نفسك عليه.'),topic,lvl,gen,out,save);
};

/* ================= مذاكرة بالبطاقات ================= */
P.study=m=>{
  S.parent='home';
  const src=(S.arg&&S.arg.src)||'admin',lesson=(S.arg&&S.arg.lesson)||'all',baseW=src==='mine'?W.mine:W.admin,pool=shuffle(byLesson(baseW,lesson));let i=0,flip=false;
  const tabs=h('div',{class:'tabs'},
    h('button',{class:src==='admin'?'on':'',onclick:()=>go('study',{src:'admin'})},'كلمات مس خديجة'),
    h('button',{class:src==='mine'?'on':'',onclick:()=>isMember()?go('study',{src:'mine'}):locked()},isMember()?'كلماتي':'كلماتي 🔒'));
  const lsel=h('select',{onchange:e=>go('study',{src,lesson:e.target.value})},h('option',{value:'all'},`كل الدروس (${baseW.length})`),...groupLessons(baseW).map(g=>{const v=g.title===NOLESSON?'__none':g.title;return h('option',{value:v,selected:v===lesson},`${g.title} (${g.words.length})`)}));
  m.append(h('h2',{},'🃏 مذاكرة بالبطاقات'),tabs,lsel);
  if(!pool.length)return m.append(h('p',{class:'muted'},'مفيش كلمات هنا لسه.'));
  const card=h('div',{class:'fcard',role:'button',tabindex:0}),cnt=h('p',{class:'muted center'});
  const paint=()=>{
    const w=pool[i];flip=false;card.classList.remove('flip');
    card.replaceChildren(h('div',{class:'ff'},h('b',{dir:'ltr'},w.en),h('small',{},'اضغط لتشوف المعنى')),h('div',{class:'fb'},h('b',{dir:'rtl'},w.ar||'— (مفيش معنى)')));
    cnt.textContent=`${i+1} / ${pool.length}`;speak(w.en);
  };
  const toggle=()=>{flip=!flip;card.classList.toggle('flip',flip)};
  card.onclick=toggle;card.onkeydown=e=>{if(e.key==='Enter'||e.key===' ')toggle()};
  m.append(cnt,card,h('div',{class:'row'},
    h('button',{class:'btn',onclick:()=>{i=(i-1+pool.length)%pool.length;paint()}},'→ السابق'),
    h('button',{class:'btn',onclick:()=>speak(pool[i].en)},'🔊'),
    h('button',{class:'btn primary',onclick:()=>{i=(i+1)%pool.length;paint()}},'التالي ←')));
  paint();
};

/* ================= الأخبار ================= */
P.news=m=>{
  m.append(h('h2',{},'📰 أخبار جديدة'));
  if(!NV().length)return m.append(h('p',{class:'muted'},'مفيش أخبار لسه. هتظهر هنا أي إضافة أو تنبيه جديد من الأدمن.'));
  NV().forEach(n=>m.append(h('article',{class:'news'},h('div',{class:'nh'},h('b',{},n.title||'خبر'),h('small',{},fmtTime(n.at))),n.group&&n.group!=='all'&&S.role==='admin'?h('span',{class:'pill'},'مجموعة: '+n.group):null,n.body?h('p',{},n.body):null)));
};

/* ================= حسابي ================= */

const BADGES=[
  ['🌱','أول خطوة',s=>s.c>=1],['🔥','10 إجابات صح',s=>s.c>=10],['💎','50 إجابة صح',s=>s.c>=50],['🏆','200 إجابة صح',s=>s.c>=200],
  ['📚','10 كلمات محفوظة',(s,mm)=>mm>=10],['🎓','50 كلمة محفوظة',(s,mm)=>mm>=50],['🏅','المستوى 3',s=>levelOf(s.xp)>=3],['🚀','المستوى 6',s=>levelOf(s.xp)>=6],
  ['🎯','دقة 80%+',s=>s.c+s.w>=10&&s.c/(s.c+s.w)>=.8],['📅','3 أيام متتالية',()=>streak()>=3],['⚡','أسبوع متواصل',()=>streak()>=7],['🎖️','حققت هدف اليوم',s=>((s.hist[dayKey()]||{}).c||0)>=prefs().goal]];
P.account=m=>{
  const st=stats(),mm=Object.values(st.wp||{}).filter(x=>x.ok>=3).length,p=S.profile||{},pf=prefs();
  const av=h('div',{class:'avatar'});
  if(p.avatar)av.append(h('img',{src:p.avatar,alt:''}));else av.textContent=(name()||'?').trim()[0];
  const file=h('input',{type:'file',accept:'image/*',hidden:true,onchange:async e=>{
    const f=e.target.files[0];e.target.value='';if(!f)return;
    try{const blob=await AI.shrinkImage(f,160,.8);const url=await new Promise(r=>{const fr=new FileReader();fr.onload=()=>r(fr.result);fr.readAsDataURL(blob)});
      await updateDoc(doc(db,'users',S.id),{avatar:url});toast('تم تغيير الصورة')}catch(er){toast('تعذر تغيير الصورة')}
  }});
  const role=S.role==='admin'?'الأدمن':S.role==='student'?'طالب':S.role==='pending'?'بانتظار الموافقة':'ضيف';
  const seg=(k,opts)=>h('div',{class:'seg2'},...opts.map(([v,t])=>h('button',{class:pf[k]===v?'on':'',onclick:()=>{setPref(k,v);render()}},t)));
  m.append(h('div',{class:'acc-grid'},
    h('div',{class:'col-a'},
      h('div',{class:'prof card2'},av,h('h2',{},name()),h('span',{class:'pill '+S.role},role),
        canSave()?h('button',{class:'ghost',onclick:()=>file.click()},'📷 تغيير الصورة'):null,file,
        p.phone?h('p',{class:'muted',dir:'ltr'},p.phone):null,p.group?h('p',{class:'muted'},'المجموعة: '+p.group):null),
      h('div',{class:'stats four'},stat(levelOf(st.xp),'المستوى'),stat(st.xp,'النقاط'),stat(st.c,'صحيحة'),stat(st.w,'خاطئة')),
      h('div',{class:'stats'},stat(accOf(st),'نسبة الصحة'),stat(mm,'كلمات محفوظة'),stat(streak()+' 🔥','أيام متتالية')),
      h('div',{class:'card2'},h('div',{class:'lt'},'نشاطك آخر 7 أيام'),weekChart(st.hist)),
      h('div',{class:'card2'},h('div',{class:'lt'},'خريطة نشاطك آخر 5 أسابيع'),heatmap(st.hist),h('small',{class:'muted'},'كل مربع يوم · الأغمق = إجابات صحيحة أكتر'))),
    h('div',{class:'col-b'},
      h('h3',{},'الإنجازات'),
      h('div',{class:'badges'},...BADGES.map(([ic,t,f])=>h('div',{class:'bdg'+(f(st,mm)?' on':'')},h('span',{},ic),t))),
      h('button',{class:'btn wide',onclick:()=>go('settings')},'⚙️ الإعدادات والأمان'))));
  if(!isMember())m.append(h('div',{class:'panel'},h('b',{},S.role==='pending'?'حسابك مستني موافقة الأدمن':'أنت داخل كضيف'),h('p',{class:'muted'},'النقاط محفوظة على الجهاز فقط.'),
    S.role==='guest'?h('button',{class:'btn primary',onclick:()=>{logout();setTimeout(()=>authView('signup'),50)}},'إنشاء حساب'):null));
  m.append(h('div',{class:'panel'},h('b',{},'التطبيق'),h('div',{class:'row'},
    deferredInstall?h('button',{class:'btn',onclick:async()=>{deferredInstall.prompt();await deferredInstall.userChoice.catch(()=>{});deferredInstall=null;render();renderBanner()}},'📲 تثبيت التطبيق'):null,
    ('Notification' in window&&Notification.permission!=='granted')?h('button',{class:'btn',onclick:async()=>{try{await Notification.requestPermission()}catch(e){}render();renderBanner()}},'🔔 تفعيل الإشعارات'):null,
    h('button',{class:'btn',onclick:()=>{localStorage.removeItem('wf_onb');onboard()}},'🎬 جولة تعريفية'))),
    h('button',{class:'btn danger wide',onclick:()=>{if(confirm('تسجيل الخروج؟'))logout()}},'تسجيل الخروج'));
};

/* ================= إنشاء نص بكلمات (كلماتي / كلمات مس خديجة) ================= */
function hiliteSentence(en,words){
  const rx=new RegExp('\\b('+words.map(w=>w.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('|')+')\\w*','gi'),out=[];let last=0,m;
  while((m=rx.exec(en))){out.push(en.slice(last,m.index),h('mark',{},m[0]));last=m.index+m[0].length}
  out.push(en.slice(last));return out;
}
P.wordsText=m=>{
  S.parent='home';S.editing=true;
  if(!isMember()||!can('ai'))return m.append(lockedPanel('إنشاء نص بالكلمات'));
  let src=(S.arg&&S.arg.src)||'admin',res=null;const sel=new Set();
  const tabs=h('div',{class:'tabs'}),chips=h('div',{class:'chips'}),cnt=h('p',{class:'muted'}),out=h('div',{class:'plist'}),
    lvl=h('select',{},h('option',{value:'easy (A1-A2)'},'سهل'),h('option',{value:'medium (B1)'},'متوسط'),h('option',{value:'hard (B2)'},'صعب')),
    gen=h('button',{class:'btn primary'},'🧩 إنشاء النص'),save=h('button',{class:'btn primary',hidden:true},'حفظ في مكتبتي');
  const pool=()=>src==='mine'?W.mine:W.admin;
  const draw=()=>{
    tabs.replaceChildren(h('button',{class:src==='admin'?'on':'',onclick:()=>{src='admin';sel.clear();draw()}},`⭐ كلمات مس خديجة (${W.admin.length})`),h('button',{class:src==='mine'?'on':'',onclick:()=>{src='mine';sel.clear();draw()}},`📝 كلماتي (${W.mine.length})`));
    chips.replaceChildren(...(pool().length?groupLessons(pool()).map(g=>h('div',{class:'lgrp'},h('div',{class:'lh'},h('b',{},g.title),h('button',{class:'m',onclick:()=>{g.words.slice(0,15).forEach(w=>sel.add(w.en));draw()}},'اختيار الدرس')),
      h('div',{class:'chips'},...g.words.map(w=>h('button',{class:'chip2'+(sel.has(w.en)?' on':''),dir:'ltr',onclick:()=>{sel.has(w.en)?sel.delete(w.en):sel.size<15?sel.add(w.en):toast('الحد الأقصى 15 كلمة');draw()}},w.en))))):[h('p',{class:'muted'},src==='mine'?'مفيش كلمات في مكتبتك لسه.':'مفيش كلمات من مس خديجة لسه.')]));
    cnt.textContent=`${sel.size} كلمة مختارة (من 3 إلى 15)`;
  };
  gen.onclick=async()=>{
    if(sel.size<3)return toast('اختار 3 كلمات على الأقل');
    busy(gen,true,'بكتب النص…');out.replaceChildren();save.hidden=true;
    const words=[...sel];
    try{
      res=await AI.genTextFromWords(words,lvl.value);res.words=words;res.label=src==='mine'?'كلماتي':'كلمات مس خديجة';
      out.append(h('h3',{dir:'ltr'},res.title),...res.sentences.map(s=>h('div',{class:'prow sent'},h('div',{class:'col'},h('p',{dir:'ltr',class:'hl'},hiliteSentence(s.en,words)),h('p',{class:'muted',dir:'rtl'},s.ar)))));
      save.hidden=!res.sentences.length;
    }catch(e){toast(AI.aiError(e),4200)}
    busy(gen,false);
  };
  save.onclick=async()=>{
    if(!res)return;save.disabled=true;
    try{await addDoc(collection(db,'userTexts',S.id),{title:`${res.title} (${res.label})`,full:res.sentences.map(s=>s.en).join(' '),sentences:res.sentences,words:res.words,at:Date.now()});toast('تم الحفظ في مكتبتك — النصوص');res=null;out.replaceChildren();save.hidden=true}
    catch(e){toast('تعذر الحفظ')}save.disabled=false;
  };
  m.append(h('h2',{},'🧩 إنشاء نص بكلمات'),h('p',{class:'muted'},'اختار القسم، ثم الكلمات، والذكاء الاصطناعي يكتب نص بيستخدمها كلها مع الترجمة.'),tabs,
    h('div',{class:'row'},h('button',{class:'btn sm',onclick:()=>{sel.clear();shuffle(pool()).slice(0,8).forEach(w=>sel.add(w.en));draw()}},'🎲 8 كلمات عشوائية'),h('button',{class:'btn sm',onclick:()=>{sel.clear();draw()}},'مسح الاختيار')),
    chips,cnt,h('label',{},'المستوى'),lvl,gen,out,save);
  draw();
};

/* ---- جولة تعريفية أول مرة ---- */
function onboard(){
  const slides=[['🎤','ذاكر بصوتك','قول الكلمة بالعربي أو الإنجليزي والتطبيق يسمعك ويصحح لك.'],['🧩','اختبارات متنوعة','نطق، اختيار من متعدد، كتابة، بطاقات، ونصوص بكلماتك أنت.'],['📈','تابع تقدمك','نقاط ومستويات وهدف يومي وإنجازات تحفّزك كل يوم.']];
  let i=0;const box=h('div',{class:'onb'});
  const draw=()=>{const [ic,t,d]=slides[i];box.replaceChildren(h('div',{class:'oi'},ic),h('h2',{},t),h('p',{},d),
    h('div',{class:'dots'},...slides.map((_,k)=>h('i',{class:k===i?'on':''}))),
    h('div',{class:'row'},h('button',{class:'btn primary',onclick:()=>{if(i<slides.length-1){i++;draw()}else done()}},i<slides.length-1?'التالي':'يلا نبدأ'),i<slides.length-1?h('button',{class:'btn',onclick:done},'تخطي'):null))};
  const done=()=>{localStorage.setItem('wf_onb','1');closeOverlay()};
  draw();openOverlay(h('div',{class:'onb-wrap'},box));
}

/* ================= الشات مع الأدمن (شبه واتساب) ================= */
function openChat(prefill){
  if(!S.id)return;
  if(!can('chat')&&S.role!=='guest')return toast('الأدمن قفل مراسلته على حسابك 🔒');
  const ref=doc(db,'complaints',S.id),mref=collection(db,'msgs',S.id);
  S.chatOpen=true;
  const list=h('div',{class:'msgs'}),bar=h('div',{class:'cbar',hidden:true}),
    inp=h('input',{placeholder:'اكتب رسالتك…',autocomplete:'off'}),send=h('button',{class:'send','aria-label':'إرسال'},'➤');
  let sending=false,lastT='',lastAt=0;
  const sendMsg=async text=>{
    text=text.trim();if(!text||sending)return;
    if(text===lastT&&Date.now()-lastAt<3000)return;       // منع الإرسال المزدوج (ضغطتين/Enter + زرار)
    sending=true;lastT=text;lastAt=Date.now();
    const now=Date.now(),reopen=!S.cm||S.cm.status!=='open';
    try{
      await setDoc(ref,{uid:S.id,name:name(),phone:(S.profile&&S.profile.phone)||'',status:'open',confirmed:false,last:text,lastAt:now,unreadAdmin:increment(1)},{merge:true});
      await addDoc(mref,{from:'user',text,at:now,seen:false});
      if(reopen)addDoc(collection(db,'adminNotifs'),{type:'complaint',text:`رسالة جديدة في صندوق المشاكل من ${name()}`,uid:S.id,name:name(),at:now,read:false}).catch(()=>{});
    }catch(e){toast('تعذر الإرسال، جرّب تاني')}
    sending=false;
  };
  const doSend=()=>{const t=inp.value;inp.value='';sendMsg(t)};
  send.onclick=doSend;inp.onkeydown=e=>{if(e.key==='Enter')doSend()};
  const node=h('div',{class:'chat'},
    h('header',{class:'chead'},h('button',{class:'icon',onclick:closeOverlay,'aria-label':'إغلاق'},'→'),h('div',{class:'cav'},'👩‍🏫'),h('div',{},h('b',{},'الأدمن'),h('small',{},'صندوق المشاكل والشكاوي'))),
    list,bar,h('div',{class:'composer'},inp,send));
  openOverlay(node);
  S.chatUnsub=onSnapshot(query(mref,orderBy('at')),s=>{
    list.replaceChildren();
    if(s.empty)list.append(h('div',{class:'sys'},'اكتب مشكلتك وهيرد عليك الأدمن هنا.'));
    let prev=null;
    s.docs.forEach(d=>{
      const x=d.data(),mine=x.from==='user';
      if(!mine&&!x.seen)updateDoc(d.ref,{seen:true}).catch(()=>{});
      if(prev&&prev.from===x.from&&prev.text===x.text&&Math.abs((x.at||0)-(prev.at||0))<4000)return;   // إخفاء الرسائل المتكررة القديمة
      prev=x;
      list.append(h('div',{class:'msg '+(mine?'me':x.from==='ai'?'ai':'them')},
        x.from==='ai'?h('small',{class:'who'},'🤖 الذكاء الاصطناعي'):null,
        h('span',{},x.text),h('small',{class:'meta'},fmtTime(x.at),mine?h('i',{class:'tick'+(x.seen?' seen':'')},x.seen?'✓✓':'✓'):null)));
    });
    list.scrollTop=list.scrollHeight;
    if(S.cm&&S.cm.unreadUser)updateDoc(ref,{unreadUser:0}).catch(()=>{});
  },()=>{});
  // شريط التأكيد بعد "تم الحل/رفض"
  const unsubC=onSnapshot(ref,s=>{
    const c=s.exists()?s.data():null;bar.replaceChildren();
    if(c&&(c.status==='resolved'||c.status==='dismissed')&&!c.confirmed){
      bar.hidden=false;
      bar.append(h('span',{},'تمام ولا لا؟'),
        h('button',{class:'btn sm primary',onclick:()=>updateDoc(ref,{status:'closed',confirmed:true}).catch(()=>{})},'تمام ✅'),
        h('button',{class:'btn sm',onclick:()=>sendMsg('المشكلة لسه موجودة، محتاج مساعدة.')},'لا'));
    }else bar.hidden=true;
  },()=>{});
  const prevUn=S.chatUnsub;S.chatUnsub=()=>{prevUn();unsubC()};
  if(prefill)setTimeout(()=>sendMsg(prefill),400);
  setTimeout(()=>inp.focus(),300);
}

/* ================= MOMO (اختيارات بدل الكتابة) ================= */
const MOMO={
  q:'أهلاً! أنا MOMO 🤖 اختار نوع المشكلة:',
  o:[
   {t:'🎤 مشكلة في الصوت أو الميكروفون',q:'تفاصيل أكتر؟',o:[
     {t:'الميكروفون مش بيشتغل',a:'1) اضغط على القفل 🔒 جنب عنوان الموقع واسمح بالميكروفون.\n2) افتح الموقع بـ https وليس من ملف على الجهاز.\n3) اقفل أي تطبيق تاني بيستخدم الميكروفون (مكالمة، تسجيل).\n4) أعد تحميل الصفحة وجرّب تاني.'},
     {t:'التطبيق بيسمعني غلط',a:'اتكلم بصوت واضح وقرّب من الميكروفون وقلل الدوشة. اضغط على الميكروفون، اتكلم، واضغط تاني لما تخلص. تقدر تجرب تاني بعد "حاول مرة أخرى".'},
     {t:'مفيش نطق للكلمة',a:'اتأكد إن صوت الجهاز مرفوع ومش على الصامت، وإن متصفحك محدّث (Chrome أو Edge أو Safari).'},
     {t:'مكتوب إن الذكاء الاصطناعي غير متاح',a:'ده معناه إن مفتاح Gemini مش مضاف أو خلصت حصته. ابعت رسالة للأدمن عشان يظبطه.'}]},
   {t:'🔑 الدخول والحساب',q:'إيه اللي حصل؟',o:[
     {t:'نسيت كلمة السر',a:'ابعت رسالة للأدمن وهو يساعدك ويعيد تعيين كلمة السر.'},
     {t:'حسابي مستني موافقة',a:'طلبك وصل للأدمن. لحد الموافقة تقدر تستخدم كلمات مس خديجة. هيوصلك إشعار أول ما تتم الموافقة.'},
     {t:'مش قادر أسجّل (رقم الهاتف)',a:'لازم رقم مصري من 11 رقم يبدأ بـ 010 أو 011 أو 012 أو 015. والاسم رباعي (4 أسماء). لو الرقم مسجل بالفعل ادخل من تبويب دخول.'}]},
   {t:'📷 الكلمات والتصوير',q:'تفاصيل أكتر؟',o:[
     {t:'الصورة مش بتطلع كلمات',a:'صوّر في إضاءة كويسة وقرّب على الكلمات ومن غير اهتزاز. جرّب صورة أوضح. لو لسه مفيش، ابعت للأدمن.'},
     {t:'كلمة اتسجلت غلط',a:'من مكتبتي > الكلمات تقدر تعدّل المعنى أو تحذف الكلمة وتضيفها صح.'},
     {t:'مش لاقي كلمات مس خديجة',a:'الكلمات بتظهر لما الأدمن يضيفها. شوف صفحة "أخبار جديدة".'}]},
   {t:'📝 الاختبار',q:'إيه المشكلة؟',o:[
     {t:'الوقت بيخلص بسرعة',a:'من شاشة "بدء الاختبار" زوّد وقت الإجابة أو اقفل المؤقت.'},
     {t:'الاختبار مش بيبدأ',a:'لازم يكون فيه كلمات. للكلمات من العربية والإنجليزية لازم الكلمة يكون لها معنى. اختار "النطق" لو كلماتك من غير معاني.'}]},
   {t:'💬 حاجة تانية',send:true}
  ]};
/* ================= الصلاحيات والمساعدات ================= */
const can=k=>S.role==='admin'||(isMember()&&(((S.profile&&S.profile.perms)||{})[k]!==false));
const getList=(a,fn)=>{let n=60;return {more:()=>{n+=60},get n(){return n},reset:()=>{n=60}}};
function listBox(items,rowFn,empty){
  const wrap=h('div'),q=h('input',{type:'search',placeholder:'🔍 بحث في الكلمات…',onfocus:()=>S.editing=true,onblur:()=>S.editing=false}),box=h('div',{class:'plist'}),more=h('button',{class:'btn wide',hidden:true});
  let n=60;
  const draw=()=>{
    const t=q.value.trim().toLowerCase(),l=items.filter(w=>!t||w.en.toLowerCase().includes(t)||(w.ar||'').includes(t));
    box.replaceChildren();
    if(!l.length)box.append(h('p',{class:'muted'},t?'مفيش نتائج للبحث ده.':empty));
    l.slice(0,n).forEach(w=>box.append(rowFn(w)));
    more.hidden=l.length<=n;more.textContent=`عرض المزيد (${l.length-n} كلمة)`;
  };
  more.onclick=()=>{n+=60;draw()};q.oninput=()=>{n=60;draw()};
  wrap.append(items.length>8?q:'',box,more);draw();return wrap;
}

/* ================= تفاصيل الكلمة (بالذكاء الاصطناعي) ================= */
function openWord(w){
  const ai=h('div',{class:'winfo'}),sheet=h('div',{class:'sheet'},
    h('button',{class:'icon close',onclick:closeOverlay,'aria-label':'إغلاق'},'✕'),
    h('h2',{dir:'ltr'},w.en),h('p',{class:'wm',dir:'rtl'},w.ar||'— (مفيش معنى)'),
    h('div',{class:'row'},h('button',{class:'btn',onclick:()=>speak(w.en,'en-US')},'🔊 استمع')),ai);
  if(can('ai')&&AI.hasKey()&&S.cfg.momoAi!==false){
    const b=h('button',{class:'btn primary wide'},'✨ أمثلة ومرادفات ونصيحة');
    b.onclick=async()=>{
      busy(b,true,'بجيب التفاصيل…');
      try{
        const i=await AI.wordInfo(w.en,w.ar);b.remove();
        ai.append(h('div',{class:'wi-h'},i.pos?h('span',{class:'pill'},i.pos):null,i.ipa?h('span',{class:'muted',dir:'ltr'},' /'+i.ipa.replace(/\//g,'')+'/'):null),
          ...(i.examples||[]).map(x=>h('div',{class:'ex'},h('p',{dir:'ltr'},x.en,h('button',{class:'m',onclick:()=>speak(x.en,'en-US')},'🔊')),h('small',{class:'muted',dir:'rtl'},x.ar))),
          (i.synonyms&&i.synonyms.length)?h('p',{},'مرادفات: ',...i.synonyms.map(s=>h('span',{class:'chip2',dir:'ltr'},s))):null,
          i.tip?h('p',{class:'tip'},'💡 '+i.tip):null);
      }catch(e){busy(b,false);toast(AI.aiError(e),4000)}
    };
    sheet.append(b);
  }
  openOverlay(h('div',{class:'sheet-wrap',onclick:e=>{if(e.target===e.currentTarget)closeOverlay()}},sheet));
}

/* ================= ألعاب الكلمات ================= */
function award(n){
  if(canSave())updateDoc(doc(db,'users',S.id),{'stats.xp':increment(n),lastSeen:Date.now()}).catch(()=>{});
  else{const s=lsGet('wf_lstats',{c:0,w:0,xp:0});s.xp+=n;lsSet('wf_lstats',s)}
}
const arFirst=w=>(w.ar||'').split(/[،,\/؛;]+/)[0].trim();
const gamePool=(a,needAr=true)=>{const l=byLesson((a&&a.src)==='mine'&&isMember()?W.mine:W.admin,a&&a.lesson);return needAr?l.filter(w=>w.ar):l};
const needMore=(m,t)=>m.append(h('h2',{},t),h('p',{class:'muted'},'محتاج كلمات أكتر عشان اللعبة دي. اختار درس فيه كلمات أكتر أو أضف كلمات.'),h('button',{class:'btn primary',onclick:()=>go('games',S.arg)},'رجوع للألعاب'));
const gameDone=(m,icon,title,stats,again)=>m.append(h('div',{class:'done gdone'},h('div',{class:'trophy'},icon),h('h2',{},title),h('div',{class:'stats'},...stats.map(([n,l])=>stat(n,l))),
  h('div',{class:'row'},h('button',{class:'btn primary',onclick:again},'العب تاني'),h('button',{class:'btn',onclick:()=>go('games',S.arg)},'الألعاب'))));
const SCR=/^[A-Za-z]{3,10}$/;
P.games=m=>{
  S.parent='home';
  const a=S.arg||{},src=a.src==='mine'&&isMember()?'mine':'admin',lesson=a.lesson||'all',base=src==='mine'?W.mine:W.admin;
  const arg={src,lesson},nA=gamePool(arg).length,nS=gamePool(arg,false).filter(w=>SCR.test(w.en.trim())).length;
  const tabs=h('div',{class:'tabs'},h('button',{class:src==='admin'?'on':'',onclick:()=>go('games',{src:'admin'})},'⭐ كلمات مس خديجة'),h('button',{class:src==='mine'?'on':'',onclick:()=>isMember()?go('games',{src:'mine'}):locked()},isMember()?'📝 كلماتي':'📝 كلماتي 🔒'));
  const sel=h('select',{onchange:e=>go('games',{src,lesson:e.target.value})},h('option',{value:'all'},`كل الدروس (${base.length})`),
    ...groupLessons(base).map(g=>{const v=g.title===NOLESSON?'__none':g.title;return h('option',{value:v,selected:v===lesson},`${g.title} (${g.words.length})`)}));
  const gc=(ic,t,d,pg,ok,col,need)=>h('button',{class:'tile'+(ok?'':' locked'),style:`--tc:${col}`,onclick:()=>ok?go(pg,arg):toast(need)},h('span',{class:'ti'},ic),h('b',{},t),h('small',{},d));
  m.append(h('h2',{},'🎮 ألعاب الكلمات'),h('p',{class:'muted'},'العب واتعلم. الألعاب بتزوّد نقاطك وبتتحسب في تقدمك.'),tabs,h('label',{},'الدرس'),sel,
    h('div',{class:'grid'},
      gc('🧠','لعبة الذاكرة','طابق الكلمة بمعناها','gameMatch',nA>=4,'#8B5CF6',`محتاج 4 كلمات ليها معاني (عندك ${nA})`),
      gc('🔤','رتّب الحروف','رتّب الحروف المبعترة','gameScramble',nS>=1,'#10B981','محتاج كلمة إنجليزي من حروف بس (3 إلى 10 حروف)'),
      gc('⚡','تحدي السرعة','60 ثانية وأجب أكتر','gameSpeed',nA>=4,'#F59E0B',`محتاج 4 كلمات ليها معاني (عندك ${nA})`)));
};
P.gameMatch=m=>{
  S.parent='home';const a=S.arg||{},pool=gamePool(a);
  if(pool.length<4)return needMore(m,'🧠 لعبة الذاكرة');
  const pairs=shuffle(pool).slice(0,Math.min(8,pool.length));
  const cards=shuffle(pairs.flatMap(w=>[{id:w.id,t:w.en,k:'en'},{id:w.id,t:arFirst(w),k:'ar'}]));
  let opened=[],lock=false,moves=0,found=0,sec=0,dead=false;
  const info=h('div',{class:'gstats'}),grid=h('div',{class:'mgrid'});
  const upd=()=>info.replaceChildren(h('span',{},'⏱ '+sec+' ث'),h('span',{},'🔁 '+moves),h('span',{},`✅ ${found}/${pairs.length}`));
  const tid=setInterval(()=>{sec++;upd()},1000);S.cleanup=()=>{dead=true;clearInterval(tid)};
  function finish(){
    clearInterval(tid);const stars=moves<=pairs.length+2?3:moves<=pairs.length*2?2:1,xp=pairs.length*2+stars*2;
    award(xp);confetti();sfx('done');pairs.forEach(w=>bump(true,{wid:w.id},{xp:0}));
    m.replaceChildren(h('h2',{},'🧠 لعبة الذاكرة'));gameDone(m,'⭐'.repeat(stars),'برافو! خلّصت اللعبة',[[sec+' ث','الوقت'],[moves,'المحاولات'],['+'+xp,'نقطة']],()=>go('gameMatch',S.arg));
  }
  cards.forEach(c=>{
    const b=h('button',{class:'mcard',dir:c.k==='en'?'ltr':'rtl','aria-label':'بطاقة'},h('span',{class:'mf'},'؟'),h('span',{class:'mb'},c.t));
    b.onclick=()=>{
      if(dead||lock||b.classList.contains('flip'))return;
      b.classList.add('flip');if(c.k==='en')speak(c.t,'en-US');opened.push([c,b]);
      if(opened.length<2)return;
      moves++;const [[c1,b1],[c2,b2]]=opened;opened=[];
      if(c1.id===c2.id){b1.classList.add('ok');b2.classList.add('ok');found++;sfx('ok');upd();if(found===pairs.length)finish()}
      else{lock=true;sfx('bad');upd();setTimeout(()=>{b1.classList.remove('flip');b2.classList.remove('flip');lock=false},850)}
    };
    grid.append(b);
  });
  m.append(h('h2',{},'🧠 لعبة الذاكرة'),h('p',{class:'muted'},'اقلب بطاقتين: كلمة ومعناها. لو اتطابقوا يفضلوا مفتوحين.'),info,grid);upd();
};
P.gameScramble=m=>{
  S.parent='home';const a=S.arg||{};
  const pool=shuffle(gamePool(a,false).filter(w=>SCR.test(w.en.trim()))).slice(0,10);
  if(!pool.length)return needMore(m,'🔤 رتّب الحروف');
  let i=0,score=0,built=[],tiles=[],hinted=false,tried=false,busy_=false,dead=false;
  S.cleanup=()=>{dead=true};
  const prompt=h('div',{class:'prompt ar'}),cnt=h('p',{class:'muted center'}),slots=h('div',{class:'slots',dir:'ltr'}),pad=h('div',{class:'tiles',dir:'ltr'}),res=h('div',{class:'res'});
  const word=()=>pool[i].en.trim().toLowerCase();
  const draw=()=>{
    const w=word();
    slots.replaceChildren(...[...w].map((_,p)=>{const t=tiles.find(x=>x.k===built[p]);return h('button',{class:'slot'+(t?' f':''),'aria-label':'حرف',onclick:()=>{if(busy_||!t)return;built.splice(p,1);draw()}},t?t.ch:'')}));
    pad.replaceChildren(...tiles.map(t=>h('button',{class:'tilec',disabled:built.includes(t.k)||null,onclick:()=>pick(t)},t.ch)));
  };
  const load=()=>{
    const w=word(),letters=[...w].map((ch,k)=>({k,ch}));let sh,n=0;
    do{sh=shuffle(letters);n++}while(sh.map(x=>x.ch).join('')===w&&n<10);
    tiles=sh;built=[];hinted=false;tried=false;busy_=false;res.replaceChildren();
    prompt.textContent=pool[i].ar?arFirst(pool[i]):'🔊';cnt.textContent=`${i+1} / ${pool.length} · نقاطك ${score}`;
    if(!pool[i].ar)speak(pool[i].en,'en-US');draw();
  };
  const next=()=>{if(dead)return;i++;if(i>=pool.length)finish();else load()};
  const check=()=>{
    const got=built.map(k=>tiles.find(x=>x.k===k).ch).join('');busy_=true;
    if(got===word()){
      if(!hinted){score++;if(!tried)bump(true,{wid:pool[i].id},{xp:2})}
      sfx('ok');res.replaceChildren(h('b',{class:'okt'},'✅ صح! '+pool[i].en));speak(pool[i].en,'en-US');setTimeout(next,1100);
    }else{
      if(!tried){tried=true;bump(false,{wid:pool[i].id},{xp:0})}
      sfx('bad');slots.classList.add('shake');setTimeout(()=>{if(dead)return;slots.classList.remove('shake');built=[];busy_=false;draw()},650);
    }
  };
  const pick=t=>{if(busy_||built.includes(t.k))return;built.push(t.k);draw();if(built.length===word().length)check()};
  function finish(){
    const xp=score*3;award(xp);if(score>=Math.ceil(pool.length*.7)){confetti();sfx('done')}
    m.replaceChildren(h('h2',{},'🔤 رتّب الحروف'));gameDone(m,score>=pool.length*.7?'🏆':'👏','انتهت اللعبة',[[`${score}/${pool.length}`,'صحيحة بدون مساعدة'],['+'+xp,'نقطة']],()=>go('gameScramble',S.arg));
  }
  m.append(h('h2',{},'🔤 رتّب الحروف'),cnt,prompt,h('div',{class:'row'},h('button',{class:'btn sm',onclick:()=>speak(pool[i].en,'en-US')},'🔊 استمع')),slots,res,pad,
    h('div',{class:'row'},
      h('button',{class:'btn sm',onclick:()=>{if(busy_)return;const w=word();let p=0;while(p<built.length&&tiles.find(x=>x.k===built[p]).ch===w[p])p++;built=built.slice(0,p);const t=tiles.find(x=>x.ch===w[built.length]&&!built.includes(x.k));if(t){built.push(t.k);hinted=true;draw();if(built.length===w.length)check()}}},'💡 تلميح (بدون نقطة)'),
      h('button',{class:'btn sm',onclick:()=>{if(busy_)return;built=[];draw()}},'مسح'),
      h('button',{class:'btn sm',onclick:()=>{if(!busy_){busy_=true;next()}}},'تخطي ⏭')));
  load();
};
P.gameSpeed=m=>{
  S.parent='home';const a=S.arg||{},pool=gamePool(a);
  if(pool.length<4||new Set(pool.map(arFirst)).size<4)return needMore(m,'⚡ تحدي السرعة');
  const KEY='wf_speed_'+(a.src||'admin')+'_'+(a.lesson||'all'),best=+localStorage.getItem(KEY)||0;
  let left=60,score=0,combo=0,over=false,cur=null,asked=0,right=0;
  const bar=h('i'),info=h('div',{class:'gstats'}),qEl=h('div',{class:'prompt en',dir:'ltr'}),box=h('div',{class:'choices'});
  const upd=()=>info.replaceChildren(h('span',{},'⏱ '+Math.ceil(left)),h('span',{},'⭐ '+score),h('span',{},combo>1?`🔥 x${combo}`:''),h('span',{class:'muted'},'الأفضل: '+best));
  const nextQ=()=>{cur=choiceItems([pool[Math.floor(Math.random()*pool.length)]],pool)[0];qEl.textContent=cur.prompt;box.replaceChildren(...cur.options.map(o=>h('button',{class:'choice',dir:'auto',onclick:e=>pick(o,e.currentTarget)},o)))};
  const pick=(o,btn)=>{
    if(over||btn.disabled)return;asked++;box.querySelectorAll('button').forEach(b=>b.disabled=true);
    const ok=o===cur.answers[0];
    if(ok){right++;combo++;score+=1+Math.floor(combo/4);sfx('ok');bump(true,{wid:cur.wid},{xp:0})}
    else{combo=0;left=Math.max(0,left-3);sfx('bad');bump(false,{wid:cur.wid},{xp:0})}
    btn.classList.add(ok?'right':'wrong');if(!ok)[...box.querySelectorAll('button')].find(b=>b.textContent===cur.answers[0])?.classList.add('right');
    upd();setTimeout(()=>{if(!over)nextQ()},ok?220:550);
  };
  const tid=setInterval(()=>{left-=.1;bar.style.width=Math.max(0,left/60*100)+'%';upd();if(left<=0)end()},100);
  S.cleanup=()=>{over=true;clearInterval(tid)};
  function end(){
    if(over)return;over=true;clearInterval(tid);
    const nb=score>best;if(nb)localStorage.setItem(KEY,String(score));
    const xp=Math.min(60,score*2);award(xp);if(nb||score>=15){confetti();sfx('done')}
    m.replaceChildren(h('h2',{},'⚡ تحدي السرعة'));
    gameDone(m,nb?'🏆':'⚡',nb?'رقم قياسي جديد!':'انتهى الوقت',[[score,'نقاط اللعبة'],[asked?Math.round(right/asked*100)+'%':'—','الدقة'],['+'+xp,'نقطة']],()=>go('gameSpeed',S.arg));
  }
  m.append(h('h2',{},'⚡ تحدي السرعة'),h('p',{class:'muted'},'60 ثانية: اختار المعنى الصح بأسرع ما تقدر. الغلطة بتخصم 3 ثواني.'),h('div',{class:'tbar'},bar),info,h('div',{class:'qcard'},qEl),box);
  upd();nextQ();
};

/* ================= الواجبات + المراجعة اليومية ================= */
const dnum=()=>Math.floor((Date.now()-new Date().getTimezoneOffset()*60000)/864e5);
const SRS_DAYS=[0,1,2,4,8,16];
const newsVisible=n=>!n.group||n.group==='all'||S.role==='admin'||n.group===(S.profile&&S.profile.group);
const NV=()=>W.news.filter(newsVisible);
const myAssign=()=>canSave()?W.assign.filter(a=>!a.group||a.group==='all'||a.group===(S.profile&&S.profile.group)).sort((x,y)=>x.due-y.due):[];
const subOf=a=>S.subs[a.id]||null;
const isDone=a=>!!(subOf(a)&&subOf(a).done);
const openAssign=()=>myAssign().filter(a=>!isDone(a));
function dueText(ms){
  const d=ms-Date.now(),ab=Math.abs(d),days=Math.floor(ab/864e5),hrs=Math.floor(ab%864e5/36e5),mins=Math.floor(ab%36e5/6e4);
  const t=days?`${days} يوم${hrs?` و${hrs} ساعة`:''}`:hrs?`${hrs} ساعة${mins?` و${mins} دقيقة`:''}`:`${Math.max(1,mins)} دقيقة`;
  return d>=0?`باقي ${t}`:`متأخر ${t}`;
}
const lessonLabel=l=>l==='__all'?'كل الكلمات':l==='__none'?NOLESSON:l;
const assignWords=a=>byLesson(W.admin,a.lesson==='__all'?'all':a.lesson).filter(w=>w.ar);
const typeItems=list=>list.map(w=>({kind:'type',wid:w.id,lang:'en-US',prompt:w.ar,pdir:'rtl',hint:'اكتب الكلمة بالإنجليزية',answers:[w.en],show:w.en,adir:'ltr',speak:w.en}));
const dictItems=list=>list.map(w=>({kind:'type',dictate:true,wid:w.id,lang:'en-US',prompt:'🔊',pdir:'ltr',hint:'استمع واكتب الكلمة اللي سمعتها',answers:[w.en],show:w.en,adir:'ltr',speak:w.en,canSpeak:true,auto:true}));
function startAssignment(a){
  const ws=assignWords(a);if(!ws.length)return toast('الواجب ده مفيهوش كلمات لسه');
  let items=[],mode=a.mode;
  if(mode==='choice'){items=choiceItems(shuffle(ws),W.admin.filter(w=>w.ar));if(!items.length)mode='type'}
  if(mode==='dictate')items=dictItems(shuffle(ws));else if(mode!=='choice')items=typeItems(shuffle(ws));
  go('quiz',{items,mode,assign:a});
}
P.homework=m=>{
  S.parent='home';m.append(h('h2',{},'📋 الواجبات'));
  if(!canSave())return m.append(lockedPanel('الواجبات للطلاب المفعّلين'));
  const list=myAssign(),now=Date.now();
  if(!list.length)return m.append(h('p',{class:'muted'},'مفيش واجبات دلوقتي 🎉 هتظهر هنا لما مس خديجة تديك واجب.'));
  [...list.filter(a=>!isDone(a)&&a.due>=now),...list.filter(a=>!isDone(a)&&a.due<now),...list.filter(isDone)].forEach(a=>{
    const sb=subOf(a),done=isDone(a),late=!done&&a.due<now;
    m.append(h('div',{class:'card2 hw'+(done?' done':late?' late':'')},
      h('div',{class:'hh'},h('b',{},a.title),h('span',{class:'pill '+(done?'approved':late?'rejected':'pending')},done?'✅ تم':late?'متأخر':'مطلوب')),
      h('p',{class:'muted'},`📚 ${lessonLabel(a.lesson)} · المطلوب ${a.minScore}% · ${a.group&&a.group!=='all'?a.group:'كل المجموعات'}`),
      h('p',{class:late?'warn':''},'⏰ '+new Date(a.due).toLocaleString('ar-EG',{weekday:'short',day:'numeric',month:'short',hour:'numeric',minute:'2-digit'})+' · '+dueText(a.due)),
      sb?h('p',{},'أفضل نتيجة: ',h('b',{},(sb.best||sb.pct)+'%'),` · محاولات: ${sb.attempts||1}`):null,
      h('button',{class:'btn '+(done?'':'primary'),onclick:()=>startAssignment(a)},done?'🔁 حاول تحسّن نتيجتك':sb?'حاول تاني':'ابدأ الواجب')));
  });
};
/* --- مراجعة متباعدة (Leitner) --- */
function dueWords(){
  if(!canSave()||!S.profile)return [];
  const srs=S.profile.srs||{},t=dnum();
  return [...W.admin,...W.mine].filter(w=>w.ar&&srs[w.id]&&srs[w.id].d<=t).sort((a,b)=>srs[a.id].b-srs[b.id].b);
}
function startReview(){
  if(!canSave())return locked();
  const ws=dueWords().slice(0,20);
  if(!ws.length)return toast('مفيش كلمات للمراجعة النهارده 🎉 كمّل اختبارات عشان تتضاف كلمات للمراجعة');
  let items=choiceItems(ws,[...W.admin,...W.mine].filter(w=>w.ar)),mode='choice';
  if(!items.length){items=typeItems(ws);mode='type'}
  go('quiz',{items,mode});
}
function heatmap(hist){
  const cells=Array.from({length:35},(_,i)=>{const k=dayKey(i-34);return {k,c:((hist||{})[k]||{}).c||0}}),mx=Math.max(5,...cells.map(x=>x.c));
  return h('div',{class:'heat',dir:'ltr'},...cells.map(x=>h('i',{class:'hc l'+(x.c?Math.min(4,Math.ceil(x.c/mx*4)):0),title:`${x.k}: ${x.c} إجابة صحيحة`})));
}

/* ================= تحدي اليوم ================= */
function seededShuffle(a,seed){a=[...a];let s=seed>>>0;for(let i=a.length-1;i>0;i--){s=(Math.imul(s,1664525)+1013904223)>>>0;const j=s%(i+1);[a[i],a[j]]=[a[j],a[i]]}return a}
function startDaily(){
  const pool=[...W.admin,...(isMember()?W.mine:[])].filter(w=>w.ar);
  if(pool.length<4)return toast('محتاج 4 كلمات على الأقل ليها معاني عشان التحدي');
  const picked=seededShuffle(pool,Math.floor(Date.now()/864e5)).slice(0,10);
  go('quiz',{items:choiceItems(picked,pool),mode:'choice',daily:true});
}

/* ================= MOMO الذكاء الاصطناعي ================= */
const momoKey=()=>'wf_momo_'+(S.id||'x');
const KB=`- Home page: level & XP ring, today's goal ring, 7-day activity chart, word of the day, a big "start quiz" button and tiles: Ms Khadija's words, flashcards, daily challenge, my words, weak-words review, text from words, AI text, and "help" (MOMO).
- Quiz sources: Ms Khadija's words (added by the admin), my own words, or weak words (words the student misses more than gets right).
- Quiz types: (1) say the English word from the Arabic meaning, (2) say the Arabic meaning of an English word, (3) pronunciation: listen then repeat, (4) multiple choice (4 options, no voice), (5) type the spelling, (6) texts: translate or complete sentences. Voice answers: tap the mic, speak, tap again when finished; works in Arabic and English; needs microphone permission and https. Settings: time per question, timer on/off, auto-next, number of questions.
- Every group of words has a lesson title (e.g. "الدرس الأول"); lists are grouped by lesson, and quizzes, flashcards, games and texts can be limited to one lesson. Ms Khadija's lessons are created by the admin; students title their own lessons when adding words.
- Games (home tile "ألعاب الكلمات"): memory match, letter scramble, and a 60-second speed challenge. Quiz type "dictation": listen to the word (with a slow replay) and type it. After a quiz, wrong words are listed and can be re-tested.
- Homework (الواجبات): the admin assigns a lesson with a due date and a minimum score; students see it on the home card and in the Homework page; finishing the quiz with at least the required score marks it done (+30 XP the first time).
- Daily review (مراجعة اليوم): spaced repetition. Correct answers push a word to come back after 1, 2, 4, 8 then 16 days; wrong words come back the same day. When a spoken answer is wrong, AI explains the likely pronunciation mistake.
- Daily challenge: 10 words, multiple choice; scoring 70% or more gives a +50 XP bonus (registered students, once a day).
- Flashcards: tap a card to flip it, with pronunciation.
- Library (registered students only): add words by typing ("car = سيارة"), take a photo of a page and AI extracts the words (Arabic and English) for review before saving, add texts, backup/restore JSON, create an AI text from a topic, and create a text from selected words (from "my words" or "Ms Khadija's words", 3 to 15 words).
- News page: announcements and new-word notices from the admin.
- Account page: stats, level, streak, achievements, avatar. Settings page: theme (auto/light/dark), colors, font size, animations, sounds/vibration, speech accent and speed, daily goal, notifications, change password, export my data.
- Roles: guest (name only; can only practise Ms Khadija's words), pending (registered but waiting for admin approval; same as guest until approved), student (approved; everything unless the admin locked a feature for them), admin.
- Registration needs a 4-part name, an Egyptian phone number (11 digits), a password and a group (class time). The admin approves accounts.
- Help: the "quick help" menu inside MOMO, and "message the admin" (a WhatsApp-like chat with read ticks; the admin can mark a problem as solved).
- The teacher (admin) can listen to each student's FIRST voice attempt for every word.
- The app can be installed (add to home screen) and can show notifications while open.`;
const ADM_KB=`- Admin panel (button "الأدمن" at the top): overview (numbers, activity chart, hardest words), requests (approve/reject/approve all), accounts (search, filters, add student, export CSV, details with password view, recordings, devices, edit name/group, per-student permissions, reset password, delete), complaints inbox (reply, mark solved/dismiss), Ms Khadija's words (type or photo), news, alerts, settings (Gemini key, MOMO, registration open/closed, guests allowed, announcement banner, groups, recording on/off).`;
function momoContext(){
  const st=stats(),lv=levelOf(st.xp),wp=st.wp||{},today=(st.hist[dayKey()]||{}).c||0;
  const weak=[...W.admin,...W.mine].filter(w=>((wp[w.id]||{}).bad||0)>((wp[w.id]||{}).ok||0)).slice(0,8).map(w=>w.en);
  const L=[`name: ${name()}`,`role: ${S.role}`,S.profile&&S.profile.group?`group: ${S.profile.group}`:'',
    `level ${lv}, xp ${st.xp}, correct ${st.c}, wrong ${st.w}, accuracy ${accOf(st)}`,`streak days: ${streak()}`,`today's correct answers: ${today} of goal ${prefs().goal}`,
    `mastered words: ${Object.values(wp).filter(x=>x.ok>=3).length}`,`Ms Khadija's words available: ${W.admin.length}`,
    isMember()?`own words: ${W.mine.length}, saved texts: ${W.texts.length}`:'',weak.length?`weak words: ${weak.join(', ')}`:'weak words: none yet',
    (()=>{const oa=openAssign();return canSave()?`open homework: ${oa.length}${oa[0]?` (next: "${oa[0].title}", ${dueText(oa[0].due)})`:''}; words due for daily review: ${dueWords().length}`:''})(),
    `AI features allowed: ${can('ai')}; library editing allowed: ${can('library')}; photo allowed: ${can('photo')}`];
  if(S.role==='admin'&&adminSumFn){const a=adminSumFn();L.push(`ADMIN NUMBERS: active students ${a.students}, pending requests ${a.pending}, unread complaints ${a.complaints}, unread alerts ${a.alerts}, Ms Khadija words ${a.words}`)}
  return L.filter(Boolean).join('\n');
}
function momoSystem(){
  return `You are MOMO (مومو), the friendly AI assistant inside the WordFlow web app where students of "Ms Khadija" (مس خديجة) practise English vocabulary by speaking.
Reply in the language the user writes in (default: simple, warm Egyptian Arabic). Keep answers short and practical (under about 120 words) unless asked for details. Use short lines and few emojis.
Only describe features that exist in the app (listed below). If unsure, say so and suggest messaging the admin. Never ask for or reveal passwords. Never invent data: use USER DATA. You may also help with English (meanings, grammar, examples, pronunciation tips) in simple language.
You MAY end a reply with up to 3 action tags that the app turns into buttons, exactly like [[go:PAGE]] where PAGE is one of: home, news, library, account, settings, setup, adminWords, study, games, homework, review, wordsText, aiText, photo, addWords, addText, daily; or [[admin-msg]] (opens the chat with the admin), [[menu]] (quick help menu)${S.role==='admin'?', [[admin-panel]]':''}. Only add tags that match what you suggested.

APP FEATURES:
${KB}
${S.role==='admin'?ADM_KB:''}

USER DATA:
${momoContext()}
${S.cfg.momoPersona?('\nEXTRA INSTRUCTIONS FROM THE ADMIN:\n'+S.cfg.momoPersona):''}`;
}
const ACTS={
  go:{homework:'📋 الواجبات',review:'🔁 مراجعة اليوم',games:'🎮 ألعاب الكلمات',home:'🏠 الرئيسية',news:'📰 الأخبار',library:'📚 مكتبتي',account:'👤 حسابي',settings:'⚙️ الإعدادات',setup:'▶ ابدأ اختبار',adminWords:'⭐ كلمات مس خديجة',study:'🃏 بطاقات المذاكرة',wordsText:'🧩 نص من كلمات',aiText:'✨ نص بالذكاء',photo:'📷 تصوير الكلمات',addWords:'✍️ إضافة كلمات',addText:'📄 إضافة نص',daily:'🎯 تحدي اليوم'},
  other:{'admin-msg':'✉️ راسل الأدمن',menu:'🛟 مساعدة سريعة','admin-panel':'🛡️ لوحة الأدمن'}};
function parseTags(t){
  const acts=[];const text=String(t).replace(/\[\[([a-z-]+)(?::([A-Za-z]+))?\]\]/g,(_,k,v)=>{if(k==='go'&&ACTS.go[v])acts.push(['go',v]);else if(ACTS.other[k]&&(k!=='admin-panel'||S.role==='admin'))acts.push([k]);return ''}).trim();
  return {text,acts:acts.slice(0,3)};
}
function openMomo(opts={}){
  if(S.momoOpen&&!opts.menu)return;
  const list=h('div',{class:'msgs momo-list'}),chips=h('div',{class:'mchips'}),inp=h('input',{placeholder:'اسأل مومو أي حاجة…',autocomplete:'off',enterKeyHint:'send'}),
    send=h('button',{class:'send','aria-label':'إرسال'},'➤'),micB=h('button',{class:'micb',type:'button','aria-label':'تحدث بالصوت'},'🎤');
  let hist=lsGet(momoKey(),[]),working=false,rec=null;
  const reason=!can('ai')?'الأدمن قفل الذكاء الاصطناعي على حسابك.':S.cfg.momoAi===false?'مساعد الذكاء الاصطناعي متوقف حاليًا.':!AI.hasKey()?'مفتاح Gemini لسه مش مضاف (الأدمن يضيفه من الإعدادات).':'';
  const ai=!reason;
  const scroll=()=>{list.scrollTop=list.scrollHeight};
  const persist=()=>lsSet(momoKey(),hist.slice(-30));
  const run=a=>{
    if(a[0]==='go'){closeOverlay();if(a[1]==='daily')startDaily();else if(a[1]==='study')go('study',{src:'admin'});else if(a[1]==='review')startReview();else if(a[1]==='setup'){S.preSrc='admin';go('setup')}else go(a[1])}
    else if(a[0]==='admin-msg')toAdmin();
    else if(a[0]==='menu')showNode(MOMO,[]);
    else if(a[0]==='admin-panel'){closeOverlay();$('#btnAdmin').click()}
  };
  const toAdmin=ctx=>{
    closeOverlay();
    if(S.role==='admin'){toast('أنت الأدمن 😄 الشكاوى بتظهر في لوحة الأدمن ← الشكاوى');$('#btnAdmin').click()}
    else if(!can('chat'))toast('الأدمن قفل مراسلته على حسابك 🔒');
    else openChat(ctx?`[${ctx}]`:null);
  };
  const bubble=(r,text)=>{
    const p=r==='m'?parseTags(text):{text,acts:[]};
    const b=h('div',{class:'msg '+(r==='u'?'me':'them')},h('span',{dir:'auto'},p.text));
    if(p.acts.length)b.append(h('div',{class:'acts'},...p.acts.map(a=>h('button',{class:'btn sm',onclick:()=>run(a)},a[0]==='go'?ACTS.go[a[1]]:ACTS.other[a[0]]))));
    list.append(b);scroll();return p.text;
  };
  const optsBox=items=>{const box=h('div',{class:'radio mopts'},...items);list.append(box);scroll()};
  function showNode(n,trail){
    bubble('m',n.q||MOMO.q);
    optsBox((n.o||[]).map(o=>h('button',{class:'opt',onclick:()=>{
      bubble('u',o.t);
      if(o.send)return toAdmin();
      if(o.o)return showNode(o,[...trail,o.t]);
      bubble('m',o.a);bubble('m','اتحلت المشكلة؟');
      optsBox([h('button',{class:'opt',onclick:()=>bubble('m','تمام 🎉 لو احتجت حاجة أنا هنا.')},h('i',{class:'dot'}),'أيوه، اتحلت'),
        h('button',{class:'opt',onclick:()=>{bubble('m','تحب تبعت رسالة للأدمن؟ [[admin-msg]]')}},h('i',{class:'dot'}),'لأ، لسه فيه مشكلة')]);
    }},h('i',{class:'dot'}),o.t)));
  }
  const ask=async text=>{
    text=String(text||'').trim();if(!text||working)return;
    inp.value='';chips.hidden=true;hist.push({r:'u',t:text});bubble('u',text);persist();
    if(!ai){bubble('m',reason+'\nتقدر تستخدم المساعدة السريعة:[[menu]]');return}
    working=true;send.disabled=true;
    const typing=h('div',{class:'msg them typing'},h('i'),h('i'),h('i'));list.append(typing);scroll();
    try{
      const reply=await AI.chat(momoSystem(),hist.slice(-14));
      typing.remove();hist.push({r:'m',t:reply});persist();const clean=bubble('m',reply);
      if(prefs().momoTts)speak(clean);
    }catch(e){typing.remove();bubble('m',AI.aiError(e)+' ممكن تجرب المساعدة السريعة. [[menu]]')}
    working=false;send.disabled=false;try{inp.focus()}catch(e){}
  };
  send.onclick=()=>ask(inp.value);inp.onkeydown=e=>{if(e.key==='Enter')ask(inp.value)};
  micB.onclick=async()=>{
    if(rec){rec.stop();return}
    if(!AI.hasKey()||!AI.canRecord())return toast('الكلام محتاج مفتاح Gemini وميكروفون مسموح');
    try{
      rec=await AI.record({onLevel:l=>micB.style.setProperty('--lvl',l.toFixed(2))});micB.classList.add('on');
      const blob=await rec.done;rec=null;micB.classList.remove('on');micB.style.removeProperty('--lvl');
      if(!blob||blob.size<1200)return toast('مسمعتكش، جرّب تاني');
      inp.placeholder='بحلل صوتك…';const alts=await AI.transcribe(blob,'auto');inp.placeholder='اسأل مومو أي حاجة…';
      if(alts[0])ask(alts[0]);else toast('مفهمتش الصوت، جرّب تاني');
    }catch(e){rec=null;micB.classList.remove('on');inp.placeholder='اسأل مومو أي حاجة…';toast(AI.micError(e))}
  };
  const first=(name()||'').split(' ')[0]||'بيك';
  const sugg=['عرّفني على الموقع','مستواي إيه وتقدمي؟','إزاي أذاكر الكلمات؟','اشرحلي أنواع الاختبارات','إيه الكلمات اللي بغلط فيها؟',...(S.role==='admin'?['ملخص الأدمن']:[])];
  const tts=h('button',{class:'icon sm',title:'قراءة الردود بالصوت','aria-label':'قراءة الردود',onclick:e=>{setPref('momoTts',!prefs().momoTts);e.currentTarget.classList.toggle('on',prefs().momoTts);toast(prefs().momoTts?'هقرأ الردود بصوت عالي':'اتقفلت قراءة الردود')}},'🔊');
  tts.classList.toggle('on',prefs().momoTts);
  const node=h('div',{class:'momo'},
    h('header',{class:'chead'},h('button',{class:'icon',onclick:closeOverlay,'aria-label':'إغلاق'},'→'),h('div',{class:'cav robot'},'🤖'),
      h('div',{class:'ct'},h('b',{},'MOMO'),h('small',{},ai?'مساعدك الذكي · اسألني عن أي حاجة':'مساعد المنصة')),
      tts,h('button',{class:'icon sm',title:'مسح المحادثة','aria-label':'مسح المحادثة',onclick:()=>{if(confirm('مسح المحادثة؟')){hist=[];persist();closeOverlay();openMomo()}}},'🗑')),
    list,chips,h('div',{class:'composer'},micB,inp,send));
  openOverlay(node);S.momoOpen=true;
  if(!hist.length){bubble('m',`أهلاً ${first} 👋 أنا مومو، مساعدك الذكي في WordFlow.\nأقدر أعرّفك على كل حاجة في الموقع، أتابع مستواك، أقترح عليك تذاكر إيه، وأشرحلك كلمات إنجليزي.${ai?'\nاكتب أو اضغط 🎤 وكلمني.':'\n('+reason+')'}`)}
  else hist.slice(-20).forEach(x=>bubble(x.r,x.t));
  chips.append(...sugg.map(t=>h('button',{class:'chip2',onclick:()=>t==='ملخص الأدمن'?ask('اديني ملخص سريع عن المنصة وإيه اللي محتاج انتباهي'):ask(t)},t)),
    h('button',{class:'chip2',onclick:()=>{chips.hidden=true;showNode(MOMO,[])}},'🛟 مساعدة سريعة'));
  if(hist.length)chips.hidden=false;
  if(opts.menu){chips.hidden=true;showNode(MOMO,[])}
  setTimeout(()=>{scroll();if(!opts.menu)try{inp.focus()}catch(e){}},250);
}
$('#momoFab').onclick=()=>{if(S.momoOpen)closeOverlay();else openMomo()};
function updateFab(){$('#momoFab').hidden=!$('#auth').hidden||S.role==='out'||S.page==='quiz'}

/* ================= الإعدادات ================= */
P.settings=m=>{
  S.parent='account';
  const pf=prefs(),qs=lsGet('wf_settings',{time:10,timer:true,auto:false});
  const seg=(k,opts)=>h('div',{class:'seg2'},...opts.map(([v,t])=>h('button',{class:pf[k]===v?'on':'',onclick:()=>{setPref(k,v);render()}},t)));
  const tg=(label,checked,fn,desc)=>h('label',{class:'srow tg'},h('span',{},label,desc?h('small',{},desc):null),h('input',{type:'checkbox',checked,onchange:e=>fn(e.target.checked)}),h('i'));
  const sec=(t,open,...k)=>h('details',{class:'sect',open:open||null},h('summary',{},t),h('div',{class:'sb'},...k));
  const saveQ=o=>lsSet('wf_settings',{...lsGet('wf_settings',{time:10,timer:true,auto:false}),...o});
  const p=S.profile||{};
  m.append(h('h2',{},'⚙️ الإعدادات'),
    sec('🎨 المظهر',true,
      h('label',{},'الوضع'),seg('theme',[['auto','تلقائي'],['light','فاتح'],['dark','داكن']]),
      h('label',{},'اللون'),h('div',{class:'swatches'},...Object.entries(ACCENTS).map(([k,[a,b]])=>h('button',{class:'sw'+(pf.accent===k?' on':''),'aria-label':k,style:`background:linear-gradient(135deg,${a},${b})`,onclick:()=>{setPref('accent',k);render()}}))),
      h('label',{},'حجم الخط'),seg('font',[['sm','صغير'],['md','متوسط'],['lg','كبير'],['xl','أكبر']]),
      tg('الحركات والأنيميشن',pf.motion,v=>setPref('motion',v),'اقفلها لو جهازك بطيء')),
    sec('📝 الاختبار',false,
      h('label',{},'وقت الإجابة: ',h('output',{id:'sTime'},String(qs.time)),' ثانية'),
      h('input',{type:'range',min:3,max:30,value:qs.time,oninput:e=>{$('#sTime').textContent=e.target.value;saveQ({time:+e.target.value})}}),
      tg('المؤقت',qs.timer,v=>saveQ({timer:v})),
      tg('الانتقال التلقائي للسؤال التالي',qs.auto,v=>saveQ({auto:v})),
      tg('إظهار التلميح فوق السؤال',pf.hints,v=>setPref('hints',v)),
      h('label',{},'عدد الأسئلة في الاختبار'),h('select',{onchange:e=>setPref('qCount',+e.target.value)},...[[0,'كل الكلمات'],[10,'10'],[20,'20'],[30,'30'],[50,'50']].map(([v,t])=>h('option',{value:v,selected:pf.qCount===v},t))),
      h('label',{},'هدف النهارده (إجابات صحيحة)'),h('select',{onchange:e=>setPref('goal',+e.target.value)},...[5,10,15,20,30,50,100].map(n=>h('option',{value:n,selected:pf.goal===n},String(n))))),
    sec('🔊 الصوت والنطق',false,
      tg('أصوات الإجابة',pf.sfx,v=>setPref('sfx',v)),tg('الاهتزاز',pf.vib,v=>setPref('vib',v)),
      h('label',{},'لهجة نطق الإنجليزي'),seg('ttsLang',[['en-US','أمريكي'],['en-GB','بريطاني']]),
      h('label',{},'سرعة النطق'),seg('rate',[[.7,'بطيء'],[.85,'عادي'],[1.05,'سريع']]),
      h('div',{class:'row l'},h('button',{class:'btn sm',onclick:()=>speak('Hello, this is how I sound.','en-US')},'🔊 جرّب')),
      tg('مومو يقرأ الردود بصوت عالي',pf.momoTts,v=>setPref('momoTts',v))),
    sec('🔔 الإشعارات',false,
      tg('أخبار وكلمات جديدة من مس خديجة',pf.notifNews,v=>setPref('notifNews',v)),tg('ردود الأدمن',pf.notifReply,v=>setPref('notifReply',v)),
      ('Notification' in window)?h('div',{class:'row l'},Notification.permission==='granted'?h('span',{class:'pill approved'},'الإشعارات مفعّلة على الجهاز'):h('button',{class:'btn sm',onclick:async()=>{try{await Notification.requestPermission()}catch(e){}render()}},'تفعيل إشعارات الجهاز')):null),
    sec('🔐 الحساب والأمان',false,
      p.phone?h('p',{class:'muted'},'الهاتف: ',h('b',{dir:'ltr'},p.phone),p.group?' · المجموعة: '+p.group:''):h('p',{class:'muted'},S.role==='guest'?'أنت داخل كضيف.':''),
      canSave()?h('div',{class:'row l'},h('button',{class:'btn',onclick:passwordModal},'🔑 تغيير كلمة السر'),h('button',{class:'btn',onclick:exportMine},'⬇️ تنزيل بياناتي')):null,
      canSave()?h('p',{class:'muted'},'لتعديل الاسم أو رقم الهاتف كلّم الأدمن.'):null,
      h('div',{class:'row l'},h('button',{class:'btn danger',onclick:()=>{if(confirm('مسح إعدادات وبيانات التطبيق المحفوظة على الجهاز (مش حسابك)؟')){['wf_prefs','wf_settings','wf_lstats','wf_lhist','wf_lstreak','wf_onb','wf_news_seen','wf_notif_x','wf_ios_x'].forEach(k=>localStorage.removeItem(k));applyPrefs();toast('تم المسح');render()}}},'🧹 مسح بيانات الجهاز'))));
};
function passwordModal(){
  const cur=h('input',{type:'password',autocomplete:'current-password',dir:'ltr'}),n1=h('input',{type:'password',autocomplete:'new-password',dir:'ltr'}),n2=h('input',{type:'password',autocomplete:'new-password',dir:'ltr'}),err=h('p',{class:'err'});
  const go_=h('button',{class:'btn primary wide'},'حفظ');
  go_.onclick=async()=>{
    err.textContent='';
    if(await hashUser(S.profile.phone,cur.value)!==S.profile.h)return err.textContent='كلمة السر الحالية غلط';
    if(n1.value.length<6)return err.textContent='كلمة السر الجديدة لازم 6 على الأقل';
    if(n1.value!==n2.value)return err.textContent='كلمتا السر مش متطابقتين';
    busy(go_,true,'لحظة…');S.changingPw=true;
    try{
      const nh=await hashUser(S.profile.phone,n1.value);
      await updateDoc(doc(db,'users',S.id),{h:nh,...(SAVE_PLAIN_PW?{pw:n1.value}:{})});
      await dbSet('sessions/'+auth.currentUser.uid,{role:'student',phone:S.id,h:nh,at:Date.now()});
      closeOverlay();toast('تم تغيير كلمة السر ✅');
    }catch(e){err.textContent=errMsg(e);busy(go_,false)}
    S.changingPw=false;await session(auth.currentUser);
  };
  openOverlay(h('div',{class:'sheet-wrap',onclick:e=>{if(e.target===e.currentTarget)closeOverlay()}},h('div',{class:'sheet'},h('button',{class:'icon close',onclick:closeOverlay},'✕'),h('h2',{},'🔑 تغيير كلمة السر'),
    h('label',{},'كلمة السر الحالية',cur),h('label',{},'كلمة السر الجديدة',n1),h('label',{},'تأكيد الجديدة',n2),err,go_)));
}
function exportMine(){
  const {h:_h,pw:_pw,...profile}=S.profile||{};
  const b=new Blob([JSON.stringify({exportedAt:new Date().toISOString(),profile,words:W.mine.map(({en,ar})=>({en,ar})),texts:W.texts.map(({title,sentences})=>({title,sentences}))},null,1)],{type:'application/json'});
  const a=h('a',{href:URL.createObjectURL(b),download:'my-wordflow-data.json'});document.body.append(a);a.click();a.remove();
}

/* ================= متانة التطبيق ================= */
let lastErr=0;
const oops=()=>{if(Date.now()-lastErr>6000){lastErr=Date.now();toast('حصل خطأ غير متوقع. لو اتكرر ابعت رسالة للأدمن.',4000)}};
addEventListener('error',e=>{console.error(e.error||e.message);oops()});
addEventListener('unhandledrejection',e=>{console.error(e.reason);oops()});
addEventListener('online',()=>{renderBanner()});addEventListener('offline',()=>{renderBanner()});

/* ================= خلفية الدخول المتحركة ================= */
(function floatWords(){
  const cv=$('#bg'),ctx=cv.getContext('2d'),reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
  const words=['car','سيارة','star','نجمة','book','كتاب','school','مدرسة','speak','تكلّم','apple','تفاحة','sun','شمس','listen','اسمع','water','ماء','home','بيت'];
  let w,hh,items=[],raf;
  const size=()=>{const r=devicePixelRatio||1;w=cv.width=innerWidth*r;hh=cv.height=innerHeight*r;items=Array.from({length:Math.min(14,Math.round(innerWidth/30))},(_,i)=>({t:words[i%words.length],x:Math.random()*w,y:Math.random()*hh,s:(14+Math.random()*22)*r,v:(.15+Math.random()*.5)*r,a:.12+Math.random()*.28,d:Math.random()*6.28}))};
  let lastT=0;
  const draw=t=>{
    if(t-lastT<32&&raf){raf=requestAnimationFrame(draw);return}lastT=t;
    ctx.clearRect(0,0,w,hh);
    for(const i of items){
      i.y-=i.v;i.x+=Math.sin(t/1800+i.d)*.35;if(i.y<-40){i.y=hh+40;i.x=Math.random()*w}
      ctx.globalAlpha=i.a;ctx.fillStyle='#fff';ctx.font=`700 ${i.s}px system-ui,Tahoma,sans-serif`;ctx.fillText(i.t,i.x,i.y);
    }
    if(!reduce&&!$('#auth').hidden)raf=requestAnimationFrame(draw);else raf=0;
  };
  size();addEventListener('resize',size);
  const start=()=>{if(!raf)raf=requestAnimationFrame(draw)};
  new MutationObserver(()=>{if(!$('#auth').hidden)start()}).observe($('#auth'),{attributes:true,attributeFilter:['hidden']});
  start();
})();
syncAdminLinks();
setTimeout(()=>{if(!$('#splash').hidden&&S.role==='out'&&$('#auth').hidden&&!auth.currentUser)showAuth()},4000);
