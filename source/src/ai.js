import {S,toast} from './core.js';
import {GEMINI_FALLBACKS,GEMINI_DEFAULT_MODEL,GEMINI_FAST} from './config.js';

export const hasKey=()=>!!(S.cfg.geminiKey&&S.cfg.geminiKey.trim());
const b64=blob=>new Promise((res,rej)=>{const r=new FileReader();r.onload=()=>res(String(r.result).split(',')[1]);r.onerror=()=>rej(r.error);r.readAsDataURL(blob)});

/* ===== Gemini ===== */
export async function gemini(parts,{json=false,temp=.2,fast=false,contents=null,system=''}={}){
  if(!hasKey())throw new Error('NO_KEY');
  const first=localStorage.getItem('wf_model_ok')||S.cfg.geminiModel||GEMINI_DEFAULT_MODEL;
  const models=[...new Set([...(fast?[GEMINI_FAST]:[]),S.cfg.geminiModel||GEMINI_DEFAULT_MODEL,first,...GEMINI_FALLBACKS])];
  let last;
  for(const m of models){
    let r;
    try{
      r=await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`,{
        method:'POST',
        headers:{'Content-Type':'application/json','x-goog-api-key':S.cfg.geminiKey.trim()},
        body:JSON.stringify({contents:contents||[{parts}],...(system?{systemInstruction:{parts:[{text:system}]}}:{}),generationConfig:{temperature:temp,...(json?{responseMimeType:'application/json'}:{})}})
      });
    }catch(e){throw new Error('NETWORK')}
    if(r.ok){
      const d=await r.json();
      const t=(d.candidates?.[0]?.content?.parts||[]).map(p=>p.text||'').join('').trim();
      if(!fast||m!==GEMINI_FAST)localStorage.setItem('wf_model_ok',m);
      return t;
    }
    last=r.status;
    if(r.status===404||r.status===400){continue}        // موديل غير متاح → جرّب التالي
    if(r.status===403||r.status===401)throw new Error('BAD_KEY');
    if(r.status===429)throw new Error('QUOTA');
  }
  throw new Error('MODEL_'+last);
}
export function aiError(e){
  const m=String(e&&e.message||e);
  if(m==='NO_KEY')return 'مفتاح Gemini غير مضاف. الأدمن يضيفه من لوحة الأدمن > الإعدادات.';
  if(m==='BAD_KEY')return 'مفتاح Gemini غير صالح أو غير مسموح لهذا الموقع.';
  if(m==='QUOTA')return 'تم الوصول لحد الاستخدام المجاني للذكاء الاصطناعي، جرّب بعد شوية.';
  if(m==='NETWORK')return 'تعذر الاتصال بالإنترنت.';
  return 'تعذر الاتصال بالذكاء الاصطناعي الآن.';
}
const parseJson=t=>{
  try{return JSON.parse(t)}catch(e){}
  const m=t.match(/[\[{][\s\S]*[\]}]/);if(m){try{return JSON.parse(m[0])}catch(e){}}
  throw new Error('BAD_JSON');
};

// تصغير الصورة قبل الإرسال
export function shrinkImage(file,max=1400,q=.82){
  return new Promise((res,rej)=>{
    const url=URL.createObjectURL(file),img=new Image();
    img.onload=()=>{
      const k=Math.min(1,max/Math.max(img.width,img.height));
      const c=document.createElement('canvas');c.width=Math.round(img.width*k);c.height=Math.round(img.height*k);
      c.getContext('2d').drawImage(img,0,0,c.width,c.height);URL.revokeObjectURL(url);
      c.toBlob(b=>b?res(b):rej(new Error('IMG')),'image/jpeg',q);
    };
    img.onerror=()=>{URL.revokeObjectURL(url);rej(new Error('IMG'))};
    img.src=url;
  });
}
// استخراج الكلمات من صورة (عربي + إنجليزي)
export async function wordsFromImage(blob){
  const data=await b64(blob);
  const t=await gemini([
    {text:`Look at this photo (a page, board, or list). Extract every English word or short phrase and every Arabic word you can read.
Return ONLY a JSON array. Each item: {"en":"<english word>","ar":"<arabic meaning>"}.
- If the photo has an English word with an Arabic meaning, keep both exactly as written.
- If it has only an English word, translate it to a short, correct Arabic meaning.
- If it has only an Arabic word, give the English word in "en" and keep the Arabic in "ar".
- Skip numbers, page numbers, and duplicates. Fix obvious OCR errors in English spelling.`},
    {inline_data:{mime_type:'image/jpeg',data}}
  ],{json:true});
  const arr=parseJson(t);
  return (Array.isArray(arr)?arr:[]).map(x=>({en:String(x.en||'').trim(),ar:String(x.ar||'').trim()})).filter(x=>x.en);
}
// مراجعة الإملاء + استكمال المعاني الناقصة
export async function reviewWords(list){
  const t=await gemini([{text:`You are checking an English vocabulary list for a student. Input JSON: ${JSON.stringify(list.map(w=>({en:w.en,ar:w.ar})))}
Return ONLY a JSON array of the same length and order. Each item: {"en":"<same word>","fix":"<corrected spelling or empty string if correct>","ar":"<Arabic meaning: keep the given one if it is right, otherwise provide a correct short one>"}.`}],{json:true});
  const arr=parseJson(t);return Array.isArray(arr)?arr:[];
}
// نص قصير بالذكاء الاصطناعي
export async function genText(topic,level){
  const t=await gemini([{text:`Write a short English text (5 to 7 simple sentences) about: "${topic}". Level: ${level}. Then give an Arabic translation for each sentence.
Return ONLY JSON: {"title":"<short English title>","sentences":[{"en":"...","ar":"..."}]}`}],{json:true,temp:.7});
  const o=parseJson(t);
  return {title:String(o.title||topic),sentences:(o.sentences||[]).map(s=>({en:String(s.en||'').trim(),ar:String(s.ar||'').trim()})).filter(s=>s.en)};
}
// تفريغ صوت الطالب (عربي/إنجليزي) → قائمة احتمالات
export async function transcribe(blob,lang){
  const data=await b64(blob);
  const mime=(blob.type||'audio/webm').split(';')[0];
  const t=await gemini([
    {text:`Transcribe exactly what the speaker says, literally, without correcting grammar or pronunciation. The expected language is ${lang==='ar-SA'?'Arabic':lang==='auto'?'Arabic (Egyptian dialect) or English':'English'}. Return ONLY JSON: {"alts":["<best transcription>","<alternative if unsure>"]} (1 to 3 items). If there is no speech, return {"alts":[]}.`},
    {inline_data:{mime_type:mime,data}}
  ],{json:true,temp:0,fast:true});
  const o=parseJson(t);return (o.alts||[]).map(String).filter(Boolean);
}

/* ===== تسجيل الصوت ===== */
export const canRecord=()=>!!(navigator.mediaDevices&&navigator.mediaDevices.getUserMedia&&window.MediaRecorder);
const pickMime=()=>['audio/webm;codecs=opus','audio/webm','audio/mp4','audio/ogg;codecs=opus'].find(m=>MediaRecorder.isTypeSupported&&MediaRecorder.isTypeSupported(m))||'';
// يبدأ التسجيل ويقف تلقائيًا بعد الصمت. يرجّع {stop(), done:Promise<Blob>}
export async function record({maxMs=9000,onLevel}={}){
  const stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,channelCount:1}});
  const mime=pickMime(),chunks=[];
  const rec=new MediaRecorder(stream,{...(mime?{mimeType:mime}:{}),audioBitsPerSecond:24000});
  let ac,raf,stopped=false,heard=false,lastLoud=Date.now();const t0=Date.now();
  const cleanup=()=>{cancelAnimationFrame(raf);stream.getTracks().forEach(t=>t.stop());try{ac&&ac.close()}catch(e){}};
  const done=new Promise((res,rej)=>{
    rec.ondataavailable=e=>{if(e.data&&e.data.size)chunks.push(e.data)};
    rec.onerror=e=>{cleanup();rej(e.error||new Error('REC'))};
    rec.onstop=()=>{cleanup();res(new Blob(chunks,{type:rec.mimeType||mime||'audio/webm'}))};
  });
  const stop=()=>{if(stopped)return;stopped=true;try{rec.state!=='inactive'&&rec.stop()}catch(e){}};
  try{
    ac=new (window.AudioContext||window.webkitAudioContext)();
    if(ac.state==='suspended')await ac.resume();
    const an=ac.createAnalyser();an.fftSize=512;ac.createMediaStreamSource(stream).connect(an);
    const buf=new Uint8Array(an.fftSize);
    const tick=()=>{
      an.getByteTimeDomainData(buf);let m=0;for(const v of buf)m=Math.max(m,Math.abs(v-128));
      const lvl=Math.min(1,m/60);onLevel&&onLevel(lvl);
      const now=Date.now();
      if(lvl>.12){heard=true;lastLoud=now}
      if(heard&&now-lastLoud>1300)return stop();       // سكت بعد ما اتكلم
      if(!heard&&now-t0>6000)return stop();            // مفيش كلام
      if(now-t0>maxMs)return stop();
      raf=requestAnimationFrame(tick);
    };
    tick();
  }catch(e){/* بدون كشف الصمت: يقف بزمن ثابت */ setTimeout(stop,maxMs)}
  rec.start(250);
  return {stop,done,heardAnything:()=>heard};
}

/* ===== التعرف المتصفح (احتياطي بدون Gemini) ===== */
export const SR=window.SpeechRecognition||window.webkitSpeechRecognition;
export function recognize(lang){
  return new Promise((res,rej)=>{
    if(!SR)return rej(new Error('NO_SR'));
    const r=new SR();let got=null,err='';
    r.lang=lang;r.maxAlternatives=5;r.interimResults=false;r.continuous=false;
    r.onresult=e=>{got=[...e.results[0]].map(x=>x.transcript)};
    r.onerror=e=>{err=e.error};
    r.onend=()=>got?res(got):rej(new Error(err||'NO_SPEECH'));
    try{r.start()}catch(e){rej(e)}
    recognize.cur=r;
  });
}
export const abortRecognize=()=>{try{recognize.cur&&recognize.cur.abort()}catch(e){}};
export function micError(e){
  const n=e&&(e.name||e.message||'');
  if(/NotAllowed|Permission|not-allowed|service-not-allowed/i.test(n))return 'الميكروفون مقفول. اضغط على القفل 🔒 جنب عنوان الموقع واسمح بالميكروفون، وبعدها حاول تاني.';
  if(/NotFound|DevicesNotFound/i.test(n))return 'مفيش ميكروفون متوصل بالجهاز.';
  if(/NotReadable|Abort|TrackStart/i.test(n))return 'الميكروفون مشغول في تطبيق تاني. اقفل التطبيقات التانية وحاول تاني.';
  if(/network/i.test(n))return 'التعرف على الصوت محتاج إنترنت.';
  if(/NO_SPEECH|no-speech/i.test(n))return 'مسمعتكش. قرّب من الميكروفون وحاول تاني.';
  return 'تعذر تشغيل الصوت. تأكد إن الموقع مفتوح بـ https وأن الميكروفون مسموح.';
}

// نص مبني على كلمات محددة
export async function genTextFromWords(words,level){
  const t=await gemini([{text:`Write a short, natural English text (6 to 9 simple sentences) that uses ALL of these words: ${words.join(', ')}. Level: ${level}. Use each word at least once, in its exact given form if possible. Then give an Arabic translation of each sentence.
Return ONLY JSON: {"title":"<short English title>","sentences":[{"en":"...","ar":"..."}]}`}],{json:true,temp:.7});
  const o=parseJson(t);
  return {title:String(o.title||'My text'),sentences:(o.sentences||[]).map(s=>({en:String(s.en||'').trim(),ar:String(s.ar||'').trim()})).filter(s=>s.en)};
}

// محادثة MOMO: history = [{r:'u'|'m',t}]
export async function chat(system,history){
  const contents=history.map(x=>({role:x.r==='u'?'user':'model',parts:[{text:x.t}]}));
  return gemini(null,{contents,system,temp:.6});
}
// تفاصيل كلمة: أمثلة ومرادفات
export async function wordInfo(en,ar){
  const t=await gemini([{text:`For the English word "${en}" (Arabic meaning: "${ar||'unknown'}"), return ONLY JSON: {"pos":"<part of speech in Arabic>","ipa":"<IPA>","examples":[{"en":"...","ar":"..."},{"en":"...","ar":"..."},{"en":"...","ar":"..."}],"synonyms":["..",".."],"tip":"<one short memory tip in Egyptian Arabic>"}. Use simple sentences.`}],{json:true,temp:.5});
  return parseJson(t);
}

// نصيحة نطق قصيرة بالعامية
export async function pronTip(expected,heard){
  const t=await gemini([{text:`A student learning English tried to say "${expected}" but the speech recognizer heard "${heard}". In ONE or TWO short sentences in Egyptian Arabic, explain the likely pronunciation mistake and how to fix it (mention the sound or stress). No preamble, no quotes around the whole answer.`}],{temp:.3,fast:true});
  return String(t||'').trim().slice(0,240);
}
