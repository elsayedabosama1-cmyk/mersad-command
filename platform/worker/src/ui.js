// واجهة المنصة: تطبيق واحد بستة أقسام حقيقية، كل قسم يقرأ من قاعدة البيانات
// وكل زر فيه إما يغيّر شيئاً فعلاً أو يقول بالعربية لماذا لا يستطيع.
// (لا backticks داخل هذا النص: القالب نفسه محاط بـ String.raw.)
export const PAGE = String.raw`<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#0a1428"><title>منصة مرصد</title>
<style>
:root{--gold:#d9a93a;--navy:#0a1428;--card:#12203d;--card2:#0f1c36;--ln:#243a66;--tx:#eef1fa;--mut:#9aa8c6;--ok:#4cc38a;--bad:#ff8a8a;--warn:#e8c26a}
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
html,body{margin:0;padding:0}
body{background:radial-gradient(120% 60% at 50% 0,#14305f 0,#0a1428 60%);color:var(--tx);
font-family:"IBM Plex Sans Arabic","Noto Sans Arabic",system-ui,-apple-system,sans-serif;min-height:100vh;
font-size:15px;line-height:1.6}
header{position:sticky;top:0;z-index:20;background:rgba(10,20,40,.96);backdrop-filter:blur(8px);
border-bottom:1px solid var(--ln);padding:10px 14px 8px;display:flex;align-items:center;gap:10px}
.brand{font-weight:700;font-size:16px}.brand span{color:var(--gold)}
.who{margin-inline-start:auto;font-size:12px;color:var(--mut)}
.who b{color:var(--gold);font-weight:600}
nav{position:sticky;top:52px;z-index:19;background:rgba(10,20,40,.96);border-bottom:1px solid var(--ln);
display:flex;gap:8px;overflow-x:auto;padding:8px 12px;scrollbar-width:none}
nav::-webkit-scrollbar{display:none}
nav button{flex:0 0 auto;background:var(--card2);color:var(--mut);border:1px solid var(--ln);border-radius:99px;
padding:9px 14px;font:inherit;font-size:13px;white-space:nowrap;cursor:pointer;min-height:40px}
nav button.on{background:var(--gold);color:#0b1426;border-color:var(--gold);font-weight:700}
main{padding:12px 12px 90px;max-width:820px;margin:0 auto}
.card{background:var(--card);border:1px solid var(--ln);border-radius:14px;padding:13px;margin:0 0 10px}
.card h3{margin:0 0 4px;font-size:15px}
.sub{color:var(--mut);font-size:12.5px}
.row{display:block;width:100%;text-align:start;background:var(--card2);border:1px solid var(--ln);
border-radius:12px;padding:11px 12px;margin:0 0 8px;color:var(--tx);font:inherit;cursor:pointer;min-height:56px}
.row:active{border-color:var(--gold)}
.row .t{font-size:14px;font-weight:600;display:block;margin-bottom:3px}
.row .m{font-size:12px;color:var(--mut);display:flex;flex-wrap:wrap;gap:6px;align-items:center}
.chip{display:inline-block;border-radius:99px;padding:1px 8px;font-size:11px;border:1px solid var(--ln);color:var(--mut)}
.chip.g{color:var(--gold);border-color:var(--gold)}
.chip.ok{color:var(--ok);border-color:#2f6b52}
.chip.bad{color:var(--bad);border-color:#7a3b3b}
.chip.warn{color:var(--warn);border-color:#6b5a2f}
button.act{background:var(--gold);color:#0b1426;border:1px solid var(--gold);border-radius:10px;
padding:11px 14px;font:700 14px inherit;cursor:pointer;min-height:44px}
button.ghost{background:transparent;color:var(--tx);border:1px solid var(--ln);border-radius:10px;
padding:10px 13px;font:inherit;font-size:13.5px;cursor:pointer;min-height:44px}
button.act:disabled,button.ghost:disabled{opacity:.45;cursor:not-allowed}
.btns{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}
input,textarea,select{width:100%;background:#0d1b33;color:var(--tx);border:1px solid var(--ln);border-radius:10px;
padding:11px;font:inherit;font-size:14px}
textarea{min-height:180px;resize:vertical;line-height:1.8}
label{display:block;font-size:12.5px;color:var(--mut);margin:10px 0 5px}
.err{color:var(--bad);font-size:13px;margin-top:8px}
.empty{text-align:center;color:var(--mut);padding:26px 10px;font-size:13.5px}
.stat{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin:0 0 10px}
.stat div{background:var(--card);border:1px solid var(--ln);border-radius:12px;padding:10px 12px}
.stat b{display:block;font-size:22px;color:var(--gold)}
.stat span{font-size:11.5px;color:var(--mut)}
.sec{color:var(--gold);font-size:13px;font-weight:700;margin:16px 0 8px}
.kv{display:grid;grid-template-columns:auto 1fr;gap:4px 10px;font-size:13px;margin:6px 0}
.kv b{color:var(--mut);font-weight:500}
.tx{white-space:pre-wrap;font-size:13.5px;line-height:1.9;background:#0d1b33;border:1px solid var(--ln);
border-radius:10px;padding:11px;max-height:320px;overflow:auto}
a{color:var(--gold);text-decoration:none;word-break:break-all}
.toast{position:fixed;inset-inline:14px;bottom:16px;z-index:50;background:#16345f;border:1px solid var(--gold);
color:var(--tx);border-radius:12px;padding:11px 14px;font-size:13.5px;opacity:0;transform:translateY(12px);
transition:.18s;pointer-events:none;max-width:560px;margin:0 auto}
.toast.show{opacity:1;transform:none}
.toast.bad{background:#3a1d22;border-color:var(--bad)}
.spin{width:26px;height:26px;border:3px solid var(--ln);border-top-color:var(--gold);border-radius:50%;
animation:s 1s linear infinite;margin:26px auto}
@keyframes s{to{transform:rotate(360deg)}}
.back{background:transparent;border:0;color:var(--gold);font:inherit;font-size:13.5px;padding:6px 0;cursor:pointer}
</style></head><body>
<header><div class="brand">مرصد <span>المنصة</span></div><div class="who" id="who"></div></header>
<nav id="nav"></nav>
<main id="app"><div class="spin"></div></main>
<div class="toast" id="toast"></div>
<script>
var K='mersad_token';
var TABS=[['radar','الرصد'],['claims','فحص الادعاءات'],['editor','محرر الأخبار'],['rights','الحقوق'],['tasks','المهام'],['publish','النشر']];
var A='٠١٢٣٤٥٦٧٨٩';
function ar(n){return String(n==null?'':n).replace(/[0-9]/g,function(d){return A[+d]})}
function esc(s){return String(s==null?'':s).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})}
function q(s){return document.querySelector(s)}
function toast(m,bad){var t=q('#toast');t.textContent=m;t.className='toast show'+(bad?' bad':'');clearTimeout(t._h);t._h=setTimeout(function(){t.className='toast'},3600)}
function fmt(iso){if(!iso)return 'غير متاح';var d=new Date(iso);if(isNaN(d.getTime()))return esc(iso);
try{return ar(d.toLocaleDateString('ar-EG',{day:'numeric',month:'short',year:'numeric'}))+' · '+ar(d.toLocaleTimeString('ar-EG',{hour:'2-digit',minute:'2-digit'}))}catch(e){return esc(String(iso).slice(0,16).replace('T',' '))}}
function token(){return localStorage.getItem(K)}
function api(p,opt){opt=opt||{};var t=token();
 var h={'content-type':'application/json'};if(t)h.authorization='Bearer '+t;
 return fetch(p,{method:opt.method||'GET',headers:h,body:opt.body?JSON.stringify(opt.body):undefined})
 .then(function(r){return r.json().catch(function(){return {}}).then(function(j){if(r.status===401&&token()){localStorage.removeItem(K);boot();}
 if(!r.ok)throw new Error(j.error||('HTTP '+r.status));return j})})}
var ST={tab:null,radarQ:null};

/* ---------- الدخول ---------- */
function loginView(msg){
 q('#nav').innerHTML='';q('#who').innerHTML='';
 q('#app').innerHTML='<div class="card"><h3>دخول المالك</h3><p class="sub">سجّل الدخول للوصول إلى الرصد والمحرر والنشر.</p>'+
 '<label>البريد الإلكتروني</label><input id="em" type="email" dir="ltr" autocomplete="username">'+
 '<label>كلمة السر</label><input id="pw" type="password" autocomplete="current-password">'+
 '<div class="btns"><button class="act" id="go">دخول</button></div><div class="err" id="err">'+esc(msg||'')+'</div></div>';
 q('#go').onclick=function(){
  q('#err').textContent='';
  api('/api/sessions',{method:'POST',body:{email:q('#em').value.trim(),password:q('#pw').value}})
  .then(function(r){localStorage.setItem(K,r.token);boot()})
  .catch(function(e){q('#err').textContent='تعذّر الدخول: '+e.message});
 };
}

/* ---------- الهيكل ---------- */
function navHTML(){
 return TABS.map(function(t){return '<button data-act="tab" data-id="'+t[0]+'" class="'+(ST.tab===t[0]?'on':'')+'">'+t[1]+'</button>'}).join('');
}
function boot(){
 if(!token())return loginView();
 api('/api/me').then(function(r){
  q('#who').innerHTML='<b>'+esc(r.user.name||r.user.email)+'</b> · '+(r.user.role==='owner'?'المالك':esc(r.user.role));
  q('#nav').innerHTML=navHTML();
  if(!location.hash||location.hash==='#/')location.hash='#/radar';else route();
 }).catch(function(e){loginView(e.message)});
}
function setTab(t){ST.tab=t;q('#nav').innerHTML=navHTML();}
function loading(){q('#app').innerHTML='<div class="spin"></div>'}

/* ---------- ١. الرصد ---------- */
function radar(){
 setTab('radar');loading();
 api('/api/radar').then(function(d){
  var s='<div class="stat"><div><b>'+ar(d.counts.intake)+'</b><span>مادة في الرصد</span></div>'+
   '<div><b>'+ar(d.counts.claims)+'</b><span>ادعاء مستخرج</span></div></div>';
  s+='<div class="sec">أحدث ما دخل الرصد</div>';
  if(!d.items.length)s+='<div class="card empty">لا توجد مواد في الرصد بعد.</div>';
  d.items.forEach(function(x){
   s+='<button class="row" data-act="open-radar" data-id="'+x.id+'">'+
    '<span class="t">'+esc((x.title||'بلا عنوان').slice(0,110))+'</span>'+
    '<span class="m"><span class="chip g">'+esc(x.platform)+'</span>'+
    '<span>'+esc(x.publisher||'ناشر غير متاح')+'</span>'+
    '<span>'+fmt(x.published_at)+'</span>'+
    '<span class="chip">'+ar(x.claims)+' ادعاء</span>'+
    '<span class="chip">'+ar(x.evidence)+' دليل</span></span></button>';
  });
  q('#app').innerHTML=s;
 }).catch(function(e){q('#app').innerHTML='<div class="card err">تعذّر تحميل الرصد: '+esc(e.message)+'</div>'});
}
function radarItem(id){
 loading();
 api('/api/radar/'+id).then(function(d){
  var i=d.intake,det=d.detail||{};
  var s='<button class="back" data-act="tab" data-id="radar">→ الرصد</button>';
  s+='<div class="card"><h3>'+esc((i.title||'').slice(0,140))+'</h3>'+
   '<div class="m sub">'+esc(i.publisher||'ناشر غير متاح')+' · '+fmt(i.published_at)+' · <a href="'+esc(i.url)+'" target="_blank" rel="noreferrer">المصدر</a></div>'+
   '<div class="kv"><b>المنصة</b><span>'+esc(i.platform)+'</span>'+
   '<b>الحالة</b><span>'+esc(i.state==='fetched'?'تم الجلب':'بيانات فقط')+'</span>'+
   '<b>عنصر المنصة</b><span>#'+ar(i.item_id||0)+'</span>'+
   '<b>المدة</b><span>'+(i.duration_seconds?ar(Math.round(i.duration_seconds))+' ثانية':'غير متاح')+'</span></div>';
  if(det.stats)s+='<div class="kv"><b>مشاهدات</b><span>'+ar(det.stats.plays||0)+'</span><b>تفاعلات</b><span>'+ar((det.stats.likes||0)+'+'+(det.stats.comments||0))+'</span></div>';
  s+='</div>';
  if(det.findings_ar&&det.findings_ar.length){
   s+='<div class="sec">النتائج</div><div class="card"><ul style="margin:0;padding-inline-start:18px">'+
    det.findings_ar.map(function(f){return '<li style="margin-bottom:6px">'+esc(f)+'</li>'}).join('')+'</ul></div>';
  }
  if(det.transcript_ar){
   s+='<div class="sec">التفريغ</div><div class="card"><div class="tx">'+esc(det.transcript_ar)+'</div>'+
    (det.transcript_method?'<p class="sub" style="margin:8px 0 0">'+esc(det.transcript_method)+'</p>':'')+'</div>';
  } else {
   s+='<div class="sec">التفريغ</div><div class="card empty">لا يوجد تفريغ محفوظ لهذه المادة.</div>';
  }
  s+='<div class="sec">الادعاءات ('+ar(d.claims.length)+')</div>';
  if(!d.claims.length)s+='<div class="card empty">لم تُستخرج ادعاءات من هذه المادة بعد.</div>';
  d.claims.forEach(function(c){
   s+='<div class="card"><div>'+esc(c.text)+'</div><div class="m sub" style="margin-top:6px">'+verdictChip(c.status)+
    ' · '+ar(c.evidence.length)+' دليل</div></div>';
  });
  if(i.item_id){
   s+='<div class="btns"><button class="ghost" data-act="open-claims" data-id="'+i.item_id+'">افتح فحص الادعاءات</button>'+
    '<button class="ghost" data-act="open-editor" data-id="'+i.item_id+'">افتح في المحرر</button></div>';
  }
  q('#app').innerHTML=s;
 }).catch(function(e){q('#app').innerHTML='<div class="card err">تعذّر فتح المادة: '+esc(e.message)+'</div>'});
}
function verdictChip(st){
 if(st==='verified'||st==='supported')return '<span class="chip ok">يثبت</span>';
 if(st==='refuted')return '<span class="chip bad">يسقط</span>';
 if(st==='disputed')return '<span class="chip warn">متعارض</span>';
 return '<span class="chip">غير متحقق</span>';
}

/* ---------- ٢. فحص الادعاءات ---------- */
function claims(){
 setTab('claims');loading();
 api('/api/claims').then(function(d){
  var s='<div class="sec">عناصر عليها ادعاءات ('+ar(d.items.length)+')</div>';
  if(!d.items.length)s+='<div class="card empty">لا توجد ادعاءات مستخرجة بعد.</div>';
  d.items.forEach(function(x){
   s+='<button class="row" data-act="open-claims" data-id="'+x.item_id+'"><span class="t">'+esc((x.title||'#'+x.item_id).slice(0,110))+'</span>'+
    '<span class="m"><span class="chip">'+ar(x.n)+' ادعاء</span><span class="chip ok">'+ar(x.ok)+' يثبت</span>'+
    '<span class="chip warn">'+ar(x.dis)+' متعارض</span><span class="chip bad">'+ar(x.bad)+' يسقط</span>'+
    '<span class="chip">'+ar(x.unk)+' غير متحقق</span></span></button>';
  });
  q('#app').innerHTML=s;
 }).catch(function(e){q('#app').innerHTML='<div class="card err">تعذّر تحميل الادعاءات: '+esc(e.message)+'</div>'});
}
function claimsItem(itemId){
 loading();
 api('/api/claims/'+itemId).then(function(d){
  var s='<button class="back" data-act="tab" data-id="claims">→ فحص الادعاءات</button>';
  s+='<div class="card"><h3>'+esc((d.item.title||'').slice(0,120))+'</h3><div class="sub">عنصر #'+ar(itemId)+' · '+ar(d.claims.length)+' ادعاء</div></div>';
  d.claims.forEach(function(c){
   s+='<div class="card"><div style="font-weight:600;margin-bottom:6px">'+esc(c.text)+'</div>'+
    '<div class="m">'+verdictChip(c.status)+'</div>';
   if(c.evidence.length){
    s+='<div class="sec" style="margin:10px 0 6px">الأدلة</div>';
    c.evidence.forEach(function(e){
     s+='<div class="sub" style="border-top:1px solid #1b2b4c;padding:7px 0">'+
      '<a href="'+esc(e.source_url)+'" target="_blank" rel="noreferrer">'+esc(e.source_url)+'</a>'+
      '<div>'+(e.stance==='supports'?'<span class="chip ok">يؤيد</span>':e.stance==='refutes'?'<span class="chip bad">يدحض</span>':'<span class="chip">محايد</span>')+' '+esc(e.excerpt||'')+'</div></div>';
    });
   } else s+='<div class="sub" style="margin-top:8px">لا دليل مسجل على هذا الادعاء.</div>';
   s+='<div class="btns">'+
    '<button class="ghost" data-act="review" data-id="'+c.id+'" data-v="verify">يثبت</button>'+
    '<button class="ghost" data-act="review" data-id="'+c.id+'" data-v="dispute">متعارض</button>'+
    '<button class="ghost" data-act="review" data-id="'+c.id+'" data-v="refute">يسقط</button>'+
    '<button class="ghost" data-act="review" data-id="'+c.id+'" data-v="reopen">إعادة فتح</button></div>'+
    (c.reviewed_at?'<div class="sub" style="margin-top:6px">آخر مراجعة: '+fmt(c.reviewed_at)+'</div>':'')+
    '</div>';
  });
  q('#app').innerHTML=s;
 }).catch(function(e){q('#app').innerHTML='<div class="card err">تعذّر فتح الادعاءات: '+esc(e.message)+'</div>'});
}

/* ---------- ٣. محرر الأخبار ---------- */
var EDIT={q:'',offset:0};
function editor(){
 setTab('editor');loading();
 api('/api/items?limit=20&offset='+EDIT.offset+'&q='+encodeURIComponent(EDIT.q)).then(function(d){
  var s='<div class="stat"><div><b>'+ar(d.total)+'</b><span>عنصر محتوى</span></div>'+
   '<div><b>'+ar(d.drafts)+'</b><span>مسودة</span></div></div>';
  s+='<div class="card"><label>ابحث في العناصر</label><input id="q" value="'+esc(EDIT.q)+'" placeholder="عنوان أو نص">'+
   '<div class="btns"><button class="ghost" data-act="search">بحث</button>'+
   (EDIT.offset>0?'<button class="ghost" data-act="prev">السابق</button>':'')+
   (d.offset+20<d.total?'<button class="ghost" data-act="more">التالي</button>':'')+'</div></div>';
  if(!d.items.length)s+='<div class="card empty">لا نتائج مطابقة.</div>';
  d.items.forEach(function(x){
   s+='<button class="row" data-act="open-editor" data-id="'+x.id+'"><span class="t">'+esc((x.title||'').slice(0,110))+'</span>'+
    '<span class="m"><span class="chip g">'+esc(statusAr(x.status))+'</span><span>إصدار '+ar(x.current_version)+'</span>'+
    '<span>'+fmt(x.updated_at)+'</span></span></button>';
  });
  q('#app').innerHTML=s;
 }).catch(function(e){q('#app').innerHTML='<div class="card err">تعذّر تحميل المحرر: '+esc(e.message)+'</div>'});
}
function statusAr(s){
 return {draft:'مسودة',pending_approval:'بانتظار الموافقة',approved:'معتمد',rejected:'مرفوض',scheduled:'مجدول',published:'منشور',frozen:'مجمّد'}[s]||s;
}
function editorItem(id){
 loading();
 api('/api/items/'+id).then(function(d){
  var i=d.item;
  var s='<button class="back" data-act="tab" data-id="editor">→ محرر الأخبار</button>';
  s+='<div class="card"><div class="m" style="margin-bottom:6px"><span class="chip g">'+esc(statusAr(i.status))+'</span>'+
   '<span class="chip">إصدار '+ar(i.current_version)+'</span>'+(i.approved?'<span class="chip ok">معتمد على هذا الإصدار</span>':'<span class="chip warn">بلا موافقة على هذا الإصدار</span>')+'</div>'+
   '<label>العنوان</label><input id="ti" value="'+esc(i.title)+'">'+
   '<label>النص</label><textarea id="bo">'+esc(i.body||'')+'</textarea>'+
   '<div class="btns"><button class="act" data-act="save" data-id="'+id+'">حفظ إصدار جديد</button>'+
   '<button class="ghost" data-act="submit" data-id="'+id+'">إرسال للموافقة</button>'+
   '<button class="ghost" data-act="draft" data-id="'+id+'">أنشئ مسودة منصة من هذا النص</button></div>'+
   '<div class="err" id="e1"></div></div>';
  s+='<div class="card"><div class="sec" style="margin-top:0">الإصدارات</div>'+
   (d.versions.length?d.versions.map(function(v){return '<div class="sub" style="border-top:1px solid #1b2b4c;padding:6px 0">إصدار '+ar(v.version)+' · '+fmt(v.created_at)+'</div>'}).join(''):'<div class="sub">لا إصدارات محفوظة.</div>')+'</div>';
  q('#app').innerHTML=s;
 }).catch(function(e){q('#app').innerHTML='<div class="card err">تعذّر فتح العنصر: '+esc(e.message)+'</div>'});
}

/* ---------- ٤. الحقوق ---------- */
function rights(){
 setTab('rights');loading();
 api('/api/rights').then(function(d){
  var s='<div class="card sub">لا يُسمح بالنشر لأي عنصر مرتبط بمقطع غير مبرأ. تبرئة الحقوق تُسجَّل هنا أولاً.</div>';
  s+='<div class="sec">سجل الحقوق ('+ar(d.items.length)+')</div>';
  if(!d.items.length)s+='<div class="card empty">لا مقاطع مسجلة بعد.</div>';
  d.items.forEach(function(r){
   s+='<div class="card"><div style="font-weight:600" dir="ltr">'+esc(r.ref)+'</div>'+
    '<div class="m" style="margin:6px 0"><span class="chip '+(r.status==='cleared'?'ok':r.status==='denied'?'bad':'warn')+'">'+
    (r.status==='cleared'?'مبرأ':r.status==='denied'?'ممنوع':'قيد المراجعة')+'</span>'+
    (r.item_id?'<span class="chip">العنصر #'+ar(r.item_id)+'</span>':'<span class="chip">غير مرتبط بعنصر</span>')+'</div>'+
    '<div class="kv"><b>صاحب الحق</b><span>'+esc(r.holder||'غير متاح')+'</span><b>أساس الاستخدام</b><span>'+esc(r.basis||'غير متاح')+'</span></div>'+
    '<div class="btns">'+
    '<button class="ghost" data-act="rights" data-id="'+r.id+'" data-v="cleared">تبرئة</button>'+
    '<button class="ghost" data-act="rights" data-id="'+r.id+'" data-v="pending">قيد المراجعة</button>'+
    '<button class="ghost" data-act="rights" data-id="'+r.id+'" data-v="denied">منع</button></div></div>';
  });
  q('#app').innerHTML=s;
 }).catch(function(e){q('#app').innerHTML='<div class="card err">تعذّر تحميل الحقوق: '+esc(e.message)+'</div>'});
}

/* ---------- ٥. المهام ---------- */
function tasks(){
 setTab('tasks');loading();
 api('/api/tasks').then(function(d){
  var s='<div class="sec">المهام ('+ar(d.items.length)+')</div>';
  if(!d.items.length)s+='<div class="card empty">لا مهام مفتوحة.</div>';
  d.items.forEach(function(t){
   s+='<div class="card"><div style="font-weight:600">'+esc(t.body)+'</div>'+
    '<div class="m" style="margin:6px 0"><span class="chip '+(t.status==='open'?'warn':'ok')+'">'+esc(taskAr(t.status))+'</span>'+
    '<span class="chip">'+esc(taskKind(t.kind))+'</span>'+(t.item_id?'<span class="chip">عنصر #'+ar(t.item_id)+'</span>':'')+'</div>'+
    '<div class="sub">السبب: '+esc(reasonAr(t.reason))+'</div>'+
    '<div class="btns">'+(t.status==='open'?'<button class="ghost" data-act="task" data-id="'+t.id+'" data-v="closed">إغلاق</button>':
      '<button class="ghost" data-act="task" data-id="'+t.id+'" data-v="open">إعادة فتح</button>')+'</div></div>';
  });
  q('#app').innerHTML=s;
 }).catch(function(e){q('#app').innerHTML='<div class="card err">تعذّر تحميل المهام: '+esc(e.message)+'</div>'});
}
function taskAr(s){return {open:'مفتوحة',sent:'مرسلة',answered:'تم الرد',closed:'مغلقة'}[s]||s}
function reasonAr(r){
 if(!r)return 'غير متاح';
 var i=String(r).indexOf(':'),k=(i<0?String(r):String(r).slice(0,i)).trim(),v=i<0?'':String(r).slice(i+1);
 var M={source_named:'اعتماد على اسم المصدر بدل الرابط',source_name_used:'اعتماد على اسم المصدر بدل الرابط',number_in_text:'رقم في النص يحتاج تحققاً',
  missing_source:'لا يوجد رابط مصدر',no_source:'لا يوجد مصدر مسجل',low_trust_source:'مصدر منخفض الثقة'};
 if(M[k])return M[k]+(v?': '+ar(v):'');
 if(/^[a-z0-9_]+$/i.test(k))return 'سبب تقني غير مترجم'+(v?': '+v:'');
 return String(r);
}
function taskKind(k){return {question:'سؤال',missing_info:'معلومة ناقصة',comment_request:'طلب تعليق',assignment:'تكليف'}[k]||k}

/* ---------- ٦. النشر ---------- */
function publish(){
 setTab('publish');loading();
 api('/api/publish').then(function(d){
  var s='<div class="sec">ما هو مجدول ('+ar(d.queue.length)+')</div>';
  if(!d.queue.length)s+='<div class="card empty">لا شيء مجدول للخروج الآن.</div>';
  d.queue.forEach(function(x){
   s+='<div class="card"><div style="font-weight:600">'+esc((x.title||'').slice(0,100))+'</div>'+
    '<div class="m" style="margin:6px 0"><span class="chip '+(x.status==='queued'?'ok':x.status==='blocked'?'bad':'warn')+'">'+
    ({queued:'في الانتظار',blocked:'موقوف',sent:'أُرسل',failed:'فشل'}[x.status]||x.status)+'</span>'+
    '<span>'+esc(x.destination)+'</span><span>'+fmt(x.run_at)+'</span>'+
    (x.approved?'<span class="chip ok">معتمد</span>':'<span class="chip warn">بلا موافقة</span>')+
    (x.rights_ok?'<span class="chip ok">الحقوق مبرأة</span>':'<span class="chip bad">الحقوق غير مبرأة</span>')+'</div>'+
    (x.reason?'<div class="sub">'+esc(x.reason)+'</div>':'')+
    '<div class="btns"><button class="ghost" data-act="cancel" data-id="'+x.id+'">إلغاء الجدولة</button></div></div>';
  });
  s+='<div class="sec">جدولة عنصر</div><div class="card">'+
   '<label>العنصر</label><select id="pi">'+d.candidates.map(function(c){
     return '<option value="'+c.id+'">#'+c.id+' — '+esc((c.title||'').slice(0,60))+' ('+statusAr(c.status)+')</option>'}).join('')+'</select>'+
   '<label>الوجهة</label><select id="pd">'+d.destinations.map(function(x){
     return '<option value="'+x.id+'">'+esc(x.name)+(x.approval_required?' — موافقة مطلوبة':'')+'</option>'}).join('')+'</select>'+
   '<label>الموعد</label><input id="pt" type="datetime-local">'+
   '<div class="btns"><button class="act" data-act="schedule">جدولة</button></div>'+
   (d.candidates.length?'':'<div class="err">لا عناصر معتمدة أو قيد الموافقة لتجدولها بعد.</div>')+'</div>';
  q('#app').innerHTML=s;
  var t=q('#pt');if(t){var n=new Date(Date.now()+3600e3);t.value=new Date(n.getTime()-n.getTimezoneOffset()*60000).toISOString().slice(0,16)}
 }).catch(function(e){q('#app').innerHTML='<div class="card err">تعذّر تحميل النشر: '+esc(e.message)+'</div>'});
}

/* ---------- التوجيه ---------- */
function route(){
 var h=(location.hash||'#/radar').replace(/^#\/?/,'');var p=h.split('/');
 var t=p[0]||'radar';ST.tab=t;
 if(!token())return loginView();
 if(t==='radar')return p[1]?radarItem(p[1]):radar();
 if(t==='claims')return p[1]?claimsItem(p[1]):claims();
 if(t==='editor')return p[1]?editorItem(p[1]):editor();
 if(t==='rights')return rights();
 if(t==='tasks')return tasks();
 if(t==='publish')return publish();
 radar();
}
window.addEventListener('hashchange',route);

/* ---------- الأفعال ---------- */
document.addEventListener('click',function(ev){
 var b=ev.target.closest('[data-act]');if(!b)return;
 var act=b.getAttribute('data-act'),id=b.getAttribute('data-id'),v=b.getAttribute('data-v');
 if(act==='tab'){location.hash='#/'+id;return}
 if(act==='open-radar'){location.hash='#/radar/'+id;return}
 if(act==='open-claims'){location.hash='#/claims/'+id;return}
 if(act==='open-editor'){location.hash='#/editor/'+id;return}
 if(act==='search'){EDIT.q=(q('#q').value||'').trim();EDIT.offset=0;editor();return}
 if(act==='more'){EDIT.offset+=20;editor();return}
 if(act==='prev'){EDIT.offset=Math.max(0,EDIT.offset-20);editor();return}
 if(act==='review'){
  b.disabled=true;
  api('/api/claims/'+id+'/review',{method:'POST',body:{decision:v,note:null}})
   .then(function(r){toast('تم تسجيل المراجعة: '+(r.status==='verified'?'يثبت':r.status==='disputed'?'متعارض':r.status==='refuted'?'يسقط':'غير متحقق'));claimsItem(location.hash.split('/')[2])})
   .catch(function(e){b.disabled=false;toast('تعذّر تسجيل المراجعة: '+e.message,1)});
  return;
 }
 if(act==='save'){
  b.disabled=true;
  api('/api/items/'+id+'/save',{method:'POST',body:{title:q('#ti').value,body:q('#bo').value}})
   .then(function(r){toast('تم حفظ إصدار '+ar(r.version));editorItem(id)})
   .catch(function(e){b.disabled=false;toast('تعذّر الحفظ: '+e.message,1)});
  return;
 }
 if(act==='submit'){
  b.disabled=true;
  api('/api/items/'+id+'/submit',{method:'POST',body:{}})
   .then(function(){toast('أُرسل للموافقة');editorItem(id)})
   .catch(function(e){b.disabled=false;toast('تعذّر الإرسال: '+e.message,1)});
  return;
 }
 if(act==='draft'){
  b.disabled=true;
  api('/api/items/'+id+'/draft',{method:'POST',body:{title:q('#ti').value,body:q('#bo').value}})
   .then(function(r){toast('أُنشئت مسودة منصة #'+ar(r.id));location.hash='#/editor/'+r.id})
   .catch(function(e){b.disabled=false;toast('تعذّر إنشاء المسودة: '+e.message,1)});
  return;
 }
 if(act==='rights'){
  b.disabled=true;
  api('/api/rights/'+id+'/status',{method:'POST',body:{status:v}})
   .then(function(){toast('تم تحديث حالة الحقوق');rights()})
   .catch(function(e){b.disabled=false;toast('تعذّر التحديث: '+e.message,1)});
  return;
 }
 if(act==='task'){
  b.disabled=true;
  api('/api/tasks/'+id+'/status',{method:'POST',body:{status:v}})
   .then(function(){toast('تم تحديث المهمة');tasks()})
   .catch(function(e){b.disabled=false;toast('تعذّر التحديث: '+e.message,1)});
  return;
 }
 if(act==='schedule'){
  var item=q('#pi').value,dest=q('#pd').value,when=q('#pt').value;
  if(!when){toast('اختر موعداً أولاً',1);return}
  b.disabled=true;
  api('/api/publish/schedule',{method:'POST',body:{item_id:+item,destination_id:+dest,run_at:new Date(when).toISOString()}})
   .then(function(r){toast(r.status==='blocked'?('لم تُجدول: '+r.reason):'تمت الجدولة');publish()})
   .catch(function(e){b.disabled=false;toast('تعذّرت الجدولة: '+e.message,1)});
  return;
 }
 if(act==='cancel'){
  b.disabled=true;
  api('/api/publish/cancel',{method:'POST',body:{id:+id}})
   .then(function(){toast('أُلغيت الجدولة');publish()})
   .catch(function(e){b.disabled=false;toast('تعذّر الإلغاء: '+e.message,1)});
  return;
 }
});

boot();
</script></body></html>`;
