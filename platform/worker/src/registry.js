// قسم «سجل الوجهات» — جدول مركزي لكل وجهة نشر، بياناته من /api/destinations.
// ملف مستقل عشان console.js ما يتلمسش أكتر من سطرين (شغل متزامن عليه).
export const REGISTRY_SECTION = `
<section class="regsec" id="regsec">
  <div class="regh"><b>سجل الوجهات</b><span class="regs" id="regsum">جارٍ التحميل…</span></div>
  <div class="regt" id="regbody"><div class="regempty">جارٍ التحميل…</div></div>
</section>
<style>
.regsec{grid-column:2;margin:0;border:1px solid var(--ln);border-radius:14px;background:var(--pnl);overflow:hidden}
@media(max-width:1000px){.regsec{grid-column:auto}}
.regh{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:11px 14px;border-bottom:1px solid var(--ln)}
.regh b{font-size:14px}
.regs{font-size:11.5px;color:var(--mut)}
.regt{overflow-x:auto}
table.reg{width:100%;border-collapse:collapse;font-size:12px;min-width:820px}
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
</style>
<script>
(function(){
  var K='mersad_token';
  function esc(s){return String(s==null?'':s).replace(/[&<>"]/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})}
  function tok(){try{return localStorage.getItem(K)}catch(e){return null}}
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
    return '<tr>'+
      '<td><b>'+esc(d.name)+'</b><br><span class="pill">'+esc(KINDS[d.kind]||d.kind)+'</span> '+(d.active?'':'<span class="pill warn">موقوف</span>')+'</td>'+
      '<td>'+link+'</td>'+
      '<td>'+esc(MODES[d.publish_mode]||d.publish_mode)+'</td>'+
      '<td>'+(d.last_published_at?esc(dt(d.last_published_at)):'<span class="regs">لسه منشرش</span>')+'</td>'+
      '<td class="reg14"><span class="pill ok">'+num(d.published_14d)+' نشر</span> '+(d.failed_14d?('<span class="pill bad">'+num(d.failed_14d)+' فشل</span>'):'<span class="regs">مفيش فشل</span>')+'</td>'+
      '<td>'+num(d.queued)+'</td>'+
      '<td>'+err+'</td>'+
      '<td>'+(m.followers==null?'<span class="regs">غير متاح</span>':num(m.followers))+'</td>'+
      '<td>'+(m.views28==null?'<span class="regs">غير متاح</span>':num(m.views28))+'</td>'+
    '</tr>';
  }
  function draw(list){
    var body=document.getElementById('regbody');
    var sum=document.getElementById('regsum');
    if(!list||!list.length){body.innerHTML='<div class="regempty">مفيش وجهات مسجلة.</div>';sum.textContent='';return}
    var active=list.filter(function(d){return d.active}).length;
    var errs=list.filter(function(d){return d.last_error}).length;
    sum.textContent=list.length+' وجهة · '+active+' نشطة · '+errs+' عليها خطأ';
    body.innerHTML='<table class="reg"><thead><tr>'+
      '<th>الوجهة</th><th>الرابط</th><th>طريقة النشر</th><th>آخر نشر</th><th>آخر ١٤ يوم</th><th>في الطابور</th><th>آخر خطأ</th><th>متابعين</th><th>مشاهدات ٢٨</th>'+
      '</tr></thead><tbody>'+list.map(row).join('')+'</tbody></table>';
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
  load();
})();
</script>
`;
