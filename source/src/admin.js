import {db,dbGet,dbSet,collection,doc,getDocs,setDoc,addDoc,updateDoc,deleteDoc,onSnapshot,query,orderBy,limit,increment,writeBatch} from './fb.js';
import {S,$,$$,h,toast,fmtTime,errMsg,hashUser,dayKey,getGroups,NOLESSON,lessonTitles,nextLessonName,groupLessons,lessonOf} from './core.js';
import {validName,validPhone,toEnDigits} from './pure.js';
import {SAVE_PLAIN_PW,GEMINI_DEFAULT_MODEL} from './config.js';
import * as AI from './ai.js';
import {typedAdd,photoAdd,lessonList} from './ui.js';

const A={users:[],complaints:[],notifs:[],words:[],news:[],assign:[],subs:[],tab:'overview',sub:null,redraw:null,opened:false,first:{}};
let unsubs=[],exitFn=null;

const TABS=[['overview','📊 نظرة عامة'],['requests','📥 الطلبات'],['accounts','👥 الحسابات'],['complaints','📬 الشكاوى'],['words','⭐ تسميع كلمات مس خديجة'],['homework','📋 الواجبات'],['news','📰 الأخبار'],['alerts','🔔 التنبيهات'],['settings','⚙️ الإعدادات']];
const pendingUsers=()=>A.users.filter(u=>u.status==='pending');
const unreadC=()=>A.complaints.filter(c=>c.unreadAdmin>0);
const unreadN=()=>A.notifs.filter(n=>!n.read);
const counts=()=>({requests:pendingUsers().length,complaints:unreadC().length,alerts:unreadN().length});

function osNotify(title,body){
  try{
    if(!('Notification' in window)||Notification.permission!=='granted')return;
    navigator.serviceWorker&&navigator.serviceWorker.ready?navigator.serviceWorker.ready.then(r=>r.showNotification(title,{body,icon:'icon-192.png',dir:'rtl',lang:'ar'})):new Notification(title,{body});
  }catch(e){}
}
function updateBadges(){
  const c=counts(),total=c.requests+c.complaints+c.alerts,b=$('#adminBadge');
  if(b){b.hidden=!total;b.textContent=total}
  $$('#adminTabs [data-t]').forEach(x=>{const n=c[x.dataset.t],bd=x.querySelector('.badge');if(bd){bd.hidden=!n;bd.textContent=n||''}});
}
function tick(){updateBadges();if(A.opened&&A.redraw)A.redraw()}

export function watchAdmin(){
  unwatchAdmin();
  const w=(key,q,map)=>unsubs.push(onSnapshot(q,s=>{
    if(A.first[key]&&key==='notifs')s.docChanges().forEach(c=>{if(c.type==='added')osNotify('تنبيه جديد',c.doc.data().text||'')});
    A.first[key]=true;A[key]=s.docs.map(d=>({id:d.id,...d.data()}));
    if(map)A[key]=map(A[key]);tick();
  },e=>console.warn(key,e)));
  w('users',collection(db,'users'),a=>a.sort((x,y)=>(y.createdAt||0)-(x.createdAt||0)));
  w('complaints',collection(db,'complaints'),a=>a.sort((x,y)=>(y.lastAt||0)-(x.lastAt||0)));
  w('notifs',query(collection(db,'adminNotifs'),orderBy('at','desc'),limit(100)));
  w('words',query(collection(db,'adminWords'),orderBy('at','desc')));
  w('news',query(collection(db,'news'),orderBy('at','desc'),limit(100)));
  w('assign',collection(db,'assignments'),a=>a.sort((x,y)=>(y.at||0)-(x.at||0)));
  w('subs',collection(db,'userSubs'));
}
export const adminSummary=()=>({students:A.users.filter(u=>u.status==='approved').length,pending:pendingUsers().length,complaints:unreadC().length,alerts:unreadN().length,words:A.words.length});
export function unwatchAdmin(){unsubs.forEach(u=>{try{u()}catch(e){}});unsubs=[];A.first={};A.opened=false;A.redraw=null}

export function openAdmin({exit}){
  exitFn=exit;A.opened=true;A.sub=null;
  const root=$('#adminRoot');$('#app').hidden=true;root.hidden=false;root.replaceChildren(
    h('header',{class:'top admin-top'},h('button',{class:'icon',id:'adminBack','aria-label':'رجوع',onclick:()=>{A.opened=false;A.redraw=null;if(A.chatUn){A.chatUn();A.chatUn=null}exitFn&&exitFn()}},'→'),h('h1',{},'🛡️ لوحة الأدمن')),
    h('nav',{id:'adminTabs',class:'atabs'},...TABS.map(([k,t])=>h('button',{'data-t':k,onclick:()=>{A.tab=k;A.sub=null;draw()}},t,h('i',{class:'badge',hidden:true})))),
    h('main',{id:'adminBody',class:'abody'}));
  draw();
}
function draw(){
  A.redraw=null;if(A.chatUn){A.chatUn();A.chatUn=null}
  $$('#adminTabs button').forEach(b=>b.classList.toggle('on',b.dataset.t===A.tab));
  const body=$('#adminBody');body.replaceChildren();
  if(A.sub&&A.sub.type==='user')return userDetail(body,A.sub.id);
  if(A.sub&&A.sub.type==='chat')return chatView(body,A.sub.id);
  ({overview:tOverview,requests:tRequests,accounts:tAccounts,complaints:tComplaints,words:tWords,homework:tHomework,news:tNews,alerts:tAlerts,settings:tSettings}[A.tab])(body);
  updateBadges();
}
const pill=s=>h('span',{class:'pill '+s},{approved:'مفعّل',pending:'بانتظار الموافقة',rejected:'مرفوض'}[s]||s);
const back=(body,to)=>body.append(h('button',{class:'link back',onclick:()=>{A.sub=null;draw()}},'← '+(to||'رجوع')));
const news=(title,bodyTxt,group)=>addDoc(collection(db,'news'),{title,body:bodyTxt,at:Date.now(),...(group&&group!=='all'?{group}:{})}).catch(()=>{});

/* ---- نظرة عامة ---- */
function tOverview(body){
  const box=h('div');body.append(h('h2',{},'📊 نظرة عامة'),box);
  A.redraw=()=>{
    box.replaceChildren();
    const st=A.users.filter(u=>u.status==='approved'),day=new Date().setHours(0,0,0,0);
    const act=st.filter(u=>(u.lastSeen||0)>=day).length,words=A.words.length;
    const cell=(n,l,t)=>h('button',{class:'ov',onclick:t?()=>{A.tab=t;A.sub=null;draw()}:null},h('strong',{},String(n)),l);
    box.append(h('div',{class:'ovg'},cell(st.length,'طالب مفعّل','accounts'),cell(pendingUsers().length,'طلبات جديدة','requests'),cell(act,'نشطين النهاردة','accounts'),cell(unreadC().length,'شكاوى جديدة','complaints'),cell(words,'كلمات مس خديجة','words'),cell(unreadN().length,'تنبيهات','alerts')));
    const days=Array.from({length:7},(_,i)=>{const k=dayKey(i-6);return {k,c:st.reduce((a,u)=>a+((((u.hist||{})[k])||{}).c||0),0),t:st.reduce((a,u)=>a+((((u.hist||{})[k])||{}).t||0),0),l:new Date(Date.now()+(i-6)*864e5).toLocaleDateString('ar-EG',{weekday:'short'})}});
    const mx=Math.max(5,...days.map(d=>d.t));
    box.append(h('h3',{},'📈 نشاط كل الطلاب آخر 7 أيام'),h('div',{class:'card2'},h('div',{class:'wk big'},...days.map((d,i)=>h('div',{class:'wkc'+(i===6?' today':''),title:`${d.t} محاولة · ${d.c} صحيحة`},h('em',{},d.t?String(d.t):''),h('i',{style:`height:${Math.max(5,d.t/mx*100)}%`}),h('small',{},d.l)))),h('small',{class:'muted'},'الارتفاع = عدد المحاولات في اليوم')));
    const miss={};st.forEach(u=>Object.entries(u.wp||{}).forEach(([k,v])=>{if(!A.words.find(w=>w.id===k))return;const o=miss[k]||(miss[k]={bad:0,ok:0});o.bad+=v.bad||0;o.ok+=v.ok||0}));
    const hard=Object.entries(miss).filter(([,v])=>v.bad>0).sort((a,b)=>b[1].bad-a[1].bad).slice(0,8);
    box.append(h('h3',{},'🧠 أصعب كلمات مس خديجة (الطلاب بيغلطوا فيها)'),...(hard.length?hard.map(([k,v])=>{const w=A.words.find(x=>x.id===k);return h('div',{class:'prow ro'},h('b',{dir:'ltr'},w.en),h('span',{},w.ar||''),h('small',{},`❌ ${v.bad}  ✅ ${v.ok}`))}):[h('p',{class:'muted'},'لسه مفيش بيانات كفاية.')]));
    const grp={};st.forEach(u=>{grp[u.group||'—']=(grp[u.group||'—']||0)+1});
    box.append(h('h3',{},'👥 الطلاب حسب المجموعة'),h('div',{class:'chips'},...Object.entries(grp).map(([g,n])=>h('span',{class:'chip2 on'},`${g}: ${n}`))));
  };A.redraw();
}

/* ---- الطلبات ---- */
function tRequests(body){
  body.append(h('h2',{},'طلبات التسجيل'),h('p',{class:'muted'},'راجع بيانات الحساب ثم وافق أو ارفض.'),h('button',{class:'btn sm primary',onclick:async()=>{const l=pendingUsers();if(!l.length)return toast('مفيش طلبات');if(!confirm(`الموافقة على ${l.length} طلب؟`))return;const b=writeBatch(db);l.forEach(u=>b.update(doc(db,'users',u.id),{status:'approved'}));try{await b.commit();toast('تمت الموافقة على الكل')}catch(e){toast(errMsg(e))}}},'✅ موافقة على الكل'));
  const box=h('div');body.append(box);
  A.redraw=()=>{
    box.replaceChildren();const l=pendingUsers();
    if(!l.length)return box.append(h('p',{class:'muted'},'مفيش طلبات جديدة 🎉'));
    l.forEach(u=>box.append(h('div',{class:'card'},
      h('b',{},u.name),h('div',{class:'kv'},h('span',{},'📞 ',h('b',{dir:'ltr'},u.phone)),h('span',{},'🕒 المجموعة: '+(u.group||'—')),h('span',{},'📅 '+fmtTime(u.createdAt))),
      h('div',{class:'row'},
        h('button',{class:'btn primary',onclick:()=>setStatus(u,'approved')},'✅ موافقة'),
        h('button',{class:'btn',onclick:()=>setStatus(u,'rejected')},'❌ رفض'),
        h('button',{class:'btn',onclick:()=>{A.tab='accounts';A.sub={type:'user',id:u.id};draw()}},'مراجعة الحساب')))));
  };
  A.redraw();
}
const setStatus=(u,status)=>updateDoc(doc(db,'users',u.id),{status}).then(()=>toast(status==='approved'?'تمت الموافقة':'تم الرفض')).catch(e=>toast(errMsg(e)));

/* ---- الحسابات ---- */
function csv(){
  const rows=[['الاسم','الهاتف','المجموعة','الحالة','النقاط','صحيحة','خاطئة','تاريخ التسجيل']];
  A.users.forEach(u=>{const s=u.stats||{};rows.push([u.name,u.phone,u.group||'',{approved:'مفعّل',pending:'بانتظار',rejected:'موقوف'}[u.status]||u.status,s.xp||0,s.c||0,s.w||0,u.createdAt?new Date(u.createdAt).toLocaleDateString('ar-EG'):''])});
  const t='\ufeff'+rows.map(r=>r.map(x=>'"'+String(x).replace(/"/g,'""')+'"').join(',')).join('\n');
  const a=h('a',{href:URL.createObjectURL(new Blob([t],{type:'text/csv;charset=utf-8'})),download:'wordflow-students.csv'});document.body.append(a);a.click();a.remove();
}
function tAccounts(body){
  let filt='all';
  const q=h('input',{placeholder:'ابحث بالاسم أو الرقم…',type:'search'}),box=h('div',{class:'cards'}),chips=h('div',{class:'chips'});
  const addForm=h('div',{class:'card',hidden:true});
  const F=[['all','الكل'],['approved','مفعّل'],['pending','بانتظار'],['rejected','موقوف']];
  const drawChips=()=>chips.replaceChildren(...F.map(([k,t])=>h('button',{class:'chip2'+(filt===k?' on':''),onclick:()=>{filt=k;drawChips();A.redraw()}},t)));
  // إضافة طالب يدويًا
  const nm=h('input',{placeholder:'الاسم رباعي'}),ph=h('input',{placeholder:'رقم الهاتف 01XXXXXXXXX',dir:'ltr',inputMode:'numeric',maxLength:11}),pw=h('input',{placeholder:'كلمة السر (6 على الأقل)',dir:'ltr'}),
    gr=h('select',{},...getGroups().map(g=>h('option',{value:g},g)));
  addForm.append(h('h3',{},'➕ إضافة طالب (مفعّل مباشرة)'),nm,ph,pw,gr,h('button',{class:'btn primary',onclick:async()=>{
    const name=nm.value.trim().replace(/\s+/g,' '),p=toEnDigits(ph.value),pass=pw.value;
    if(!validName(name))return toast('الاسم لازم يكون رباعي');if(!validPhone(p))return toast('رقم الهاتف غير صحيح');if(pass.length<6)return toast('كلمة السر قصيرة');
    try{
      if(await dbGet('users/'+p))return toast('الرقم ده مسجل بالفعل');
      await dbSet('users/'+p,{name,phone:p,group:gr.value,status:'approved',role:'student',h:await hashUser(p,pass),...(SAVE_PLAIN_PW?{pw:pass}:{}),createdAt:Date.now(),lastSeen:0,stats:{c:0,w:0,xp:0}});
      toast('تمت إضافة الطالب ✅');nm.value=ph.value=pw.value='';addForm.hidden=true;
    }catch(e){toast(errMsg(e))}
  }},'حفظ'));
  body.append(h('h2',{},`الحسابات (${A.users.length})`),
    h('div',{class:'row l'},h('button',{class:'btn sm primary',onclick:()=>addForm.hidden=!addForm.hidden},'➕ إضافة طالب'),h('button',{class:'btn sm',onclick:csv},'⬇️ تصدير CSV')),
    addForm,q,chips,box);
  A.redraw=()=>{
    box.replaceChildren();const t=q.value.trim().toLowerCase();
    const l=A.users.filter(u=>(filt==='all'||u.status===filt)&&(!t||(u.name||'').toLowerCase().includes(t)||(u.phone||'').includes(t)));
    if(!l.length)return box.append(h('p',{class:'muted'},'لا توجد حسابات.'));
    l.forEach(u=>box.append(h('button',{class:'card row-card',onclick:()=>{A.sub={type:'user',id:u.id};draw()}},
      h('div',{},h('b',{},u.name),h('small',{dir:'ltr'},u.phone+' · '+(u.group||''))),pill(u.status))));
  };
  drawChips();q.oninput=A.redraw;A.redraw();
}
async function userDetail(body,id){
  back(body,'الحسابات');
  const u=A.users.find(x=>x.id===id);
  if(!u)return body.append(h('p',{class:'muted'},'الحساب غير موجود'));
  const st={c:0,w:0,xp:0,...(u.stats||{})},pwEl=h('b',{dir:'ltr',class:'pwv'},'••••••••');
  let shown=false;
  body.append(h('div',{class:'card'},h('h2',{},u.name),pill(u.status),
    h('div',{class:'kv col'},
      h('span',{},'📞 رقم الهاتف: ',h('b',{dir:'ltr'},u.phone)),
      h('span',{},'🔑 كلمة السر: ',SAVE_PLAIN_PW&&u.pw?[pwEl,h('button',{class:'m',onclick:()=>{shown=!shown;pwEl.textContent=shown?u.pw:'••••••••'}},'👁')]:h('i',{},'غير محفوظة')),
      h('span',{},'🕒 المجموعة: '+(u.group||'—')),h('span',{},'📅 التسجيل: '+fmtTime(u.createdAt)),h('span',{},'👀 آخر ظهور: '+(u.lastSeen?fmtTime(u.lastSeen):'—'))),
    h('div',{class:'row'},
      u.status!=='approved'?h('button',{class:'btn primary',onclick:()=>setStatus(u,'approved')},'✅ موافقة'):h('button',{class:'btn',onclick:()=>setStatus(u,'rejected')},'⛔ إيقاف الحساب'),
      h('button',{class:'btn',onclick:()=>editUser(u)},'✏️ تعديل الاسم/المجموعة'),
      h('button',{class:'btn',onclick:()=>resetPw(u)},'🔁 إعادة تعيين كلمة السر'),
      h('button',{class:'btn danger',onclick:()=>delUser(u)},'🗑 حذف الحساب'))),
    h('div',{class:'stats four'},...[[st.c,'صحيحة'],[st.w,'خاطئة'],[st.xp,'النقاط'],[(st.c+st.w)?Math.round(st.c/(st.c+st.w)*100)+'%':'—','الدقة']].map(([n,l])=>h('div',{},h('strong',{},String(n)),l))));
  const PERM=[['library','📝 إضافة/تعديل كلماته ونصوصه'],['photo','📷 تصوير الكلمات'],['ai','✨ الذكاء الاصطناعي (نصوص + MOMO + تفاصيل الكلمات)'],['chat','✉️ مراسلة الأدمن']];
  body.append(h('div',{class:'card'},h('h3',{},'🔐 صلاحيات الطالب'),h('p',{class:'muted'},'اقفل أي ميزة لو عايز تمنعها عن الطالب ده.'),
    ...PERM.map(([k,t])=>h('label',{class:'srow tg'},h('span',{},t),h('input',{type:'checkbox',checked:((u.perms||{})[k]!==false),onchange:e=>updateDoc(doc(db,'users',id),{['perms.'+k]:e.target.checked}).then(()=>toast(e.target.checked?'تم السماح':'تم المنع')).catch(er=>toast(errMsg(er)))}),h('i')))));
  // التقدم + الكلمات + التسجيلات + الأجهزة
  const prog=h('div',{class:'card'},h('h3',{},'التقدم في الكلمات'),h('p',{class:'muted'},'تحميل…'));
  const recs=h('div',{class:'card'},h('h3',{},'🎧 تسجيلات الصوت'),h('p',{class:'muted'},'تحميل…'));
  const dev=h('div',{class:'card'},h('h3',{},'📱 الأجهزة'),h('p',{class:'muted'},'تحميل…'));
  body.append(prog,recs,dev);
  try{
    const [ws,rs,ds0]=await Promise.all([getDocs(collection(db,'userWords',id)),getDocs(collection(db,'recordings',id)),getDocs(collection(db,'devices'))]);
    const ds={docs:ds0.docs.filter(d=>((d.data()||{}).uids||{})[id])};ds.size=ds.docs.length;
    const names={};A.words.forEach(w=>names[w.id]=w.en);ws.docs.forEach(d=>names[d.id]=d.data().en);
    const wp=Object.entries(u.wp||{});
    prog.querySelector('p').replaceWith(wp.length?h('div',{class:'plist'},...wp.sort((a,b)=>(b[1].ok||0)-(a[1].ok||0)).map(([k,v])=>h('div',{class:'prow ro'},h('b',{dir:'ltr'},names[k]||'(كلمة محذوفة)'),h('span',{},`✅ ${v.ok||0}  ❌ ${v.bad||0}`)))):h('p',{class:'muted'},'لا يوجد تقدم بعد.'));
    if(ws.size)prog.append(h('small',{class:'muted'},`كلماته الخاصة: ${ws.size}`));
    const list=rs.docs.map(d=>({id:d.id,...d.data()})).sort((a,b)=>b.at-a.at);
    const drawRecs=()=>{
      recs.replaceChildren(h('h3',{},`🎧 تسجيلات الصوت (${list.length})`),h('small',{class:'muted'},'بيتسجل أول محاولة لكل كلمة فقط. لو مسحت تسجيل، أول محاولة جاية للكلمة دي بتتسجل تاني.'));
      if(!list.length)return recs.append(h('p',{class:'muted'},'لا توجد تسجيلات.'));
      if(list.length>1)recs.append(h('button',{class:'btn danger sm',onclick:async()=>{if(!confirm('حذف كل التسجيلات؟'))return;for(const r of list)await deleteDoc(doc(db,'recordings',id,r.id)).catch(()=>{});await updateDoc(doc(db,'users',id),{rec:null}).catch(()=>{});list.length=0;drawRecs()}},'حذف الكل'));
      list.forEach((r,i)=>recs.append(h('div',{class:'rec'},
        h('div',{class:'rh'},h('b',{dir:'auto'},r.expected),h('span',{class:r.ok?'ok':'bad'},r.ok?'✅ صح':'❌ غلط'),h('small',{},fmtTime(r.at))),
        h('small',{class:'muted',dir:'auto'},'سُمع: '+(r.heard||'—')),
        h('audio',{controls:true,preload:'none',src:`data:${r.mime||'audio/webm'};base64,${r.data}`}),
        h('button',{class:'x','aria-label':'حذف',onclick:async()=>{await deleteDoc(doc(db,'recordings',id,r.id)).catch(e=>toast(errMsg(e)));await updateDoc(doc(db,'users',id),{['rec.'+r.id]:null}).catch(()=>{});list.splice(i,1);drawRecs()}},'×'))));
    };drawRecs();
    dev.replaceChildren(h('h3',{},'📱 الأجهزة'),h('p',{},ds.size?`دخل من ${ds.size} جهاز`:'لا توجد بيانات'),...ds.docs.map(d=>{const x=d.data(),n=Object.values(x.names||{});return h('p',{class:Object.keys(x.uids||{}).length>1?'warn':'muted'},`جهاز: ${Object.keys(x.uids||{}).length} حساب`+(n.length>1?' ← '+n.join('، '):''))}));
  }catch(e){prog.replaceChildren(h('p',{class:'warn'},'تعذر تحميل التفاصيل: '+errMsg(e)))}
}
function editUser(u){
  const nm=h('input',{value:u.name}),gr=h('select',{},...getGroups().map(g=>h('option',{value:g,selected:g===u.group},g)));
  const box=h('div',{class:'card'},h('h3',{},'تعديل بيانات الطالب'),h('label',{},'الاسم',nm),h('label',{},'المجموعة',gr),
    h('div',{class:'row'},h('button',{class:'btn primary',onclick:async()=>{
      if(!validName(nm.value))return toast('الاسم لازم يكون رباعي');
      try{await updateDoc(doc(db,'users',u.id),{name:nm.value.trim().replace(/\s+/g,' '),group:gr.value});toast('تم الحفظ ✅');box.remove()}catch(e){toast(errMsg(e))}}},'حفظ'),
      h('button',{class:'btn',onclick:()=>box.remove()},'إلغاء')));
  $('#adminBody').prepend(box);box.scrollIntoView({behavior:'smooth'});
}
async function resetPw(u){
  const np=prompt('اكتب كلمة السر الجديدة (6 على الأقل):');if(!np)return;
  if(np.length<6)return toast('كلمة السر قصيرة');
  try{
    const up={h:await hashUser(u.phone,np)};if(SAVE_PLAIN_PW)up.pw=np;
    await updateDoc(doc(db,'users',u.id),up);toast('تم تغيير كلمة السر ✅ (الأجهزة المسجلة هتطلب دخول جديد)');
  }catch(e){toast('تعذر تغيير كلمة السر: '+errMsg(e),4500)}
}
async function delUser(u){
  if(!confirm(`حذف حساب "${u.name}" نهائيًا مع كل بياناته وتسجيلاته؟`))return;
  try{
    const del=async snap=>{for(let i=0;i<snap.docs.length;i+=400){const b=writeBatch(db);snap.docs.slice(i,i+400).forEach(d=>b.delete(d.ref));await b.commit()}};
    for(const c of ['userWords','userTexts','recordings','msgs'])await del(await getDocs(collection(db,c,u.id)));
    await deleteDoc(doc(db,'complaints',u.id)).catch(()=>{});
    await deleteDoc(doc(db,'board',u.id)).catch(()=>{});
    await deleteDoc(doc(db,'users',u.id));
    toast('تم حذف الحساب');A.sub=null;draw();
  }catch(e){toast('تعذر الحذف: '+errMsg(e))}
}

/* ---- الشكاوى ---- */
function tComplaints(body){
  body.append(h('h2',{},'📬 صندوق المشاكل والشكاوي'));const box=h('div');body.append(box);
  const lab={open:'مفتوحة',resolved:'تم الحل',dismissed:'مرفوضة',closed:'مغلقة'};
  A.redraw=()=>{
    box.replaceChildren();
    if(!A.complaints.length)return box.append(h('p',{class:'muted'},'مفيش شكاوي.'));
    A.complaints.forEach(c=>box.append(h('button',{class:'card row-card'+(c.unreadAdmin?' unread':''),onclick:()=>{A.sub={type:'chat',id:c.id};draw()}},
      h('div',{},h('b',{},c.name||'مستخدم'),h('small',{dir:'ltr'},c.phone||''),h('small',{class:'last'},c.last||'')),
      h('div',{class:'side'},c.unreadAdmin?h('i',{class:'badge'},String(c.unreadAdmin)):null,h('span',{class:'pill '+c.status},lab[c.status]||c.status),h('small',{},fmtTime(c.lastAt))))));
  };A.redraw();
}
function chatView(body,id){
  back(body,'الشكاوى');
  const c=A.complaints.find(x=>x.id===id)||{};
  const ref=doc(db,'complaints',id),mref=collection(db,'msgs',id);
  const list=h('div',{class:'msgs'}),inp=h('input',{placeholder:'اكتب ردك…',autocomplete:'off'}),send=h('button',{class:'send'},'➤');
  const say=async(from,text,extra={})=>{
    const now=Date.now();
    await setDoc(ref,{last:text,lastAt:now,unreadUser:increment(1),...extra},{merge:true});
    await addDoc(mref,{from,text,at:now,seen:false});
  };
  let sendingA=false,lastTA='',lastAtA=0;
  const doSend=()=>{
    const t=inp.value.trim();if(!t||sendingA)return;
    if(t===lastTA&&Date.now()-lastAtA<3000)return;
    sendingA=true;lastTA=t;lastAtA=Date.now();inp.value='';
    say('admin',t,c.status==='closed'?{status:'open',confirmed:false}:{}).catch(e=>toast(errMsg(e))).finally(()=>{sendingA=false});
  };
  send.onclick=doSend;inp.onkeydown=e=>{if(e.key==='Enter')doSend()};
  body.append(h('div',{class:'chat admin-chat'},
    h('header',{class:'chead'},h('div',{class:'cav'},'🙋'),h('div',{},h('b',{},c.name||'مستخدم'),h('small',{dir:'ltr'},c.phone||''))),
    h('div',{class:'row'},
      h('button',{class:'btn primary sm',onclick:()=>say('ai','تم حل المشكلة ✅',{status:'resolved',confirmed:false}).then(()=>toast('تم إرسال: تم حل المشكلة')).catch(e=>toast(errMsg(e)))},'✅ تم الحل'),
      h('button',{class:'btn sm',onclick:()=>say('ai','راجعت الموضوع ومفيش أي مشكلة 👍',{status:'dismissed',confirmed:false}).then(()=>toast('تم الرفض')).catch(e=>toast(errMsg(e)))},'🚫 رفض (مفيش مشكلة)')),
    list,h('div',{class:'composer'},inp,send)));
  const un=onSnapshot(query(mref,orderBy('at')),s=>{
    list.replaceChildren();
    let prev=null;
    s.docs.forEach(d=>{
      const x=d.data(),mine=x.from==='admin';
      if(x.from==='user'&&!x.seen)updateDoc(d.ref,{seen:true}).catch(()=>{});
      if(prev&&prev.from===x.from&&prev.text===x.text&&Math.abs((x.at||0)-(prev.at||0))<4000)return;
      prev=x;
      list.append(h('div',{class:'msg '+(mine?'me':x.from==='ai'?'ai':'them')},x.from==='ai'?h('small',{class:'who'},'🤖 الذكاء الاصطناعي'):null,
        h('span',{},x.text),h('small',{class:'meta'},fmtTime(x.at),mine?h('i',{class:'tick'+(x.seen?' seen':'')},x.seen?'✓✓':'✓'):null)));
    });
    list.scrollTop=list.scrollHeight;
    updateDoc(ref,{unreadAdmin:0}).catch(()=>{});
  },()=>{});
  A.chatUn=un;
  A.redraw=null;
}

/* ---- كلمات مس خديجة (دروس) ---- */
async function saveAdminWords(list,lesson,quiet){
  const b=writeBatch(db);let n=0;const seen=new Set(),L=(lesson||'').trim();
  list.forEach(w=>{
    const en=w.en.trim(),ar=(w.ar||'').trim(),k=en.toLowerCase();if(!en||seen.has(k))return;seen.add(k);
    const old=A.words.find(x=>x.en.toLowerCase()===k);
    if(old){const up={};if(ar)up.ar=ar;if(L)up.lesson=L;if(Object.keys(up).length)b.update(doc(db,'adminWords',old.id),up)}
    else b.set(doc(collection(db,'adminWords')),{en,ar,lesson:L,at:Date.now()});
    n++;
  });
  await b.commit();
  if(!quiet)news(`⭐ ${L||'كلمات جديدة'} — من مس خديجة`,`تمت إضافة ${n} كلمة جديدة في «${L||'كلمات جديدة'}». ادخل واختبر نفسك!`);
  return n;
}
async function renameLesson(g){
  const nt=prompt('اسم الدرس الجديد:',g.title===NOLESSON?'':g.title);if(!nt||!nt.trim())return;
  const b=writeBatch(db);g.words.forEach(w=>b.update(doc(db,'adminWords',w.id),{lesson:nt.trim()}));
  try{await b.commit();toast('تم تغيير اسم الدرس')}catch(e){toast(errMsg(e))}
}
async function deleteLesson(g){
  if(!confirm(`حذف «${g.title}» وكل كلماته (${g.words.length})؟ ده هيأثر على كل الطلاب.`))return;
  const b=writeBatch(db);g.words.forEach(w=>b.delete(doc(db,'adminWords',w.id)));
  try{await b.commit();toast('تم حذف الدرس')}catch(e){toast(errMsg(e))}
}
function tWords(body){
  const sub=h('div',{class:'tabs'});
  const typed=h('div'),photo=h('div',{hidden:true}),opts={lessons:()=>lessonTitles(A.words),suggest:()=>nextLessonName(A.words)};
  typedAdd(typed,saveAdminWords,opts);photoAdd(photo,saveAdminWords,opts);
  sub.append(h('button',{class:'on',onclick:e=>{typed.hidden=false;photo.hidden=true;$$('button',sub).forEach(b=>b.classList.toggle('on',b===e.target))}},'✍️ كتابة'),
    h('button',{onclick:e=>{typed.hidden=true;photo.hidden=false;$$('button',sub).forEach(b=>b.classList.toggle('on',b===e.target))}},'📷 تصوير'));
  const file=h('input',{type:'file',accept:'application/json,.json',hidden:true,onchange:async e=>{
    const f=e.target.files[0];e.target.value='';if(!f)return;
    try{
      const d=JSON.parse(await f.text());if(!Array.isArray(d.words))throw 0;
      const seen=new Set(),byL={};
      d.words.forEach(w=>{const en=String(w.en||'').trim(),k=en.toLowerCase(),l=String(w.lesson||'').trim();if(!en||seen.has(k))return;seen.add(k);(byL[l]=byL[l]||[]).push({en,ar:String(w.ar||'')})});
      let n=0;for(const [l,list] of Object.entries(byL))n+=await saveAdminWords(list,l,true);
      news('⭐ تحديث كلمات مس خديجة',`تم تحديث ${n} كلمة. ادخل واختبر نفسك!`);toast(`تم استيراد ${n} كلمة ✅`);
    }catch(er){toast('الملف غير صالح')}
  }});
  const backup=h('div',{class:'card'},h('h3',{},'💾 نسخة احتياطية'),h('p',{class:'muted'},'نزّل كل كلمات مس خديجة (بدروسها) كملف، وارجع استورده في أي وقت.'),
    h('div',{class:'row l'},h('button',{class:'btn',onclick:()=>{
      const b=new Blob([JSON.stringify({app:'wordflow',kind:'adminWords',at:new Date().toISOString(),words:A.words.map(({en,ar,lesson})=>({en,ar:ar||'',lesson:lesson||''}))},null,1)],{type:'application/json'});
      const a=h('a',{href:URL.createObjectURL(b),download:'khadija-words-'+new Date().toISOString().slice(0,10)+'.json'});document.body.append(a);a.click();a.remove();}},'⬇️ تصدير'),
      h('button',{class:'btn',onclick:()=>file.click()},'⬆️ استيراد')),file);
  const box=h('div');
  body.append(h('h2',{},'⭐ تسميع كلمات مس خديجة'),h('p',{class:'muted'},'كل مجموعة كلمات ليها عنوان (الدرس الأول، الدرس الثاني…). الطلاب بيشوفوها مقسّمة دروس ويقدروا يختبروا درس بعينه. أي إضافة بتنزل خبر تلقائي.'),sub,typed,photo,backup,h('h3',{},`الدروس والكلمات (${A.words.length})`),box);
  let sig='';
  A.redraw=()=>{
    if(A.editing)return;
    const ns=JSON.stringify(A.words.map(w=>[w.id,w.en,w.ar,w.lesson]));if(ns===sig)return;sig=ns;
    box.replaceChildren(A.words.length?lessonList(A.words,w=>{
      const sel=h('select',{class:'mv',title:'نقل لدرس','aria-label':'نقل لدرس',onchange:e=>{const v=e.target.value==='__none'?'':e.target.value;updateDoc(doc(db,'adminWords',w.id),{lesson:v}).catch(er=>toast(errMsg(er)))}},
        ...[...new Set([...lessonTitles(A.words),NOLESSON])].map(t=>h('option',{value:t===NOLESSON?'__none':t,selected:(w.lesson||NOLESSON)===t},t)));
      return h('div',{class:'prow'},h('b',{dir:'ltr'},w.en),
        h('input',{dir:'rtl',value:w.ar||'',placeholder:'المعنى',onfocus:()=>A.editing=true,onblur:()=>{A.editing=false},onchange:e=>updateDoc(doc(db,'adminWords',w.id),{ar:e.target.value.trim()}).catch(er=>toast(errMsg(er)))}),
        sel,h('button',{class:'x','aria-label':'حذف',onclick:()=>deleteDoc(doc(db,'adminWords',w.id)).catch(er=>toast(errMsg(er)))},'×'));
    },{empty:'لا توجد كلمات بعد.',onEdit:v=>{A.editing=v},tools:g=>[['✏️',()=>renameLesson(g)],['🗑',()=>deleteLesson(g)]]}):h('p',{class:'muted'},'لا توجد كلمات بعد.'));
  };A.redraw();
}


/* ---- الواجبات ---- */
const pad2=n=>String(n).padStart(2,'0');
const toLocalDT=d=>`${d.getFullYear()}-${pad2(d.getMonth()+1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
const lblLesson=l=>l==='__all'?'كل الكلمات':l==='__none'?NOLESSON:l;
function tHomework(body){
  const d0=new Date(Date.now()+3*864e5);d0.setHours(23,59,0,0);
  const title=h('input',{placeholder:'عنوان الواجب (اختياري)'}),
    lesson=h('select',{},h('option',{value:'__all'},`كل كلمات مس خديجة (${A.words.length})`),...groupLessons(A.words).map(g=>h('option',{value:g.title===NOLESSON?'__none':g.title},`${g.title} (${g.words.length})`))),
    group=h('select',{},h('option',{value:'all'},'كل المجموعات'),...getGroups().map(g=>h('option',{value:g},g))),
    dueIn=h('input',{type:'datetime-local',value:toLocalDT(d0)}),
    min=h('select',{},...[50,60,70,80,90,100].map(n=>h('option',{value:n,selected:n===70},n+'%'))),
    mode=h('select',{},h('option',{value:'choice'},'اختيار من متعدد'),h('option',{value:'type'},'اكتب الكلمة (من المعنى)'),h('option',{value:'dictate'},'إملاء (استمع واكتب)'));
  const create=h('button',{class:'btn primary wide'},'إنشاء الواجب');
  create.onclick=async()=>{
    const due=new Date(dueIn.value).getTime();if(!due||due<Date.now())return toast('اختار موعد تسليم في المستقبل');
    const lv=lesson.value,ws=(lv==='__all'?A.words:A.words.filter(w=>lessonOf(w)===(lv==='__none'?NOLESSON:lv))).filter(w=>w.ar);
    if(!ws.length)return toast('الدرس ده مفيهوش كلمات ليها معاني');
    if(mode.value==='choice'&&ws.length<4)return toast('الاختيار من متعدد محتاج 4 كلمات على الأقل');
    const ttl=title.value.trim()||`واجب: ${lblLesson(lv)}`;
    try{
      await addDoc(collection(db,'assignments'),{title:ttl,lesson:lv,group:group.value,due,minScore:+min.value,mode:mode.value,at:Date.now()});
      news(`📋 واجب جديد: ${ttl}`,`المطلوب ${min.value}% على الأقل. التسليم قبل ${new Date(due).toLocaleString('ar-EG',{weekday:'long',day:'numeric',month:'long',hour:'numeric',minute:'2-digit'})}.`,group.value);
      title.value='';toast('تم إنشاء الواجب ✅ وهيوصل للطلاب');
    }catch(e){toast(errMsg(e))}
  };
  const box=h('div');
  body.append(h('h2',{},'📋 الواجبات'),h('p',{class:'muted'},'اختار درس وموعد تسليم ونتيجة مطلوبة. الطالب بيشوف الواجب في الرئيسية، ولما يجيب النتيجة المطلوبة بيتسجل تسليم.'),
    h('div',{class:'card'},h('h3',{},'➕ واجب جديد'),title,h('label',{},'الكلمات',lesson),h('label',{},'المجموعة',group),h('label',{},'آخر موعد للتسليم',dueIn),h('label',{},'النتيجة المطلوبة',min),h('label',{},'نوع الاختبار',mode),create),
    h('h3',{},'الواجبات الحالية'),box);
  A.redraw=()=>{
    box.replaceChildren();
    if(!A.assign.length)return box.append(h('p',{class:'muted'},'مفيش واجبات لسه.'));
    const now=Date.now();
    A.assign.forEach(a=>{
      const sts=A.users.filter(u=>u.status==='approved'&&(!a.group||a.group==='all'||u.group===a.group));
      const sub=u=>{const r=A.subs.find(x=>x.id===u.id);return r&&r[a.id]};
      const done=sts.filter(u=>{const x=sub(u);return x&&x.done}).length,pct=sts.length?Math.round(done/sts.length*100):0,over=a.due<now;
      box.append(h('div',{class:'card hw'+(over?' late':'')},
        h('div',{class:'hh'},h('b',{},a.title),h('span',{class:'pill '+(over?'rejected':'pending')},over?'انتهى الموعد':'جاري')),
        h('p',{class:'muted'},`📚 ${lblLesson(a.lesson)} · ${a.group&&a.group!=='all'?a.group:'كل المجموعات'} · المطلوب ${a.minScore}% · ${{choice:'اختيار',type:'كتابة',dictate:'إملاء'}[a.mode]||a.mode}`),
        h('p',{},'⏰ '+new Date(a.due).toLocaleString('ar-EG',{weekday:'short',day:'numeric',month:'short',hour:'numeric',minute:'2-digit'})),
        h('div',{class:'lp wide'},h('i',{style:`width:${pct}%`})),h('small',{class:'muted'},`سلّم ${done} من ${sts.length} (${pct}%)`),
        h('details',{class:'hwd'},h('summary',{},'تفاصيل الطلاب'),
          ...(sts.length?sts.map(u=>{const x=sub(u);return h('div',{class:'prow ro'},h('b',{},u.name),h('span',{},x?(x.done?`✅ ${x.best}%${x.late?' (متأخر)':''}`:`🔁 ${x.best||x.pct}% · ${x.attempts||1} محاولة`):(over?'❌ لم يسلّم':'⏳ لم يبدأ')))}):[h('p',{class:'muted'},'مفيش طلاب مفعّلين في المجموعة دي.')])),
        h('div',{class:'row l'},h('button',{class:'btn sm danger',onclick:async()=>{
          if(!confirm('حذف الواجب ونتايجه؟'))return;
          try{const b=writeBatch(db);b.delete(doc(db,'assignments',a.id));A.subs.forEach(r=>{if(r[a.id])b.delete(doc(db,'userSubs',r.id,a.id))});await b.commit();toast('تم الحذف')}catch(e){toast(errMsg(e))}}},'🗑 حذف'))));
    });
  };A.redraw();
}

/* ---- الأخبار ---- */
function tNews(body){
  const t=h('input',{placeholder:'عنوان الخبر'}),b=h('textarea',{rows:3,placeholder:'نص الخبر (اختياري)'}),box=h('div'),aud=h('select',{},h('option',{value:'all'},'لكل الطلاب'),...getGroups().map(g=>h('option',{value:g},'مجموعة: '+g)));
  body.append(h('h2',{},'📰 الأخبار'),h('p',{class:'muted'},'بتظهر للطلاب في صفحة "أخبار جديدة" وبتوصلهم إشعار.'),t,b,h('label',{},'الجمهور',aud),
    h('button',{class:'btn primary',onclick:async()=>{if(!t.value.trim())return toast('اكتب عنوان الخبر');await news(t.value.trim(),b.value.trim(),aud.value);t.value='';b.value='';toast('تم النشر')}},'نشر'),box);
  A.redraw=()=>{
    box.replaceChildren();
    A.news.forEach(n=>box.append(h('div',{class:'card'},h('div',{class:'nh'},h('b',{},n.title),h('small',{},fmtTime(n.at))),n.group?h('span',{class:'pill'},'مجموعة: '+n.group):null,n.body?h('p',{},n.body):null,
      h('button',{class:'x','aria-label':'حذف',onclick:()=>deleteDoc(doc(db,'news',n.id)).catch(e=>toast(errMsg(e)))},'×'))));
  };A.redraw();
}

/* ---- التنبيهات ---- */
function tAlerts(body){
  const box=h('div'),icon={signup:'📥',multi:'⚠️',complaint:'📬'};
  body.append(h('h2',{},'🔔 التنبيهات'),h('div',{class:'row'},
    h('button',{class:'btn sm',onclick:()=>A.notifs.filter(n=>!n.read).forEach(n=>updateDoc(doc(db,'adminNotifs',n.id),{read:true}).catch(()=>{}))},'تعليم الكل كمقروء'),
    h('button',{class:'btn sm danger',onclick:async()=>{if(confirm('مسح كل التنبيهات؟'))for(const n of A.notifs)await deleteDoc(doc(db,'adminNotifs',n.id)).catch(()=>{})}},'مسح الكل')),box);
  A.redraw=()=>{
    box.replaceChildren();
    if(!A.notifs.length)return box.append(h('p',{class:'muted'},'مفيش تنبيهات.'));
    A.notifs.forEach(n=>box.append(h('div',{class:'card alert'+(n.read?'':' unread'),onclick:()=>{
        if(!n.read)updateDoc(doc(db,'adminNotifs',n.id),{read:true}).catch(()=>{});
        if(n.type==='signup'){A.tab='requests';draw()}else if(n.type==='complaint'){A.tab='complaints';A.sub={type:'chat',id:n.uid};draw()}else if(n.uid&&A.users.find(u=>u.id===n.uid)){A.tab='accounts';A.sub={type:'user',id:n.uid};draw()}}},
      h('span',{class:'ai'},icon[n.type]||'🔔'),h('div',{},h('b',{},n.text),h('small',{},fmtTime(n.at))),
      h('button',{class:'x','aria-label':'حذف',onclick:e=>{e.stopPropagation();deleteDoc(doc(db,'adminNotifs',n.id)).catch(()=>{})}},'×'))));
  };A.redraw();
}

/* ---- الإعدادات ---- */
function tSettings(body){
  const cfg=S.cfg,pub=S.pub||{};
  const key=h('input',{type:'password',dir:'ltr',placeholder:'AIza…',value:cfg.geminiKey||'',autocomplete:'off'}),model=h('input',{dir:'ltr',value:cfg.geminiModel||GEMINI_DEFAULT_MODEL}),msg=h('p',{class:'muted'});
  const persona=h('textarea',{rows:3,placeholder:'مثال: كلّم الطلاب بأسلوب مشجّع، وما تحلش الواجبات، وركّز على النطق.'},cfg.momoPersona||'');
  const tg=(label,checked,desc)=>{const i=h('input',{type:'checkbox',checked});return [h('label',{class:'srow tg'},h('span',{},label,desc?h('small',{},desc):null),i,h('i')),i]};
  const [rm,momoAi]=tg('تشغيل MOMO بالذكاء الاصطناعي',cfg.momoAi!==false,'لو اتقفل، MOMO يشتغل بالمساعدة السريعة بس');
  const [rr,recVoice]=tg('تسجيل أول محاولة صوتية لكل طالب',cfg.recordVoice!==false,'بيتسجل مرة واحدة لكل كلمة');
  const [rg,reg]=tg('التسجيل مفتوح (حسابات جديدة)',pub.regOpen!==false,'اقفله لو مش عايز حد جديد يسجل');
  const [rs,guests]=tg('السماح بدخول الضيوف',pub.guestsOpen!==false);
  const ann=h('textarea',{rows:2,placeholder:'رسالة بتظهر لكل الطلاب فوق الصفحة (سيبها فاضية لإخفائها)'},pub.announcement||'');
  const grp=h('textarea',{rows:5,dir:'rtl',placeholder:'مجموعة في كل سطر'},getGroups().join('\n'));
  body.append(h('h2',{},'⚙️ الإعدادات'),
    h('div',{class:'card'},h('h3',{},'🤖 الذكاء الاصطناعي (Gemini + MOMO)'),
      h('p',{class:'muted'},'بيستخدمه التصوير وتحليل الصوت والنصوص وMOMO. يُنصح بتقييد المفتاح بعنوان موقعك من Google AI Studio.'),
      h('label',{},'API Key',key),h('label',{},'الموديل',model),rm,h('label',{},'تعليمات إضافية لـ MOMO (اختياري)',persona),
      h('div',{class:'row l'},
        h('button',{class:'btn primary',onclick:async()=>{
          const v={geminiKey:key.value.trim(),geminiModel:model.value.trim()||GEMINI_DEFAULT_MODEL,momoAi:momoAi.checked,momoPersona:persona.value.trim(),recordVoice:recVoice.checked};
          try{await setDoc(doc(db,'config','main'),v,{merge:true});Object.assign(S.cfg,v);localStorage.removeItem('wf_model_ok');toast('تم الحفظ ✅')}catch(e){toast(errMsg(e))}}},'حفظ'),
        h('button',{class:'btn',onclick:async()=>{
          S.cfg.geminiKey=key.value.trim();S.cfg.geminiModel=model.value.trim()||GEMINI_DEFAULT_MODEL;msg.textContent='بجرّب…';
          try{const r=await AI.gemini([{text:'Reply with the single word: OK'}]);msg.textContent='✅ شغال: '+r.slice(0,20)+' ('+(localStorage.getItem('wf_model_ok')||'')+')'}catch(e){msg.textContent='❌ '+AI.aiError(e)}}},'اختبار المفتاح')),msg),
    h('div',{class:'card'},h('h3',{},'🏫 المنصة'),rg,rs,rr,
      h('label',{},'📢 رسالة إعلان للطلاب',ann),h('label',{},'المجموعات (ميعاد الحصة)',grp),
      h('div',{class:'row l'},h('button',{class:'btn primary',onclick:async()=>{
        const groups=grp.value.split('\n').map(x=>x.trim()).filter(Boolean);
        if(!groups.length)return toast('لازم مجموعة واحدة على الأقل');
        const v={regOpen:reg.checked,guestsOpen:guests.checked,announcement:ann.value.trim(),groups};
        try{
          await dbSet('config/pub',{...pub,...v});
          await setDoc(doc(db,'config','main'),{recordVoice:recVoice.checked},{merge:true});S.cfg.recordVoice=recVoice.checked;
          toast('تم حفظ إعدادات المنصة ✅');
        }catch(e){toast(errMsg(e))}}},'حفظ إعدادات المنصة'))));
}
