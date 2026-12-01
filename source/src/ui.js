import {h,toast,groupLessons} from './core.js';
import {parseWords} from './pure.js';
import * as AI from './ai.js';

// محرر قائمة الكلمات (معاينة وتعديل) + اقتراحات الإملاء
export function wordsEditor(list,box,onChange){
  const draw=()=>{
    box.replaceChildren();
    list.forEach((w,i)=>{
      const row=h('div',{class:'prow'},
        h('input',{dir:'ltr',value:w.en,'aria-label':'الكلمة',oninput:e=>{w.en=e.target.value;w.fix=''}}),
        h('input',{dir:'rtl',value:w.ar,placeholder:'المعنى بالعربية','aria-label':'المعنى',oninput:e=>w.ar=e.target.value}),
        h('button',{class:'x','aria-label':'حذف',onclick:()=>{list.splice(i,1);draw()}},'×'));
      box.append(row);
      if(w.fix&&w.fix.toLowerCase()!==w.en.trim().toLowerCase())
        box.append(h('button',{class:'chip',onclick:()=>{w.en=w.fix;w.fix='';draw()}},`قصدك "${w.fix}"؟ اضغط للتصحيح`));
    });
    onChange&&onChange(list);
  };
  draw();return draw;
}
// مراجعة بالذكاء الاصطناعي: تصحيح الإملاء وإكمال المعاني
export async function aiReview(list){
  if(!AI.hasKey()||!list.length)return false;
  try{
    const r=await AI.reviewWords(list);
    list.forEach((w,i)=>{
      const x=r[i];if(!x)return;
      if(x.fix&&String(x.fix).trim().toLowerCase()!==w.en.trim().toLowerCase())w.fix=String(x.fix).trim();
      if(!w.ar&&x.ar)w.ar=String(x.ar).trim();
    });
    return true;
  }catch(e){toast(AI.aiError(e));return false}
}
// حقل عنوان الدرس: إجباري، مع اقتراح واختيار سريع من الدروس الموجودة
function lessonField(opts){
  const dl=h('datalist',{id:'dl'+Math.random().toString(36).slice(2,7)}),inp=h('input',{placeholder:'مثال: الدرس الأول',list:dl.id,maxLength:60,autocomplete:'off'}),chips=h('div',{class:'chips'});
  const refresh=()=>{
    const ex=(opts.lessons&&opts.lessons())||[];
    dl.replaceChildren(...ex.map(t=>h('option',{value:t})));
    chips.replaceChildren(...ex.slice(-6).map(t=>h('button',{type:'button',class:'chip2'+(inp.value.trim()===t?' on':''),onclick:()=>{inp.value=t;refresh()}},t)));
    if(!inp.value)inp.value=(opts.suggest&&opts.suggest())||'';
  };
  inp.oninput=()=>{chips.querySelectorAll('.chip2').forEach(c=>c.classList.toggle('on',c.textContent===inp.value.trim()))};
  refresh();
  return {el:h('div',{class:'lessonf'},h('label',{},'📚 عنوان الدرس / المجموعة',inp),dl,chips),get:()=>inp.value.trim(),refresh};
}
// قائمة كلمات مقسّمة لدروس (بحث + فتح كسول + تقدم كل درس)
export function lessonList(words,rowFn,o={}){
  const wrap=h('div',{class:'lessons'}),body=h('div');
  const q=h('input',{type:'search',placeholder:'🔍 بحث في الكلمات…',onfocus:()=>o.onEdit&&o.onEdit(true),onblur:()=>o.onEdit&&o.onEdit(false)});
  const draw=()=>{
    const t=q.value.trim().toLowerCase(),l=t?words.filter(w=>w.en.toLowerCase().includes(t)||(w.ar||'').includes(t)):words;
    body.replaceChildren();
    if(!l.length){body.append(h('p',{class:'muted'},t?'مفيش نتائج للبحث ده.':(o.empty||'لا توجد كلمات.')));return}
    const gs=groupLessons(l);
    gs.forEach((g,gi)=>{
      const box=h('div',{class:'plist'}),done=o.mastered?g.words.filter(o.mastered).length:0;
      const fill=()=>{if(box.childElementCount)return;g.words.slice(0,250).forEach(w=>box.append(rowFn(w)));if(g.words.length>250)box.append(h('p',{class:'muted'},'… اكتب في البحث للوصول لباقي الكلمات'))};
      const tools=(o.tools?o.tools(g):[]).map(([t2,fn])=>h('button',{class:'m',type:'button',onclick:e=>{e.preventDefault();e.stopPropagation();fn()}},t2));
      const det=h('details',{class:'lesson',open:(t||gs.length===1||(gi===0&&gs.length<=3))?true:null,ontoggle:()=>{if(det.open)fill()}},
        h('summary',{},h('span',{class:'lt2'},h('b',{},g.title),h('small',{},` ${g.words.length} كلمة`)),
          o.mastered?h('span',{class:'lp',title:`${done} محفوظة`},h('i',{style:`width:${Math.round(done/g.words.length*100)}%`})):null,
          h('span',{class:'ltools'},...tools)),box);
      if(det.open)fill();
      body.append(det);
    });
  };
  q.oninput=draw;
  wrap.append(words.length>8?q:'',body);draw();wrap.refresh=draw;return wrap;
}

// إضافة كلمات بالكتابة
export function typedAdd(box,saveFn,opts={}){
  const lf=lessonField(opts);
  let list=[];
  const ta=h('textarea',{dir:'ltr',rows:6,placeholder:'car = سيارة\nstar = نجمة\nbook, school'});
  const out=h('div',{class:'plist'});
  const save=h('button',{class:'btn primary',hidden:true},'حفظ الكلمات');
  const prev=h('button',{class:'btn'},'معاينة');
  let redraw=()=>{};
  prev.onclick=async()=>{
    list=parseWords(ta.value);
    if(!list.length){toast('لم أجد كلمات إنجليزية');return}
    prev.disabled=true;prev.textContent='براجع الكلمات…';
    await aiReview(list);
    prev.disabled=false;prev.textContent='معاينة';
    redraw=wordsEditor(list,out,l=>save.hidden=!l.length);
  };
  save.onclick=async()=>{
    const clean=list.filter(w=>w.en.trim());if(!clean.length)return;
    const lesson=lf.get();if(!lesson)return toast('اكتب عنوان الدرس الأول');
    save.disabled=true;
    try{const n=await saveFn(clean,lesson);toast(`تم حفظ ${n} كلمة في «${lesson}»`);ta.value='';list=[];out.replaceChildren();save.hidden=true;lf.refresh()}
    catch(e){toast('تعذر الحفظ، جرّب تاني')}
    save.disabled=false;
  };
  box.append(lf.el,h('p',{class:'muted'},'اكتب الكلمة ثم = ثم معناها. أو الصق كلمات مفصولة بفاصلة أو سطر. الذكاء الاصطناعي يراجع الإملاء ويكمل المعاني.'),ta,prev,out,save);
}
// تصوير الكلمات
export function photoAdd(box,saveFn,opts={}){
  const lf=lessonField(opts);
  let list=[];
  const msg=h('p',{class:'muted'},'صوّر صفحة أو سبورة فيها كلمات (عربي أو إنجليزي) والذكاء الاصطناعي يستخرجها. راجعها قبل الحفظ.');
  const cam=h('input',{type:'file',accept:'image/*',capture:'environment',hidden:true});
  const gal=h('input',{type:'file',accept:'image/*',hidden:true});
  const out=h('div',{class:'plist'});
  const save=h('button',{class:'btn primary',hidden:true},'حفظ الكلمات');
  const spin=h('div',{class:'spin',hidden:true},h('i'),h('span',{},'جاري تحليل الصورة…'));
  const prog=h('img',{class:'thumb',hidden:true,alt:''});
  const run=async f=>{
    if(!f)return;
    if(!AI.hasKey()){toast(AI.aiError(new Error('NO_KEY')),4200);return}
    out.replaceChildren();save.hidden=true;spin.hidden=false;
    try{
      const blob=await AI.shrinkImage(f);
      prog.src=URL.createObjectURL(blob);prog.hidden=false;
      list=await AI.wordsFromImage(blob);
      if(!list.length){toast('مطلعتش كلمات من الصورة. جرّب صورة أوضح.',3500)}
      else wordsEditor(list,out,l=>save.hidden=!l.length);
    }catch(e){toast(e.message==='IMG'?'الصورة غير صالحة':AI.aiError(e),4200)}
    spin.hidden=true;
  };
  cam.onchange=()=>{run(cam.files[0]);cam.value=''};
  gal.onchange=()=>{run(gal.files[0]);gal.value=''};
  save.onclick=async()=>{
    const clean=list.filter(w=>w.en.trim());if(!clean.length)return;
    const lesson=lf.get();if(!lesson)return toast('اكتب عنوان الدرس الأول');
    save.disabled=true;
    try{const n=await saveFn(clean,lesson);toast(`تم حفظ ${n} كلمة في «${lesson}»`);list=[];out.replaceChildren();save.hidden=true;prog.hidden=true;lf.refresh()}
    catch(e){toast('تعذر الحفظ، جرّب تاني')}
    save.disabled=false;
  };
  box.append(lf.el,msg,h('div',{class:'row'},h('button',{class:'btn primary',onclick:()=>cam.click()},'📷 تصوير'),h('button',{class:'btn',onclick:()=>gal.click()},'🖼 من المعرض')),cam,gal,spin,prog,out,save);
}
