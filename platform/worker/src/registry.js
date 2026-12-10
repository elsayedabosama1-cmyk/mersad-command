// قسم «سجل الوجهات» — جدول مركزي لكل وجهة نشر، بياناته من /api/destinations.
// ملف مستقل عشان console.js ما يتلمسش أكتر من سطرين (شغل متزامن عليه).
// الوجهات اللي مالهاش API (جروبات فيسبوك، الموقع، التطبيق) ليها هنا مسار نشر يدوي
// منظّم: تختار المحتوى، تنسخ النص، تنشر بره المنصة، وترجع تسجّل إنه حصل.
export const REGISTRY_SECTION = `
<section class="regsec" id="regsec">
  <div class="regh"><b>سجل الوجهات</b><span class="regs" id="regsum">جارٍ التحميل…</span></div>
  <div class="regt" id="regbody"><div class="regempty">جارٍ التحميل…</div></div>
</section>
<div class="regmodal" id="regmodal">
  <div class="regbox">
    <div class="regh"><b id="regmt">نشر يدوي</b><button class="regx" id="regmx" type="button">✕</button></div>
    <div class="regb">
      <p class="regs" id="regmh">اختار المحتوى، انسخ النص، انشره بره المنصة، وبعدها ارجع سجّله هنا.</p>
      <label class="regl">المحتوى<select id="regitem"></select></label>
      <div class="regtxt" id="regtext">لسه مفيش محتوى مختار.</div>
      <div class="regacts">
        <button class="regbtn" id="regcopy" type="button">نسخ النص</button>
        <a class="regbtn" id="regopen" target="_blank" rel="noopener">افتح الوجهة</a>
      </div>
      <div class="regapv" id="regapv">
        <div class="regs" id="regapvm">المحتوى ده مش معتمد، والتسجيل محتاج موافقة على نفس إصداره. اعتمده الأول من هنا.</div>
        <button class="regbtn" id="regapprove" type="button">اعتمد المحتوى</button>
      </div>
      <label class="regl">رابط المنشور بعد النشر (اختياري)<input id="reglink" type="url" placeholder="https://www.facebook.com/groups/…/posts/…"></label>
      <div class="regacts"><button class="regbtn primary" id="regsave" type="button">تم النشر — سجّله</button></div>
      <div class="regs" id="regmsg"></div>
    </div>
  </div>
</div>
<style>
.regsec{grid-column:2;margin:0;border:1px solid var(--ln);border-radius:14px;background:var(--pnl);overflow:hidden}
@media(max-width:1000px){.regsec{grid-column:auto}}
.regh{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:11px 14px;border-bottom:1px solid var(--ln)}
.regh b{font-size:14px}
.regs{font-size:11.5px;color:var(--mut)}
.regt{overflow-x:auto}
table.reg{width:100%;border-collapse:collapse;font-size:12px;min-width:900px}
table.reg th{text-align:right;padding:8px 10px;color:var(--mut);font-weight:600;border-bottom:1px solid var(--ln);white-space:nowrap}
table.reg td{padding:9px 10px;border-bottom:1px solid #14233a;vertical-align:top}
table.reg tr:last-child td{border-bottom:0}
.pill{display:inline-block;border-radius:999px;padding:1px 8px;font-size:10.5px;border:1px solid var(--ln);color:var(--mut);white-space:nowrap}
.pill.ok{color:var(--ok);border-color:#1d5a3f}
.pill.warn{color:var(--warn);border-color:#5c4520}
.pill.bad{color:var(--bad);border-color:#5c2622}
.regempty{padding:18px;color:var(--mut);font-size:12.5px}
.regln{color:#7fa6e6;font-size:11px;overflow-wrap:anywhere}
.reg14{white-space:nowrap}
.regbtn{display:inline-block;cursor:pointer;background:#122441;color:var(--tx);border:1px solid var(--ln);border-radius:8px;padding:4px 10px;font:inherit;font-size:11.5px;white-space:nowrap}
.regbtn:hover{border-color:#2f6fe4}
.regbtn.primary{background:#1b3a6b;border-color:#2f6fe4}
.regbtn[disabled]{opacity:.5;cursor:default}
.regapv{display:none;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin:10px 0;padding:10px 12px;border:1px solid #f0b42955;border-radius:10px;background:#f0b42912}
.regapv.on{display:flex}
.regmodal{display:none;position:fixed;inset:0;background:#02060dd9;z-index:80;padding:24px;overflow:auto}
.regmodal.on{display:block}
.regbox{max-width:640px;margin:0 auto;background:var(--pnl);border:1px solid var(--ln);border-radius:14px;overflow:hidden}
.regb{padding:14px}
.regx{background:none;border:0;color:var(--mut);font-size:16px;cursor:pointer}
.regl{display:block;margin:10px 0 0;font-size:11.5px;color:var(--mut)}
.regl select,.regl input{display:block;width:100%;margin-top:5px;background:#0d1a2d;border:1px solid var(--ln);border-radius:8px;padding:8px 10px;color:var(--tx);font:inherit;font-size:12.5px}
.regtxt{margin-top:10px;background:#0a1424;border:1px solid var(--ln);border-radius:10px;padding:10px;font-size:12.5px;line-height:1.7;white-space:pre-wrap;max-height:220px;overflow:auto}
.regacts{display:flex;gap:8px;margin-top:10px;flex-wrap:wrap}
</style>
<script>
(function(){
  var K='mersad_token';
  var MANUAL={facebook_group:1,website:1,android:1};
  var itemsCache=null;
  var cur={key:'',name:'',url:''};
  function esc(s){return String(s==null?'':s).replace(/[&<>"]/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})}
  function tok(){try{return localStorage.getItem(K)}catch(e){return null}}
  function api(p,opt){var t=tok();opt=opt||{};opt.headers=opt.headers||{};opt.headers.authorization='Bearer '+t;return fetch(p,opt)}
  function num(n){if(n==null||isNaN(n))return '—';n=Number(n);
    if(n>=1e6)return (n/1e6).toFixed(n>=1e7?0:1)+'M';
    if(n>=1e3)return (n/1e3).toFixed(n>=1e4?0:1)+'K';
    return String(n)}
  function dt(iso){if(!iso)return '—';var d=new Date(iso);if(isNaN(d))return '—';
    try{return d.toLocaleDateString('ar-EG',{day:'2-digit',month:'2-digit'})+' '+d.toLocaleTimeString('ar-EG',{hour:'2-digit',minute:'2-digit'})}catch(e){return String(iso).slice(0,16)}}
  var KINDS={facebook_page:'صفحة فيسبوك',facebook_group:'جروب فيسبوك',youtube:'يوتيوب',website:'موقع',android:'تطبيق'};
  var MODES={auto:'تلقائي',manual:'يدوي',conditional:'بشرط',draft_only:'مسودات',contextual:'حسب السياق'};
  function row(d){
    var m=d.metrics||{};
    var err=d.last_error?('<span class="pill bad">خطأ</span> <span class="regln">'+esc(String(d.last_error).slice(0,90))+'</span><br><span class="regs">'+esc(dt(d.last_error_at))+'</span>'):'<span class="pill ok">مفيش أخطاء</span>';
    var link=d.url?('<a class="regln" href="'+esc(d.url)+'" target="_blank" rel="noopener">'+esc(d.url)+'</a>'):'<span class="regs">مفيش رابط مسجّل</span>';
    var manual=!!MANUAL[d.kind];
    var act=manual?('<button class="regbtn" type="button" data-k="'+esc(d.key)+'" data-n="'+esc(d.name)+'" data-u="'+esc(d.url||'')+'">نشر يدوي</button>'):'<span class="regs">—</span>';
    var mode=esc(MODES[d.publish_mode]||d.publish_mode)+(manual?' <span class="pill warn">مفيش API</span>':'');
    return '<tr>'+
      '<td><b>'+esc(d.name)+'</b><br><span class="pill">'+esc(KINDS[d.kind]||d.kind)+'</span> '+(d.active?'':'<span class="pill warn">موقوف</span>')+'</td>'+
      '<td>'+link+'</td>'+
      '<td>'+mode+'</td>'+
      '<td>'+(d.last_published_at?esc(dt(d.last_published_at)):'<span class="regs">لسه منشرش</span>')+'</td>'+
      '<td class="reg14"><span class="pill ok">'+num(d.published_14d)+' نشر</span> '+(d.failed_14d?('<span class="pill bad">'+num(d.failed_14d)+' فشل</span>'):'<span class="regs">مفيش فشل</span>')+'</td>'+
      '<td>'+num(d.queued)+'</td>'+
      '<td>'+err+'</td>'+
      '<td>'+(m.followers==null?'<span class="regs">غير متاح</span>':num(m.followers))+'</td>'+
      '<td>'+(m.views28==null?'<span class="regs">غير متاح</span>':num(m.views28))+'</td>'+
      '<td>'+act+'</td>'+
    '</tr>';
  }
  function draw(list){
    var body=document.getElementById('regbody');
    var sum=document.getElementById('regsum');
    if(!list||!list.length){body.innerHTML='<div class="regempty">مفيش وجهات مسجلة.</div>';sum.textContent='';return}
    var active=list.filter(function(d){return d.active}).length;
    var errs=list.filter(function(d){return d.last_error}).length;
    var manual=list.filter(function(d){return MANUAL[d.kind]}).length;
    sum.textContent=list.length+' وجهة · '+active+' نشطة · '+errs+' عليها خطأ · '+manual+' مسار يدوي';
    body.innerHTML='<table class="reg"><thead><tr>'+
      '<th>الوجهة</th><th>الرابط</th><th>طريقة النشر</th><th>آخر نشر</th><th>آخر ١٤ يوم</th><th>في الطابور</th><th>آخر خطأ</th><th>متابعين</th><th>مشاهدات ٢٨</th><th>إجراء</th>'+
      '</tr></thead><tbody>'+list.map(row).join('')+'</tbody></table>';
    var btns=body.querySelectorAll('button[data-k]');
    for(var i=0;i<btns.length;i++){
      btns[i].onclick=function(){openManual(this.getAttribute('data-k'),this.getAttribute('data-n'),this.getAttribute('data-u'))};
    }
  }
  function load(){
    var t=tok();
    if(!t){document.getElementById('regbody').innerHTML='<div class="regempty">محتاج تدخل الأول.</div>';return}
    fetch('/api/destinations',{headers:{authorization:'Bearer '+t}}).then(function(r){
      return r.json().catch(function(){return {}}).then(function(j){
        if(r.status===401){document.getElementById('regbody').innerHTML='<div class="regempty">الجلسة انتهت.</div>';return null}
        if(!r.ok)throw new Error(j.error||('HTTP '+r.status));
        return j;
      });
    }).then(function(j){if(j)draw(j.destinations)}).catch(function(e){
      document.getElementById('regbody').innerHTML='<div class="regempty">تعذر تحميل السجل: '+esc(e.message)+'</div>';
    });
  }
  // ---------- النشر اليدوي ----------
  function msg(s,bad){var el=document.getElementById('regmsg');el.textContent=s||'';el.style.color=bad?'var(--bad)':'var(--mut)'}
  function closeM(){document.getElementById('regmodal').className='regmodal'}
  function openManual(key,name,url){
    cur={key:key,name:name,url:url};
    document.getElementById('regmt').textContent='نشر يدوي — '+name;
    document.getElementById('regmh').textContent='النشر على '+name+' مالوش API. اختار المحتوى، انسخ النص، انشره بنفسك، وبعدها سجّله هنا عشان يبان في السجل.';
    var open=document.getElementById('regopen');
    if(url){open.href=url;open.style.display=''}else{open.removeAttribute('href');open.style.display='none'}
    document.getElementById('reglink').value='';
    document.getElementById('regtext').textContent='لسه مفيش محتوى مختار.';
    document.getElementById('regmodal').className='regmodal on';
    msg('');
    var sel=document.getElementById('regitem');
    if(itemsCache){fillItems(sel,itemsCache);return}
    sel.innerHTML='<option value="">جارٍ التحميل…</option>';
    api('/api/items?limit=60').then(function(r){return r.json()}).then(function(j){
      itemsCache=(j&&j.items)||[];
      fillItems(sel,itemsCache);
    }).catch(function(e){sel.innerHTML='<option value="">تعذر تحميل المحتوى</option>';msg(String(e.message||e),true)});
  }
  function fillItems(sel,list){
    if(!list.length){sel.innerHTML='<option value="">مفيش محتوى</option>';return}
    var h='<option value="">اختار محتوى…</option>';
    for(var i=0;i<list.length;i++){
      var it=list[i];
      h+='<option value="'+it.id+'">#'+it.id+' · '+esc(it.title).slice(0,70)+' · '+esc(it.status)+'</option>';
    }
    sel.innerHTML=h;
  }
  // الموافقة شرط للتسجيل (قاعدة posts_require_approval). الواجهة بتمشي على الترتيب: اعتماد → نشر → تسجيل.
  function setApproval(approved,why){
    var box=document.getElementById('regapv');
    var b=document.getElementById('regsave');
    box.className=approved?'regapv':'regapv on';
    b.disabled=!approved;
    var t=document.getElementById('regapvm');
    if(t)t.textContent=why||'المحتوى ده مش معتمد، والتسجيل محتاج موافقة على نفس إصداره. اعتمده الأول من هنا.';
  }
  function preview(id){
    var box=document.getElementById('regtext');
    if(!id){box.textContent='لسه مفيش محتوى مختار.';document.getElementById('regapv').className='regapv';document.getElementById('regsave').disabled=false;return}
    box.textContent='جارٍ التحميل…';
    setApproval(false,'جارٍ التحقق من الاعتماد…');
    api('/api/destinations/manual-preview?item_id='+encodeURIComponent(id)).then(function(r){return r.json()}).then(function(j){
      if(j.error)throw new Error(j.error);
      var it=j.item||{};
      box.textContent=(it.title?it.title+'\\n\\n':'')+(it.body||'');
      box.setAttribute('data-text',(it.title?it.title+'\\n\\n':'')+(it.body||''));
      if(it.status==='frozen'){setApproval(false,'المحتوى ده مجمّد، والتسجيل مرفوض حتى بعد الاعتماد.')}
      else if(j.approved){setApproval(true)}
      else{setApproval(false,'الإصدار '+esc(String(it.current_version||1))+' من المحتوى ده لسه مش معتمد. اعتمده الأول وبعدها سجّل النشر.')}
    }).catch(function(e){box.textContent='تعذر تحميل النص: '+String(e.message||e);setApproval(false,'تعذر التحقق من الاعتماد: '+String(e.message||e))});
  }
  function save(){
    var sel=document.getElementById('regitem');
    var id=sel.value;
    if(!id){msg('اختار المحتوى الأول',true);return}
    var link=document.getElementById('reglink').value.trim();
    var btn=document.getElementById('regsave');
    btn.disabled=true;msg('بيتسجل…');
    api('/api/destinations/manual-publish',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({key:cur.key,item_id:Number(id),url:link||null})})
      .then(function(r){return r.json().then(function(j){if(!r.ok)throw new Error(j.error||('HTTP '+r.status));return j})})
      .then(function(){btn.disabled=false;closeM();load()})
      .catch(function(e){btn.disabled=false;msg(String(e.message||e),true)});
  }
  document.getElementById('regmx').onclick=closeM;
  document.getElementById('regmodal').onclick=function(e){if(e.target===this)closeM()};
  document.getElementById('regitem').onchange=function(){preview(this.value)};
  document.getElementById('regcopy').onclick=function(){
    var box=document.getElementById('regtext');
    var txt=box.getAttribute('data-text')||box.textContent||'';
    if(!txt||txt.indexOf('جارٍ')===0){msg('مفيش نص للنسخ',true);return}
    var done=function(){msg('اتنسخ. الصقه في '+cur.name+'.')};
    if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(txt).then(done,function(){msg('النسخ محتاج إذن من المتصفح',true)})}
    else{msg('النسخ مش متاح في المتصفح ده — حدد النص وانسخه يدوي',true)}
  };
  document.getElementById('regapprove').onclick=function(){
    var id=document.getElementById('regitem').value;
    if(!id){msg('اختار المحتوى الأول',true);return}
    var b=this;
    b.disabled=true;msg('بيتعتمد…');
    api('/api/items/'+encodeURIComponent(id)+'/decisions',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({decision:'approved'})})
      .then(function(r){return r.json().then(function(j){if(!r.ok)throw new Error(j.error||('HTTP '+r.status));return j})})
      .then(function(){b.disabled=false;msg('اتعتمد. تقدر تسجّل النشر دلوقتي.');preview(id)})
      .catch(function(e){b.disabled=false;msg(String(e.message||e),true)});
  };
  document.getElementById('regsave').onclick=save;
  load();
})();
</script>
`;
