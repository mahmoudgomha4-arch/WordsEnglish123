// طبقة بسيطة فوق Realtime Database بنفس شكل دوال Firestore، عشان باقي الكود يفضل نظيف.
import {initializeApp} from "firebase/app";
import {getAuth,onAuthStateChanged,signInAnonymously,signOut} from "firebase/auth";
import {getDatabase,ref as rref,get as rget,set as rset,update as rupdate,push as rpush,remove as rremove,onValue,increment as rinc} from "firebase/database";
import {firebaseConfig} from "./config.js";

export const app=initializeApp(firebaseConfig);
export const auth=getAuth(app);
let rdb;try{rdb=getDatabase(app)}catch(e){console.error('Realtime Database init failed (check databaseURL in config.js)',e);rdb=getDatabase(app,'https://invalid-config-default-rtdb.firebaseio.com')}
export const db={};                       // للتوافق مع شكل الدوال
export const increment=rinc;
export {onAuthStateChanged,signInAnonymously,signOut};

const P=p=>rref(rdb,p);
const clean=v=>JSON.parse(JSON.stringify(v));
const fix=e=>{if(e&&!e.code&&/PERMISSION_DENIED/i.test(e.message||''))e.code='permission-denied';else if(e&&/PERMISSION_DENIED/i.test(e.code||''))e.code='permission-denied';return e};
const wrap=async f=>{try{return await f()}catch(e){throw fix(e)}};

/* --- مسارات خام (جلسات/أدمن) --- */
export const dbGet=p=>wrap(async()=>(await rget(P(p))).val());
export const dbSet=(p,v)=>wrap(()=>rset(P(p),clean(v)));
export const dbRemove=p=>wrap(()=>rremove(P(p)));

/* --- واجهة شبيهة بـ Firestore --- */
export const collection=(_d,...seg)=>({kind:'col',path:seg.join('/')});
export const doc=(a,...seg)=>{
  if(a&&a.kind==='col'){const id=seg[0]||rpush(P(a.path)).key;return {kind:'doc',path:a.path+'/'+id,id}}
  return {kind:'doc',path:seg.join('/'),id:seg[seg.length-1]};
};
export const query=(col,...cons)=>({kind:'q',path:col.path,cons});
export const orderBy=(f,d='asc')=>({t:'o',f,d});
export const where=(f,op,v)=>({t:'w',f,op,v});
export const limit=n=>({t:'l',n});

const mkDoc=(path,val)=>({id:path.split('/').pop(),ref:{kind:'doc',path,id:path.split('/').pop()},exists:()=>val!=null,data:()=>val==null?undefined:val});
const get_=(o,f)=>f.split('.').reduce((x,k)=>x==null?x:x[k],o);
function docsOf(target,val){
  let docs=Object.entries(val&&typeof val==='object'?val:{}).map(([k,v])=>mkDoc(target.path+'/'+k,v));
  const cons=target.cons||[];
  cons.filter(c=>c.t==='w').forEach(c=>{docs=docs.filter(d=>{const x=get_(d.data(),c.f);return c.op==='=='?x===c.v:c.op==='array-contains'?(x&&typeof x==='object'?!!x[c.v]:false):true})});
  const o=cons.find(c=>c.t==='o');
  if(o)docs.sort((a,b)=>{const x=get_(a.data(),o.f)??0,y=get_(b.data(),o.f)??0;return (x>y?1:x<y?-1:0)*(o.d==='desc'?-1:1)});
  const l=cons.find(c=>c.t==='l');if(l)docs=docs.slice(0,l.n);
  return docs;
}
const snapOf=(docs,changes=[])=>({docs,size:docs.length,empty:!docs.length,docChanges:()=>changes,exists:()=>false});

export const getDoc=ref=>wrap(async()=>mkDoc(ref.path,(await rget(P(ref.path))).val()));
export const getDocs=t=>wrap(async()=>snapOf(docsOf(t,(await rget(P(t.path))).val())));
export function onSnapshot(t,next,err){
  const onErr=e=>err&&err(fix(e));
  if(t.kind==='doc')return onValue(P(t.path),s=>next(mkDoc(t.path,s.val())),onErr);
  let prev=new Map();
  return onValue(P(t.path),s=>{
    const docs=docsOf(t,s.val()),cur=new Map(docs.map(d=>[d.id,JSON.stringify(d.data())])),ch=[];
    docs.forEach(d=>{if(!prev.has(d.id))ch.push({type:'added',doc:d});else if(prev.get(d.id)!==cur.get(d.id))ch.push({type:'modified',doc:d})});
    prev.forEach((_v,id)=>{if(!cur.has(id))ch.push({type:'removed',doc:mkDoc(t.path+'/'+id,null)})});
    prev=cur;next(snapOf(docs,ch));
  },onErr);
}
// merge يعني دمج عميق (نحول الـ Map لمسارات)
function flatten(o,pre='',out={}){
  for(const [k,v] of Object.entries(o)){
    if(v&&typeof v==='object'&&!('.sv' in v)&&!Array.isArray(v)){if(Object.keys(v).length)flatten(v,pre+k+'/',out)}
    else if(v!==undefined)out[pre+k]=v;
  }
  return out;
}
export const setDoc=(ref,data,opt)=>wrap(()=>opt&&opt.merge?rupdate(P(ref.path),clean(flatten(data))):rset(P(ref.path),clean(data)));
export const addDoc=(col,data)=>wrap(async()=>{const r=rpush(P(col.path));await rset(r,clean(data));return {kind:'doc',path:col.path+'/'+r.key,id:r.key}});
const dotted=o=>{const out={};for(const [k,v] of Object.entries(o))if(v!==undefined)out[k.replace(/\./g,'/')]=v;return out};
export const updateDoc=(ref,data)=>wrap(()=>rupdate(P(ref.path),clean(dotted(data))));
export const deleteDoc=ref=>wrap(()=>rremove(P(ref.path)));
export function writeBatch(){
  const ops={};
  return {
    set(r,d){ops[r.path]=clean(d)},
    update(r,d){for(const [k,v] of Object.entries(dotted(d)))ops[r.path+'/'+k]=clean(v)},
    delete(r){ops[r.path]=null},
    commit:()=>wrap(()=>rupdate(rref(rdb),ops))
  };
}
