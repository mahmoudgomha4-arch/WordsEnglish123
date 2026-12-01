// دوال بحتة (بدون DOM) - قابلة للاختبار
export const normEn=s=>String(s||'').toLowerCase().replace(/[^a-z0-9'\s]/g,' ').replace(/\s+/g,' ').trim();
export const normAr=s=>String(s||'').replace(/[\u064B-\u0652\u0640]/g,'').replace(/[أإآ]/g,'ا').replace(/ى/g,'ي').replace(/ة/g,'ه').replace(/[^\u0621-\u064A0-9\s]/g,' ').replace(/\s+/g,' ').trim();
// تطبيع عام للأسماء والإجابات (عربي/إنجليزي/أرقام)
export const normAny=s=>String(s||'').toLowerCase().replace(/[\u064B-\u0652\u0640]/g,'').replace(/[أإآ]/g,'ا').replace(/ى/g,'ي').replace(/ة/g,'ه').replace(/[٠-٩]/g,d=>'٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/\s+/g,' ').trim();
export const validPhone=p=>/^01[0125]\d{8}$/.test(String(p||'').trim());
export const validName=n=>String(n||'').trim().split(/\s+/).filter(w=>w.length>=2).length>=4;
export const toEnDigits=s=>String(s||'').replace(/[٠-٩]/g,d=>'٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[^\d]/g,'');

export function parseWords(t){
  const out=[];
  String(t||'').split(/\n/).forEach(line=>{
    if(line.includes('=')){
      line.split(/[,;]\s*(?=[A-Za-z][^,;=]*=)/).forEach(seg=>{
        const i=seg.indexOf('=');if(i<0)return;
        const en=seg.slice(0,i).trim(),ar=seg.slice(i+1).trim();
        if(en)out.push({en,ar});
      });
    }else line.split(/[\s,;،]+/).forEach(w=>{
      const en=w.replace(/^[^A-Za-z]+|[^A-Za-z]+$/g,'');
      if(en)out.push({en,ar:''});
    });
  });
  return out;
}
export function splitS(t){
  return (String(t||'').replace(/\s+/g,' ').trim().match(/[^.!?؟…]+(?:[.!?…]+["'”’)\]]*|$)/g)||[]).map(s=>s.trim()).filter(Boolean);
}
export function cloze(s){
  let n=0;
  return s.split(/\s+/).map(w=>{
    const core=w.replace(/[^A-Za-z']/g,'');
    return core.length>3&&n++%2===0?w.replace(core,'_____'):w;
  }).join(' ');
}
export function judge(it,alts){
  const n=it.lang==='ar-SA'?normAr:normEn;
  for(const a of alts){
    const h=n(a);if(!h)continue;
    for(const ans of it.answers){
      const t=n(ans);if(!t)continue;
      if(it.kind==='sent'){
        const tw=t.split(' '),hw=h.split(' ');
        if(tw.filter(w=>hw.includes(w)).length/tw.length>=.8)return true;
      }else if(h===t||(' '+h+' ').includes(' '+t+' '))return true;
    }
  }
  return false;
}
export const levelOf=xp=>Math.floor(Math.sqrt(Math.max(0,xp)/20))+1;
export const levelBounds=lv=>[20*(lv-1)**2,20*lv**2];
