// صفحة «لوحة القيادة» — التخطيط المعتمد من المالك (موك-أب ١٠ ديسمبر ٢٠٢٦).
// كل رقم هنا بيجي من /api/console اللي بيقرا الجداول الحقيقية. اللي مالوش بيانات مكتوب «غير متاح».
import { REGISTRY_SECTION } from './registry.js';

export const CONSOLE_HTML = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>مرصد | لوحة القيادة</title>
<style>
*{box-sizing:border-box}
:root{--bg:#060b14;--pnl:#0c1626;--pnl2:#101f36;--ln:#1c2e4c;--tx:#e9effb;--mut:#8ba1c2;--gold:#d9a93a;
--ok:#25c07a;--warn:#e8a13a;--bad:#e2493f;--blue:#2f6fe4;--vio:#7b4bd8}
html,body{margin:0;padding:0;background:var(--bg);color:var(--tx);
font-family:"Segoe UI","Tahoma",system-ui,-apple-system,sans-serif;font-size:14px}
a{color:inherit;text-decoration:none}
.top{display:flex;align-items:center;gap:12px;padding:9px 14px;background:linear-gradient(180deg,#0a1424,#0a1424f2);
border-bottom:1px solid var(--ln);position:sticky;top:0;z-index:30}
.brand{display:flex;align-items:center;gap:8px;font-weight:800;font-size:15px;white-space:nowrap}
.brand em{display:block;font-style:normal;font-size:10px;color:var(--mut);font-weight:600}
.srch{flex:1;max-width:520px;margin:0 auto;display:flex;align-items:center;gap:8px;background:#0d1a2d;
border:1px solid var(--ln);border-radius:999px;padding:7px 14px}
.srch input{flex:1;background:none;border:0;color:var(--tx);font:inherit;font-size:13px;outline:none;min-width:0}
.srch kbd{font-size:10.5px;color:var(--mut);border:1px solid var(--ln);border-radius:6px;padding:1px 5px}
.acts{display:flex;align-items:center;gap:6px}
.ib{background:#0d1a2d;border:1px solid var(--ln);color:var(--mut);width:34px;height:34px;border-radius:10px;
display:grid;place-items:center;cursor:pointer;position:relative;font-size:15px}
.ib:hover{color:var(--tx);border-color:var(--gold)}
.dot{position:absolute;top:-5px;left:-5px;background:var(--bad);color:#fff;font-size:10px;font-weight:700;
border-radius:999px;padding:1px 5px;min-width:17px;text-align:center}
.who{display:flex;align-items:center;gap:8px;padding:3px 8px;border:1px solid var(--ln);border-radius:999px;background:#0d1a2d}
.av{width:28px;height:28px;border-radius:50%;background:linear-gradient(135deg,#2f6fe4,#7b4bd8);display:grid;
place-items:center;font-size:12px;font-weight:800;color:#fff}
.who b{display:block;font-size:12px;line-height:1.2}
.who span{display:block;font-size:10px;color:var(--mut)}
.fp{display:flex;flex-direction:column;align-items:center;gap:1px;font-size:9.5px;color:var(--mut);
background:#0d1a2d;border:1px solid var(--ln);border-radius:12px;padding:4px 10px;cursor:pointer}
.fp svg{width:18px;height:18px;stroke:var(--gold);fill:none;stroke-width:1.6}
.wrap{display:grid;grid-template-columns:250px 1fr;gap:12px;padding:12px;align-items:start}
.side{background:var(--pnl);border:1px solid var(--ln);border-radius:14px;padding:8px;position:sticky;top:66px;min-width:0}
.nv{display:flex;width:100%;align-items:center;gap:9px;padding:9px 10px;border-radius:10px;font-size:13px;color:var(--mut);cursor:pointer}
.nv:hover{background:#122441;color:var(--tx)}
.nv.on{background:linear-gradient(90deg,#16305a,#12243f);color:#fff;font-weight:700;box-shadow:inset 3px 0 0 var(--gold)}
.nv i{font-style:normal;width:18px;text-align:center;opacity:.9}
.soon{margin-inline-start:auto;font-size:9.5px;background:#2a1f0e;color:var(--warn);border:1px solid #4a3a14;
border-radius:6px;padding:1px 5px;font-weight:700}
.sidefoot{border-top:1px solid var(--ln);margin-top:8px;padding:9px 6px 4px;font-size:11px;color:var(--mut)}
.tgl{display:flex;align-items:center;justify-content:space-between;background:#0d1a2d;border:1px solid var(--ln);
border-radius:10px;padding:7px 10px;margin-bottom:8px;cursor:pointer}
.sw{width:34px;height:18px;border-radius:999px;background:#1d3357;position:relative}
.sw::after{content:"";position:absolute;top:2px;right:2px;width:14px;height:14px;border-radius:50%;background:#6f87a8}
.sw.on{background:#1f5f45}.sw.on::after{right:auto;left:2px;background:var(--ok)}
.main{display:flex;flex-direction:column;gap:12px;min-width:0}
.card{background:var(--pnl);border:1px solid var(--ln);border-radius:14px;padding:11px 12px}
.ct{display:flex;align-items:center;gap:7px;font-size:13px;font-weight:700;margin:0 0 9px}
.ct .more{margin-inline-start:auto;font-size:10.5px;color:var(--mut);font-weight:600;cursor:pointer}
.kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:12px}
.kpi{border-radius:14px;padding:12px 13px;position:relative;overflow:hidden;border:1px solid var(--ln);
display:flex;align-items:center;gap:11px;min-height:96px}
.kpi .ic{width:40px;height:40px;border-radius:12px;display:grid;place-items:center;font-size:19px;background:#ffffff1a}
.kpi b{display:block;font-size:23px;line-height:1.1;letter-spacing:-.5px}
.kpi .lb{font-size:12.5px;font-weight:700;opacity:.95}
.kpi .sb{font-size:10.5px;opacity:.72;margin-top:2px}
.k1{background:linear-gradient(135deg,#3b2a72,#5a3fb0)}
.k2{background:linear-gradient(135deg,#14603f,#1e8a58)}
.k3{background:linear-gradient(135deg,#7a4a12,#b3701b)}
.k4{background:linear-gradient(135deg,#123a72,#1d5ba8)}
.na{font-size:15px!important;font-weight:800;color:#ffd9a0}
.row2{display:grid;grid-template-columns:290px 1fr 310px;gap:12px;align-items:stretch}
.row3{display:grid;grid-template-columns:1fr 1.1fr 1fr;gap:12px}
.col{display:flex;flex-direction:column;gap:12px;min-width:0}
.alerts{display:flex;flex-direction:column;gap:8px}
.al{display:flex;gap:9px;align-items:flex-start;background:#0d1a2d;border:1px solid var(--ln);border-radius:11px;padding:8px 9px}
.al .tag{width:22px;height:22px;border-radius:50%;display:grid;place-items:center;font-size:11px;font-weight:800;flex:0 0 auto}
.al .tx{font-size:12px;font-weight:700;line-height:1.35}
.al .mt{font-size:10px;color:var(--mut);margin-top:2px}
.s-urgent{background:#3a1410;color:#ff8b7f;border:1px solid #6b241c}
.s-imp{background:#3a2a0c;color:#ffcb6b;border:1px solid #6b4c14}
.s-norm{background:#0f2a4a;color:#7fb4ff;border:1px solid #1d4a7a}
.s-low{background:#12243f;color:#9db2d0;border:1px solid #26405f}
.map{position:relative;min-height:262px;border-radius:12px;overflow:hidden;border:1px solid var(--ln);
background:radial-gradient(120% 90% at 30% 20%,#0d2540 0,#071322 60%,#050d18 100%)}
.grid-bg{position:absolute;inset:0;background-image:linear-gradient(#ffffff08 1px,transparent 1px),
linear-gradient(90deg,#ffffff08 1px,transparent 1px);background-size:34px 34px}
.mapc{position:absolute;inset:0;display:grid;place-items:center;text-align:center;padding:18px}
.mapc .big{font-size:17px;font-weight:800;color:#ffd9a0;margin-bottom:6px}
.mapc .why{font-size:11.5px;color:var(--mut);max-width:330px;line-height:1.6}
.legend{position:absolute;bottom:8px;inset-inline-start:8px;display:flex;gap:10px;font-size:10px;color:var(--mut);
background:#050d1899;border:1px solid var(--ln);border-radius:8px;padding:3px 8px}
.legend i{width:7px;height:7px;border-radius:50%;display:inline-block;margin-inline-end:3px}
.chart{width:100%;height:132px;display:block}
.chlg{display:flex;gap:10px;flex-wrap:wrap;font-size:10px;color:var(--mut);margin-top:4px}
.chlg i{width:8px;height:8px;border-radius:2px;display:inline-block;margin-inline-end:3px}
.topics{display:flex;flex-direction:column;gap:9px}
.tp{display:flex;gap:8px;align-items:center;font-size:11.5px}
.tp .nm{width:96px;flex:0 0 auto;font-weight:700}
.bar{flex:1;height:7px;border-radius:999px;background:#16283f;overflow:hidden}
.bar i{display:block;height:100%;border-radius:999px}
.tp .pc{width:38px;text-align:left;font-weight:800;font-size:11px}
.tools{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
.tl{display:flex;flex-direction:column;align-items:center;gap:5px;background:#0d1a2d;border:1px solid var(--ln);
border-radius:11px;padding:9px 4px;font-size:10.5px;text-align:center;cursor:pointer;color:var(--tx)}
.tl:hover{border-color:var(--gold)}
.tl i{font-style:normal;font-size:15px}
.tl .off{font-size:9px;color:var(--warn)}
.ring{width:104px;height:104px;border-radius:50%;display:grid;place-items:center;position:relative;margin:0 auto 6px}
.ring .in{width:80px;height:80px;border-radius:50%;background:var(--pnl);display:grid;place-items:center;
font-size:19px;font-weight:800}
.lv{display:flex;justify-content:space-between;font-size:11.5px;padding:5px 0;border-bottom:1px dashed #16283f}
.lv:last-child{border:0}
.btn{display:block;text-align:center;background:#12243f;border:1px solid var(--ln);border-radius:9px;
padding:7px;font-size:11.5px;font-weight:700;color:var(--tx);margin-top:8px}
.btn:hover{border-color:var(--gold)}
.kb{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
.kbc{background:#0d1a2d;border:1px solid var(--ln);border-radius:11px;padding:9px 6px;text-align:center}
.kbc b{display:block;font-size:17px}
.kbc span{font-size:10px;color:var(--mut);display:block;margin-top:3px;line-height:1.3}
.kbc.na b{font-size:12px;color:#ffd9a0}
.empty{font-size:11.5px;color:var(--mut);text-align:center;padding:14px 6px;line-height:1.6}
.warnbox{background:#2a1f0e;border:1px solid #4a3a14;color:#ffcb6b;border-radius:10px;padding:8px 10px;
font-size:11.5px;margin-top:8px;line-height:1.55}
.sk{background:linear-gradient(90deg,#101f36,#16283f,#101f36);background-size:200% 100%;animation:sk 1.2s infinite}
@keyframes sk{to{background-position:-200% 0}}
@media(max-width:1180px){.row2{grid-template-columns:1fr}.row3{grid-template-columns:1fr}.map{min-height:230px}}
@media(max-width:1000px){.wrap{grid-template-columns:1fr}.side{position:static;order:2}.kpis{grid-template-columns:repeat(2,1fr)}}
@media(max-width:640px){.top{flex-wrap:wrap;gap:8px}.srch{order:3;max-width:none;width:100%}.who b,.who span{display:none}
.kpis{grid-template-columns:1fr}.tools{grid-template-columns:repeat(2,1fr)}.brand em{display:none}}
@media(max-width:400px){.kpi b{font-size:20px}.fp{display:none}}
</style></head><body>
<div class="top">
<button class="ib" id="mnav" title="القائمة" aria-label="القائمة">☰</button>
<div class="brand"><svg viewBox="0 0 28 28" width="24" height="24" aria-hidden="true"><g fill="none" stroke="#d9a93a" stroke-width="1.6"><circle cx="14" cy="14" r="10" opacity=".55"/><circle cx="14" cy="14" r="6" opacity=".85"/></g><circle cx="14" cy="14" r="1.9" fill="#d9a93a"/></svg>
<span>مرصد<em>منظومة الاستخبارات الإعلامية</em></span></div>
<form class="srch" id="sf" role="search"><span aria-hidden="true">⌕</span>
<input id="sq" placeholder="ابحث في مرصد…" aria-label="بحث شامل"><kbd>Ctrl + K</kbd></form>
<div class="acts">
<button class="fp" id="fp" title="الدخول بالبصمة"><svg viewBox="0 0 24 24"><path d="M12 3a7 7 0 0 0-7 7v3a9 9 0 0 0 2 5.5"/><path d="M12 7a3 3 0 0 0-3 3v3a7 7 0 0 0 2 4.5"/><path d="M12 11v2a5 5 0 0 0 1 3"/><path d="M19 10a7 7 0 0 0-7-7"/><path d="M19 13v2a7 7 0 0 1-2 4.5"/></svg>دخول بالبصمة</button>
<div class="who"><div class="av" id="ini">؟</div><div><b id="unm">—</b><span id="url">—</span></div></div>
<button class="ib" id="msg" title="الرسائل">✉</button>
<button class="ib" id="set" title="الإعدادات">⚙</button>
<button class="ib" id="bell" title="الإشعارات">🔔<i class="dot" id="bellc" style="display:none">0</i></button>
</div></div>
<div class="wrap">
<aside class="side" id="side"><div id="nav"></div>
<div class="sidefoot"><div class="tgl" id="dm"><span>الوضع الليلي</span><span class="sw on" id="sw"></span></div>
<div>مرصد v3.0.0 · <span id="ver">—</span></div></div></aside>
<main class="main" id="app"></main>
${REGISTRY_SECTION}
</div>
<script>
var TK='mersad_token';
function el(id){return document.getElementById(id)}
function esc(s){return String(s==null?'':s).replace(/[&<>"]/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})}
function num(n){if(n==null||isNaN(n))return null;n=Number(n);
 if(n>=1e6)return (n/1e6).toFixed(n>=1e7?0:1)+'M';
 if(n>=1e3)return (n/1e3).toFixed(n>=1e4?0:1)+'K';
 return String(n)}
function money(n){return n==null?null:Number(n).toLocaleString('en-US')}
function pct(v){return v==null?null:(v>0?'+':'')+Math.round(v*10)/10+'%'}
function hm(iso){if(!iso)return '';var d=new Date(iso);if(isNaN(d))return '';
 try{return d.toLocaleTimeString('ar-EG',{hour:'2-digit',minute:'2-digit'})}catch(e){return ''}}
var D=null;
function tok(){return localStorage.getItem(TK)}
function fail(t){el('app').innerHTML='<div class="card"><div class="empty">'+t+'</div></div>'}
function load(){
 var t=tok();
 if(!t){fail('محتاج تدخل الأول. <a href="/login" style="color:#d9a93a">صفحة الدخول</a>');return}
 fetch('/api/console',{headers:{authorization:'Bearer '+t}}).then(function(r){
  return r.json().catch(function(){return {}}).then(function(j){
   if(r.status===401){fail('الجلسة انتهت. <a href="/login" style="color:#d9a93a">ادخل من جديد</a>');return null}
   if(!r.ok)throw new Error(j.error||('HTTP '+r.status));return j})})
 .then(function(j){if(!j)return;D=j;draw()})
 .catch(function(e){fail('تعذر تحميل البيانات: '+esc(e.message))})}
function draw(){
 var u=D.user||{};
 el('unm').textContent='أهلاً بك، '+(u.name||'—');
 el('url').textContent=(u.role==='owner'?'المالك':'محرر');
 el('ini').textContent=(u.name||'م').trim().charAt(0);
 el('ver').textContent=(D.at||'').slice(0,10);
 if(D.alerts&&D.alerts.count){el('bellc').style.display='';el('bellc').textContent=D.alerts.count}
 nav();kpis();alerts()}
function nav(){
 el('nav').innerHTML=(D.modules||[]).map(function(m){
  var cls='nv'+(m.k==='home'?' on':'');
  var tail=m.soon?'<span class="soon">قريبًا</span>':'';
  var href=m.href||'#';
  return '<a class="'+cls+'" href="'+esc(href)+'"'+(m.soon?' data-soon="1"':'')+'><i>'+esc(m.icon||'•')+'</i><span>'+esc(m.label)+'</span>'+tail+'</a>'}).join('');
 Array.prototype.forEach.call(el('nav').querySelectorAll('[data-soon]'),function(a){a.addEventListener('click',function(e){e.preventDefault();
  alert('الوحدة دي لسه مش موجودة في المنصة، ومسجلة «قريبًا». مش هتفتح صفحة فاضية بتدّعي إنها شغالة.')})})}
function kpiCard(k,i){
 var cls='k'+(i+1), v=k.text!=null?esc(k.text):num(k.value);
 var main=v==null?'<b class="na">غير متاح</b>':'<b>'+esc(v)+'</b>';
 var sub=k.sub?('<div class="sb">'+esc(k.sub)+'</div>'):'';
 return '<div class="kpi '+cls+'"><div class="ic">'+esc(k.icon||'')+'</div><div><div class="lb">'+esc(k.label)+'</div>'+main+sub+'</div></div>'}
function kpis(){el('app').insertAdjacentHTML('beforeend','<div class="kpis">'+(D.kpis||[]).map(kpiCard).join('')+'</div>')}
function alerts(){
 var a=D.alerts||{};
 var rows=(a.items||[]).map(function(x){
  return '<div class="al"><div class="tag s-'+esc(x.sev)+'">'+esc(x.badge||'!')+'</div><div><div class="tx">'+esc(x.title)+'</div><div class="mt">'+esc(hm(x.at))+(x.note?' · '+esc(x.note):'')+'</div></div></div>'}).join('');
 if(!rows)rows='<div class="empty">'+(a.note||'مفيش تنبيهات مسجّلة في القاعدة.')+'</div>';
 var ac='<div class="card"><div class="ct">التنبيهات العاجلة <span class="more">'+(a.count?'عرض الكل':'')+'</span></div><div class="alerts">'+rows+'</div></div>';
 var mc=mapCard(D.map||{});
 var t=D.trends||{};
 var tc='<div class="card"><div class="ct">تحليل الاتجاهات <span class="more">'+(t.delta_pct!=null?pct(t.delta_pct):'')+'</span></div>'+spark(t)+'<div class="chlg"><span><i style="background:#25c07a"></i>مشاهدات</span><span><i style="background:#2f6fe4"></i>تفاعل</span><span><i style="background:#e2493f"></i>تعليقات</span></div></div>';
 el('app').insertAdjacentHTML('beforeend','<div class="row2">'+ac+mc+'<div class="col">'+tc+topicsHTML()+'</div></div>');
 toolsRow()}
function spark(t){
 var s=t.series||[];
 if(!s.length)return '<div class="empty">'+(t.note||'غير متاح: مفيش سلسلة زمنية كفاية.')+'</div>';
 var W=300,H=132,P=6,keys=['views','inter','comments'];
 var max=1;s.forEach(function(p){keys.forEach(function(k){max=Math.max(max,Number(p[k])||0)})});
 var cols=['#25c07a','#2f6fe4','#e2493f'];
 var paths=keys.map(function(k,ki){
  var d=s.map(function(p,i){
   var x=P+i*((W-2*P)/Math.max(1,s.length-1));
   var y=H-P-((Number(p[k])||0)/max)*(H-2*P);
   return (i?'L':'M')+x.toFixed(1)+' '+y.toFixed(1)}).join(' ');
  return '<path d="'+d+'" fill="none" stroke="'+cols[ki]+'" stroke-width="2" stroke-linejoin="round"/>'}).join('');
 var grid='';for(var g=0;g<4;g++){var y=P+g*((H-2*P)/3);grid+='<line x1="'+P+'" y1="'+y+'" x2="'+(W-P)+'" y2="'+y+'" stroke="#ffffff10"/>'}
 return '<svg class="chart" viewBox="0 0 '+W+' '+H+'" preserveAspectRatio="none">'+grid+paths+'</svg>'}
function mapCard(m){
 var head='<div class="ct">الخريطة التفاعلية للأحداث <span class="more">&#8853;</span></div>';
 var pts=(m.points||[]);
 if(!m.available){
  return '<div class="card">'+head+'<div class="map"><div class="grid-bg"></div><div class="mapc"><div><div class="big">غير متاح</div><div class="why">'+esc(m.reason||'مفيش بيانات جغرافية.')+'</div></div></div></div></div>';
 }
 var LON0=24.6,LON1=36.9,LAT0=22.0,LAT1=31.8;
 var W=100,H=100;
 var mx=Math.max.apply(null,pts.map(function(p){return p.n}));
 // تجميع النقاط المتلاصقة في مجموعة واحدة عشان التسميات ما تتراكبش
 var raw=pts.map(function(p){
  var x=(p.lon-LON0)/(LON1-LON0)*W, y=(1-(p.lat-LAT0)/(LAT1-LAT0))*H;
  return {p:p,x:x,y:y,kind:p.kind}});
 var parent=raw.map(function(_,i){return i});
 function find(i){while(parent[i]!==i){parent[i]=parent[parent[i]];i=parent[i]}return i}
 for(var i=0;i<raw.length;i++)for(var j=i+1;j<raw.length;j++){
  var dx=raw[i].x-raw[j].x,dy=raw[i].y-raw[j].y;
  if(Math.sqrt(dx*dx+dy*dy)<6.0){var a=find(i),b=find(j);if(a!==b)parent[b]=a}}
 var groups={};
 raw.forEach(function(o,i){var k=find(i);(groups[k]=groups[k]||[]).push(o)});
 var lay=Object.keys(groups).map(function(k){
  var g=groups[k], n=0, sx=0, sy=0, gov=false;
  g.forEach(function(o){n+=o.p.n;sx+=o.x*o.p.n;sy+=o.y*o.p.n;if(o.p.kind==='محافظة')gov=true});
  var names=g.map(function(o){return o.p.name}).sort(function(a,b){return 0});
  var lbl=names.length<=3?names.join('، '):names.slice(0,2).join('، ')+' +'+(names.length-2);
  return {x:sx/n,y:sy/n,n:n,kind:gov?'محافظة':'مدينة',label:lbl+' · '+n,r:1.6+5.2*Math.sqrt(n/mx)}})
  .sort(function(a,b){return a.y-b.y||a.x-b.x});
 // تسمية أعلى 12 مجموعة بالعدد بس؛ الباقي نقطة بدون نص عشان الخريطة ما تزدحمش
 var labelTop=lay.slice().sort(function(a,b){return b.n-a.n}).slice(0,12).map(function(o){return o.x+'|'+o.y});
 var placed=[];
 lay.forEach(function(o){
  if(labelTop.indexOf(o.x+'|'+o.y)<0){o.ly=null;return}
  var w=Math.max(6,(o.label.length+1.6)*1.6);
  var cand=[o.y-o.r-1.4, o.y+o.r+2.9];
  var offs=[0,w*0.55,-w*0.55,w*1.05,-w*1.05];
  for(var s=0;s<12;s++){var dy=s*3.9;for(var k=0;k<cand.length;k++){for(var m=0;m<offs.length;m++){
   var lx=Math.max(w/2+1,Math.min(99-w/2,o.x+offs[m]));
   var ly=Math.max(3.4,Math.min(96,cand[k]+(k?-dy:dy)));
   var clash=placed.some(function(q){return Math.abs(q.x-lx)<(q.w+w)/2+2.6&&Math.abs(q.y-ly)<3.7});
   if(!clash){o.lx=lx;o.ly=ly;o.w=w;placed.push({x:lx,y:ly,w:w});return}
  }}}
  o.lx=o.x;o.ly=Math.max(3.4,Math.min(96,o.y-o.r-1.4));o.w=w;placed.push({x:o.x,y:o.ly,w:w})});
 var svg=lay.map(function(o){
  var c=o.kind==='محافظة'?'#2f6fe4':'#e8a13a';
  if(o.ly==null)return '<circle cx="'+o.x.toFixed(2)+'" cy="'+o.y.toFixed(2)+'" r="'+o.r.toFixed(2)+'" fill="'+c+'" fill-opacity=".5" stroke="'+c+'" stroke-width=".4"><title>'+esc(o.label)+'</title></circle>';
  var lx=o.lx==null?o.x:o.lx;
  var line=(Math.abs(o.ly-(o.y-o.r))>1||Math.abs(lx-o.x)>0.5)?'<line x1="'+o.x.toFixed(2)+'" y1="'+(o.y-(o.ly<o.y?o.r:0)-0.6).toFixed(2)+'" x2="'+lx.toFixed(2)+'" y2="'+(o.ly+(o.ly<o.y?1.1:-0.6)).toFixed(2)+'" stroke="'+c+'" stroke-width=".3" stroke-opacity=".7"/>':'';
  return '<circle cx="'+o.x.toFixed(2)+'" cy="'+o.y.toFixed(2)+'" r="'+o.r.toFixed(2)+'" fill="'+c+'" fill-opacity=".55" stroke="'+c+'" stroke-width=".5"/>'+line+
         '<text x="'+lx.toFixed(2)+'" y="'+o.ly.toFixed(2)+'" font-size="3" fill="#e9effb" text-anchor="middle" style="paint-order:stroke;stroke:#0b1424;stroke-width:.6">'+esc(o.label)+'</text>'}).join('');
 var tag='موسّم: '+(m.tagged==null?'—':m.tagged)+' من '+(m.total==null?'—':m.total)+' خبر · غير موسّم: '+(m.total!=null&&m.tagged!=null?(m.total-m.tagged):'—');
 return '<div class="card">'+head+'<div class="map" style="min-height:262px"><div class="grid-bg"></div>'+
  '<svg viewBox="0 0 100 100" preserveAspectRatio="none" style="position:absolute;inset:0;width:100%;height:100%">'+svg+'</svg>'+
  '<div class="legend"><span><i style="background:#2f6fe4"></i>محافظة</span><span><i style="background:#e8a13a"></i>مدينة</span><span>'+esc(tag)+'</span></div></div></div>'}
function topicsHTML(){
 var ts=D.topics||[];
 var rows=ts.map(function(t,i){
  var c=['#25c07a','#2f6fe4','#e8a13a'][i%3];
  return '<div class="tp"><span class="nm">'+esc(t.title)+'</span><span class="bar"><i style="width:'+Math.max(2,Math.round(t.pct))+'%;background:'+c+'"></i></span><span class="pc">'+t.pct.toFixed(1)+'%</span></div>'}).join('');
 if(!rows)rows='<div class="empty">غير متاح: مفيش موضوعات متجمّعة.</div>';
 return '<div class="card"><div class="ct">أهم الموضوعات <span class="more">◈</span></div><div class="topics">'+rows+'</div></div>'}
function toolsRow(){
 var tl=(D.tools||[]).map(function(x){
  return '<div class="tl" data-tool="'+esc(x.k)+'" data-mode="'+esc(x.mode||'')+'" data-href="'+esc(x.href||'')+'"><i>'+esc(x.icon||'✦')+'</i><span>'+esc(x.label)+'</span>'+(x.off?'<span class="off">'+esc(x.off)+'</span>':'')+'</div>'}).join('');
 var a='<div class="card"><div class="ct">أدوات الذكاء الاصطناعي <span class="more">AI</span></div><div class="tools">'+tl+'</div></div>';
 var r=D.report||{};
 var ring=r.ready==null?'<div class="empty">غير متاح</div>':
  '<div class="ring" style="background:conic-gradient(#25c07a '+(r.ready*3.6)+'deg,#16283f 0)"><div class="in">'+Math.round(r.ready)+'%</div></div>';
 var lv=(r.levels||[]).map(function(l){return '<div class="lv"><span>'+esc(l.label)+'</span><b>'+(l.value==null?'غير متاح':esc(num(l.value)))+'</b></div>'}).join('');
 var b='<div class="card"><div class="ct">التقارير والإحصائيات <span class="more">▤</span></div>'+ring+
  '<div style="font-size:11px;color:#8ba1c2;text-align:center;margin-bottom:7px">'+esc(r.label||'')+'</div>'+lv+
  '<a class="btn" href="#" data-nav="/#/numbers">عرض التقرير التفصيلي ←</a></div>';
 var kb=(D.knowledge||[]).map(function(k){
  return '<div class="kbc'+(k.value==null?' na':'')+'"><b>'+(k.value==null?'غير متاح':esc(num(k.value)))+'</b><span>'+esc(k.label)+'</span></div>'}).join('');
 var c='<div class="card"><div class="ct">بنك المعلومات <span class="more">▦</span></div><div class="kb">'+kb+'</div>'+
  '<a class="btn" href="#" data-nav="/#/search">ابحث في الأرشيف ←</a></div>';
 el('app').insertAdjacentHTML('beforeend','<div class="row3">'+a+b+c+'</div>')}
function wire(){
 el('sf').addEventListener('submit',function(e){e.preventDefault();var v=el('sq').value.trim();
  if(v)location.href='/#/search/'+encodeURIComponent(v)});
 document.addEventListener('click',function(e){
  var n=e.target.closest('[data-nav]');if(n){e.preventDefault();location.href=n.getAttribute('data-nav');return}
  var t=e.target.closest('[data-tool]');if(t){var k=t.getAttribute('data-tool'),m=t.getAttribute('data-mode'),h=t.getAttribute('data-href');
   if(h){location.href=h;return}
   if(!m){alert('الأداة دي لسه مش مربوطة بمحرّك. مش هعمل نتيجة وهمية.');return}
   var text=prompt('الصق نص الخبر:');if(!text)return;
   fetch('/api/ai/assist',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+tok()},
    body:JSON.stringify({mode:m,text:text})}).then(function(r){return r.json().then(function(j){return {ok:r.ok,j:j}})})
    .then(function(o){if(!o.ok||o.j.ok===false){alert('غير متاح: '+(o.j.reason||o.j.error||'الخدمة مش مضبوطة'));return}
     alert((o.j.items||[]).join(' · ')||o.j.summary||'مفيش نتيجة')}).catch(function(err){alert('فشل الطلب: '+err.message)})}});
 el('fp').addEventListener('click',function(){alert('الدخول بالبصمة مش متاح: المنصة بتدخل بلينك مباشر بس.')});
 el('msg').addEventListener('click',function(){alert('الرسائل الداخلية مش موجودة في المنصة بعد.')});
 el('bell').addEventListener('click',function(){location.href='/#/content'});
 el('set').addEventListener('click',function(){location.href='/#/settings'});
 el('mnav').addEventListener('click',function(){var s=el('side');s.style.display=(s.style.display==='none'?'':'none')});
 el('dm').addEventListener('click',function(){var s=el('sw');s.classList.toggle('on');document.documentElement.style.filter=s.classList.contains('on')?'':'invert(1) hue-rotate(180deg)'});
 document.addEventListener('keydown',function(e){if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();el('sq').focus()}})}
wire();load();
</script>
</body></html>`;
