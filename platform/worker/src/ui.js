// مركز القيادة: تطبيق واحد يقرأ من قاعدة البيانات، كل تبويب يعمل، وكل صف يفتح،
// وكل زر إما يغيّر شيئاً فعلاً أو يقول بالعربية لماذا لا يستطيع.
// (لا backticks داخل هذا النص: القالب نفسه محاط بـ String.raw.)
export const PAGE = String.raw`<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#0a1428"><title>مركز القيادة الإعلامي</title>
<style>
:root{--gold:#d9a93a;--navy:#0a1428;--card:#12203d;--card2:#0f1c36;--ln:#243a66;--tx:#eef1fa;--mut:#9aa8c6;--ok:#4cc38a;--bad:#ff8a8a;--warn:#e8c26a}
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
html,body{margin:0;padding:0}
html{scroll-padding-top:var(--hhn,120px)}
body{background:radial-gradient(120% 60% at 50% 0,#14305f 0,#0a1428 60%);color:var(--tx);
font-family:"IBM Plex Sans Arabic","Noto Sans Arabic",system-ui,-apple-system,sans-serif;min-height:100vh;font-size:15px;line-height:1.6}
header{position:sticky;top:0;z-index:20;background:rgba(10,20,40,.97);backdrop-filter:blur(8px);
border-bottom:1px solid var(--ln);padding:9px 14px 7px;display:flex;align-items:center;gap:10px}
.brand{font-weight:700;font-size:16px}.brand span{color:var(--gold)}
.who{margin-inline-start:auto;font-size:12px;color:var(--mut)}
.who b{color:var(--gold);font-weight:600}
/* الشل: سايدبار يمين + شريط علوي */
.shell{display:flex;align-items:flex-start;min-height:100vh}
#side{width:242px;flex:0 0 242px;position:sticky;top:0;height:100vh;overflow-y:auto;background:#0b1a30;
border-inline-end:1px solid var(--ln);display:flex;flex-direction:column;padding:12px 8px 10px;z-index:30}
.wrap{flex:1;min-width:0}
nav{background:transparent;border:0;padding:0;position:static}
.navgrid{display:block}
.navsec{font-size:9.5px;color:#5a6d8c;padding:13px 10px 3px;letter-spacing:.6px;font-weight:400;text-transform:none}
nav button{display:flex;align-items:center;gap:9px;width:100%;background:transparent;color:#c6d2e8;
border:0;border-inline-end:3px solid transparent;border-radius:10px;padding:7px 9px;font:inherit;
font-size:13px;line-height:1.3;text-align:start;cursor:pointer;min-height:38px;white-space:nowrap}
nav button:hover{background:#12243f}
nav button.on{background:var(--gold);color:#0b1426;border-inline-end-color:#f6e0a4;font-weight:700}
.nico{display:block;flex:0 0 20px}
nav button .nico svg{width:20px;height:20px;display:block}
.nlbl{display:block;font-size:13px;max-width:none;word-break:normal;overflow:hidden;text-overflow:ellipsis}
.logocard{margin-top:auto;border:1px solid var(--ln);border-radius:12px;padding:9px 10px;display:flex;align-items:center;gap:9px;background:#0e1d33}
.logocard b{display:block;font-size:14px;color:var(--gold);line-height:1.2}
.logocard em{font-style:normal;font-size:10px;color:#8aa0bf;letter-spacing:1.6px}
header{position:sticky;top:0;z-index:20;background:rgba(10,20,40,.97);backdrop-filter:blur(8px);
border-bottom:1px solid var(--ln);padding:8px 14px;display:flex;align-items:center;gap:10px}
.brand{display:flex;align-items:center;gap:8px;font-weight:700;font-size:15px;min-width:0;flex:1 1 auto;overflow:hidden}
.brand>span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;display:block}
.brand svg{flex:0 0 22px}
.topr{flex:0 0 auto}
.brand em{display:block;font-style:normal;font-weight:400;font-size:10.5px;color:var(--mut)}
.topr{margin-inline-start:auto;display:flex;align-items:center;gap:8px}
.icobtn{position:relative;width:34px;height:34px;border-radius:50%;background:#12243f;border:1px solid var(--ln);
color:var(--gold);display:grid;place-items:center;cursor:pointer;font:inherit;padding:0}
.icobtn svg{width:17px;height:17px}
.bcount{position:absolute;top:-3px;inset-inline-start:-3px;min-width:16px;height:16px;border-radius:99px;
background:var(--bad);color:#0b1426;font-size:9.5px;font-weight:700;display:grid;place-items:center;padding:0 3px;font-style:normal}
.who{display:flex;align-items:center;gap:7px;font-size:11.5px;color:var(--mut);margin:0;line-height:1.25}
.who b{color:var(--gold);font-weight:600;font-size:12px}
.avmini{width:30px;height:30px;flex:0 0 30px;border-radius:50%;background:#1c3358;color:var(--gold);
display:grid;place-items:center;font-weight:700;font-size:13px;border:1px solid #2f4c7d;overflow:hidden}
.avmini img{width:100%;height:100%;object-fit:cover}
.menu{display:none}
.bd{display:none}
@media (max-width:900px){
 #side{position:fixed;top:0;bottom:0;inset-inline-start:0;width:242px;max-width:82vw;height:100vh;
  transform:translateX(105%);transition:transform .22s;box-shadow:-8px 0 30px rgba(0,0,0,.5);visibility:hidden}
 body.open #side{transform:none;visibility:visible}
 body.open #side{transform:none}
 body.open .bd{display:block;position:fixed;inset:0;background:rgba(3,8,18,.6);z-index:25}
 .menu{display:grid;place-items:center;width:34px;height:34px;border-radius:10px;background:#12243f;
  border:1px solid var(--ln);color:var(--gold);cursor:pointer;font-size:16px;padding:0}
 main{padding:12px 10px 80px}
}
@media (max-width:420px){.kpis{grid-template-columns:1fr}}
@media (max-width:560px){.who .txt{display:none}}
@media (max-width:430px){.brand em{display:none}.brand{font-size:14px}header{padding:7px 10px;gap:8px}.topr{gap:6px}}
/* وضع نهاري */
body.light{--card:#ffffff;--card2:#f6f8fd;--ln:#dbe3f0;--tx:#12203d;--mut:#5a6b88;background:linear-gradient(#eef2fa,#f8fafd)}
body.light header{background:rgba(255,255,255,.97)}
body.light #side{background:#fff}
body.light nav button{color:#3b4c68}
body.light nav button:hover{background:#eef2fa}
body.light nav button.on{background:var(--gold);color:#0b1426}
body.light .kpi,body.light .stat div,body.light .logocard{background:#f6f8fd;border-color:#dbe3f0}
body.light .kpi .t{color:#5a6b88}
body.light .kpi b{color:#a27a12}
body.light .icobtn{background:#eef2fa}
body.light .avmini{background:#eef2fa;color:#a27a12;border-color:#dbe3f0}
body.light input,body.light textarea,body.light select{background:#fff;color:#12203d}
body.light .row{background:#f6f8fd}
main{padding:12px 12px 90px;max-width:980px;margin:0 auto}
.card{background:var(--card);border:1px solid var(--ln);border-radius:14px;padding:13px;margin:0 0 10px}
.card h3{margin:0 0 4px;font-size:15px}
.sub{color:var(--mut);font-size:12.5px}
.row{display:block;width:100%;text-align:start;background:var(--card2);border:1px solid var(--ln);
border-radius:12px;padding:11px 12px;margin:0 0 8px;color:var(--tx);font:inherit;cursor:pointer;min-height:56px}
.row:active{border-color:var(--gold)}
.row .t{font-size:14px;font-weight:600;display:block;margin-bottom:3px}
.row .m{font-size:12px;color:var(--mut);display:flex;flex-wrap:wrap;gap:6px;align-items:center}
/* الشيب لافتة نص، مش زرار: مفيش إطار ولا شكل حبة الدوا اللي بيستدعي دوسة */
.chip{display:inline-block;border-radius:6px;padding:0 6px;font-size:11px;border:0;background:rgba(154,168,198,.14);color:var(--mut);cursor:default}
.chip.g{color:var(--gold);background:rgba(217,169,58,.16)}
.chip.ok{color:var(--ok);background:rgba(76,195,138,.15)}
.chip.bad{color:var(--bad);background:rgba(255,138,138,.16)}
.chip.warn{color:var(--warn);background:rgba(232,194,106,.16)}
/* زرار رقمي حقيقي: ده الوحيد اللي شكله زرار لأنه بيفتح حاجة فعلاً */
.chipbtn{display:inline-flex;align-items:center;gap:5px;border-radius:99px;padding:6px 11px;font:inherit;font-size:12px;
border:1px solid var(--ln);background:var(--card2);color:var(--tx);cursor:pointer;min-height:34px}
.chipbtn:active{border-color:var(--gold)}
.chipbtn::after{content:'\203A';color:var(--gold);font-weight:700;font-size:15px;line-height:1}
.chipbtn.warn{border-color:#6b5a2f;color:var(--warn)}
.chipbtn.ok{border-color:#2f6b52;color:var(--ok)}
.chipbtn[aria-expanded="true"]{border-color:var(--gold);background:#1b2b4c}
.chipbtn[aria-expanded="true"]::after{content:'\00D7'}
.radarico{color:inherit}
.radarico svg{display:block}
.radarico .sweep{transform-box:view-box;transform-origin:center;animation:radarsweep 2.8s linear infinite}
@keyframes radarsweep{from{transform:rotate(0deg)}to{transform:rotate(360deg)}}
@media (prefers-reduced-motion: reduce){.radarico .sweep{animation:none}}
.nico{display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;margin-inline-end:6px;color:currentColor;flex:0 0 auto}
.nico svg{display:block}
nav button.on .nico{opacity:1}
nav button.on .radarico{color:inherit}
.wkh{color:var(--gold);font-size:12.5px;font-weight:700;margin:12px 0 6px}
#wkpanel:not(:empty){border-top:1px solid var(--ln);margin-top:10px}
#wkpanel .row{margin:0 0 6px}
button.act{background:var(--gold);color:#0b1426;border:1px solid var(--gold);border-radius:10px;padding:11px 14px;font:700 14px inherit;cursor:pointer;min-height:44px}
button.ghost{background:transparent;color:var(--tx);border:1px solid var(--ln);border-radius:10px;padding:10px 13px;font:inherit;font-size:13.5px;cursor:pointer;min-height:44px}
button.act:disabled,button.ghost:disabled{opacity:.45;cursor:not-allowed}
.btns{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}
input,textarea,select{width:100%;background:#0d1b33;color:var(--tx);border:1px solid var(--ln);border-radius:10px;padding:11px;font:inherit;font-size:14px}
textarea{min-height:180px;resize:vertical;line-height:1.8}
label{display:block;font-size:12.5px;color:var(--mut);margin:10px 0 5px}
.err{color:var(--bad);font-size:13px;margin-top:8px}
.empty{text-align:center;color:var(--mut);padding:22px 10px;font-size:13.5px}
details.card>summary{cursor:pointer;font-weight:700;list-style:none;display:flex;justify-content:space-between;align-items:center;gap:8px}
details.card>summary::-webkit-details-marker{display:none}
details.card>summary::after{content:'+';color:var(--gold);font-size:19px;line-height:1}
details.card[open]>summary::after{content:'\2013'}
details.card[open]>summary{margin-bottom:9px;border-bottom:1px solid var(--ln);padding-bottom:8px}
.it{border:1px solid var(--ln);border-radius:11px;padding:10px;margin:8px 0;background:var(--card2)}
.spark{width:100%;height:56px;display:block;margin:8px 0 2px}
.it:first-of-type{margin-top:10px}
.stat{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin:0 0 10px}
.stat div{background:#0f1e39;border:0;border-radius:12px;padding:10px 12px;cursor:default}
.stat b{display:block;font-size:21px;color:var(--gold)}
.stat span{font-size:11.5px;color:var(--mut)}
.sec{color:var(--gold);font-size:13px;font-weight:700;margin:16px 0 8px}
.kv{display:grid;grid-template-columns:auto 1fr;gap:4px 10px;font-size:13px;margin:6px 0}
.kv b{color:var(--mut);font-weight:500}
.tx{white-space:pre-wrap;font-size:13.5px;line-height:1.9;background:#0d1b33;border:1px solid var(--ln);border-radius:10px;padding:11px;max-height:320px;overflow:auto}
a{color:var(--gold);text-decoration:none;word-break:break-all}
.big{font-size:26px;color:var(--gold);font-weight:700}
.toast{position:fixed;inset-inline:14px;bottom:16px;z-index:50;background:#16345f;border:1px solid var(--gold);color:var(--tx);
border-radius:12px;padding:11px 14px;font-size:13.5px;opacity:0;transform:translateY(12px);transition:.18s;pointer-events:none;max-width:560px;margin:0 auto}
.toast.show{opacity:1;transform:none}
.toast.bad{background:#3a1d22;border-color:var(--bad)}
.spin{width:26px;height:26px;border:3px solid var(--ln);border-top-color:var(--gold);border-radius:50%;animation:s 1s linear infinite;margin:26px auto}
@keyframes s{to{transform:rotate(360deg)}}
.cards{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
@media(max-width:520px){.cards{grid-template-columns:1fr}}
.acc{display:flex;align-items:center;gap:10px}
.av{width:42px;height:42px;flex:0 0 42px;border-radius:50%;display:grid;place-items:center;background:#1c3358;color:var(--gold);font-weight:800;font-size:18px;border:1px solid #2f4c7d;position:relative;overflow:hidden}
.av img{position:relative;z-index:2;width:100%;height:100%;object-fit:cover;border-radius:50%;display:block;background:#1c3358}
.av .avl{position:absolute;inset:0;display:grid;place-items:center;z-index:1}
.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(148px,1fr));gap:10px;margin-bottom:12px}
.kpi{background:#0e1d33;border:1px solid #1c3358;border-radius:14px;padding:12px 14px;display:flex;flex-direction:column;gap:3px;min-width:0}
.kpi b{font-size:25px;color:var(--gold);font-weight:800;line-height:1.15;word-break:break-word}
.kpi b.na{font-size:15px;color:#8aa0bf}
.kpi .t{font-size:12px;color:#9fb3d1}
.kpi .s{font-size:11px;color:#6f86a8;line-height:1.5}
.kpi .dl{font-size:11px;color:#8aa0bf}
.kpi .dl.up{color:var(--ok)}
.kpi .dl.down{color:var(--bad)}
.cover{width:100%;height:118px;object-fit:cover;border-radius:12px;display:block;margin-bottom:8px;background:#1c3358}
.kpifoot{font-size:11px;color:#6f86a8;margin:-6px 0 12px}
.tabbar{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 10px}
.tabbar button{background:var(--card2);color:var(--mut);border:1px solid var(--ln);border-radius:99px;padding:7px 11px;font:inherit;font-size:12px;cursor:pointer;min-height:34px}
.tabbar button.on{background:var(--gold);color:#0b1426;border-color:var(--gold);font-weight:700}
.preview{aspect-ratio:16/9;max-height:62vh;background:#050b14;border:1px solid var(--ln);border-radius:12px;display:flex;align-items:center;justify-content:center;overflow:hidden;margin:6px 0}
.preview video{display:block;width:100%;height:100%;max-height:62vh;object-fit:contain;background:#000}
.preview .sub{padding:12px;text-align:center}
.scene{display:flex;align-items:center;gap:7px;padding:8px;background:var(--card2);border:1px solid var(--ln);border-radius:10px;margin:5px 0;font-size:13px}
.scene.on{border-color:var(--gold)}
.scene span{flex:1}
.status{font-size:12.5px;color:var(--warn);min-height:20px;margin-top:6px}
.days{display:grid;grid-template-columns:repeat(7,1fr);gap:4px;margin:6px 0}
.days button{background:var(--card2);border:1px solid var(--ln);border-radius:8px;padding:5px 2px;text-align:center;
font:inherit;font-size:11px;color:var(--tx);cursor:pointer;min-height:40px}
.days button:active{border-color:var(--gold)}
.days b{display:block;color:var(--gold);font-size:14px}
.days button.z{opacity:.45}

.back{background:transparent;border:0;color:var(--gold);font:inherit;font-size:13.5px;padding:6px 0;cursor:pointer}
.pgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(148px,1fr));gap:8px;margin-top:10px}
.pcard{display:flex;flex-direction:column;align-items:center;gap:6px;background:var(--card2);border:1px solid var(--ln);
border-radius:12px;padding:11px 9px;font:inherit;color:var(--tx);text-align:center;min-width:0;cursor:default}
button.pcard{cursor:pointer}
button.pcard:active{border-color:var(--gold)}
.pcard .av{width:52px;height:52px;flex:0 0 52px;font-size:20px}
.pcard .pn{font-size:12.5px;font-weight:600;line-height:1.35;max-width:100%;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}
.pcard .pm{display:flex;gap:4px;flex-wrap:wrap;justify-content:center}
.feed{display:flex;flex-direction:column;gap:7px;margin-top:8px}
.feed .fi{border:1px solid var(--ln);border-radius:11px;padding:9px 10px;background:var(--card2);min-width:0}
.feed .ft{font-size:13px;font-weight:600;line-height:1.4}
.feed .fm{font-size:11px;color:var(--mut);margin-top:3px;display:flex;flex-wrap:wrap;gap:6px;align-items:center}
.banner{background:linear-gradient(90deg,rgba(217,169,58,.18),rgba(20,48,95,.35));border:1px solid #3a4f7a;border-radius:14px;
padding:14px;margin:0 0 10px;display:flex;flex-wrap:wrap;gap:10px;align-items:center}
.banner b{display:block;font-size:15px}
.banner .sub{font-size:12px}
.footbar{display:flex;flex-wrap:wrap;gap:4px 12px;justify-content:center;font-size:11px;color:var(--mut);
padding:10px 6px 4px;border-top:1px solid var(--ln);margin-top:6px}
.chiprow{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 12px}
.chiprow .chip{font-size:11.5px;padding:3px 8px;border-radius:8px}
.tgs{display:flex;gap:6px;margin:10px 0 6px}
.ctg{background:#12243f;border:1px solid var(--ln);color:var(--mut);border-radius:8px;padding:4px 10px;font:inherit;font-size:11.5px;cursor:pointer}
.ctg.on{background:var(--gold);border-color:var(--gold);color:#0b1426;font-weight:700}
.chartbox{background:#0c1a30;border:1px solid var(--ln);border-radius:12px;padding:8px 6px;margin:6px 0}
.chart{display:block;width:100%;height:120px}
.chrow{display:flex;flex-wrap:wrap;gap:4px 14px;font-size:11.5px;color:var(--mut);margin-top:6px}
.chrow .up{color:var(--ok)}.chrow .down{color:var(--bad)}
.chsub{font-size:11.5px;color:var(--mut);margin-top:6px;padding-top:6px;border-top:1px solid var(--ln)}
body.light .chartbox{background:#f6f8fd}
body.light .ctg{background:#eef2fa}
/* تجاوزات الشاشات الصغيرة في آخر الورقة عشان تكسب أي قاعدة أساسية فوقها */
@media (max-width:900px){main{padding:12px 10px 80px}}
@media (max-width:420px){.kpis{grid-template-columns:1fr}.stat{grid-template-columns:1fr}}
@media (max-width:430px){.brand em{display:none}header{padding:7px 10px;gap:8px}.topr{gap:6px}}
</style></head><body>
<div class="shell">
<aside id="side"><nav id="nav"></nav>
<div class="logocard"><svg viewBox="0 0 28 28" width="26" height="26" aria-hidden="true"><g fill="none" stroke="#d9a93a" stroke-width="1.6"><circle cx="14" cy="14" r="10" opacity=".55"/><circle cx="14" cy="14" r="6" opacity=".8"/></g><g class="sweep"><path d="M14 14 L14 3.6" stroke="#d9a93a" stroke-width="2" stroke-linecap="round"/></g><circle cx="14" cy="14" r="1.8" fill="#d9a93a"/></svg><span><b>مرصد</b><em>MIRSAD</em></span></div>
</aside>
<div class="wrap">
<header>
<button class="menu" id="menu" aria-label="القائمة" title="القائمة">☰</button>
<div class="brand"><svg viewBox="0 0 28 28" width="22" height="22" aria-hidden="true"><g fill="none" stroke="#d9a93a" stroke-width="1.6"><circle cx="14" cy="14" r="9.5" opacity=".5"/><circle cx="14" cy="14" r="5.5" opacity=".8"/></g><g class="sweep"><path d="M14 14 L14 4.5" stroke="#d9a93a" stroke-width="2" stroke-linecap="round"/></g><circle cx="14" cy="14" r="1.6" fill="#d9a93a"/></svg><span>مركز القيادة الإعلامي<em>غرفة أخبار ذكية متكاملة</em></span></div>
<div class="topr">
<input id="hq" placeholder="ابحث في مركز القيادة…" aria-label="بحث في مركز القيادة" onkeydown="if(event.key==='Enter'){searchGo(this.value)}" style="max-width:190px;min-height:34px;padding:6px 14px;border-radius:999px;margin-inline-start:auto;background:rgba(255,255,255,.06);border:1px solid rgba(217,169,58,.35);color:inherit">
<button class="icobtn" id="bell" title="التنبيهات" aria-label="التنبيهات"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M6.5 9.5a5.5 5.5 0 0 1 11 0c0 4 1.5 5.5 1.5 5.5H5s1.5-1.5 1.5-5.5Z"/><path d="M10 18.5a2.2 2.2 0 0 0 4 0"/></svg><i class="bcount" id="bellc" style="display:none"></i></button>
<button class="icobtn" id="themebtn" title="تبديل الوضع" aria-label="تبديل الوضع"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><circle cx="12" cy="12" r="4.6"/><path d="M12 2.6v2.2M12 19.2v2.2M2.6 12h2.2M19.2 12h2.2M5.4 5.4l1.6 1.6M17 17l1.6 1.6M18.6 5.4 17 7M7 17l-1.6 1.6"/></svg></button>
<div class="who" id="who"></div>
</div>
</header>
<main id="app"><div class="spin"></div></main>
</div>
</div>
<div class="bd" id="bd"></div>
<div class="toast" id="toast"></div>
<script>
var K='mersad_token';
var TA=[['home','الرئيسية'],['studio','الاستوديو'],['week','الأسبوع'],['assets','الأصول'],['agenda','النشر'],['content','المحتوى'],['watch','الرصد والتتبع والتنبؤ'],['claims','الادعاءات'],['intel','المركز الاستخباراتي'],['numbers','الأرقام']];
var TB=[['prices','الأسعار'],['videos','الفيديوهات'],['rights','الحقوق'],['tasks','المهام والسجل'],['settings','الإعدادات']];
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
 .then(function(r){return r.json().catch(function(){return {}}).then(function(j){if(r.status===401&&token()){localStorage.removeItem(K);boot()}
 if(!r.ok)throw new Error(j.error||('HTTP '+r.status));return j})})}
function netReason(e){
 if(!e)return 'سبب غير معروف';
 var m=String(e.message||'');
 if(e.name==='AbortError'||/aborted/i.test(m))return 'الطلب أخد وقت طويل (١٢٠ ثانية) من غير رد. يمكن الصور كبيرة أو النت بطيء. جرّب تاني بعد شوية.';
 if(e.name==='TypeError'||/Failed to fetch|Load failed|NetworkError|network error|fetch failed/i.test(m))return 'الاتصال بالخادم اتقطع أثناء الرفع، والطلب ما وصلوش أي رد. جرّب تاني، ولو معاك صور كبيرة صغّرها الأول.';
 return m||String(e);
}
// تصغير الصور في المتصفح قبل الرفع: صورة الموبايل الكبيرة هي اللي بتقطّع الرفع.
function cropImg(f,fit){
 var R={'4:5':[1080,1350],'1:1':[1080,1080],'1.91:1':[1080,566]}[fit];
 if(!R||!f||!/^image\//.test(f.type||''))return shrinkImg(f);
 return new Promise(function(res){
  var img=new Image(),url=URL.createObjectURL(f);
  img.onload=function(){try{
   var w=img.naturalWidth,h=img.naturalHeight,tr=R[0]/R[1],sw=w,sh=h;
   if(w/h>tr)sw=Math.round(h*tr);else sh=Math.round(w/tr);
   var c=document.createElement('canvas');c.width=R[0];c.height=R[1];
   var x=c.getContext('2d');x.imageSmoothingQuality='high';
   x.drawImage(img,Math.round((w-sw)/2),Math.round((h-sh)/2),sw,sh,0,0,R[0],R[1]);
   c.toBlob(function(bl){URL.revokeObjectURL(url);
    if(!bl)return res(f);
    res(new File([bl],(f.name||'photo').replace(/\.[^.]+$/,'')+'.jpg',{type:'image/jpeg'}));},'image/jpeg',0.9);
  }catch(e){URL.revokeObjectURL(url);res(f)}};
  img.onerror=function(){URL.revokeObjectURL(url);res(f)};
  img.src=url;
 });
}
function shrinkImg(f){
 return new Promise(function(res){
  try{
   if(!f||!/^image\//.test(f.type||'')||f.size<400*1024)return res(f);
   var img=new Image(),url=URL.createObjectURL(f);
   img.onload=function(){try{
    var w=img.naturalWidth||0,h=img.naturalHeight||0,mx=Math.max(w,h),sc=mx>1600?(1600/mx):1;
    if(!w||!h)throw new Error('no size');
    var c=document.createElement('canvas');c.width=Math.max(1,Math.round(w*sc));c.height=Math.max(1,Math.round(h*sc));
    c.getContext('2d').drawImage(img,0,0,c.width,c.height);
    c.toBlob(function(bl){
     URL.revokeObjectURL(url);
     if(!bl)return res(f);
     var nf=new File([bl],(f.name||'image').replace(/\.[^.]*$/,'')+'.jpg',{type:'image/jpeg'});
     res(nf.size<f.size?nf:f);
    },'image/jpeg',0.85);
   }catch(e){try{URL.revokeObjectURL(url)}catch(e2){}res(f)}};
   img.onerror=function(){try{URL.revokeObjectURL(url)}catch(e){}res(f)};
   img.src=url;
  }catch(e){res(f)}
 });
}
function uploadWithTimeout(url,opts,ms){
 var ctl=(typeof AbortController!=='undefined')?new AbortController():null;
 var o=Object.assign({},opts||{});
 if(ctl)o.signal=ctl.signal;
 var to=setTimeout(function(){if(ctl)try{ctl.abort()}catch(e){}},ms||120000);
 return fetch(url,o).then(function(r){clearTimeout(to);return r},function(e){clearTimeout(to);throw e});
}
var ST={tab:null,q:'',offset:0,at:0,acc:null,proj:null,scenes:[],sel:0,dirty:false,vurl:null};

// الدخول على المنصة بلينك مباشر بس، مفيش شاشة باسورد (قرار صاحب المنصة، 8 ديسمبر).
function loginView(msg){
 q('#nav').innerHTML='';q('#who').innerHTML='';
 var m=msg?String(msg):'';
 q('#app').innerHTML='<div class="card"><h3>الدخول على مركز القيادة الإعلامي</h3>'+
  '<p class="sub">ادخل بالبصمة أو مفتاح المرور المسجل على جهازك، من غير كلمة سر أو بريد إلكتروني.</p>'+
  (m?'<div class="err">'+esc(m)+'</div>':'')+
  '<button id="passkeyLoginBtn" class="primary" type="button" onclick="passkeyLogin()" style="width:100%;margin:12px 0;padding:12px;border:1px solid var(--gold);border-radius:10px;background:var(--gold);color:#0b1426;font:inherit;font-weight:700;cursor:pointer">الدخول بالبصمة أو مفتاح المرور</button>'+
  '<p class="sub">لو دي أول مرة على الجهاز، استخدم رابط الدخول الذي أنشأه المالك لتسجيل بصمتك من الإعدادات أولاً.</p></div>';
}

var NCOL={
 home:['#ff9a6b','#a8330f'], studio:['#a78bfa','#4c1d95'], week:['#2dd4bf','#0f766e'],
 assets:['#60a5fa','#1e40af'], agenda:['#38bdf8','#0369a1'], content:['#fbbf24','#92400e'],
 watch:['#34d399','#065f46'], claims:['#f472b6','#9d174d'], intel:['#818cf8','#312e81'],
 numbers:['#a3e635','#3f6212'], prices:['#facc15','#854d0e'], videos:['#e879f9','#86198f'],
 rights:['#d6a06a','#6b3f14'], tasks:['#94a3b8','#334155'], settings:['#9aa8bd','#3b4a5f']
};
var NGL={
 home:'<path d="M4 11.2 12 4l8 7.2"/><path d="M6.6 10.6V19.4h10.8V10.6"/><path d="M10.2 19.4v-4.2h3.6v4.2"/>',
 studio:'<rect x="3.4" y="6.2" width="17.2" height="12.4" rx="2.2"/><path d="M3.4 10.4h17.2"/><path d="M7.4 6.2v4.2M12 6.2v4.2M16.6 6.2v4.2"/>',
 week:'<rect x="3.6" y="5.4" width="16.8" height="14.2" rx="2.2"/><path d="M3.6 9.8h16.8M8.2 3.6v3.2M15.8 3.6v3.2"/><path d="M8 14h8"/>',
 assets:'<rect x="3.4" y="4.8" width="17.2" height="4.4" rx="1.4"/><path d="M5.4 9.2v10h13.2v-10"/><path d="M10 13h4"/>',
 agenda:'<path d="M20.6 4.4 3.8 10.6l6.2 2.6 2.6 6.2 8-15Z"/><path d="M10 13.2 20.6 4.4"/>',
 content:'<path d="M6.4 3.8h7.4l3.8 3.8v12.6H6.4z"/><path d="M13.8 3.8v3.8h3.8"/><path d="M9.4 12.6h5.2M9.4 16h5.2"/>',
 claims:'<path d="M4.6 5.6h14.8v9.2h-6.8l-3.6 3.8v-3.8H4.6z"/><path d="M9.4 10.2l1.8 1.8 3.6-3.6"/>',
 intel:'<circle cx="10.8" cy="10.8" r="5.8"/><path d="M15 15 20.4 20.4"/>',
 numbers:'<path d="M4.8 19.4V13.2M9.6 19.4V7.8M14.4 19.4v-4.4M19.2 19.4V4.8"/>',
 prices:'<path d="M12.8 3.6h7.6v7.6l-9 9-7.6-7.6 9-9Z"/><circle cx="16.8" cy="7.4" r="1.5" fill="#fff" stroke="none"/>',
 videos:'<rect x="3.6" y="6.4" width="12.2" height="11.2" rx="2.2"/><path d="M15.8 12l4.6-3.2v6.4L15.8 12Z"/>',
 rights:'<path d="M12 4.4v15.2M7.8 19.6h8.4M4.4 7.8h15.2"/><path d="M4.4 7.8 2.4 12.8h4L4.4 7.8Z"/><path d="M19.6 7.8l-2 5h4l-2-5Z"/>',
 tasks:'<rect x="5.6" y="4.6" width="12.8" height="15.4" rx="2"/><path d="M9.6 4.6V3.4h4.8v1.2"/><path d="M9.2 9.4h5.6M9.2 13h5.6M9.2 16.6h3.4"/>',
 settings:'<circle cx="12" cy="12" r="5.3" fill="#fff" stroke="none"/><path d="M12 3.6v2.4M12 18v2.4M4.6 12H2.2M21.8 12h-2.4M6.7 6.7 5 5M19 19l-1.7-1.7M6.7 17.3 5 19M19 5l-1.7 1.7" stroke-width="2.7"/><circle cx="12" cy="12" r="2.3" fill="#0b1426" stroke="none" opacity=".6"/>'
};
function navTile(id){
 var c=NCOL[id]||['#9aa8bd','#3b4a5f'];
 var k='mg-'+id;
 var s='<span class="nico" aria-hidden="true"><svg viewBox="0 0 28 28" width="24" height="24">';
 s+='<defs><linearGradient id="'+k+'" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="'+c[0]+'"/><stop offset="1" stop-color="'+c[1]+'"/></linearGradient>';
 s+='<linearGradient id="'+k+'d" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="'+c[1]+'"/><stop offset="1" stop-color="#050b16"/></linearGradient></defs>';
 s+='<ellipse cx="14" cy="25.6" rx="9.6" ry="1.5" fill="#000" opacity=".35"/>';
 s+='<rect x="1.8" y="3.4" width="24.4" height="22.4" rx="7.6" fill="url(#'+k+'d)"/>';
 s+='<rect x="1.8" y="1.8" width="24.4" height="22.4" rx="7.6" fill="url(#'+k+')"/>';
 s+='<path d="M9.4 2.6h9.2a6.8 6.8 0 0 1 6.8 6.8v1.4H2.6V9.4a6.8 6.8 0 0 1 6.8-6.8z" fill="#fff" opacity=".2"/>';
 s+='<ellipse cx="8.9" cy="6.6" rx="2.9" ry="1.6" fill="#fff" opacity=".35" transform="rotate(-18 8.9 6.6)"/>';
 if(id==='watch'){
  s+='<g fill="none" stroke="#fff" stroke-linecap="round">';
  s+='<circle cx="14" cy="14" r="6.6" stroke-width="1.4" opacity=".8"/><circle cx="14" cy="14" r="3.5" stroke-width="1" opacity=".5"/>';
  s+='<g class="sweep"><path d="M14 14 L14 6.8" stroke-width="2"/></g>';
  s+='</g><circle cx="14" cy="14" r="1.5" fill="#fff"/>';
 } else {
  var g=NGL[id]||'';
  s+='<g transform="translate(2 2)" fill="none" stroke="#000" stroke-opacity=".38" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(.7 .9)">'+g+'</g></g>';
  s+='<g transform="translate(2 2)" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">'+g+'</g>';
 }
 return s+'</svg></span>';
}
var NGRP=[
 ['الرئيسية',[['home','الرئيسية']]],
 ['إدارة الحسابات',[['assets','الأصول والصفحات'],['agenda','إدارة النشر']]],
 ['استوديو المونتاج',[['studio','استوديو المونتاج']]],
 ['مساعد AI',[['home','مساعد AI','في الرئيسية']]],
 ['التحليلات والتقارير',[['numbers','الأرقام'],['week','تقرير الأسبوع']]],
 ['إدارة المحتوى',[['content','المحتوى'],['claims','الادعاءات'],['rights','الحقوق']]],
 ['المصادر والأخبار',[['intel','المركز الاستخباراتي'],['prices','الأسعار'],['videos','الفيديوهات']]],
 ['الرصد والتتبع والتنبؤ',[['watch','الرصد والتنبؤ']]],
 ['الإعدادات',[['settings','الإعدادات']]],
 ['المهام والسجل',[['tasks','المهام والسجل']]]
];
function navHTML(){
 var done={};
 return '<div class="navgrid">'+NGRP.map(function(g){
  var head=(g[1].length>1)?'<div class="navsec">'+esc(g[0])+'</div>':'';
  return head+g[1].map(function(t){
   var on=(!done[t[0]]&&ST.tab===t[0]);if(on)done[t[0]]=1;
   var ico=(t[0]==='watch')?navTile('watch').replace('class="nico"','class="nico radarico"'):navTile(t[0]);
   return '<button data-act="tab" data-id="'+t[0]+'" title="'+esc(t[1])+'" aria-label="'+esc(t[1])+'" class="'+(on?'on':'')+'">'+ico+'<span class="nlbl">'+t[1]+'</span>'+(t[2]?'<span class="soon" style="margin-inline-start:auto;font-size:9.5px;color:#8aa0bf">'+esc(t[2])+'</span>':'')+'</button>'}).join('');
 }).join('')+'</div>';
}
function themeApply(){try{if(localStorage.getItem('mersad_theme')==='light')document.body.classList.add('light')}catch(e){}}
function themeToggle(){
 var on=document.body.classList.toggle('light');
 try{localStorage.setItem('mersad_theme',on?'light':'dark')}catch(e){}
}
function shellWire(){
 var m=q('#menu');if(m)m.onclick=function(){document.body.classList.toggle('open')};
 var b=q('#bd');if(b)b.onclick=function(){document.body.classList.remove('open')};
 document.addEventListener('keydown',function(e){if(e.key==='Escape')document.body.classList.remove('open')});
 document.addEventListener('keydown',function(e){if((e.ctrlKey||e.metaKey)&&String(e.key).toLowerCase()==='k'){e.preventDefault();var h=q('#hq');if(h){h.focus();h.select()}else{location.hash='#/search/';}}});
 var tb=q('#themebtn');if(tb)tb.onclick=themeToggle;
 var bl=q('#bell');if(bl)bl.onclick=function(){
  var w=ST.dash&&ST.dash.waiting?ST.dash.waiting.length:null;
  toast(w==null?'مفيش عدّاد تنبيهات متاح دلوقتي':(ar(w)+' مادة في انتظار المراجعة'));
 };
}
function boot(){
 themeApply();
 if(!token())return loginView();
 api('/api/me').then(function(r){
  var nm=r.user.name||r.user.email||'';
  q('#who').innerHTML='<span class="avmini">'+esc(String(nm).slice(0,1))+'</span><span class="txt"><b>'+esc(nm)+'</b><br>'+(r.user.role==='owner'?'المالك':esc(r.user.role))+'</span>';
  q('#nav').innerHTML=navHTML();
  shellWire();
  api('/api/dashboard').then(function(dd){ST.dash=dd;var w=(dd.waiting||[]).length;
   var c=q('#bellc');if(c&&w){c.textContent=ar(w);c.style.display='grid'}}).catch(function(){});
  if(!location.hash||location.hash==='#/')location.hash='#/home';else route();
 }).catch(function(e){loginView(e.message)});
}
var NAV_ALIAS={radar:'watch',track:'watch',forecast:'watch',news:'watch'};

function setTab(t){ST.tab=NAV_ALIAS[t]||t;q('#nav').innerHTML=navHTML();document.body.classList.remove('open')}
function loading(){q('#app').innerHTML='<div class="spin"></div>'}
function fail(what,e){q('#app').innerHTML='<div class="card err">تعذّر تحميل '+what+': '+esc(e.message)+'</div>'}

/* ---------- ١. الأصول ---------- */
function assets(){
 setTab('assets');loading();
 api('/api/assets').then(function(d){
  var s='<div class="sub" style="margin-bottom:10px">'+(d.checked_at?'آخر فحص: '+fmt(d.checked_at):'لم يُفحص بعد')+' · '+ar(d.assets.length)+' أصل</div>';
  d.assets.forEach(function(a){
   var kind=a.kind==='youtube'?'يوتيوب':a.kind==='facebook_group'?'جروب فيسبوك':'صفحة فيسبوك';
   var health=a.health==='ok'?'<span class="chip ok">متصل</span>':a.health==='no_posts'?'<span class="chip warn">بلا منشورات</span>':'<span class="chip">غير متاح</span>';
   s+='<div class="card"><div style="font-weight:600">'+esc(a.name)+'</div>'+
    '<div class="m" style="margin:6px 0"><span class="chip g">'+kind+'</span>'+health+
    (a.followers!=null?'<span class="chip">'+ar(a.followers)+' متابع</span>':'<span class="chip">المتابعون غير متاحين</span>')+'</div>'+
    (a.last_post_text?'<div class="sub" style="margin-top:6px">آخر منشور: '+esc(a.last_post_text.slice(0,120))+'<br>'+
      (a.last_post_at?fmt(a.last_post_at):'')+(a.last_post_url?' · <a href="'+esc(a.last_post_url)+'" target="_blank" rel="noreferrer">فتح</a>':'')+'</div>':
      '<div class="sub" style="margin-top:6px">لا منشور مسجل لهذا الأصل.</div>')+
    (a.note?'<div class="sub" style="margin-top:6px;color:var(--warn)">'+esc(a.note)+'</div>':'')+
    (a.url?'<div class="btns"><a class="ghost" style="display:inline-block;text-decoration:none" href="'+esc(a.url)+'" target="_blank" rel="noreferrer">فتح الأصل</a></div>':'')+
    '</div>';
  });
  q('#app').innerHTML=s;
 }).catch(function(e){fail('الأصول',e)});
}

/* ---------- ٢. النشر ---------- */
function agenda(){
 setTab('agenda');loading();
 api('/api/agenda').then(function(d){
  var s='<div class="sec" style="margin-top:0">اليوم وغداً ('+ar(d.queue.length)+')</div>';
  if(!d.queue.length)s+='<div class="card empty">لا شيء مجدول للخروج في اليومين القادمين.</div>';
  d.queue.forEach(function(x){
   s+='<div class="card"><div style="font-weight:600">'+esc((x.title||'').slice(0,100))+'</div>'+
    '<div class="m" style="margin:6px 0"><span class="chip '+(x.status==='queued'?'ok':x.status==='blocked'?'bad':'warn')+'">'+
    ({queued:'في الانتظار',blocked:'موقوف',sent:'أُرسل',failed:'فشل'}[x.status]||x.status)+'</span>'+
    '<span>'+esc(x.destination||'بلا وجهة')+'</span><span>'+fmt(x.run_at)+'</span>'+
    (x.approved?'<span class="chip ok">معتمد</span>':'<span class="chip warn">بلا موافقة</span>')+
    (x.rights_ok?'<span class="chip ok">الحقوق مبرأة</span>':'<span class="chip bad">الحقوق غير مبرأة</span>')+'</div>'+
    (x.reason?'<div class="sub">'+esc(x.reason)+'</div>':'')+
    '<div class="btns"><button class="ghost" data-act="cancel" data-id="'+x.id+'">إلغاء الجدولة</button></div></div>';
  });
  s+='<div class="sec">ينتظر الموافقة ('+ar(d.waiting.length)+')</div>';
  if(!d.waiting.length)s+='<div class="card empty">لا شيء ينتظر الموافقة.</div>';
  d.waiting.forEach(function(w){
   s+='<button class="row" data-act="open-editor" data-id="'+w.id+'"><span class="t">'+esc((w.title||'').slice(0,100))+'</span>'+
    '<span class="m"><span class="chip '+(w.status==='approved'?'ok':'warn')+'">'+statusAr(w.status)+'</span><span>'+fmt(w.updated_at)+'</span></span></button>';
  });
  s+='<div class="sec">حالة المحتوى</div><div class="card"><div class="m">'+d.byStatus.map(function(b){
    return '<span class="chip">'+statusAr(b.status)+' '+ar(b.n)+'</span>'}).join(' ')+'</div></div>';
  s+='<div class="sec">جدولة عنصر</div><div class="card">'+
   '<label>العنصر</label><select id="pi">'+d.waiting.map(function(c){
     return '<option value="'+c.id+'">#'+c.id+' — '+esc((c.title||'').slice(0,55))+'</option>'}).join('')+'</select>'+
   '<label>الوجهة</label><select id="pd">'+d.dests.map(function(x){
     return '<option value="'+x.id+'">'+esc(x.name)+(x.approval_required?' — موافقة مطلوبة':'')+'</option>'}).join('')+'</select>'+
   '<label>الموعد</label><input id="pt" type="datetime-local">'+
   '<div class="btns"><button class="ghost" data-act="schedule">تسجيل الموعد داخل مركز القيادة</button></div>'+
   '<div class="sub">التسجيل ده بيسجل العنصر والموعد في قاعدة البيانات بس، ومفيش نشر تلقائي منه.</div>'+
   '<div class="sec">جدولة على فيسبوك (النشر في الميعاد نفسه)</div>'+
   '<label>الموعد بتوقيت القاهرة</label><input id="pf" type="datetime-local">'+
   '<div class="sub">فيسبوك بينشر بنفسه في الميعاد ده. المسموح من ١٠ دقايق لحد ٣٠ يوم من دلوقتي، والإلغاء بيلغي الجدولة على فيسبوك.</div>'+
   '<div class="btns"><button class="act" data-act="schedule-fb">جدولة على فيسبوك</button></div>'+
   (d.waiting.length?'':'<div class="err">لا عناصر جاهزة للجدولة بعد.</div>')+'</div>';
  q('#app').innerHTML=s;
  var t=q('#pt');if(t){var n=new Date(Date.now()+3600e3);t.value=new Date(n.getTime()-n.getTimezoneOffset()*60000).toISOString().slice(0,16)}
  var f=q('#pf');if(f){var lo=new Date(Date.now()+11*60000),hi=new Date(Date.now()+29*86400e3),def=new Date(Date.now()+2*3600e3);
   var iso=function(x){return new Date(x.getTime()-x.getTimezoneOffset()*60000).toISOString().slice(0,16)};
   f.min=iso(lo);f.max=iso(hi);f.value=iso(def)}
 }).catch(function(e){fail('النشر',e)});
}
function queueAr(s){return {queued:'في الانتظار',blocked:'موقوفة',sent:'اتبعت',failed:'فشلت',scheduled_fb:'مجدول على فيسبوك'}[s]||s}
function statusAr(s){return {draft:'مسودة',pending_approval:'بانتظار الموافقة',approved:'معتمد',rejected:'مرفوض',scheduled:'مجدول',published:'منشور',frozen:'مجمّد'}[s]||s}

/* ---------- ٣. المحتوى ---------- */
function content(){
 setTab('content');loading();
 api('/api/items?limit=20&offset='+ST.offset+'&q='+encodeURIComponent(ST.q)).then(function(d){
  var s='<div class="stat"><div><b>'+ar(d.total)+'</b><span>عنصر محتوى</span></div><div><b>'+ar(d.drafts)+'</b><span>مسودة</span></div></div>';
  s+='<div class="card"><div class="m"><button class="chipbtn" data-act="dups-load">تكرار محتمل</button></div><div id="dups"></div></div>';
  s+='<div class="card"><label>ابحث في المحتوى</label><input id="q" value="'+esc(ST.q)+'" placeholder="عنوان أو نص">'+
   '<div class="btns"><button class="ghost" data-act="search">بحث</button>'+
   '<button class="ghost" data-act="content-csv">تصدير المحتوى (CSV)</button>'+
   (ST.offset>0?'<button class="ghost" data-act="prev">السابق</button>':'')+
   (d.offset+20<d.total?'<button class="ghost" data-act="more">التالي</button>':'')+'</div></div>';
  if(!d.items.length)s+='<div class="card empty">لا نتائج مطابقة.</div>';
  d.items.forEach(function(x){
   s+='<button class="row" data-act="open-editor" data-id="'+x.id+'"><span class="t">'+esc((x.title||'').slice(0,110))+'</span>'+
    '<span class="m"><span class="chip g">'+statusAr(x.status)+'</span><span>إصدار '+ar(x.current_version)+'</span><span>'+fmt(x.updated_at||x.observed_at)+'</span></span></button>';
  });
  q('#app').innerHTML=s;
 }).catch(function(e){fail('المحتوى',e)});
}
function composeView(key){
 loading();
 Promise.all([api('/api/fb/status'),api('/api/accounts/'+encodeURIComponent(key))]).then(function(res){
  var fb=res[0]||{},acc=res[1]||{},a=acc.account||{};
  var page=((fb.pages||[]).filter(function(x){return x.key===key})[0])||null;
  var ok=!!(page&&page.connected);
  var pgs=(fb.pages||[]).map(function(p){
   var on=!!p.connected;
   return '<label style="display:flex;gap:8px;align-items:center;padding:7px 0;border-top:1px solid #1b2b4c">'+
    '<input type="checkbox" data-id="'+esc(p.key)+'" data-name="'+esc(p.name)+'"'+(p.key===key?' checked':'')+(on?'':' disabled')+'>'+
    '<span style="flex:1">'+esc(p.name)+'</span>'+
    (on?'<span class="chip ok">مربوطة</span>':'<span class="chip bad">غير مربوطة</span>')+'</label>'+
    (on?'':'<div class="sub" style="color:#ff8a8a;margin:-2px 0 6px">'+esc(p.reason||'السبب غير معروف')+'</div>');
  }).join('')||'<div class="empty">مفيش صفحات فيسبوك مسجّلة.</div>';
  var s='<button class="back" data-act="open-account" data-id="'+esc(key)+'">→ '+esc(a.name||key)+'</button>';
  s+='<div class="card"><h3>إنشاء منشور — '+esc(a.name||key)+'</h3>'+
   '<div class="sub" style="margin-top:4px">'+(ok?'الصفحة مربوطة والرمز عليه CREATE_CONTENT. اللي هتنشره هنا بيروح على الصفحات اللي بتعلّم عليها، وضغطة النشر هي موافقتك.':'الصفحة مش مربوطة: '+esc((page&&page.reason)||'السبب غير معروف')+' — تقدر تكتب وتشوف المعاينة، والنشر هيترفض بسببه.')+'</div>'+
   '<label>النص</label><textarea id="cpText" rows="6" placeholder="اكتب المنشور..."></textarea>'+
   '<label>صور (لحد ١٠ صور، مجموع ٤٠ ميجا)</label><input id="cpImg" type="file" accept="image/*" multiple>'+
   '<label>مقاس الصور (بيتظبط قبل الرفع)</label><select id="cpFit"><option value="">بدون تعديل (الأصل)</option><option value="4:5">٤:٥ طولي (1080×1350)</option><option value="1:1">١:١ مربع (1080×1080)</option><option value="1.91:1">١٫٩١:١ عرضي (1080×566)</option></select>'+
   '<label>فيديو (ملف واحد، لحد ٩٥ ميجا)</label><input id="cpVid" type="file" accept="video/*">'+
   '<label style="display:flex;gap:8px;align-items:center;margin-top:8px"><input id="cpReel" type="checkbox"> انشر الفيديو كـ«ريل» (ريلز فيسبوك)</label>'+
   '<label>رابط (اختياري، للمنشور النصي بيظهر كمعاينة، ومع الصور بيتضاف لآخر النص)</label><input id="cpLink" type="url" inputmode="url" placeholder="https://...">'+
   '<label>تعليق أول بعد النشر (اختياري، للنص والصور)</label><textarea id="cpFirst" rows="2" placeholder="مثلا: الرابط الكامل أو الهاشتاجات"></textarea>'+
   '<div class="btns"><button class="ghost" data-act="ai" data-v="titles">عناوين</button>'+
   '<button class="ghost" data-act="ai" data-v="hashtags">هاشتاجات</button>'+
   '<button class="ghost" data-act="ai" data-v="keywords">كلمات مفتاحية</button>'+
   '<button class="ghost" data-act="ai" data-v="summary">اختصار/ملخص</button>'+
   '<button class="ghost" data-act="ai" data-v="rewrite">إعادة صياغة</button>'+
   '<button class="ghost" data-act="ai" data-v="shorten">نسخة أقصر</button>'+
   '<button class="ghost" data-act="ai" data-v="seo">SEO</button>'+
   '<button class="ghost" data-act="ai" data-v="entities">أسماء وأماكن</button>'+
   '<button class="ghost" data-act="ai" data-v="duplicates">كشف تشابه</button>'+
   '<button class="ghost" data-act="ai" data-v="previous_coverage">تغطيات سابقة</button>'+
   '<button class="ghost" data-act="ai" data-v="reel">تصور ريل</button>'+
   '<button class="ghost" data-act="ai" data-v="infographic">تصور إنفوجراف</button></div>'+
   '<div class="sub" id="cpAi" style="margin-top:6px"></div>'+
   '<div class="sec">الصفحات</div>'+
   '<div class="sub">علّم على الصفحات اللي المنشور يروحلها. كل صفحة بتتسجل لوحدها، والنشر بيمشي صفحة صفحة.</div>'+
   '<div id="cpPages">'+pgs+'</div>'+
   '<div class="sub" id="cpPagesMsg" style="margin-top:4px"></div>'+
   '<div class="btns"><button class="act" data-act="compose-publish" data-id="'+esc(key)+'">انشر على الصفحات المختارة</button></div>'+
   '<div class="status" id="cpMsg"></div></div>';
  s+='<div class="card"><h3>معاينة</h3><div id="cpPrev"></div></div>';
  ST.acc=acc;
  q('#app').innerHTML=s;
  var pgBox=q('#cpPages');
  function cpPageCount(){
   var n=pgBox?pgBox.querySelectorAll('input[type=checkbox]:checked:not([disabled])').length:0;
   var el=q('#cpPagesMsg');
   if(el)el.textContent=n?('هينشر على '+ar(n)+' صفحة'):'مفيش صفحة مختارة — علّم على صفحة واحدة على الأقل.';
  }
  if(pgBox)pgBox.addEventListener('change',cpPageCount);
  cpPageCount();
  var t=q('#cpText'),im=q('#cpImg'),vi=q('#cpVid');
  function drawPrev(){
   var txt=t.value||'',imgs=im.files?[].slice.call(im.files):[],vid=vi.files&&vi.files[0];
   var h='<div class="it" style="border:1px solid #1b2b4c;border-radius:10px;padding:10px">'+
    '<div style="font-weight:600;margin-bottom:6px">'+esc(a.name||key)+'</div>'+
    '<div style="white-space:pre-wrap">'+(txt?esc(txt):'<span class="sub">النص هيظهر هنا</span>')+'</div>';
   if(imgs.length)h+='<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px">'+imgs.map(function(f,i){return '<img data-prev="'+i+'" style="width:96px;height:96px;object-fit:cover;border-radius:8px">'}).join('')+'</div>';
   if(vid)h+='<div class="sub" style="margin-top:8px">فيديو: '+esc(vid.name)+' · '+ar(Math.round(vid.size/1048576))+' ميجا</div>';
   h+='</div>';
   q('#cpPrev').innerHTML=h;
   imgs.forEach(function(f,i){var el=q('[data-prev="'+i+'"]');if(el)el.src=URL.createObjectURL(f)});
  }
  t.oninput=drawPrev;im.onchange=drawPrev;vi.onchange=drawPrev;drawPrev();
 }).catch(function(e){fail('إنشاء منشور',e)});
}

function editorItem(id){
 loading();
 Promise.all([api('/api/items/'+id),api('/api/fb/status').catch(function(){return {pages:[]}})]).then(function(res){
  var d=res[0],fb=res[1]||{pages:[]};
  var i=d.item;
  var s='<button class="back" data-act="tab" data-id="content">→ المحتوى</button>';
  s+='<div class="card"><div class="m" style="margin-bottom:6px"><span class="chip g">'+statusAr(i.status)+'</span>'+
   '<span class="chip">إصدار '+ar(i.current_version)+'</span>'+(i.approved?'<span class="chip ok">معتمد على هذا الإصدار</span>':'<span class="chip warn">بلا موافقة على هذا الإصدار</span>')+'</div>'+
   '<label>العنوان</label><input id="ti" value="'+esc(i.title)+'">'+
   '<label>النص</label><textarea id="bo">'+esc(i.body||'')+'</textarea>'+
   '<div class="btns"><button class="act" data-act="save" data-id="'+id+'">حفظ إصدار جديد</button>'+
   '<button class="ghost" data-act="submit" data-id="'+id+'">إرسال للموافقة</button>'+
   (i.approved?'':'<button class="ghost" data-act="approve" data-id="'+id+'">اعتمد الإصدار '+ar(i.current_version)+'</button>'+
    '<button class="ghost" data-act="reject" data-id="'+id+'">ارفض</button>')+
   '<button class="ghost" data-act="draft" data-id="'+id+'">أنشئ مسودة منصة من هذا النص</button></div>'+
   '<div class="err" id="e1"></div></div>';
  var fbp=(fb.pages||[]).filter(function(x){return x.page_id});
  s+='<div class="card"><h3>النشر على صفحة</h3><div class="sub">النشر بيمشي على Graph API بعد موافقته على نفس الإصدار. الصفحات اللي مش مربوطة هترفض بسبابها.</div>'+
   '<label>الوجهة</label><select id="pbd" onchange="publishWarn(this.value)">'+fbp.map(function(x){
     return '<option value="'+x.destination_id+'">'+esc(x.name)+' — '+(x.connected?'جاهزة للنشر':'مش هتنشر: '+esc(x.reason||'السبب غير معروف'))+'</option>'}).join('')+'</select>'+
   '<div class="sub" id="pbw" style="color:#ff8a8a;margin-top:4px"></div>'+
   '<div class="btns"><button class="act" data-act="publish" data-id="'+id+'">انشر</button></div>'+
   '<div class="status" id="pbs"></div></div>';
  s+='<div class="card"><div class="sec" style="margin-top:0">الإصدارات</div>'+
   (d.versions.length?d.versions.map(function(v){return '<div class="sub" style="border-top:1px solid #1b2b4c;padding:6px 0">إصدار '+ar(v.version)+' · '+fmt(v.created_at)+'</div>'}).join(''):'<div class="sub">لا إصدارات محفوظة.</div>')+'</div>';
  ST.pubPages=fbp;
  q('#app').innerHTML=s;
  publishWarn((fbp[0]||{}).destination_id);
  if(!fbp.length){var st=q('#pbs');if(st)st.textContent='مفيش صفحات فيسبوك معرّفة في D1 للنشر عليها.'}
 }).catch(function(e){fail('العنصر',e)});
}

function radar(){
 setTab('radar');loading();
 api('/api/radar').then(function(d){
  var s='<div class="stat"><div><b>'+ar(d.counts.intake)+'</b><span>مادة في الرصد</span></div>'+
   '<div><b>'+ar(d.counts.claims)+'</b><span>ادعاء مستخرج</span></div></div><div class="sec">أحدث ما دخل الرصد</div>';
  if(!d.items.length)s+='<div class="card empty">لا توجد مواد في الرصد بعد.</div>';
  d.items.forEach(function(x){
   s+='<button class="row" data-act="open-radar" data-id="'+x.id+'"><span class="t">'+esc((x.title||'بلا عنوان').slice(0,110))+'</span>'+
    '<span class="m"><span class="chip g">'+esc(x.platform)+'</span>'+materialKindChip(x.material_kind)+'<span>'+esc(x.publisher||'ناشر غير متاح')+'</span>'+
    '<span>'+fmt(x.published_at)+'</span><span class="chip">'+ar(x.claims)+' ادعاء</span><span class="chip">'+ar(x.evidence)+' دليل</span>'+
    trackStateChip(x.track_state)+trackWatchChips(x)+audioChips(x)+
    '<span class="chip">اتجلب: '+(x.fetched_at?fmt(x.fetched_at):'غير متاح')+'</span>'+
    (x.last_check?'<span class="chip">آخر فحص: '+fmt(x.last_check)+'</span>':'')+'</span></button>'+
    (x.url?'<div class="sub" style="margin:-4px 0 10px;word-break:break-all" dir="ltr"><a href="'+esc(x.url)+'" target="_blank" rel="noreferrer">المصدر</a></div>':'');
  });
  q('#app').innerHTML=s;
 }).catch(function(e){fail('الرصد',e)});
}
function radarItem(id){
 loading();
 api('/api/radar/'+id).then(function(d){
  var i=d.intake,det=d.detail||{};
  var s='<button class="back" data-act="tab" data-id="radar">→ الرصد</button>';
  s+='<div class="card"><h3>'+esc((i.title||'').slice(0,140))+'</h3>'+
   '<div class="m sub">'+esc(i.publisher||'ناشر غير متاح')+' · '+fmt(i.published_at)+' · <a href="'+esc(i.url)+'" target="_blank" rel="noreferrer">المصدر</a></div>'+
   '<div class="m" style="margin:6px 0">'+trackStateChip(i.track_state)+'<span class="chip">اتجلب: '+(i.fetched_at?fmt(i.fetched_at):'غير متاح')+'</span></div>'+
   (i.track_reason?'<div class="sub" style="color:var(--bad)">'+esc(i.track_reason)+'</div>':'')+
   '<div class="kv"><b>المنصة</b><span>'+esc(i.platform)+'</span><b>نوع المادة</b><span>'+esc(materialKindAr(i.material_kind))+'</span>'+
   '<b>الحالة</b><span>'+esc(i.state==='fetched'?'تم الجلب':'بيانات فقط')+'</span>'+
   '<b>عنصر المنصة</b><span>#'+ar(i.item_id||0)+'</span><b>المدة</b><span>'+(i.duration_seconds?ar(Math.round(i.duration_seconds))+' ثانية':'غير متاح')+'</span></div>'+
   '<div class="m" style="margin:6px 0">'+trackWatchChips(i)+audioChips(i)+'</div>';
  if(det.stats)s+='<div class="kv"><b>مشاهدات</b><span>'+ar(det.stats.plays||0)+'</span><b>تفاعلات</b><span>'+ar((det.stats.likes||0)+'+'+(det.stats.comments||0))+'</span></div>';
  s+='</div>';
  if(det.findings_ar&&det.findings_ar.length){
   s+='<div class="sec">النتائج</div><div class="card"><ul style="margin:0;padding-inline-start:18px">'+
    det.findings_ar.map(function(f){return '<li style="margin-bottom:6px">'+esc(f)+'</li>'}).join('')+'</ul></div>';
  }
  s+='<div class="sec">التفريغ</div><div class="card">'+(det.transcript_ar?'<div class="tx">'+esc(det.transcript_ar)+'</div>'+
    (det.transcript_method?'<p class="sub" style="margin:8px 0 0">'+esc(det.transcript_method)+'</p>':''):'<div class="empty">لا يوجد تفريغ محفوظ لهذه المادة.</div>')+'</div>';
  s+='<div class="sec">الادعاءات ('+ar(d.claims.length)+')</div>';
  if(!d.claims.length)s+='<div class="card empty">لم تُستخرج ادعاءات من هذه المادة بعد.</div>';
  d.claims.forEach(function(c){
   s+='<div class="card"><div>'+esc(c.text)+'</div><div class="m sub" style="margin-top:6px">'+verdictChip(c.status)+' · '+ar(c.evidence.length)+' دليل</div></div>';
  });
  s+='<div class="sec">الخط الزمني للفحص ('+ar((d.checks||[]).length)+')</div>';
  if(!(d.checks||[]).length)s+='<div class="card empty">مفيش فحوص محفوظة للمادة دي لسه. الفحص الدوري بيسجّل كل مرة بتلقى نفسها.</div>';
  (d.checks||[]).forEach(function(c){
   var vals=[];
   if(c.reactions!=null)vals.push('تفاعلات '+ar(c.reactions));
   if(c.comments!=null)vals.push('تعليقات '+ar(c.comments));
   if(c.shares!=null)vals.push('مشاركات '+ar(c.shares));
   if(c.clicks!=null)vals.push('كليكات '+ar(c.clicks));
   if(c.engagements!=null)vals.push('تفاعل الصفحة '+ar(c.engagements));
   if(c.views!=null)vals.push('زيارات '+ar(c.views));
   if(c.followers!=null)vals.push('متابعين '+ar(c.followers));
   if(c.price!=null)vals.push('سعر '+ar(c.price)+(c.price_unit?' '+esc(c.price_unit):''));
   s+='<div class="card"><div class="m"><span class="chip">'+esc(c.scope)+'</span><span class="chip">'+fmt(c.checked_at)+'</span>'+(c.ok?'<span class="chip ok">نجح</span>':'<span class="chip bad">فشل</span>')+'</div>'+
    '<div class="sub" style="margin-top:6px">'+(vals.length?vals.join(' · '):'مفيش أرقام في الفحص ده')+'</div>'+
    (c.reason?'<div class="sub" style="color:var(--warn)">'+esc(c.reason)+'</div>':'')+'</div>';
  });
  if(i.item_id)s+='<div class="btns"><button class="ghost" data-act="open-claims" data-id="'+i.item_id+'">افتح فحص الادعاءات</button>'+
   '<button class="ghost" data-act="open-editor" data-id="'+i.item_id+'">افتح في المحرر</button></div>';
  q('#app').innerHTML=s;
 }).catch(function(e){fail('المادة',e)});
}
function verdictChip(st){
 if(st==='verified'||st==='supported')return '<span class="chip ok">يثبت</span>';
 if(st==='refuted')return '<span class="chip bad">يسقط</span>';
 if(st==='disputed')return '<span class="chip warn">متعارض</span>';
 return '<span class="chip">غير متحقق</span>';
}

/* ---------- ٥. الادعاءات ---------- */
function claims(){
 setTab('claims');loading();
 api('/api/claims').then(function(d){
  var s='<div class="sec" style="margin-top:0">عناصر عليها ادعاءات ('+ar(d.items.length)+')</div>';
  if(!d.items.length)s+='<div class="card empty">لا توجد ادعاءات مستخرجة بعد.</div>';
  d.items.forEach(function(x){
   s+='<button class="row" data-act="open-claims" data-id="'+x.item_id+'"><span class="t">'+esc((x.title||'#'+x.item_id).slice(0,110))+'</span>'+
    '<span class="m"><span class="chip">'+ar(x.n)+' ادعاء</span><span class="chip ok">'+ar(x.ok)+' يثبت</span>'+
    '<span class="chip warn">'+ar(x.dis)+' متعارض</span><span class="chip bad">'+ar(x.bad)+' يسقط</span><span class="chip">'+ar(x.unk)+' غير متحقق</span></span></button>';
  });
  q('#app').innerHTML=s;
 }).catch(function(e){fail('الادعاءات',e)});
}
function claimsItem(itemId){
 loading();
 api('/api/claims/'+itemId).then(function(d){
  var s='<button class="back" data-act="tab" data-id="claims">→ الادعاءات</button>';
  s+='<div class="card"><h3>'+esc((d.item.title||'').slice(0,120))+'</h3><div class="sub">عنصر #'+ar(itemId)+' · '+ar(d.claims.length)+' ادعاء</div></div>';
  d.claims.forEach(function(c){
   s+='<div class="card"><div style="font-weight:600;margin-bottom:6px">'+esc(c.text)+'</div><div class="m">'+verdictChip(c.status)+'</div>';
   if(c.evidence.length){
    s+='<div class="sec" style="margin:10px 0 6px">الأدلة</div>';
    c.evidence.forEach(function(e){
     s+='<div class="sub" style="border-top:1px solid #1b2b4c;padding:7px 0"><a href="'+esc(e.source_url)+'" target="_blank" rel="noreferrer">'+esc(e.source_url)+'</a>'+
      '<div>'+(e.stance==='supports'?'<span class="chip ok">يؤيد</span>':e.stance==='refutes'?'<span class="chip bad">يدحض</span>':'<span class="chip">محايد</span>')+' '+esc(e.excerpt||'')+'</div></div>';
    });
   } else s+='<div class="sub" style="margin-top:8px">لا دليل مسجل على هذا الادعاء.</div>';
   s+='<div class="btns"><button class="ghost" data-act="review" data-id="'+c.id+'" data-v="verify">يثبت</button>'+
    '<button class="ghost" data-act="review" data-id="'+c.id+'" data-v="dispute">متعارض</button>'+
    '<button class="ghost" data-act="review" data-id="'+c.id+'" data-v="refute">يسقط</button>'+
    '<button class="ghost" data-act="review" data-id="'+c.id+'" data-v="reopen">إعادة فتح</button></div>'+
    (c.reviewed_at?'<div class="sub" style="margin-top:6px">آخر مراجعة: '+fmt(c.reviewed_at)+'</div>':'')+'</div>';
  });
  q('#app').innerHTML=s;
 }).catch(function(e){fail('الادعاءات',e)});
}

/* ---------- ٦. الذكاء الصناعي ---------- */
function ai(){
 setTab('ai');loading();
 api('/api/ai').then(function(d){
  var s='<div class="sub" style="margin-bottom:10px">كل وحدة بما فعلته آخر مرة ومتى. ما لم يعمل يُعلن ذلك.</div>';
  if(!d.modules.length)s+='<div class="card empty">لا وحدات مسجلة بعد.</div>';
  d.modules.forEach(function(m){
   s+='<div class="card"><div style="font-weight:600">'+esc(m.name)+'</div>'+
    '<div class="m" style="margin:6px 0"><span class="chip '+(m.status==='يعمل'?'ok':'warn')+'">'+esc(m.status||'غير متاح')+'</span>'+
    (m.count!=null?'<span class="chip">'+ar(m.count)+' عنصر</span>':'<span class="chip">العدد غير متاح</span>')+'</div>'+
    '<div class="kv"><b>آخر عمل</b><span>'+esc(m.detail||'غير متاح')+'</span><b>متى</b><span>'+(m.last_run_at?fmt(m.last_run_at):'غير متاح')+'</span></div>'+
    (m.note?'<div class="sub" style="color:var(--warn)">'+esc(m.note)+'</div>':'')+'</div>';
  });
  q('#app').innerHTML=s;
 }).catch(function(e){fail('الوحدات',e)});
}

/* ---------- ٧. الأرقام ---------- */
function numbers(){
 setTab('numbers');loading();
 Promise.all([api('/api/assets'),api('/api/platform')]).then(function(r){
  var a=r[0],p=r[1];
  var s='<div class="sub" style="margin-bottom:8px">'+(a.checked_at?'أرقام لقطة '+fmt(a.checked_at):'لا لقطة مثبتة')+' · المصدر: Facebook Graph API</div>';
  a.assets.forEach(function(x){
   s+='<div class="card"><div style="font-weight:600">'+esc(x.name)+'</div>'+
    '<div class="stat" style="margin:8px 0 0">'+
    '<div><b>'+(x.followers!=null?ar(x.followers):'—')+'</b><span>متابع</span></div>'+
    '<div><b>'+(x.posts14!=null?ar(x.posts14):'—')+'</b><span>منشور في اللقطة</span></div>'+
    '<div><b>'+(x.eng28!=null?ar(x.eng28):'—')+'</b><span>تفاعل ٢٨ يوماً</span></div>'+
    '<div><b>'+(x.views28!=null?ar(x.views28):'—')+'</b><span>مشاهدة ٢٨ يوماً</span></div></div>'+
    (x.followers==null?'<div class="sub" style="color:var(--warn)">غير متاح: '+esc(x.note||'لا مصدر قياس')+'</div>':'')+'</div>';
  });
  s+='<div class="sec">المحتوى</div><div class="card"><div class="m">'+
   '<span class="chip">'+ar(p.counts.items)+' عنصر</span><span class="chip">'+ar(p.counts.published)+' منشور</span>'+
   '<span class="chip">'+ar(p.counts.approved)+' معتمد</span><span class="chip">'+ar(p.counts.sources)+' مصدر</span>'+
   '<span class="chip">'+ar(p.counts.destinations)+' وجهة</span></div></div>';
  q('#app').innerHTML=s;
 }).catch(function(e){fail('الأرقام',e)});
}

/* ---------- ٨. الأسعار ---------- */
function prices(){
 setTab('prices');loading();
 api('/api/prices').then(function(d){
  var s='<div class="sub" style="margin-bottom:10px">كل رقم من عنوان خبر منشور، ومعه تاريخه ومصدره والفرق عن الخبر السابق.</div>';
  d.prices.forEach(function(p){
   var dl=p.delta==null?'<span class="chip">لا مقارنة</span>':(p.delta>0?'<span class="chip bad">▲ '+ar(Math.abs(p.delta).toFixed(p.delta%1?2:0))+'</span>':
     p.delta<0?'<span class="chip ok">▼ '+ar(Math.abs(p.delta).toFixed(p.delta%1?2:0))+'</span>':'<span class="chip">بلا تغيير</span>');
   s+='<div class="card"><div class="sub">'+esc(p.name)+'</div>'+
    '<div class="big">'+(p.value!=null?ar(p.value.toLocaleString('en-US')):'غير متاح')+' <span style="font-size:13px;color:var(--mut)">'+esc(p.unit)+'</span></div>'+
    '<div class="m" style="margin-top:4px">'+dl+'</div>'+
    '<div class="kv"><b>الخبر</b><span>'+esc((p.title||'غير متاح').slice(0,90))+'</span>'+
    '<b>التاريخ</b><span>'+(p.at?fmt(p.at):'غير متاح')+'</span><b>المصدر</b><span>'+esc(p.source_name||'غير متاح')+'</span></div>'+
    (p.source_url?'<a href="'+esc(p.source_url)+'" target="_blank" rel="noreferrer">الخبر</a>':'')+'</div>';
  });
  q('#app').innerHTML=s;
 }).catch(function(e){fail('الأسعار',e)});
}

/* ---------- ٩. الفيديوهات ---------- */
function videos(){
 setTab('videos');loading();
 api('/api/videos').then(function(d){
  var s='<div class="sec" style="margin-top:0">فيديوهات ('+ar(d.items.length)+')</div>';
  if(!d.items.length)s+='<div class="card empty">لا فيديوهات في المحتوى بعد.</div>';
  d.items.forEach(function(v){
   s+='<button class="row" data-act="open-editor" data-id="'+v.id+'"><span class="t">'+esc((v.title||'').slice(0,110))+'</span>'+
    '<span class="m"><span class="chip g">'+esc(v.kind)+'</span><span class="chip">'+statusAr(v.status)+'</span>'+
    (v.platform?'<span class="chip">'+esc(v.platform)+'</span>':'')+
    (v.duration?'<span class="chip">'+ar(Math.round(v.duration))+' ث</span>':'')+
    '<span>'+esc(v.source_name||'غير متاح')+'</span><span>'+fmt(v.at)+'</span></span></button>';
  });
  q('#app').innerHTML=s;
 }).catch(function(e){fail('الفيديوهات',e)});
}

/* ---------- ١٠. الحقوق ---------- */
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
    '<div class="btns"><button class="ghost" data-act="rights" data-id="'+r.id+'" data-v="cleared">تبرئة</button>'+
    '<button class="ghost" data-act="rights" data-id="'+r.id+'" data-v="pending">قيد المراجعة</button>'+
    '<button class="ghost" data-act="rights" data-id="'+r.id+'" data-v="denied">منع</button></div></div>';
  });
  q('#app').innerHTML=s;
 }).catch(function(e){fail('الحقوق',e)});
}

/* ---------- ١١. المهام والسجل ---------- */
function taskRow(t){
 return '<div class="card" data-act="open-task" data-id="'+t.id+'" style="cursor:pointer"><div style="font-weight:600">'+esc(t.body)+'</div>'+
  '<div class="m" style="margin:6px 0"><span class="chip '+(t.status==='open'?'warn':'ok')+'">'+esc(taskAr(t.status))+'</span>'+
  '<span class="chip">'+esc(taskKind(t.kind))+'</span>'+(t.item_id?'<span class="chip">عنصر #'+ar(t.item_id)+'</span>':'')+'</div>'+
  '<div class="sub">السبب: '+esc(reasonAr(t.reason))+'</div>'+
  '<div class="btns">'+(t.item_id?'<button class="act" data-act="open-task" data-id="'+t.id+'">افتح العنصر</button>':'')+
  (t.status==='open'?'<button class="ghost" data-act="task" data-id="'+t.id+'" data-v="closed">إغلاق</button>':
    '<button class="ghost" data-act="task" data-id="'+t.id+'" data-v="open">إعادة فتح</button>')+'</div></div>';
}
function tasks(){
 setTab('tasks');loading();
 Promise.all([api('/api/tasks'),api('/api/audit?limit=40'),api('/api/ops?limit=24')]).then(function(r){
  var d=r[0],g=r[1],o=r[2]||{};
  var open=d.items.filter(function(t){return t.status==='open'});
  var closed=d.items.filter(function(t){return t.status!=='open'});
  var s=opsBlock(o)+'<div class="sec">المهام المفتوحة ('+ar(open.length)+')</div>';
  if(!open.length)s+='<div class="card empty">لا مهام مفتوحة. المهمة بتظهر بس لما يحصل حدث حقيقي: تعليق أو رسالة من حد برّه، موعد، فشل، أو قرار مطلوب منك.</div>';
  open.forEach(function(t){s+=taskRow(t)});
  if(closed.length){
   s+='<details class="card"><summary>مغلقة ('+ar(closed.length)+')</summary>';
   closed.forEach(function(t){s+=taskRow(t)});
   s+='</details>';
  }
  s+='<div class="sec">السجل ('+ar(g.items.length)+')</div><div class="card">';
  g.items.forEach(function(a){
   var clickable=(a.entity==='content_items'&&a.entity_id&&/^\d+$/.test(String(a.entity_id)));
   s+='<div class="sub" style="border-bottom:1px solid #1b2b4c;padding:6px 0'+(clickable?';cursor:pointer':'')+'"'+
    (clickable?' data-act="open-editor" data-id="'+a.entity_id+'"':'')+'>'+esc(actionAr(a.action))+
    ' · <span style="color:var(--mut)">'+esc(a.actor)+'</span> · '+fmt(a.at)+(a.detail?' · '+esc(String(a.detail).slice(0,60)):'')+
    (clickable?' <span style="color:var(--gold)">· افتح العنصر ←</span>':'')+'</div>';
  });
  s+='</div>';
  q('#app').innerHTML=s;
 }).catch(function(e){fail('المهام والسجل',e)});
}

function runReason(r){
 var t=String(r||'');
 if(t.indexOf('cron:')===0)return 'تلقائي — كرون '+t.slice(5);
 if(t.indexOf('manual-all:')===0)return 'تشغيل يدوي من المالك';
 if(t.indexOf('manual-queued:')===0)return 'طلب تشغيل من المالك (طابور)';
 if(t.indexOf('manual')===0)return 'تشغيل يدوي';
 return t||'غير معروف';
}
function dupsLoad(){
 var out=q('#dups');if(!out)return;
 out.innerHTML='<div class="sub">بيدور…</div>';
 api('/api/dups').then(function(d){
  if(!d.ok){out.innerHTML='<div class="sub">تعذّر الفحص.</div>';return}
  var extra=(d.content.extra_rows||0)+(d.news_link.extra_rows||0)+(d.news_title.extra_rows||0);
  var h='<div class="sub">محتوى مكرر: '+ar(d.content.groups)+' مجموعة ('+ar(d.content.extra_rows)+' صف زيادة) · أخبار بنفس الرابط: '+ar(d.news_link.groups)+' ('+ar(d.news_link.extra_rows)+') · أخبار بنفس العنوان: '+ar(d.news_title.groups)+' ('+ar(d.news_title.extra_rows)+')</div>';
  if(!extra)h+='<div class="empty">مفيش تكرار في أي قسم.</div>';
  if(d.content.items.length){
   h+='<div class="sec">محتوى بنفس العنوان</div>';
   d.content.items.slice(0,15).forEach(function(g){
    h+='<div class="it"><div>'+esc(String(g.title||'').slice(0,110))+' <span class="chip">'+ar(g.n)+' مرة</span></div>'+
     '<div class="m" style="margin-top:4px">'+g.ids.slice(0,6).map(function(id){return '<button class="chipbtn" data-act="go" data-href="#/content/'+id+'">#'+ar(id)+'</button>'}).join(' ')+
     (g.ids.length>6?' <span class="sub">و'+ar(g.ids.length-6)+' غيرهم</span>':'')+'</div></div>';
   });
  }
  if(d.news_link.items.length){
   h+='<div class="sec">أخبار بنفس الرابط</div>';
   d.news_link.items.slice(0,15).forEach(function(g){
    h+='<div class="it"><div>'+esc(String(g.title||'').slice(0,110))+' <span class="chip">'+ar(g.n)+' مرة</span></div><div class="sub">'+esc(String(g.link||'').slice(0,90))+' · المعرفات '+esc(g.ids.slice(0,8).join(', '))+'</div></div>';
   });
  }
  if(d.news_title.items.length){
   h+='<div class="sec">أخبار بنفس العنوان من مصادر مختلفة</div>';
   d.news_title.items.slice(0,15).forEach(function(g){
    h+='<div class="it"><div>'+esc(String(g.title||'').slice(0,110))+' <span class="chip">'+ar(g.n)+' مرة</span></div><div class="sub">المعرفات '+esc(g.ids.slice(0,8).join(', '))+'</div></div>';
   });
  }
  h+='<div class="sub" style="margin-top:6px">'+esc(d.note||'')+'</div>';
  out.innerHTML=h;
 }).catch(function(e){out.innerHTML='<div class="sub">تعذّر الفحص: '+esc(e.message)+'</div>'});
}
function exportCsv(what){
 fetch('/api/export?what='+encodeURIComponent(what),{headers:{Authorization:'Bearer '+token()}}).then(function(r){
  if(!r.ok)throw new Error('HTTP '+r.status);
  return r.blob();
 }).then(function(b){
  var a=document.createElement('a');var u=URL.createObjectURL(b);
  a.href=u;a.download='mersad-'+what+'-'+new Date().toISOString().slice(0,10)+'.csv';
  document.body.appendChild(a);a.click();a.remove();
  setTimeout(function(){URL.revokeObjectURL(u)},5000);
 }).catch(function(e){alert('تعذّر التصدير: '+e.message)});
}
function opsBlock(o){
 var st=o.stats||{},runs=o.runs||[];
 var qq=o.queue||null,dy=(o.daily&&o.daily[0])||null;
 var qline='';
 if(qq&&qq.status==='queued')qline='<div class="sub" style="color:var(--gold)">فيه طلب تشغيل مسجل ومستني — هيتنفذ خلال ٥ دقايق (اتسجل '+fmt(qq.requested_at)+').</div>';
 else if(qq&&qq.status==='running')qline='<div class="sub" style="color:var(--gold)">دورة شغالة دلوقتي — بدأت '+fmt(qq.started_at)+'.</div>';
 else if(qq&&qq.status==='done')qline='<div class="sub">آخر طلب تشغيل: اشتغل بعد '+ar(qq.wait_s||0)+' ثانية انتظار، وخد '+ar(qq.run_s||0)+' ثانية.</div>';
 else if(qq&&qq.status==='failed')qline='<div class="sub" style="color:#ff8a8a">آخر طلب تشغيل فشل'+(qq.note?' — '+esc(String(qq.note).slice(0,80)):'')+'.</div>';
 var s='<div class="sec" style="margin-top:0">سجل العمليات</div><div class="card">'+
  '<div class="btns" style="margin-bottom:6px"><button class="ghost" data-act="ops-csv">تصدير سجل العمليات (CSV)</button>'+
  '<button class="act" data-act="run-all">شغّل دورة الآن</button></div>'+
  '<div class="sub">الزرار بيسجل طلب، والدورة بتشتغل خلال ٥ دقايق على الأكثر. نتيجتها بتظهر تحت في نفس السجل.</div>'+
  qline+
  (dy?'<div class="sub">متوسط الدورة النهاردة '+ar(dy.avg_total_s||0)+' ثانية · أطول أخبار '+ar(dy.max_news_s||0)+' ثانية · عدد التشغيلات '+ar(dy.runs||0)+'</div>':'')+
  ((o.insight_limits&&o.insight_limits.length)?'<div class="sub" style="color:var(--gold)">حد فيسبوك على قراءة الأرقام (٧ أيام): '+o.insight_limits.map(function(x){return esc(String(x.page||'غير محدد'))+' ('+ar(x.n)+')';}).join(' · ')+'</div>':'')+
  (function(){var lr=(o.runs&&o.runs[0])||null,sr=lr&&lr.subreq;if(!sr||!sr.total)return '';return '<div class="sub">طلبات الشبكة في آخر دورة: الرصد '+ar(sr.track)+' · الأخبار '+ar(sr.news)+' · الإجمالي '+ar(sr.total)+' من '+ar(sr.cap||50)+(sr.skipped?' · اتخطى '+ar(sr.skipped):'')+(lr.pages_alt?' · صفحات اتقرت كل دورة تانية: '+ar(lr.pages_alt):'')+'</div>';})();
 if(!runs.length)return s+'<div class="empty">مفيش تشغيلات مسجّلة لسه.</div></div>';
 s+='<div class="sub">آخر ٢٤ ساعة: '+ar(st.runs_24h||0)+' تشغيلة'+
  (st.failed_24h?' · <span style="color:#ff8a8a">'+ar(st.failed_24h)+' فشل</span>':'')+
  (st.avg_seconds!=null?' · متوسط المدة '+ar(st.avg_seconds)+' ثانية':'')+'</div>';
 s+='<div class="sub">آخر تشغيلة ناجحة: '+(st.last_ok_at?fmt(st.last_ok_at):'غير متاح')+' · مهام معلّقة: '+ar(o.tasks_open||0)+'</div>';
 runs.forEach(function(r){
  var parts=[];
  if(r.parts){
   if(r.parts.track)parts.push('رصد '+ar(r.parts.track));
   if(r.parts.news)parts.push('أخبار '+ar(r.parts.news));
   if(r.parts.clusters)parts.push('خيوط '+ar(r.parts.clusters));
   if(r.parts.forecasts)parts.push('تنبؤات '+ar(r.parts.forecasts));
  }
  var badge=r.ok===true?'<span class="chip" style="color:#6fe0a6;border-color:#2a6b4a">نجحت</span>':(r.ok===false?'<span class="chip" style="color:#ff8a8a;border-color:#7a2a2a">فشلت</span>':'<span class="chip">ما خلصتش</span>');
  s+='<div class="sub" style="border-bottom:1px solid #1b2b4c;padding:6px 0">'+badge+' '+esc(fmt(r.started_at))+
   ' · '+esc(runReason(r.reason))+
   (r.seconds!=null?' · '+ar(r.seconds)+' ث':'')+
   (r.writes!=null?' · '+ar(r.writes)+' كتابة':'')+
   (r.queries!=null?' · '+ar(r.queries)+' استعلام':'')+
   ' · صفحات مفحوصة '+ar(r.checked)+
   (r.failed?' · <span style="color:#ff8a8a">فشل '+ar(r.failed)+'</span>':'')+
   (r.error?'<div style="color:#ff8a8a;margin-top:3px" title="'+esc(r.error)+'">الخطأ: '+esc(String(r.error).slice(0,90))+(String(r.error).length>90?'…':'')+
     (String(r.error).length>90?'<details style="display:inline"><summary style="cursor:pointer;color:var(--mut)"> (النص الكامل)</summary><div style="white-space:pre-wrap;color:var(--mut)">'+esc(r.error)+'</div></details>':'')+'</div>':'')+
   (parts.length?'<br><span style="color:var(--mut)">كتب: '+esc(parts.join(' · '))+'</span>':'')+'</div>';
 });
 return s+'</div>';
}
function taskAr(s){return {open:'مفتوحة',sent:'مرسلة',answered:'تم الرد',closed:'مغلقة'}[s]||s}
function taskKind(k){return {question:'سؤال',missing_info:'معلومة ناقصة',comment_request:'طلب تعليق',assignment:'تكليف'}[k]||k}
function stateAr(s){return {draft:'مسودة',pending_approval:'ينتظر الموافقة',approved:'معتمد',scheduled:'مجدول',published:'منشور',rejected:'مرفوض',frozen:'مجمّد'}[s]||s}
function reasonAr(r){
 if(!r)return 'غير متاح';
 var i=String(r).indexOf(':'),k=(i<0?String(r):String(r).slice(0,i)).trim(),v=i<0?'':String(r).slice(i+1);
 var M={source_named:'اعتماد على اسم المصدر بدل الرابط',source_name_used:'اعتماد على اسم المصدر بدل الرابط',
  number_in_text:'رقم في النص يحتاج تحققاً',missing_source:'لا يوجد رابط مصدر',no_source:'لا يوجد مصدر مسجل',low_trust_source:'مصدر منخفض الثقة'};
 if(M[k])return M[k]+(v?': '+ar(v):'');
 if(/^[a-z0-9_]+$/i.test(k))return 'سبب تقني غير مترجم'+(v?': '+v:'');
 return String(r);
}
function actionAr(a){
 var M={'content.sync':'مزامنة محتوى','modules.sync':'مزامنة وحدات','command.sync':'مزامنة الأصول والوحدات',
  'auth.login':'دخول','auth.login_link':'دخول برابط','auth.logout':'خروج','auth.password':'تغيير كلمة السر',
  'auth.link_create':'إنشاء رابط دخول','auth.link_revoke':'إبطال رابط دخول','claim.review':'مراجعة ادعاء',
  'content.create':'إنشاء عنصر','content.save':'حفظ إصدار','content.submit':'إرسال للموافقة','content.publish':'نشر',
  'content.delete':'حذف عنصر','content.draft_from':'إنشاء مسودة من نص','rights.status':'تحديث حقوق','rights.create':'إضافة مقطع',
  'task.status':'تحديث مهمة','publish.schedule':'جدولة نشر','publish.cancel':'إلغاء جدولة','destination.update':'تعديل وجهة'};
 return M[a]||a;
}


function passkeyBytes(s){s=String(s||'').replace(/-/g,'+').replace(/_/g,'/');while(s.length%4)s+='=';var b=atob(s),a=new Uint8Array(b.length);for(var i=0;i<b.length;i++)a[i]=b.charCodeAt(i);return a}
function passkeyB64u(buf){var a=new Uint8Array(buf),s='';for(var i=0;i<a.length;i++)s+=String.fromCharCode(a[i]);return btoa(s).replaceAll('=','').replaceAll('+','-').replaceAll('/','_')}
async function passkeyLogin(){
 var btn=q('#passkeyLoginBtn');
 if(!navigator.credentials||!window.PublicKeyCredential){loginView('المتصفح لا يدعم الدخول بمفتاح المرور. افتح الرابط في Chrome أو متصفح يدعم Passkeys.');return}
 if(btn){btn.disabled=true;btn.textContent='جارٍ التحقق من البصمة…'}
 try{
  var o=await api('/api/auth/passkeys/login/options',{method:'POST',body:{}});
  var credential=await navigator.credentials.get({publicKey:{
   challenge:passkeyBytes(o.challenge),rpId:o.rpId,timeout:o.timeout||60000,userVerification:o.userVerification||'required'
  }});
  if(!credential)throw new Error('لم يتم اختيار مفتاح مرور');
  var response=credential.response;
  var result=await api('/api/auth/passkeys/login/verify',{method:'POST',body:{credential:{
   id:credential.id,rawId:passkeyB64u(credential.rawId),type:credential.type,response:{
    clientDataJSON:passkeyB64u(response.clientDataJSON),
    authenticatorData:passkeyB64u(response.authenticatorData),
    signature:passkeyB64u(response.signature),
    userHandle:response.userHandle?passkeyB64u(response.userHandle):null
   }
  }}});
  if(!result.token)throw new Error('الخادم لم يُرجع جلسة دخول');
  localStorage.setItem(K,result.token);
  boot();
 }catch(e){
  var msg=e&&e.name==='NotAllowedError'?'لم تكتمل البصمة أو تم إلغاء الطلب. حاول مرة أخرى.':(e.message||'تعذر تسجيل الدخول بمفتاح المرور.');
  loginView(msg);
 }
}

async function passkeyEnroll(){
 if(!navigator.credentials||!window.PublicKeyCredential){toast('المتصفح لا يدعم مفاتيح المرور.',1);return}
 try{
  var o=await api('/api/auth/passkeys/register/options',{method:'POST',body:{}});
  o.challenge=passkeyBytes(o.challenge);o.user.id=passkeyBytes(o.user.id);
  (o.excludeCredentials||[]).forEach(function(x){x.id=passkeyBytes(x.id)});
  var credential=await navigator.credentials.create({publicKey:o});
  if(!credential)throw new Error('لم يتم إنشاء مفتاح المرور');
  var response=credential.response,transports=response.getTransports?response.getTransports():[];
  await api('/api/auth/passkeys/register/verify',{method:'POST',body:{label:(q('#passkeyLabel')||{}).value||'جهاز جديد',
   credential:{id:credential.id,rawId:passkeyB64u(credential.rawId),type:credential.type,response:{
    clientDataJSON:passkeyB64u(response.clientDataJSON),attestationObject:passkeyB64u(response.attestationObject),transports:transports}}}});
  toast('تم تسجيل مفتاح المرور على هذا الجهاز');settings();
 }catch(e){toast('تعذر تسجيل مفتاح المرور: '+e.message,1)}
}
/* ---------- ١٢. الإعدادات ---------- */
function settings(){
 setTab('settings');loading();
 Promise.all([api('/api/settings'),api('/api/platform'),api('/api/auth/passkeys'),api('/api/auth/sessions')]).then(function(r){
  var d=r[0],p=r[1],passkeys=(r[2].passkeys||[]),sessions=(r[3].sessions||[]);
  var s='<div class="card"><h3>الحساب</h3><div class="kv"><b>الاسم</b><span>'+esc(d.user.name||'غير متاح')+'</span>'+
   '<b>البريد</b><span dir="ltr">'+esc(d.user.email)+'</span><b>الدور</b><span>'+esc(d.user.role)+'</span>'+
   '<b>انتهاء الجلسة</b><span>'+fmt(d.session_expires_at)+' ('+ar(d.session_days)+' يوماً)</span>'+
   '<b>جلسات مفتوحة</b><span>'+ar(d.sessions)+'</span></div></div>';
  s+='<div class="card"><h3>الدخول بمفتاح المرور والبصمة</h3><div class="sub">يمكن للجهاز استخدام بصمة الإصبع أو الوجه أو قفل الشاشة وفق ما يدعمه. المنصة لا تصل إلى بيانات البصمة ولا تخزنها.</div>'+
    '<input id="passkeyLabel" placeholder="اسم الجهاز، مثل هاتفي الأساسي">'+
    '<div class="btns"><button class="act" data-act="passkey-add">إضافة بصمة/مفتاح مرور لهذا الجهاز</button></div>'+
    '<div class="sub">المفاتيح المسجلة: '+ar(passkeys.length)+'</div>'+
    (passkeys.length?passkeys.map(function(k){return '<div class="it"><b>'+esc(k.label)+'</b><div class="sub">أُضيف: '+fmt(k.created_at)+' · آخر استخدام: '+(k.last_used_at?fmt(k.last_used_at):'لم يستخدم بعد')+'</div><div class="btns"><button class="ghost" data-act="passkey-rename" data-id="'+esc(k.credential_id)+'">إعادة تسمية</button><button class="ghost" data-act="passkey-revoke" data-id="'+esc(k.credential_id)+'">إبطال</button></div></div>'}).join(''):'<div class="empty">لا توجد مفاتيح مرور مسجلة حتى الآن.</div>')+'</div>';
   s+='<div class="card"><h3>الجلسات المفتوحة</h3>'+sessions.map(function(x){return '<div class="it"><div class="m"><span class="chip '+(x.current?'ok':'')+'">'+(x.current?'الجلسة الحالية':'جلسة أخرى')+'</span><span>'+fmt(x.created_at)+'</span></div><div class="sub">تنتهي: '+fmt(x.expires_at)+'</div>'+(x.current?'':'<button class="ghost" data-act="session-revoke" data-id="'+esc(x.id)+'">إبطال الجلسة</button>')+'</div>'}).join('')+'</div>';
   s+='<div class="sec">روابط الدخول</div>';
  d.links.forEach(function(l){
   s+='<div class="card"><div class="m"><span class="chip '+(l.revoked_at?'bad':'ok')+'">'+(l.revoked_at?'مُبطل':'صالح')+'</span>'+
    '<span>'+esc(l.label||'بلا اسم')+'</span><span>استُخدم '+ar(l.use_count)+' مرة</span>'+
    (l.last_used_at?'<span>آخر استخدام '+fmt(l.last_used_at)+'</span>':'')+'</div>'+
    (l.revoked_at?'':'<div class="btns"><button class="ghost" data-act="revoke-link" data-id="'+l.id+'">إبطال الرابط</button></div>')+'</div>';
  });
  s+='<div class="sec">الوجهات</div>';
  p.destinations.forEach(function(x){
   var pb=x.publish||null;
   s+='<div class="card"><div style="font-weight:600">'+esc(x.name)+'</div>'+
    '<div class="m" style="margin:6px 0"><span class="chip">'+esc(x.kind)+'</span>'+
    '<span class="chip '+(x.active?'ok':'bad')+'">'+(x.active?'مفعّلة':'موقوفة')+'</span>'+
    (pb?'<span class="chip '+(pb.can_publish?'ok':'bad')+'">'+(pb.can_publish?'تنفع تنشر':'مش هينفع تنشر')+'</span>':'')+
    '<span class="chip '+(x.approval_required?'warn':'')+'">'+(x.approval_required?'موافقة مطلوبة':'نشر مباشر')+'</span></div>'+
    (pb&&!pb.can_publish?'<div class="sub" style="color:'+(pb.needs_action?'var(--gold)':'#ff8a8a')+'">'+esc(pb.publish_why||'')+'</div>':'')+
    '<div class="btns"><button class="ghost" data-act="dest" data-id="'+x.id+'" data-v="active">'+(x.active?'إيقاف':'تفعيل')+'</button>'+
    '<button class="ghost" data-act="dest" data-id="'+x.id+'" data-v="approval">'+(x.approval_required?'إلغاء شرط الموافقة':'اشتراط الموافقة')+'</button></div></div>';
  });
  s+='<div class="sec">المزامنة</div><div class="card"><div class="kv"><b>آخر مزامنة</b><span>'+
   (d.last_sync?esc(actionAr(d.last_sync.action))+' · '+fmt(d.last_sync.at):'غير متاح')+'</span></div></div>';
  s+='<div class="btns"><button class="ghost" data-act="logout">تسجيل الخروج</button></div>';
  q('#app').innerHTML=s;
 }).catch(function(e){fail('الإعدادات',e)});
}

/* ---------- التوجيه ---------- */

function intelEarlyLoad(){
 var host=q('#intelEarly');if(!host)return;
 host.innerHTML='<div class="sub">جاري تحميل الموضوعات والإنذارات...</div>';
 Promise.all([api('/api/intel/topics'),api('/api/intel/warnings?status=all')]).then(function(pair){
  var topics=pair[0].topics||[],warnings=pair[1].warnings||[];
  var s='<div class="card"><h3>الإنذار المبكر</h3><div class="sub">أنشئ موضوع رصد، اربط به موادًا موثقة، ثم شغّل الفحص. كل إنذار يحتاج مراجعة بشرية ولا يُنشر تلقائيًا.</div>'+
  '<div class="grid" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px;margin-top:10px"><input id="intelTopicTitle" placeholder="اسم الموضوع" maxlength="180"><input id="intelTopicSlug" placeholder="معرّف بالإنجليزية مثل mahalla-roads" maxlength="80"><input id="intelTopicKeys" placeholder="كلمات مفتاحية" maxlength="500"></div>'+
  '<div class="btns" style="margin-top:8px"><button class="act" data-act="intel-topic-add">إضافة موضوع رصد</button></div></div>';
  s+='<div class="card"><h3>موضوعات الرصد ('+ar(topics.length)+')</h3>';
  if(!topics.length)s+='<div class="empty">لا توجد موضوعات بعد.</div>';
  topics.forEach(function(t){s+='<div class="it"><b>'+esc(t.title)+'</b><div class="m"><span class="chip">'+esc(t.slug)+'</span><span class="chip">'+ar(t.item_count||0)+' مادة مرتبطة</span></div>'+
   '<div class="grid" style="display:grid;grid-template-columns:minmax(0,1fr) auto;gap:7px;margin-top:8px"><input id="intelItem-'+t.id+'" type="number" min="1" placeholder="رقم المادة لربطها"><button class="ghost" data-act="intel-link-item" data-id="'+t.id+'">ربط المادة</button></div>'+
   '<div class="btns"><button class="act" data-act="intel-scan" data-id="'+t.id+'">شغّل فحص آخر 24 ساعة</button></div></div>'});
  s+='</div><div class="card"><h3>الإنذارات ('+ar(warnings.length)+')</h3><div class="m">';
  (pair[1].counts||[]).forEach(function(x){s+='<span class="chip">'+esc(x.status)+': '+ar(x.n)+'</span>'});
  if(pair[1].accuracy!=null)s+='<span class="chip">نسبة التأكيد: '+ar(pair[1].accuracy)+'%</span>';
  s+='</div>';if(!warnings.length)s+='<div class="empty">لا توجد إنذارات مسجلة.</div>';
  warnings.forEach(function(w){var pending=w.status==='pending_review';s+='<div class="it"><b>'+esc(w.headline)+'</b><div class="m"><span class="chip">'+esc(w.level)+'</span><span class="chip">'+esc(w.topic_title)+'</span><span class="chip">'+esc(w.status)+'</span><span class="chip">ثقة '+ar(Math.round(Number(w.confidence)*100))+'%</span><span class="chip">'+ar(w.evidence_count||0)+' أدلة</span></div>'+
   '<div class="btns"><button class="ghost" data-act="intel-evidence" data-id="'+w.id+'">عرض الأدلة</button>'+(pending?'<button class="act" data-act="intel-review" data-id="'+w.id+'" data-v="confirmed">تأكيد</button><button class="ghost" data-act="intel-review" data-id="'+w.id+'" data-v="dismissed">رفض الإنذار</button>':'')+'</div><div class="sub" id="intelEvidence-'+w.id+'"></div></div>'});
  host.innerHTML=s+'</div>';
 }).catch(function(e){host.innerHTML='<div class="card"><div class="sub" style="color:var(--bad)">تعذر تحميل الإنذار المبكر: '+esc(e.message)+'</div></div>'});
}

function intelGraphLoad(){
 var host=q('#intelGraph');if(!host)return;
 host.innerHTML='<div class="sub">جاري تحميل الرسم المعرفي...</div>';
 api('/api/intel/graph').then(function(d){
  var entities=d.entities||[],rels=d.relationships||[];
  var accepted=entities.filter(function(e){return e.review_status==='accepted'&&!e.merged_into});
  var s='<div class="card"><h3>الرسم المعرفي</h3><div class="sub">كيانات وعلاقات موثقة. كل كيان أو علاقة جديدة تظل قيد المراجعة حتى يراجعها محرر مخوّل؛ لا نستنتج علاقات حساسة تلقائيًا.</div>'+
   '<div class="m" style="margin:8px 0"><span class="chip">كيانات: '+ar(entities.length)+'</span><span class="chip">علاقات: '+ar(rels.length)+'</span>'+
   '<span class="chip warn">كيانات تنتظر: '+ar((d.entity_counts||[]).filter(function(x){return x.status==='pending_review'}).reduce(function(n,x){return n+Number(x.n)},0))+'</span></div>'+
   '<div class="grid" style="display:grid;grid-template-columns:minmax(0,1fr) auto;gap:7px;margin:10px 0"><input id="graphExtractItem" type="number" min="1" placeholder="رقم مادة لاستخراج الإشارات المطابقة حرفيًا"><button class="ghost" data-act="graph-extract">استخراج الإشارات</button></div>'+
   '<details><summary>إضافة كيان موثق</summary><div class="grid" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:7px;margin-top:8px">'+
   '<select id="graphKind"><option value="person">شخص</option><option value="organization">مؤسسة</option><option value="location">مكان</option><option value="event">حدث</option><option value="story">قصة</option><option value="source">مصدر</option></select>'+
   '<input id="graphName" placeholder="اسم الكيان" maxlength="180"><input id="graphAliases" placeholder="أسماء بديلة (اختياري)">'+
   '<input id="graphItem" type="number" min="1" placeholder="رقم مادة مرجعية (اختياري)"><input id="graphUrl" placeholder="أو رابط مصدر https://" dir="ltr">'+
   '<input id="graphExcerpt" placeholder="مقتطف الدليل (اختياري)"></div><div class="btns"><button class="act" data-act="graph-entity-add">إرسال للمراجعة</button></div></details></div>';
  s+='<div class="card"><h3>الكيانات</h3>';
  if(!entities.length)s+='<div class="empty">لا توجد كيانات مسجلة.</div>';
  entities.forEach(function(e){
   s+='<div class="it"><b>'+esc(e.name)+'</b><div class="m"><span class="chip">'+esc(e.kind)+'</span><span class="chip '+(e.review_status==='accepted'?'ok':e.review_status==='rejected'?'bad':'warn')+'">'+esc(e.review_status)+'</span>'+
   '<span class="chip">'+ar(e.evidence_count||0)+' دليل</span><span class="chip">'+ar(e.mention_count||0)+' ذكر</span></div>'+
   (e.aliases?'<div class="sub">أسماء بديلة: '+esc(e.aliases)+'</div>':'')+
   '<div class="btns"><button class="ghost" data-act="graph-evidence" data-id="'+e.id+'">الأدلة والظهور</button>'+
   (e.review_status==='pending_review'?'<button class="act" data-act="graph-entity-review" data-id="'+e.id+'" data-v="accepted">قبول</button><button class="ghost" data-act="graph-entity-review" data-id="'+e.id+'" data-v="rejected">رفض</button>':'')+
   (d.permissions&&d.permissions.merge_split&&e.review_status==='accepted'&&!e.merged_into?'<button class="ghost" data-act="graph-merge" data-id="'+e.id+'">دمج في كيان آخر</button><button class="ghost" data-act="graph-split" data-id="'+e.id+'">فصل إشارات</button>':'')+
   (e.merged_into?'<span class="chip">مدمج في #'+ar(e.merged_into)+'</span>':'')+
   '</div><div class="sub" id="graphEvidence-'+e.id+'"></div></div>';
  });
  s+='</div><div class="card"><h3>إضافة علاقة بين كيانين مقبولين</h3>';
  if(accepted.length<2)s+='<div class="empty">يلزم قبول كيانين على الأقل قبل إنشاء علاقة.</div>';
  else s+='<div class="grid" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:7px">'+
   '<select id="graphFrom">'+accepted.map(function(e){return '<option value="'+e.id+'">'+esc(e.name)+'</option>'}).join('')+'</select>'+
   '<select id="graphTo">'+accepted.map(function(e){return '<option value="'+e.id+'">'+esc(e.name)+'</option>'}).join('')+'</select>'+
   '<input id="graphRelKind" placeholder="نوع العلاقة، مثل: يعمل لدى">'+
   '<input id="graphRelItem" type="number" min="1" placeholder="رقم مادة الدليل (اختياري)">'+
   '<input id="graphRelUrl" placeholder="أو رابط دليل https://" dir="ltr">'+
   '<input id="graphRelNote" placeholder="ملاحظة توضح الدليل"></div><div class="btns"><button class="act" data-act="graph-rel-add">إرسال العلاقة للمراجعة</button></div>';
  s+='</div><div class="card"><h3>العلاقات</h3>';
  if(!rels.length)s+='<div class="empty">لا توجد علاقات بعد.</div>';
  rels.forEach(function(r){s+='<div class="it"><b>'+esc(r.from_name)+' ← '+esc(r.kind)+' → '+esc(r.to_name)+'</b><div class="m"><span class="chip '+(r.status==='accepted'?'ok':r.status==='rejected'?'bad':'warn')+'">'+esc(r.status)+'</span>'+
   (r.evidence_url?'<span class="chip">رابط دليل</span>':'')+(r.evidence_item_id?'<span class="chip">مادة #'+ar(r.evidence_item_id)+'</span>':'')+'</div>'+
   (r.evidence_note?'<div class="sub">'+esc(r.evidence_note)+'</div>':'')+
   (r.status==='pending_review'?'<div class="btns"><button class="act" data-act="graph-rel-review" data-id="'+r.id+'" data-v="accepted">قبول العلاقة</button><button class="ghost" data-act="graph-rel-review" data-id="'+r.id+'" data-v="rejected">رفض العلاقة</button></div>':'')+'</div>'});
  host.innerHTML=s+'</div>';
 }).catch(function(e){host.innerHTML='<div class="card"><div class="sub" style="color:var(--bad)">تعذر تحميل الرسم المعرفي: '+esc(e.message)+'</div></div>'});
}

function intelCaseDetailLoad(id){
 var host=q('#intelCaseDetail');if(!host)return;
 host.innerHTML='<div class="sub">جاري تحميل ملف القضية...</div>';
 api('/api/intel/cases/'+id).then(function(d){
  var k=d.case, s='<div class="card"><h3>'+esc(k.code)+' — '+esc(k.title)+'</h3><div class="m"><span class="chip">'+esc(k.sensitivity)+'</span><span class="chip">'+esc(k.status)+'</span><span class="chip">عضويتك: '+esc(k.role)+'</span></div>'+
   '<div class="sub">'+esc(k.summary||'لا يوجد ملخص مسجل')+'</div><h4>الأدلة ('+ar(d.evidence.length)+')</h4>';
  if(!d.evidence.length)s+='<div class="empty">لا توجد أدلة ظاهرة لهذه العضوية.</div>';
  d.evidence.forEach(function(e){s+='<div class="it"><b>'+esc(e.kind)+'</b> '+esc(e.description)+'<div class="m"><span class="chip">'+(e.protected_source?'مصدر محمي':'عادي')+'</span>'+(e.ref?'<span class="chip">'+esc(e.ref)+'</span>':'')+'</div></div>'});
  s+='<h4>الأسئلة ('+ar(d.questions.length)+')</h4>';
  d.questions.forEach(function(qr){s+='<div class="it">'+esc(qr.body)+'<div class="m"><span class="chip">'+esc(qr.status)+'</span></div>'+(qr.answer?'<div class="sub">الإجابة: '+esc(qr.answer)+'</div>':(k.role!=='viewer'?'<button class="ghost" data-act="case-answer" data-id="'+id+'" data-qid="'+qr.id+'">إجابة السؤال</button>':''))+'</div>'});
  s+='<h4>الخط الزمني ('+ar(d.timeline.length)+')</h4>';
  d.timeline.forEach(function(t){s+='<div class="it"><b>'+esc(t.at_time)+'</b><div class="sub">'+esc(t.body)+'</div></div>'});
  if(k.role!=='viewer'){
   s+='<details><summary>إضافة دليل أو سؤال أو حدث</summary><div class="grid" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:7px;margin-top:8px">'+
    '<select id="caseEvidenceKind-'+id+'"><option value="document">مستند</option><option value="link">رابط</option><option value="photo">صورة</option><option value="video">فيديو</option><option value="note">ملاحظة</option><option value="interview">مقابلة</option></select>'+
    '<input id="caseEvidenceText-'+id+'" placeholder="وصف الدليل">'+
    '<input id="caseEvidenceRef-'+id+'" placeholder="مرجع/رابط الدليل">'+
    (k.role==='owner'?'<label><input type="checkbox" id="caseProtected-'+id+'"> مصدر محمي (يراه مالك القضية فقط)</label>':'')+
    '</div><div class="btns"><button class="act" data-act="case-evidence-add" data-id="'+id+'">إضافة الدليل</button></div>'+
    '<input id="caseQuestion-'+id+'" placeholder="سؤال تحقيق جديد"><button class="ghost" data-act="case-question-add" data-id="'+id+'">إضافة سؤال</button>'+
    '<div class="grid" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:7px;margin-top:8px"><input id="caseTimelineTime-'+id+'" placeholder="التاريخ/الوقت"><input id="caseTimelineText-'+id+'" placeholder="حدث في الخط الزمني"></div>'+
    '<button class="ghost" data-act="case-timeline-add" data-id="'+id+'">إضافة حدث زمني</button></details>';
  }
  if(k.role==='owner')s+='<div class="btns"><button class="ghost" data-act="case-access-log" data-id="'+id+'">سجل الوصول</button></div><div class="sub" id="caseAccessLog-'+id+'"></div>'+
   '<details><summary>إضافة عضو للقضية</summary><input id="caseMember-'+id+'" type="number" min="1" placeholder="رقم حساب الموظف"><select id="caseMemberRole-'+id+'"><option value="collaborator">متعاون</option><option value="viewer">مشاهد</option></select><button class="ghost" data-act="case-member-add" data-id="'+id+'">إضافة العضو</button></details>';
  host.innerHTML=s+'</div>';
 }).catch(function(e){host.innerHTML='<div class="card"><div class="sub" style="color:var(--bad)">تعذر فتح القضية: '+esc(e.message)+'</div></div>'});
}
function intelCasesLoad(){
 var host=q('#intelCases');if(!host)return;
 api('/api/intel/cases').then(function(d){
  var cases=d.cases||[],s='<div class="card"><h3>مكتب التحقيقات</h3><div class="sub">ملفات القضايا متاحة للأعضاء المحددين فقط. كل قراءة مسجلة، والمصادر المحمية لا تظهر إلا لمالك القضية المحدد كعضو مالك.</div>'+
   '<details><summary>فتح قضية جديدة</summary><div class="grid" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:7px;margin-top:8px"><input id="caseCode" placeholder="كود القضية"><input id="caseTitle" placeholder="عنوان القضية"><input id="caseSummary" placeholder="ملخص أولي"><select id="caseSensitivity"><option value="internal">داخلي</option><option value="restricted" selected>مقيّد</option><option value="confidential">سري</option></select></div><button class="act" data-act="case-create">إنشاء القضية</button></details></div>';
  s+='<div class="card"><h3>قضاياك ('+ar(cases.length)+')</h3>';
  if(!cases.length)s+='<div class="empty">لا توجد قضايا مضافة لعضويتك.</div>';
  cases.forEach(function(k){s+='<div class="it"><b>'+esc(k.code)+' — '+esc(k.title)+'</b><div class="m"><span class="chip">'+esc(k.sensitivity)+'</span><span class="chip">'+esc(k.status)+'</span><span class="chip">'+esc(k.role)+'</span><span class="chip">'+ar(k.evidence_count||0)+' دليل ظاهر</span><span class="chip">'+ar(k.open_questions||0)+' سؤال مفتوح</span></div><button class="ghost" data-act="case-open" data-id="'+k.id+'">فتح ملف القضية</button></div>'});
  host.innerHTML=s+'</div><div id="intelCaseDetail"></div>';
 }).catch(function(e){host.innerHTML='<div class="card"><div class="sub" style="color:var(--bad)">تعذر تحميل مكتب التحقيقات: '+esc(e.message)+'</div></div>'});
}

function intelForensicsLoad(){
 var host=q('#intelForensics');if(!host)return;
 api('/api/intel/forensics/jobs').then(function(d){
  var jobs=d.jobs||[],cap=d.capabilities||{};
  var s='<div class="card"><h3>فحص الوسائط والأدلة الرقمية</h3><div class="sub">حساب SHA-256 وحجم الملف ونوعه. الملف يُقرأ مؤقتًا ولا تُخزّن نسخة منه. البصمة لا تثبت أن الصورة أو الفيديو أصلي أو مفبرك.</div>'+
   '<div class="m"><span class="chip '+(cap.sha256?'ok':'warn')+'">SHA-256 '+(cap.sha256?'متاح':'غير متاح')+'</span><span class="chip">تحليل EXIF غير مفعّل</span><span class="chip">التشابه البصري غير مفعّل</span><span class="chip">البحث العكسي غير مفعّل</span></div>'+
   '<div class="grid" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:7px;margin-top:10px"><input id="forensicFile" type="file" accept="image/*,video/*"><input id="forensicItem" type="number" min="1" placeholder="رقم المادة المرتبطة (اختياري)"></div>'+
   '<div class="btns"><button class="act" data-act="forensic-upload">احسب البصمة وسجّل الفحص</button></div></div>'+
   '<div class="card"><h3>سجل الفحوصات ('+ar(jobs.length)+')</h3>';
  if(!jobs.length)s+='<div class="empty">لا توجد ملفات مفحوصة حتى الآن.</div>';
  jobs.forEach(function(j){s+='<div class="it"><b>'+esc(j.source_path)+'</b><div class="m"><span class="chip">'+esc(j.kind)+'</span><span class="chip">'+ar(j.byte_size)+' بايت</span><span class="chip">'+(j.review_note?'تمت مراجعة الملاحظة':'بانتظار ملاحظة تحريرية')+'</span></div>'+
   '<div class="sub" dir="ltr" style="overflow-wrap:anywhere">'+esc(j.sha256)+'</div>'+
   '<div class="sub">أنشأه: '+esc(j.created_by_name||'غير معروف')+' · '+esc(j.created_at)+'</div>'+
   '<div class="btns"><button class="ghost" data-act="forensic-detail" data-id="'+j.id+'">تفاصيل الفحص</button><button class="ghost" data-act="forensic-review" data-id="'+j.id+'">إضافة ملاحظة مراجعة</button></div><div class="sub" id="forensicDetail-'+j.id+'"></div></div>'});
  host.innerHTML=s+'</div>';
 }).catch(function(e){host.innerHTML='<div class="card"><div class="sub" style="color:var(--bad)">تعذر تحميل سجل الفحوصات: '+esc(e.message)+'</div></div>'});
}

function intelCoverageLoad(){
 var host=q('#intelCoverage');if(!host)return;
 Promise.all([api('/api/intel/gaps?status=all'),api('/api/intel/followups?status=all')]).then(function(pair){
  var gaps=pair[0].gaps||[],tasks=pair[1].tasks||[];
  var s='<div class="card"><h3>فجوات التغطية</h3><div class="sub">الفجوة تعني أن مصادرنا المرصودة تتناول موضوعًا ولم نجد له تغطية معتمدة أو منشورة في الفترة نفسها. لا تعني اتهامًا أو تقصيرًا مثبتًا.</div>'+
   '<div class="btns"><button class="act" data-act="coverage-scan">افحص فجوات آخر 24 ساعة</button></div></div>'+
   '<div class="card"><h3>قائمة الفجوات ('+ar(gaps.length)+')</h3>';
  if(!gaps.length)s+='<div class="empty">لا توجد فجوات مسجلة.</div>';
  gaps.forEach(function(g){s+='<div class="it"><b>'+esc(g.topic_title)+'</b><div class="m"><span class="chip">'+esc(g.status)+'</span><span class="chip">'+ar(g.external_items)+' مادة خارجية</span><span class="chip">'+ar(g.external_sources)+' مصدر</span><span class="chip">'+ar(g.our_items)+' تغطية معتمدة</span><span class="chip">درجة '+ar(g.score)+'</span></div>'+
   '<div class="sub">نافذة الرصد: '+ar(g.window_hours)+' ساعة · '+esc(g.created_at)+'</div>'+
   (g.status==='open'?'<div class="btns"><button class="act" data-act="gap-convert" data-id="'+g.id+'">تحويل لمهمة متابعة</button><button class="ghost" data-act="gap-dismiss" data-id="'+g.id+'">استبعاد الفجوة</button></div>':'')+'</div>'});
  s+='</div><div class="card"><h3>مهام المتابعة ('+ar(tasks.length)+')</h3>';
  if(!tasks.length)s+='<div class="empty">لا توجد مهام متابعة مسجلة.</div>';
  tasks.forEach(function(t){s+='<div class="it"><b>'+esc(t.body)+'</b><div class="m"><span class="chip">'+esc(t.kind)+'</span><span class="chip">'+esc(t.status)+'</span><span class="chip">'+esc(t.reason)+'</span></div>'+
   '<div class="sub">المسؤول: '+esc(t.assignee_name||'غير معيّن')+' · الاستحقاق: '+esc(t.due_on||'غير محدد')+'</div>'+
   (t.response?'<div class="sub">الرد: '+esc(t.response)+'</div>':'')+
   '<div class="grid" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:6px;margin-top:7px"><input id="followAssignee-'+t.id+'" type="number" min="1" placeholder="رقم المسؤول"><input id="followDue-'+t.id+'" type="date"></div>'+
   '<div class="btns"><button class="ghost" data-act="follow-assign" data-id="'+t.id+'">تعيين وموعد</button>'+
   (t.status==='open'?'<button class="act" data-act="follow-advance" data-id="'+t.id+'" data-v="sent">تسجيل الإرسال</button>':t.status==='sent'?'<button class="act" data-act="follow-advance" data-id="'+t.id+'" data-v="answered">تسجيل الرد</button>':t.status==='answered'?'<button class="act" data-act="follow-advance" data-id="'+t.id+'" data-v="closed">إغلاق المهمة</button>':'')+'</div></div>'});
  host.innerHTML=s+'</div>';
 }).catch(function(e){host.innerHTML='<div class="card"><div class="sub" style="color:var(--bad)">تعذر تحميل الفجوات والمتابعات: '+esc(e.message)+'</div></div>'});
}
function intel(){
 setTab('intel');loading();
 api('/api/intel').then(function(d){
  var L=d.modules_summary||{total:d.modules.length,live:0,off:d.modules.length};
  var s='<div class="card"><div class="sub">كل وحدة هنا سطحها حقيقي على بياناتك. اللي مش شغال مكتوب «غير مفعّل» والمطلوب لتشغيله بالضبط.</div>'+
   '<div class="m" style="margin-top:8px"><span class="chip ok">'+ar(L.live)+' شغالة</span><span class="chip warn">'+ar(L.off)+' غير مفعّلة</span>'+
   '<span class="chip">'+ar(d.stats.claims)+' ادعاء</span><span class="chip">'+ar(d.stats.sources)+' مصدر</span>'+
   '<span class="chip">'+ar(d.stats.comments)+' تعليق</span></div>'+
   '<div class="sub" style="margin-top:6px">آخر تحديث للبيانات: '+(d.generated_at?fmt(d.generated_at):'غير متاح')+'</div></div>';

  // لقطة تشغيلية من نفس استجابة D1؛ لا نعرض تحذيرات تنبؤية قبل وجود محرك أدلة ومراجعة معتمد.
  var pendingClaims=(d.claims.byStatus||[]).reduce(function(n,x){
   return n+(['verified','supported'].indexOf(String(x.status||''))<0?(Number(x.n)||0):0);
  },0);
  var pendingRights=(d.rights||[]).filter(function(x){return x.status!=='cleared'&&x.status!=='denied'}).length;
  var inactiveSources=(d.sources||[]).filter(function(x){return !Number(x.active)}).length;
  s+='<section class="card"><div style="font-weight:700">مؤشرات التشغيل المباشرة</div>'+
   '<div class="grid" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(125px,1fr));gap:8px;margin-top:10px">'+
   '<div class="it"><div class="sub">مصادر نشطة</div><div style="font-size:22px;font-weight:700">'+ar(d.stats.sources_on||0)+' / '+ar(d.stats.sources||0)+'</div><div class="sub">'+ar(inactiveSources)+' متوقفة</div></div>'+
   '<div class="it"><div class="sub">مواد مرصودة</div><div style="font-size:22px;font-weight:700">'+ar(d.stories.length)+'</div><div class="sub">في قائمة الرادار الحالية</div></div>'+
   '<div class="it"><div class="sub">ادعاءات تحتاج مراجعة</div><div style="font-size:22px;font-weight:700">'+ar(pendingClaims)+'</div><div class="sub">غير محسومة وفق الحالة المسجلة</div></div>'+
   '<div class="it"><div class="sub">حقوق تحتاج مراجعة</div><div style="font-size:22px;font-weight:700">'+ar(pendingRights)+'</div><div class="sub">من سجل الحقوق الحالي</div></div>'+
   '<div class="it"><div class="sub">مهام مفتوحة</div><div style="font-size:22px;font-weight:700">'+ar(d.stats.tasks||0)+'</div><div class="sub">مسجلة في قاعدة البيانات</div></div></div>'+
   '<div class="btns" style="margin-top:10px">'+
   '<button class="ghost" data-act="tab" data-id="watch">الرصد والتتبع</button>'+
   '<button class="ghost" data-act="tab" data-id="claims">مراجعة الادعاءات</button>'+
   '<button class="ghost" data-act="tab" data-id="rights">مراجعة الحقوق</button>'+
   '<button class="ghost" data-act="tab" data-id="tasks">المهام المفتوحة</button></div>'+
   '<div class="sub" style="margin-top:7px">المؤشرات محسوبة من البيانات المسجلة وقت فتح الصفحة؛ لا تمثل تنبؤًا أو تقييمًا آليًا للمصداقية.</div></section>';

  s+='<div id="intelEarly"></div>';
  s+='<div id="intelGraph"></div>';
  s+='<div id="intelCases"></div>';
  s+='<div id="intelForensics"></div>';
  s+='<div id="intelCoverage"></div>';
  s+='<details class="card" open><summary>رادار القصص ('+ar(d.stories.length)+')</summary>';
  if(!d.stories.length)s+='<div class="empty">لا قصص في الرصد.</div>';
  d.stories.forEach(function(x){
   var act=x.kind==='intake'?'open-radar':'open-editor';
   s+='<div class="it"><div style="font-weight:600">'+esc((x.title||'بلا عنوان').slice(0,120))+'</div>'+
    '<div class="m" style="margin:5px 0">'+(x.platform?'<span class="chip">'+esc(x.platform)+'</span>':'')+
    (x.publisher?'<span class="chip">'+esc(x.publisher)+'</span>':'')+
    (x.claims?'<span class="chip warn">'+ar(x.claims)+' ادعاء</span>':'<span class="chip">لا ادعاءات</span>')+
    (x.verification?'<span class="chip">'+esc(x.verification==='checking'?'التحقق: قيد الفحص':x.verification)+'</span>':'')+'</div>'+
    '<div class="sub">ليه في الرصد: '+esc(x.why||(x.kind==='intake'?'دخلت الرصد بإدخال يدوي منك':('ورد من المصدر '+(x.source_name||'غير معروف'))))+'</div>'+
    '<div class="sub">الوقت: '+((x.published_at)?fmt(x.published_at):'غير متاح')+'</div>'+
    '<div class="btns"><button class="ghost" data-act="'+act+'" data-id="'+x.id+'">افتح المادة</button></div></div>';
  });
  s+='</details>';

  s+='<details class="card"><summary>استخبارات المصادر ('+ar(d.sources.length)+')</summary>'+
   '<div class="sub">كل مصدر: اللي أنتجه فعلاً وآخر إنتاج وحالته. الإيقاف والحذف بيتنفّذوا على دورة الجمع القادمة.</div>';
  d.sources.forEach(function(x){
   s+='<div class="it"><div style="font-weight:600">'+esc(x.name)+'</div>'+
    '<div class="m" style="margin:5px 0"><span class="chip '+(x.active?'ok':'bad')+'">'+(x.active?'شغال':'موقوف')+'</span>'+
    '<span class="chip">'+ar(x.produced==null?0:x.produced)+' عنصر أنتجه</span>'+
    '<span class="chip">'+(x.trust_score==null?'غير مُقيَّم':ar(x.trust_score)+'/100')+'</span></div>'+
    '<div class="sub">آخر إنتاج: '+(x.last_at?fmt(x.last_at):'غير متاح')+'</div>'+
    '<div class="btns"><button class="ghost" data-act="src-state" data-id="'+x.id+'" data-v="'+(x.active?0:1)+'">'+(x.active?'إيقاف':'تشغيل')+'</button>'+
    '<button class="ghost" data-act="src-del" data-id="'+x.id+'">حذف</button></div></div>';
  });
  s+='<div class="it"><div style="font-weight:600">إضافة مصدر</div>'+
   '<input id="sn" placeholder="اسم المصدر">'+
   '<input id="su" placeholder="رابط RSS" dir="ltr" style="margin-top:6px">'+
   '<div class="btns"><button class="act" data-act="src-add">أضف المصدر</button></div></div></details>';

  s+='<details class="card"><summary>مدقق الادعاءات ('+ar(d.claims.total)+')</summary>';
  if(!d.claims.items.length)s+='<div class="empty">لا ادعاءات مستخرجة بعد.</div>';
  d.claims.items.forEach(function(c){
   s+='<div class="it"><div style="font-weight:600">'+esc((c.title||('العنصر #'+c.item_id)).slice(0,110))+'</div>'+
    '<div class="m" style="margin:5px 0"><span class="chip">'+ar(c.n)+' ادعاء</span>'+
    '<span class="chip '+(c.ok?'ok':'warn')+'">'+ar(c.ok||0)+' محسوم</span>'+
    '<span class="chip warn">'+ar((c.n||0)-(c.ok||0))+' لسه</span></div>'+
    '<div class="btns"><button class="ghost" data-act="open-claims" data-id="'+c.item_id+'">افحص الادعاءات</button></div></div>';
  });
  s+='</details>';

  s+='<details class="card"><summary>العقل التحريري ('+ar(d.editorial.length)+')</summary>'+
   '<div class="sub">لكل قصة: المادة اللي عندك، حالة ادعاءاتها وحقوقها، والناقص للنشر.</div>';
  if(!d.editorial.length)s+='<div class="empty">لا قصص مرتبطة بادعاءات بعد.</div>';
  d.editorial.forEach(function(e){
   s+='<div class="it"><div style="font-weight:600">'+esc((e.title||('العنصر #'+e.id)).slice(0,120))+'</div>'+
    '<div class="sub" style="margin:4px 0">'+esc((e.body||'').slice(0,180))+'</div>'+
    '<div class="m" style="margin:5px 0"><span class="chip">'+ar(e.claims)+' ادعاء</span>'+
    '<span class="chip '+(e.rights_pending?'warn':'ok')+'">'+(e.rights_pending?ar(e.rights_pending)+' حق معلّق':'الحقوق مبرأة')+'</span>'+
    '<span class="chip">'+esc(e.status||'draft')+'</span></div>'+
    '<div class="sub" style="color:var(--warn)">الناقص للنشر: '+esc(e.missing)+'</div>'+
    '<div class="btns"><button class="ghost" data-act="open-editor" data-id="'+e.id+'">افتح المحرر</button></div></div>';
  });
  s+='</details>';

  s+='<details class="card"><summary>ذكاء التعليقات ('+ar(d.comments.total)+')</summary>'+
   '<div class="sub">لكل صفحة: عدد التعليقات، مزاج الجمهور، وأكتر ساعة بيتفاعل فيها.</div>';
  if(!d.comments.pages.length)s+='<div class="empty">لا تعليقات محفوظة بعد.</div>';
  d.comments.pages.forEach(function(p){
   s+='<div class="it"><div style="font-weight:600">'+esc(p.name)+'</div>'+
    '<div class="m" style="margin:5px 0"><span class="chip">'+ar(p.n)+' تعليق</span>'+
    '<span class="chip ok">'+ar(p.pos)+' إيجابي</span><span class="chip bad">'+ar(p.neg)+' سلبي</span><span class="chip">'+ar(p.neu)+' محايد</span>'+
    '<span class="chip warn">'+(p.best_hour==null?'أفضل ساعة غير متاحة':('أفضل ساعة: '+ar(p.best_hour)+':٠٠'))+'</span></div>';
   (p.top||[]).forEach(function(c){
    s+='<div class="sub" style="border-top:1px solid var(--ln);padding-top:5px;margin-top:5px">«'+esc((c.message||'').slice(0,120))+'» · '+
     (c.polarity==='positive'?'إيجابي':c.polarity==='negative'?'سلبي':'محايد')+' · '+ar(c.likes||0)+' تفاعل</div>';
   });
   s+='</div>';
  });
  s+='</details>';

  s+='<details class="card"><summary>سجل الحقوق ('+ar(d.rights.length)+')</summary>';
  if(!d.rights.length)s+='<div class="empty">لا مقاطع مسجلة.</div>';
  d.rights.forEach(function(r){
   s+='<div class="it"><div style="font-weight:600" dir="ltr">'+esc(r.ref)+'</div>'+
    '<div class="m" style="margin:5px 0"><span class="chip '+(r.status==='cleared'?'ok':r.status==='denied'?'bad':'warn')+'">'+
    (r.status==='cleared'?'مبرأ':r.status==='denied'?'ممنوع':'قيد المراجعة')+'</span>'+
    (r.title?'<span class="chip">'+esc(r.title.slice(0,40))+'</span>':'<span class="chip">غير مرتبط بعنصر</span>')+'</div>'+
    '<div class="sub">'+esc(r.note||'لا مستند ترخيص مسجل')+'</div></div>';
  });
  s+='<div class="btns"><button class="ghost" data-act="tab" data-id="rights">افتح سجل الحقوق</button></div></details>';

  s+='<details class="card"><summary>الوحدات التشغيلية ('+ar(d.modules.length)+')</summary>';
  d.modules.forEach(function(m){
   s+='<div class="it"><div style="font-weight:600">'+ar(m.n)+'. '+esc(m.ar)+'</div>'+
    '<div class="m" style="margin:5px 0">'+(m.state==='live'
      ?'<span class="chip ok">شغالة</span>'
      :'<span class="chip warn">غير مفعّل</span>')+'</div>'+
    (m.state==='live'
      ?'<div class="btns"><button class="ghost" data-act="tab" data-id="'+m.surface.replace('#/','')+'">افتح</button></div>'
      :'<div class="sub" style="color:var(--warn)">المطلوب لتشغيلها: '+esc(m.need)+'</div>')+'</div>';
  });
  s+='</details>';

  q('#app').innerHTML=s;
  if(q('#intelEarly'))intelEarlyLoad();
  if(q('#intelGraph'))intelGraphLoad();
  if(q('#intelCases'))intelCasesLoad();
  if(q('#intelForensics'))intelForensicsLoad();
  if(q('#intelCoverage'))intelCoverageLoad();
 }).catch(function(e){fail('المركز الاستخباراتي',e)});
}

function spark(series){
 var w=300,h=56;var vs=series.map(function(p){return Number(p.value)});
 var mn=Math.min.apply(null,vs),mx=Math.max.apply(null,vs);var span=(mx-mn)||1;
 var pts=vs.map(function(v,i){var x=vs.length>1?(i/(vs.length-1))*w:0;var y=h-((v-mn)/span)*(h-10)-5;return x.toFixed(1)+','+y.toFixed(1)}).join(' ');
 return '<svg class="spark" viewBox="0 0 '+w+' '+h+'" preserveAspectRatio="none"><polyline points="'+pts+'" fill="none" stroke="#d9a93a" stroke-width="2"/></svg>'+
  '<div class="sub" style="display:flex;justify-content:space-between;direction:ltr"><span>'+esc(series[0].day)+'</span><span>'+esc(series[series.length-1].day)+'</span></div>';
}
/* ---------- الرئيسية: مركز القيادة — كل رقم من D1 ---------- */
var ACC_TABS=['نظرة عامة','المنشورات','الفيديوهات والريلز','الجمهور','التعليقات والرسائل','جدول النشر','تحقيق الأرباح','المنافسون','التحليلات','هوية الحساب'];
var HEALTH_AR={'ok':'سليم','warn':'تحت المراقبة','unknown':'غير معروف','error':'خطأ'};
function healthAr(h){return HEALTH_AR[h]||h||'غير معروف'}
function arAvg(v){return ar(String(v).replace('.','٫'))}
function na(reason){return '<span class="chip warn">غير متاح</span>'+(reason?' <span class="sub">'+esc(reason)+'</span>':'')}
function metricRow(label,val,unit,reason){
 return '<div class="kv"><b>'+esc(label)+'</b><span>'+(val==null?na(reason):(ar(val)+(unit?' '+esc(unit):'')))+'</span></div>';
}
function avHtml(name,pic){
 var L=esc(String(name||'؟').slice(0,1));
 return '<span class="av">'+(pic?'<img src="'+esc(pic)+'" alt="" loading="lazy" onerror="this.remove()">':'')+'<span class="avl">'+L+'</span></span>';
}
function kpiCards(dd){
 if(!dd||!dd.kpi)return '<div class="card"><h3>أرقام مركز القيادة</h3><div class="sub" style="color:var(--bad);margin-top:6px">تعذّر قراءة /api/dashboard. مفيش أرقام بديلة، واللي مش مقروء بيظهر «غير متاح».</div></div>';
 var k=dd.kpi;
 function dl(v,abs){
  if(abs!=null)return '<span class="dl">'+(abs>0?'+'+ar(abs)+' جديد':'بلا تغيير')+'</span>';
  if(v==null)return '<span class="dl">مفيش فترة سابقة للمقارنة</span>';
  if(v===0)return '<span class="dl">بدون تغيير عن آخر قياس</span>';
  return '<span class="dl '+(v>0?'up':'down')+'">'+(v>0?'+':'−')+ar(Math.abs(v))+' عن آخر قياس</span>';
 }
 function c(o,t){
  if(!o)return '';
  var na=(o.known===false||o.value==null);
  var v=na?'<b class="na">غير متاح</b>':'<b>'+ar(o.value)+'</b>';
  return '<div class="kpi"><span class="t">'+esc(t)+'</span>'+v+dl(o.delta, o.delta_abs)+'<span class="s">'+esc(o.label||'')+'</span></div>';
 }
 var h='<div class="kpis">'+c(k.followers,'المتابعين')+c(k.views,'مشاهدات الصفحة')+c(k.interactions,'التفاعلات')+c(k.published,'منشورات اتنشرت')+c(k.news,'مواد إخبارية (٢٤ ساعة)')+'</div>';
 h+='<div class="kpifoot">المصدر: /api/dashboard من D1 ولقطات القياس · آخر توليد: '+(dd.generated_at?fmt(dd.generated_at):'غير متاح')+'</div>';
 return h;
}
function relTime(iso){
 if(!iso)return 'غير متاح';
 var t=new Date(iso).getTime();if(isNaN(t))return 'غير متاح';
 var m=Math.round((Date.now()-t)/60000);
 if(m<1)return 'دلوقتي';
 if(m<60)return 'منذ '+ar(m)+' دقيقة';
 var h=Math.round(m/60);if(h<24)return 'منذ '+ar(h)+' ساعة';
 var d=Math.round(h/24);if(d===1)return 'امبارح';if(d<30)return 'منذ '+ar(d)+' يوم';
 return fmt(iso);
}
function quickActions(){
 return '<div class="card"><h3>إجراءات سريعة</h3><div class="btns">'+
  '<button class="act" data-act="tab" data-id="content">نشر خبر جديد</button>'+
  '<button class="ghost" data-act="tab" data-id="studio">إنشاء فيديو بالذكاء الاصطناعي</button>'+
  '<button class="ghost" data-act="tab" data-id="numbers">عرض التحليلات</button>'+
  '<button class="ghost" data-act="tab" data-id="studio">فتح استوديو المونتاج</button>'+
  '<button class="ghost" data-act="tab" data-id="assets">إدارة المصادر</button></div></div>';
}
function pagesGrid(dd,pics,acc){
 var pg=(dd&&dd.pages)||[];
 if(!pg.length)return '<div class="card"><h3>حساباتنا على فيسبوك</h3><div class="sub" style="color:var(--bad);margin-top:6px">مفيش صفحات راجعة من Graph دلوقتي'+(dd&&dd.pages_reason?' · '+esc(dd.pages_reason):'')+'.</div></div>';
 var byPage={};(acc&&acc.accounts||[]).forEach(function(a){if(a.page_id)byPage[String(a.page_id)]=a.key});
 var s='<div class="card"><h3>حساباتنا على فيسبوك</h3><div class="sub">الاسم والصورة من Graph مباشرة. علامة «موثّقة» تظهر بس لو Graph رجّع verified.</div><div class="pgrid">';
 pg.forEach(function(p){
  var k=byPage[String(p.id)];
  var open=k?'<button class="pcard" data-act="open-account" data-id="'+esc(k)+'">':'<div class="pcard">';
  s+=open+avHtml(p.name,p.picture)+'<span class="pn">'+esc(p.name)+'</span>'+
     '<span class="pm"><span class="chip '+(p.can_post?'ok':'warn')+'">'+(p.can_post?'النشر متاح':'النشر غير متاح')+'</span>'+
     (p.verified?'<span class="chip g">موثّقة</span>':'')+'</span>'+(k?'</button>':'</div>');
 });
 return s+'</div></div>';
}
function waitingCard(dd){
 var w=(dd&&dd.waiting)||[];
 var s='<div class="card"><h3>أحدث الأخبار في انتظار المراجعة</h3><div class="sub">آخر المواد اللي دخلت المرصد ولسه محتاجة قرار نشر.</div>';
 if(!w.length)return s+'<div class="empty">مفيش مواد في الانتظار.</div></div>';
 s+='<div class="feed">';
 w.forEach(function(x){
  s+='<div class="fi"><div class="ft">'+esc(x.title)+'</div><div class="fm">'+
   '<span class="chip">'+esc(x.source_name||'مصدر غير معروف')+'</span>'+
   '<span>'+relTime(x.published_at)+'</span>'+
   (x.source_url?'<a href="'+esc(x.source_url)+'" target="_blank" rel="noopener" style="color:var(--gold)">فتح المصدر</a>':'')+
   '</div></div>';
 });
 return s+'</div></div>';
}
function activityCard(dd){
 var a=(dd&&dd.activity)||[];
 var s='<div class="card"><h3>أحدث الأنشطة</h3><div class="sub">من سجل تشغيل الفحص الدوري في العامل، مش نشاط مزوّر.</div>';
 if(!a.length)return s+'<div class="empty">مفيش تشغيلات مسجّلة.</div></div>';
 s+='<div class="feed">';
 a.forEach(function(x){
  var ok=Number(x.ok)>0;
  s+='<div class="fi"><div class="ft">'+(ok?'فحص دوري خلص':'فحص دوري فشل')+' · '+esc(x.reason||'')+'</div><div class="fm">'+
   '<span class="chip '+(ok?'ok':'bad')+'">'+(ok?'نجح':'فشل')+'</span>'+
   '<span>'+ar(x.checked||0)+' فحص · '+ar(x.failed||0)+' فشل</span>'+
   '<span>'+relTime(x.started_at)+'</span></div></div>';
 });
 return s+'</div></div>';
}
function studioBanner(){
 return '<div class="banner"><div style="flex:1;min-width:180px"><b>استوديو المونتاج</b><span class="sub">اقطع، رتّب، اكتب على الفيديو، وصدّر MP4 من المتصفح. المشاريع بتتحفظ في D1.</span></div>'+
  '<button class="act" data-act="tab" data-id="studio">افتح الاستوديو</button></div>';
}
function footBar(dd,h){
 return '<div class="footbar"><span>مركز القيادة الإعلامي · غرفة أخبار ذكية متكاملة</span>'+
  '<span>آخر تحديث للبيانات: '+(dd&&dd.generated_at?fmt(dd.generated_at):'غير متاح')+'</span>'+
  '<span>حالة النظام: '+(h&&h.ok?'يعمل':'متوقف')+'</span></div>';
}
function chartBody(dd){
 var c=(dd&&dd.chart)||{},days=c.days||7;
 var f=(c.followers||[]).map(function(x){return {day:String(x.day),v:Number(x.followers)||0}});
 var ps=(c.series||[]).map(function(x){return {day:String(x.day),v:Number(x.n)||0}});
 var cut=new Date(Date.now()-(days-1)*86400000).toISOString().slice(0,10);
 var fw=f.filter(function(x){return x.day>=cut});
 var pw=ps.filter(function(x){return x.day>=cut});
 function tog(n){return '<button class="ctg '+(n===days?'on':'')+'" data-act="chart-days" data-id="'+n+'">'+ar(n)+' يوم</button>'}
 var s='<h3>أداء مركز القيادة</h3><div class="sub">إجمالي متابعين الصفحات المرصودة في كل يوم فحص، والمنشورات اللي اتنشرت في اليوم. النقط من item_checks وposts، مفيش رقم محسوب بالتقريب.</div>';
 s+='<div class="tgs">'+tog(7)+tog(30)+tog(90)+'</div>';
 if(fw.length>=2){
  var vals=fw.map(function(x){return x.v}),mn=Math.min.apply(null,vals),mx=Math.max.apply(null,vals),span=(mx-mn)||1;
  var step=100/(fw.length-1);
  var d=fw.map(function(x,i){var y=40-((x.v-mn)/span)*34;return (i?'L':'M')+(i*step).toFixed(2)+' '+y.toFixed(2)}).join(' ');
  s+='<div class="chartbox"><svg viewBox="0 0 100 44" preserveAspectRatio="none" class="chart" role="img" aria-label="إجمالي المتابعين">'+
     '<path d="'+d+'" fill="none" stroke="#d9a93a" stroke-width="1.8" vector-effect="non-scaling-stroke" stroke-linejoin="round"/></svg></div>';
  var a=fw[0],z=fw[fw.length-1],diff=z.v-a.v;
  s+='<div class="chrow"><span>أول نقطة: '+ar(a.v)+' · '+esc(a.day)+'</span><span>آخر نقطة: '+ar(z.v)+' · '+esc(z.day)+'</span>'+
     '<span class="'+(diff>0?'up':diff<0?'down':'')+'">'+(diff===0?'بدون تغيير في الفترة':((diff>0?'+':'−')+ar(Math.abs(diff))+' متابع في الفترة'))+'</span></div>';
 } else if(fw.length===1){
  s+='<div class="sub" style="margin-top:8px">نقطة قياس واحدة في الفترة دي: '+ar(fw[0].v)+' متابع يوم '+esc(fw[0].day)+'. مفيش خط يترسم من نقطة واحدة.</div>';
 } else {
  s+='<div class="sub" style="margin-top:8px">مفيش قياس متابعين في الفترة دي.</div>';
 }
 var tot=pw.reduce(function(a,x){return a+x.v},0);
 s+='<div class="chsub">منشورات اتنشرت في اليوم: '+ar(tot)+' خلال '+ar(days)+' يوم</div>';
 return s;
}
function chartDays(n){
 api('/api/dashboard?days='+n).then(function(dd){ST.dash=dd;var el=q('#chartcard');if(el)el.innerHTML=chartBody(dd)})
 .catch(function(e){toast('تعذّر تحديث الرسم: '+e.message,true)});
}
function dashPics(dd){var m={};(dd&&dd.pages||[]).forEach(function(p){if(p.id)m[String(p.id)]={picture:p.picture,cover:p.cover}});return m}
function dash(){
 setTab('home');loading();
 Promise.all([api('/api/accounts'),api('/api/health'),api('/api/fb/status').catch(function(){return {pages:[],configured:false,reason:'تعذّر قراءة حالة فيسبوك'}}),api('/api/dashboard').catch(function(){return null})]).then(function(r){
  var d=r[0],h=r[1],c=d.counts||{},fb=r[2]||{},dd=r[3]||null;
  var pics=dashPics(dd);ST.pics=pics;
  var s=kpiCards(dd);
  s+='<div class="chiprow">'+
   '<span class="chip">'+ar(c.destinations||0)+' وجهة مسجّلة · '+ar(c.measured||0)+' ليها أصل مقيس</span>'+
   '<span class="chip">'+ar(c.projects||0)+' مشروع استوديو في D1</span>'+
   '<span class="chip">'+ar(c.posts_today||0)+' منشور النهاردة</span>'+
   '<span class="chip '+(h.ok?'ok':'bad')+'">حالة النظام: '+(h.ok?'يعمل':'متوقف')+' · '+esc(String(h.db||''))+'</span></div>';
  s+='<div class="card" id="chartcard">'+chartBody(dd)+'</div>';
  s+='<div class="card"><h3>حساباتك وصفحاتك</h3><div class="sub">كل صف من D1. اللي مفيش له مصدر مكتوب «غير متاح» وجنبه السبب.</div>';
  (d.accounts||[]).forEach(function(a){
   s+='<button class="row acc" data-act="open-account" data-id="'+esc(a.key)+'">'+
    avHtml(a.name,(pics[String(a.page_id||'')]||{}).picture)+
    '<span style="flex:1"><span class="t">'+esc(a.name)+'</span>'+
    '<span class="m"><span class="chip">'+esc(a.kind_ar)+'</span>'+
    (a.page_id?'<span class="chip">ID '+esc(a.page_id)+'</span>':'<span class="chip warn">ID غير متاح</span>')+
    '<span class="chip">'+esc(a.publish_mode_ar)+'</span>'+
    '<span class="chip '+(a.posts_today?'ok':'')+'">'+(a.posts_today==null?'منشورات النهاردة: غير متاح':'منشورات النهاردة: '+ar(a.posts_today))+'</span>'+
    '<span class="chip '+(a.measured?(a.health==='ok'?'ok':'warn'):'warn')+'">'+(a.measured?('قياس: '+esc(healthAr(a.health))):'قياس: غير متاح')+'</span>'+
    (a.scheduled?'<span class="chip g">مجدول: '+ar(a.scheduled)+'</span>':'')+
    '</span></span><span style="color:var(--gold)">‹</span></button>';
  });
  s+='<div class="sub" style="margin-top:6px">آخر لقطة قياس: '+(d.checked_at?fmt(d.checked_at):'غير متاح')+'</div></div>';

  s+=quickActions();
  s+=pagesGrid(dd,pics,d);
  s+=waitingCard(dd);
  s+=activityCard(dd);
  s+=studioBanner();
  s+=footBar(dd,h);

  s+='<div class="card"><h3>مساعد الذكاء الاصطناعي</h3><div class="sub">شغال على Workers AI جوه Cloudflare، من غير أي مفتاح خارجي. بيرد من وقائع قاعدة البيانات بس، ولو الرقم مش موجود بيقول إنه مش عنده بدل ما يخترع.</div>'+
   '<label>الطلب</label><textarea id="aiq" style="min-height:90px" placeholder="اكتب المطلوب..."></textarea>'+
   '<div class="btns"><button class="ghost" data-act="ai-ask">إرسال</button></div><div class="sub" id="aia" style="margin-top:8px"></div></div>';
  q('#app').innerHTML=s;
 }).catch(function(e){fail('الرئيسية',e)});
}

function accountView(key){
 setTab('home');loading();ST.at=ST.at||0;
 Promise.all([api('/api/accounts/'+key),(ST.pics&&Object.keys(ST.pics).length)?Promise.resolve(null):api('/api/dashboard').catch(function(){return null})]).then(function(rr){
  var d=rr[0];if(rr[1])ST.pics=dashPics(rr[1]);
  var a=d.account;ST.acc=d;
  var pm=(ST.pics||{})[String(a.page_id||'')]||{};
  var s='<button class="back" data-act="tab" data-id="home">→ كل الحسابات</button>';
  s+='<div class="card">'+(pm.cover?'<img class="cover" src="'+esc(pm.cover)+'" alt="" loading="lazy" onerror="this.remove()">':'')+'<div class="acc" style="display:flex">'+
   avHtml(a.name,pm.picture)+'<div>'+
   '<div style="font-weight:700;font-size:17px">'+esc(a.name)+'</div>'+
   '<div class="sub">'+esc(a.kind_ar)+' · '+(a.page_id?('ID '+esc(a.page_id)):'ID غير متاح')+' · '+esc(a.publish_mode_ar)+'</div></div></div>';
  if(a.url)s+='<div class="sub" style="margin-top:6px" dir="ltr"><a href="'+esc(a.url)+'" target="_blank" rel="noopener">'+esc(a.url)+'</a></div>';
  s+='</div>';
  if(a.kind==='facebook_page')s+='<div class="card"><div class="btns"><button class="act" data-act="compose" data-id="'+esc(a.key)+'">إنشاء منشور</button></div>'+
   '<div class="sub" style="margin-top:6px">محرر منشور للصفحة دي: نص، صور، فيديو، معاينة قبل النشر، ومساعدة في العناوين والهاشتاجات.</div></div>';
  s+='<div class="tabbar">'+ACC_TABS.map(function(t,i){return '<button class="'+(i===ST.at?'on':'')+'" data-act="acc-tab" data-id="'+i+'">'+t+'</button>'}).join('')+'</div><div id="accc"></div>';
  q('#app').innerHTML=s;
  accTab(ST.at);
 }).catch(function(e){fail('الحساب',e)});
}

function accTab(i){
 ST.at=i;var d=ST.acc;if(!d)return;
 var a=d.account;var s='';
 if(i===0){
  s+='<div class="card"><h3>نظرة عامة</h3>'+
   metricRow('المتابعين',a.followers,null,'مفيش لقطة قياس للصفحة دي')+
   metricRow('منشورات آخر ١٤ يوم',a.posts14,null,'مفيش لقطة قياس')+
   metricRow('تفاعل آخر ٢٨ يوم',a.eng28,null,'مفيش لقطة قياس')+
   metricRow('مشاهدات آخر ٢٨ يوم',a.views28,null,'مفيش لقطة قياس')+
   '<div class="kv"><b>آخر منشور</b><span>'+(a.last_post_at?fmt(a.last_post_at):na('مفيش منشور مسجّل'))+'</span></div>'+
   '<div class="kv"><b>آخر فحص للصفحة</b><span>'+(a.checked_at?fmt(a.checked_at):na('ما اتفحصتش'))+'</span></div>'+
   '<div class="kv"><b>حالة القياس</b><span>'+(a.measured?('<span class="chip '+(a.health==='ok'?'ok':'warn')+'">'+esc(healthAr(a.health))+'</span>'):na(a.note||'مفيش أصل رصد مربوط'))+'</span></div>';
  if(a.note)s+='<div class="sub" style="margin-top:6px">ملاحظة: '+esc(a.note)+'</div>';
  if(a.last_post_text)s+='<div class="tx" style="margin-top:8px">'+esc(String(a.last_post_text).slice(0,700))+'</div>';
  if(a.last_post_url)s+='<div class="sub" style="margin-top:6px" dir="ltr"><a href="'+esc(a.last_post_url)+'" target="_blank" rel="noopener">'+esc(a.last_post_url)+'</a></div>';
  s+='</div>';
 }
 if(i===1){
  s+='<div class="card"><h3>المنشورات المرصودة</h3><div class="sub">آخر ٢٠ منشور مسجّل للصفحة في D1.</div>';
  if(!d.posts.length)s+='<div class="empty">مفيش منشورات مسجّلة للصفحة دي في D1.</div>';
  d.posts.forEach(function(p){
   s+='<div class="it"><div style="font-weight:600">'+esc(String(p.title||('#'+p.id)).slice(0,120))+'</div>'+
    '<div class="m" style="margin-top:4px"><span class="chip">'+esc(stateAr(p.status))+'</span><span class="chip">'+esc(p.kind||'')+'</span><span class="chip">'+fmt(p.at)+'</span></div>'+
    (p.source_url?'<div class="sub" dir="ltr" style="margin-top:4px;word-break:break-all"><a href="'+esc(p.source_url)+'" target="_blank" rel="noopener">'+esc(p.source_url)+'</a></div>':'')+
    '<div class="btns"><button class="ghost" data-act="open-editor" data-id="'+p.id+'">افتح المحرر</button></div></div>';
  });
  s+='</div>';
 }
 if(i===2){
  s+='<div class="card"><h3>الفيديوهات والريلز</h3>';
  if(!d.videos.length)s+='<div class="empty">مفيش فيديو أو ريل مسجّل للصفحة دي في D1.</div>';
  d.videos.forEach(function(p){
   s+='<div class="it"><div style="font-weight:600">'+esc(String(p.title||('#'+p.id)).slice(0,120))+'</div>'+
    '<div class="m" style="margin-top:4px"><span class="chip">'+esc(stateAr(p.status))+'</span><span class="chip">'+fmt(p.at)+'</span></div></div>';
  });
  s+='<div class="sub" style="margin-top:8px">إنتاج الفيديو: مركز القيادة بيسجّل المادة والحقوق، ومفيش محرك مونتاج بيرندر فيديو.</div></div>';
 }
 if(i===3){
  s+='<div class="card"><h3>الجمهور</h3>'+
   metricRow('المتابعين',a.followers,null,'مفيش لقطة قياس')+
   '<div class="kv"><b>نمو المتابعين</b><span>'+na('لقطة واحدة فقط، ما فيش سلسلة زمنية للمتابعين')+'</span></div>'+
   '<div class="kv"><b>الديموغرافيا (سن/جنس/مدينة)</b><span>'+na('Graph API ما بيديش ديموغرافيا الصفحة بالصلاحيات الحالية')+'</span></div>'+
   '<div class="sub" style="margin-top:6px">المصدر: لقطة الصفحة المسجّلة في D1'+(a.checked_at?(' بتاريخ '+fmt(a.checked_at)):'')+'.</div></div>';
 }
 if(i===4){
  s+='<div class="card"><h3>التعليقات والرسائل</h3>'+
   '<div class="kv"><b>تعليقات الصفحة</b><span>'+na('ما بنجمعش تعليقات كل صفحة على حدة')+'</span></div>'+
   '<div class="kv"><b>الرسائل الواردة</b><span>'+na('ما فيش ربط صندوق رسائل الصفحة')+'</span></div>'+
   '<div class="sub" style="margin-top:6px">الموجود فعلاً: '+ar(d.comments_count==null?0:d.comments_count)+' تعليق محفوظ في وحدة «ذكاء التعليقات» على المواد المرصودة، مش مقسّم على الصفحات.</div></div>';
 }
 if(i===5){
  s+='<div class="card"><h3>جدول النشر</h3>';
  if(!d.queue.length){
   s+='<div class="empty">مفيش حاجة مجدولة للوجهة دي في D1. عشان تجدول: افتح تبويب «النشر» → اختار العنصر والوجهة والوقت → «جدولة».'+
    (d.queue_others?(' فيه '+ar(d.queue_others)+' مجدول على وجهات تانية، وتشوفهم كلهم من تبويب «النشر».'):'')+'</div>';
  }
  d.queue.forEach(function(x){
   s+='<div class="it"><div style="font-weight:600">'+esc(String(x.title||('#'+x.id)).slice(0,110))+'</div>'+
    '<div class="m" style="margin-top:4px"><span class="chip '+(x.status==='queued'?'ok':'warn')+'">'+esc(queueAr(x.status))+'</span><span class="chip">'+fmt(x.run_at)+'</span></div>'+
    (x.reason?'<div class="sub">السبب: '+esc(x.reason)+'</div>':'')+
    (x.item_id?'<div class="btns"><button class="ghost" data-act="open-editor" data-id="'+x.item_id+'">افتح المحرر</button></div>':'')+'</div>';
  });
  s+='<div class="sub" style="margin-top:8px">النشر بقى مربوط بفيسبوك: زرار «انشر» في المحرر بيبعت النص على Graph API لما الإصدار يبقى معتمد والوجهة مربوطة، وبيرجع معرّف المنشور ولينكه. الجدولة هنا بتسجّل العنصر والموعد في D1، والنشر بيحصل بضغطة «انشر» بعد الموافقة، مفيش تنفيذ تلقائي للمجدول لسه.</div></div>';
  if(d.published&&d.published.length){
   s+='<div class="card"><h3>آخر منشورات على الصفحة — من D1</h3>';
   d.published.forEach(function(p2){
    s+='<div class="it"><div style="font-weight:600">'+esc(String(p2.title||('#'+p2.id)).slice(0,110))+'</div>'+
     '<div class="m" style="margin-top:4px"><span class="chip '+(p2.status==='published'?'ok':'bad')+'">'+esc(p2.status==='published'?'اتنشر':'فشل')+'</span><span class="chip">'+fmt(p2.published_at)+'</span></div>'+
     (p2.url?'<div class="sub" dir="ltr" style="margin-top:4px;word-break:break-all"><a href="'+esc(p2.url)+'" target="_blank" rel="noopener">'+esc(p2.url)+'</a></div>':'')+'</div>';
   });
   s+='</div>';
  }
 }
 if(i===6){
  s+='<div class="card"><h3>تحقيق الأرباح</h3>'+
   '<div class="kv"><b>حالة الأهلية</b><span>'+na('ما فيش مصدر لأرباح الصفحة')+'</span></div>'+
   '<div class="kv"><b>الدخل</b><span>'+na('Graph API ما بيديش دخل الصفحة')+'</span></div></div>';
 }
 if(i===7){
  s+='<div class="card"><h3>المنافسون</h3>'+
   '<div class="kv"><b>مصادر متابَعة في مركز القيادة</b><span>'+(d.sources_count==null?na('غير متاح'):ar(d.sources_count)+' مصدر')+'</span></div>'+
   '<div class="kv"><b>مقارنة قياسات المنافسين</b><span>'+na('ما بنجمعش قياسات صفحات المنافسين')+'</span></div></div>';
 }
 if(i===8){
  s+='<div class="card"><h3>التحليلات</h3>'+
   metricRow('تفاعل ٢٨ يوم',a.eng28,null,'مفيش لقطة قياس')+
   metricRow('مشاهدات ٢٨ يوم',a.views28,null,'مفيش لقطة قياس')+
   metricRow('منشورات ١٤ يوم',a.posts14,null,'مفيش لقطة قياس')+
   '<div class="kv"><b>الوصول اليومي</b><span>'+na('ما فيش سلسلة يومية محفوظة')+'</span></div>'+
   '<div class="sub" style="margin-top:6px">الأرقام دي من آخر لقطة صفحة، مش محسوبة من مركز القيادة.</div></div>';
 }
 if(i===9){
  s+='<div class="card"><h3>هوية الحساب</h3>'+
   '<div class="kv"><b>الاسم</b><span>'+esc(a.name)+'</span></div>'+
   '<div class="kv"><b>النوع</b><span>'+esc(a.kind_ar)+'</span></div>'+
   '<div class="kv"><b>معرّف الصفحة</b><span>'+(a.page_id?esc(a.page_id):na('مفيش معرّف في اللقطة'))+'</span></div>'+
   '<div class="kv"><b>الرابط</b><span>'+(a.url?'<a href="'+esc(a.url)+'" target="_blank" rel="noopener" dir="ltr">'+esc(a.url)+'</a>':na('غير متاح'))+'</span></div>'+
   '<div class="kv"><b>وضع النشر</b><span>'+esc(a.publish_mode_ar)+'</span></div>'+
   '<div class="kv"><b>موافقة مطلوبة</b><span>'+(a.approval_required?'نعم':'لا')+'</span></div>'+
   '<div class="kv"><b>مفعّلة</b><span>'+(a.active?'نعم':'لا')+'</span></div></div>';
 }
 q('#accc').innerHTML=s;
 q('#app').querySelectorAll('.tabbar button').forEach(function(b){b.classList.toggle('on',Number(b.getAttribute('data-id'))===i)});
}

/* ---------- استوديو المونتاج: مشاريع في D1، ومفيش ادعاء رندر ---------- */

function studioView(id){
 setTab('studio');loading();
 api('/api/studio').then(function(d){
  var ps=d.projects||[];
  var s='<div class="card"><h3>استوديو المونتاج</h3><div class="sub">المشاريع بتتحفظ في D1 من خلال الواجهة المسجّلة، مش في المتصفح.</div>'+
   '<div class="btns"><button class="act" data-act="studio-new">مشروع جديد</button></div>';
  if(ps.length){
   s+='<div class="sec">المشاريع المحفوظة</div>';
   ps.forEach(function(p){
    s+='<button class="row" data-act="studio-open" data-id="'+p.id+'"><span class="t">'+esc(p.name)+'</span>'+
     '<span class="m"><span class="chip">'+ar(p.scenes)+' مشهد</span><span class="chip">آخر حفظ: '+fmt(p.updated_at)+'</span></span></button>';
   });
  } else s+='<div class="empty">مفيش مشاريع محفوظة بعد. اضغط «مشروع جديد».</div>';
  s+='</div><div id="sted"></div>';
  q('#app').innerHTML=s;
  var open=id||(ps[0]?ps[0].id:null);
  if(open)studioOpen(open);
 }).catch(function(e){fail('الاستوديو',e)});
}
function studioOpen(id){
 api('/api/studio/projects/'+id).then(function(d){
  ST.proj=d.project;
  ST.scenes=(d.scenes||[]).map(function(x){return {title:x.title,text:x.text,clip_start:(x.clip_start==null?null:Number(x.clip_start)),clip_end:(x.clip_end==null?null:Number(x.clip_end))}});
  ST.sel=0;ST.dirty=false;ST.size=d.project.size||'auto';ST.audio=d.project.audio||'mute';
  ST.pageId=d.project.page_id||'';ST.pageName=d.project.page_name||'';ST.wm=Number(d.project.watermark||0)===1;ST.subs=Number(d.project.subtitles||0)===1;ST.logo=null;ST.logoSource=null;ST.logoNote='';loadLogo();
  var s='<div class="card"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px">'+
   '<h3 style="margin:0;color:var(--gold)">'+esc(ST.proj.name)+'</h3><span class="chip">مشروع #'+ar(ST.proj.id)+'</span></div>'+
   '<label>اسم المشروع</label><input id="pn" value="'+esc(ST.proj.name)+'" oninput="ST.dirty=true">'+
   '<label>معاينة فيديو محلي (ما بيترفعش على أي خادم)</label>'+
   '<div class="preview" id="prev"><div class="sub">اختار ملف فيديو من جهازك للمعاينة</div></div>'+
   '<input type="file" id="vf" accept="video/*" onchange="studioPick(this)">'+
   '<div class="btns"><button class="ghost" data-act="studio-play">▶ تشغيل / إيقاف</button>'+
   '<button class="ghost" data-act="studio-add">＋ إضافة مشهد</button>'+
   '<button class="act" data-act="studio-save">حفظ في D1</button>'+
   '<button class="ghost" data-act="studio-export">تصدير بيانات المشروع</button></div>'+
   '<div class="sec">المشاهد</div><div id="tl"></div>'+
   '<label>نص المشهد المحدد</label><textarea id="sct" oninput="studioText(this.value)"></textarea>'+
   '<div class="sub" style="margin-top:8px">المقطع بتاع المشهد ده من الفيديو المحمّل: سيب الخانتين فاضيين لو عايز المشهد كله. لو الفيديو محمّل وحدّدت البداية والنهاية، الرندر بياخد الجزء ده بالظبط.</div>'+
   '<div style="display:flex;gap:8px;flex-wrap:wrap">'+
   '<div style="flex:1;min-width:120px"><label>من (ثانية)</label><input id="cs" type="number" min="0" step="0.5" value="'+(ST.scenes[ST.sel]&&ST.scenes[ST.sel].clip_start!=null?ST.scenes[ST.sel].clip_start:'')+'" oninput="studioTrim(\'start\',this.value)"></div>'+
   '<div style="flex:1;min-width:120px"><label>لـ (ثانية)</label><input id="ce" type="number" min="0" step="0.5" value="'+(ST.scenes[ST.sel]&&ST.scenes[ST.sel].clip_end!=null?ST.scenes[ST.sel].clip_end:'')+'" oninput="studioTrim(\'end\',this.value)"></div></div>'+
   '<div class="btns"><button class="ghost" data-act="studio-del">حذف المشهد المحدد</button>'+
   '<button class="ghost" data-act="studio-delproj">حذف المشروع</button></div>'+
   '<div class="status" id="sts"></div></div>'+
   '<div class="card"><h3>إخراج فيديو</h3>'+
   '<div class="sub">الرندر بيحصل جوه المتصفح على جهازك، مش على الخادم: المشاهد والنص بيترسموا على كانفس والتسجيل بـ MediaRecorder. المخرج MP4 (H.264) من غير صوت. الصوت مع الفيديو لسه مش مضمون في المتصفح: MP4 بصوت بيتقطع بعد ثانية، وWebM بصوت بيطلع فاضي — لحد ما نضيف خطوة تحويل على السيرفر، سيبها «من غير صوت».</div>'+
   '<div style="display:flex;gap:8px;flex-wrap:wrap">'+
   '<div style="flex:1;min-width:140px"><label>مقاس الفيديو</label><select id="vsz" onchange="studioOpt(\'size\',this.value)">'+
   '<option value="auto">تلقائي (حسب الفيديو المحمّل)</option><option value="916">9:16 — ريلز / ستوري (720×1280)</option>'+
   '<option value="11">1:1 — مربع (1080×1080)</option><option value="169">16:9 — عريض (1280×720)</option></select></div>'+
   '<div style="flex:1;min-width:140px"><label>الصوت</label><select id="vau" onchange="studioOpt(\'audio\',this.value)">'+
   '<option value="mute">من غير صوت (بيطلع MP4 كامل)</option>'+
   '<option value="video">صوت الفيديو المحمّل (تحت التجربة — الملف بيطلع ناقص)</option></select></div></div>'+
   '<label>الصفحة (اللوجو بيتبعها)</label><select id="vpg" onchange="studioPage(this.value)"></select>'+
   '<div class="sub" id="lgs" style="margin-top:6px">اللوجو: بيتحدد من الصفحة المختارة.</div>'+
   '<label style="display:flex;gap:8px;align-items:center;margin-top:8px"><input type="checkbox" id="vwm" style="width:auto;min-height:0" onchange="studioWm(this.checked)"> حط لوجو الصفحة على الفيديو (مقفول افتراضيًا — ميتا بتحسب العلامة المائية ضد وصول الريلز)</label>'+
   '<label style="display:flex;gap:8px;align-items:center;margin-top:8px"><input type="checkbox" id="vsb" style="width:auto;min-height:0" onchange="studioSubs(this.checked)"> ترجمة على الفيديو (نص المشهد بيتقسم بوقت ويظهر تحت)</label>'+
   '<label>ارفع لوجو أنضف للصفحة دي (يغلب صورة الصفحة)</label>'+
   '<input type="file" id="lg" accept="image/*" onchange="studioLogo(this)">'+
   '<div class="btns"><button class="ghost" data-act="studio-logo-reset">رجوع لصورة الصفحة</button></div>'+
   '<div class="btns"><button class="act" data-act="studio-video">إخراج الفيديو</button></div>'+
   '<div class="status" id="vst"></div></div>'+
   '<div class="card"><h3>فحص الجاهزية للريلز</h3>'+
   '<div class="sub">تسع نقاط من قائمة ميتا. الدقة والمدة والصوت والشرائط بتتقاس من الملف نفسه بعد الإخراج، مش من الخانات. الكابشن والوصف من بياناتنا.</div>'+
   '<label>نص الخبر الطويل (للبوست العادي — بيفضل زي ما هو)</label>'+
   '<textarea id="rlong" oninput="ST.rlong=this.value" placeholder="الصق نص الخبر هنا، وبعدها اضغط «قصّر الكابشن»"></textarea>'+
   '<div class="btns"><button class="ghost" data-act="reels-shorten">قصّر الكابشن من النص الطويل</button></div>'+
   '<label>كابشن الريلز (١٠ إلى ٤٠٠ حرف)</label>'+
   '<textarea id="rcap" oninput="reelsCap(this.value)"></textarea>'+
   '<div class="sub" id="rcnt">٠ حرف</div>'+
   '<div class="btns"><button class="act" data-act="reels-check">افحص الفيديو</button></div>'+
   '<div id="rres"></div></div>';
  q('#sted').innerHTML=s;renderScenes();syncStudioOpts();studioPages();
 }).catch(function(e){toast('تعذّر فتح المشروع: '+e.message,1)});
}
function syncStudioOpts(){
 var sz=q('#vsz');if(sz)sz.value=ST.size||'auto';
 var au=q('#vau');if(au)au.value=ST.audio||'mute';
 var wm=q('#vwm');if(wm)wm.checked=!!ST.wm;
 var sb=q('#vsb');if(sb)sb.checked=!!ST.subs;
}
function studioOpt(k,v){
 if(k==='size')ST.size=v;else ST.audio=v;
 ST.dirty=true;
 toast(k==='size'?'مقاس الإخراج اتغيّر — احفظ المشروع عشان يفضل.':'الصوت اتغيّر — احفظ المشروع عشان يفضل.');
}
function studioPages(){
 api('/api/studio/pages').then(function(d){
  var sel=q('#vpg');if(!sel)return;
  var ps=(d&&d.pages)||[];
  ST.pages=ps;
  if(!d||d.ok===false){
   sel.innerHTML='<option value="">غير متاح</option>';
   var l=q('#lgs');if(l)l.textContent='الصفحات غير متاحة دلوقتي: '+((d&&d.reason)||'مفيش سبب');
   return;
  }
  sel.innerHTML='<option value="">من غير صفحة</option>'+ps.map(function(p){
   return '<option value="'+esc(p.id)+'">'+esc(String(p.name||'').trim())+'</option>';
  }).join('');
  sel.value=ST.pageId||'';
  if(ST.pageId)studioPageLogo(ST.pageId);
 }).catch(function(e){var l=q('#lgs');if(l)l.textContent='تعذّر تحميل الصفحات: '+e.message});
}
function studioSubs(on){
 ST.subs=!!on;ST.dirty=true;
 toast(on?'الترجمة اتفعّلت: نص المشهد بيتقسم على مدة المشهد.':'الترجمة اتقفلت: النص بيرجع زي الأول.');
}
function subChunks(text){
 var clean=String(text||'').replace(/\s+/g,' ').trim();
 if(!clean)return [];
 var parts=clean.split(/(?<=[.!؟?،])\s+/).filter(function(x){return x});
 var out=[];
 parts.forEach(function(p){
  var words=p.split(' '),cur='';
  words.forEach(function(w){
   var t=cur?cur+' '+w:w;
   if(t.length>42&&cur){out.push(cur);cur=w}else cur=t;
  });
  if(cur)out.push(cur);
 });
 return out.length?out:[clean];
}
function studioWm(on){
 ST.wm=!!on;ST.dirty=true;
 toast(on?'اللوجو هيتحط على الفيديو.':'اللوجو مقفول — الفيديو هيطلع من غيره.');
}
function studioPage(id){
 ST.pageId=String(id||'');ST.dirty=true;
 var p=(ST.pages||[]).filter(function(x){return String(x.id)===ST.pageId})[0];
 ST.pageName=p?p.name:'';
 if(!ST.pageId){ST.logo=null;ST.logoSource=null;loadLogo();studioLogoLine();return}
 studioPageLogo(ST.pageId);
}
function studioPageLogo(pid){
 api('/api/studio/page-logo?page_id='+encodeURIComponent(pid)).then(function(d){
  if(d&&d.ok&&d.logo){ST.logo=d.logo;ST.logoSource=d.source;ST.logoNote=''}
  else{ST.logo=null;ST.logoSource=null;ST.logoNote=(d&&d.reason)||'مفيش لوجو للصفحة دي'}
  loadLogo();studioLogoLine();
 }).catch(function(e){ST.logoNote='تعذّر جلب اللوجو: '+e.message;studioLogoLine()});
}
function studioLogoLine(){
 var l=q('#lgs');if(!l)return;
 var nm=ST.pageName?String(ST.pageName).trim():'';
 if(!ST.pageId){l.textContent='اختار الصفحة الأول، واللوجو هيتبعها.';return}
 if(ST.logoSource==='upload')l.textContent='اللوجو: نسخة مرفوعة لصفحة «'+nm+'» (بتغلب صورة الصفحة).';
 else if(ST.logoSource==='facebook')l.textContent='اللوجو: صورة صفحة «'+nm+'» من فيسبوك.';
 else l.textContent='اللوجو: صفحة «'+nm+'» — '+ST.logoNote;
}
function studioLogo(inp){
 var f=inp&&inp.files&&inp.files[0];if(!f)return;
 if(!ST.pageId){toast('اختار الصفحة الأول عشان اللوجو يتسجل عليها.',1);return}
 if(f.size>160000){toast('اللوجو كبير: خليه أقل من ١٦٠ كيلو.',1);return}
 var r=new FileReader();
 r.onload=function(){
  var d=String(r.result||'');
  api('/api/studio/page-logo',{method:'POST',body:{page_id:ST.pageId,logo:d}}).then(function(){
   ST.logo=d;ST.logoSource='upload';loadLogo();studioLogoLine();ST.dirty=true;
   toast('اللوجو اتسجل على الصفحة دي وهيفضل بعد إعادة التحميل.');
  }).catch(function(e){toast('تعذّر حفظ اللوجو: '+e.message,1)});
 };
 r.onerror=function(){toast('تعذّر قراءة الصورة.',1)};
 r.readAsDataURL(f);
}
function studioLogoReset(){
 if(!ST.pageId){toast('مفيش صفحة محددة.',1);return}
 api('/api/studio/page-logo',{method:'POST',body:{page_id:ST.pageId,logo:null}}).then(function(){
  toast('رجعنا لصورة الصفحة من فيسبوك.');studioPageLogo(ST.pageId);
 }).catch(function(e){toast('تعذّر الرجوع: '+e.message,1)});
}
function loadLogo(){
 ST.logoImg=null;
 if(!ST.logo)return;
 var im=new Image();
 im.onload=function(){ST.logoImg=im};
 im.src=ST.logo;
}
function pubPage(id){
 var list=(ST.pubPages||[]);
 for(var i=0;i<list.length;i++){if(String(list[i].destination_id)===String(id))return list[i]}
 return null;
}
function publishWarn(id){
 var el=q('#pbw');if(!el)return;
 var p=pubPage(id);
 el.textContent=(p&&!p.connected)?('الوجهة دي مش هتنشر دلوقتي: '+(p.reason||'السبب غير معروف')+' — تقدر تكتب، لكن النشر هيتوقف على الصفحة دي.'):'';
 var btn=q('[data-act="publish"]');if(btn)btn.disabled=!!(p&&!p.connected);
}
function searchGo(v){
 var t=String(v||'').trim();
 if(!t)return;
 location.hash='#/search/'+encodeURIComponent(t);
}

function searchView(term){
 setTab('search');loading();
 var s='<div class="card"><h3>البحث الموحد في مركز القيادة</h3>'+
  '<div class="sub">بحث خادمي في المحتوى والأخبار والرصد والادعاءات والمهام والأصول والكيانات والإنذارات والفجوات والمتابعات والقضايا المصرح لك بها.</div>'+
  '<input id="sq" value="'+esc(term||'')+'" placeholder="اكتب كلمتين على الأقل…" onkeydown="if(event.key===\'Enter\'){searchRun(this.value,1)}">'+
  '<div class="grid" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(135px,1fr));gap:7px;margin-top:8px">'+
  '<label class="sub">من تاريخ<input id="sfFrom" type="date"></label><label class="sub">إلى تاريخ<input id="sfTo" type="date"></label>'+
  '<input id="sfSource" placeholder="المصدر"><input id="sfAuthor" type="number" min="1" placeholder="رقم المؤلف">'+
  '<select id="sfStatus"><option value="">كل الحالات</option><option value="draft">مسودة</option><option value="pending_approval">بانتظار الموافقة</option><option value="approved">معتمد</option><option value="published">منشور</option><option value="pending_review">بانتظار المراجعة</option><option value="confirmed">مؤكد</option><option value="dismissed">مرفوض</option><option value="open">مفتوح</option><option value="closed">مغلق</option></select>'+
  '<select id="sfKind"><option value="">كل أنواع المحتوى</option><option value="news">خبر</option><option value="post">منشور</option><option value="report">تقرير</option><option value="reel">ريل</option><option value="video">فيديو</option><option value="infographic">إنفوجراف</option></select>'+
  '<select id="sfPlatform"><option value="">كل المنصات</option><option value="facebook">Facebook</option><option value="youtube">YouTube</option><option value="website">Website</option><option value="android">Android</option></select>'+
  '<select id="sfSort"><option value="newest">الأحدث أولاً</option><option value="oldest">الأقدم أولاً</option></select></div>'+
  '<div class="btns"><button class="act" data-act="search-run">ابحث بالفلاتر</button><button class="ghost" data-act="search-clear">مسح الفلاتر</button></div>'+
  '<div id="sres">'+(term?'<div class="sub">بيدور…</div>':'<div class="sub">اكتب كلمة وابدأ.</div>')+'</div></div>';
 q('#app').innerHTML=s;
 if(term)searchRun(term,1);
}
function searchRun(term,page){
 var out=q('#sres');if(!out)return;
 var t=String(term||'').trim();page=Math.max(1,Number(page)||1);
 if(t.length<2){out.innerHTML='<div class="sub">اكتب حرفين على الأقل.</div>';return}
 function val(id){return String((q(id)||{}).value||'').trim()}
 var params=['q='+encodeURIComponent(t),'page='+page,'limit=20','from='+encodeURIComponent(val('#sfFrom')),'to='+encodeURIComponent(val('#sfTo')),'source='+encodeURIComponent(val('#sfSource')),'author='+encodeURIComponent(val('#sfAuthor')),'status='+encodeURIComponent(val('#sfStatus')),'kind='+encodeURIComponent(val('#sfKind')),'platform='+encodeURIComponent(val('#sfPlatform')),'sort='+encodeURIComponent(val('#sfSort'))].join('&');
 out.innerHTML='<div class="sub">بيدور في قاعدة البيانات…</div>';
 api('/api/search?'+params).then(function(d){
  if(!d.ok){out.innerHTML='<div class="sub">'+esc(d.reason||'تعذّر البحث')+'</div>';return}
  if(!d.db_ok){out.innerHTML='<div class="empty">تعذّر التحقق من قراءة البيانات؛ مش هنقول «مفيش نتائج» من غير دليل.</div>';return}
  if(!d.total){out.innerHTML='<div class="empty">مفيش نتائج لـ «'+esc(d.q)+'» بالفلاتر الحالية.</div>';return}
  var html='<div class="sub">'+ar(d.total)+' نتيجة إجمالية · صفحة '+ar(d.page)+' · '+ar(d.limit)+' نتيجة لكل قسم</div>';
  d.groups.filter(function(g){return g.count>0}).forEach(function(g){
   html+='<div class="sec">'+esc(g.label)+' — '+ar(g.count)+'</div>';
   g.rows.forEach(function(r){html+='<button class="row" data-act="go" data-href="'+esc(r.route||'')+'"><span class="t">'+esc(r.label||'')+'</span><span class="m"><span class="chip">'+esc(r.sub||'')+'</span></span></button>'});
   if(g.has_more)html+='<div class="sub">توجد نتائج أخرى في هذا القسم.</div>';
  });
  html+='<div class="btns" style="justify-content:space-between;margin-top:12px">'+
   (d.page>1?'<button class="ghost" data-act="search-page" data-id="'+(d.page-1)+'">السابق</button>':'<span></span>')+
   '<span class="sub">صفحة '+ar(d.page)+'</span>'+
   (d.has_more?'<button class="act" data-act="search-page" data-id="'+(d.page+1)+'">التالي</button>':'')+'</div>';
  out.innerHTML=html;
 }).catch(function(e){out.innerHTML='<div class="sub">تعذّر البحث: '+esc(e.message)+'</div>'});
}
function reelsCap(v){
 ST.rcap=v;
 var el=q('#rcnt');if(!el)return;
 var n=String(v||'').trim().length;
 el.textContent=n+' حرف'+(n<10?' — أقل من ١٠':(n>400?' — أزيد من ٤٠٠ حرف':' — تمام'));
 el.style.color=(n<10||n>400)?'#e07a7a':'';
}
function reelsShorten(){
 var t=(q('#rlong')||{}).value||'';
 if(!t.trim()){toast('الصق نص الخبر الطويل الأول.',1);return}
 toast('بنكتب كابشن قصير…');
 api('/api/reels/caption',{method:'POST',body:{text:t}}).then(function(d){
  if(!d.ok){toast(d.reason||'تعذّر توليد الكابشن',1);return}
  var el=q('#rcap');if(el)el.value=d.caption;
  reelsCap(d.caption);
  toast('الكابشن جاهز ('+ar(d.chars)+' حرف)'+(d.source==='ai'?' — من الذكاء الاصطناعي':' — من جمل كاملة في النص'));
  if(d.note)toast(d.note);
 }).catch(function(e){toast('تعذّر: '+e.message,1)});
}
function reelsSeek(v,t){
 return new Promise(function(res){
  var done=false;function fin(){if(done)return;done=true;res()}
  v.onseeked=fin;try{v.currentTime=t}catch(e){return fin()}
  setTimeout(fin,2000);
 });
}
function reelsMeasure(url){
 return new Promise(function(res,rej){
  var v=document.createElement('video');v.muted=true;v.preload='auto';v.src=url;
  v.onerror=function(){rej(new Error('الملف مش بيتقرأ في المتصفح'))};
  v.onloadedmetadata=function(){
   var W=v.videoWidth,H=v.videoHeight,D=v.duration;
   var CW=180,CH=Math.max(2,Math.round(180*H/Math.max(1,W)));
   var cv=document.createElement('canvas');cv.width=CW;cv.height=CH;
   var cx=cv.getContext('2d',{willReadFrequently:true});
   function snap(t){return reelsSeek(v,t).then(function(){
    try{cx.drawImage(v,0,0,CW,CH)}catch(e){}
    try{return cx.getImageData(0,0,CW,CH).data}catch(e){return null}
   })}
   function darkRows(d,y0,y1){var n=0;for(var y=y0;y<y1;y++){var sum=0;for(var x=0;x<CW;x++){var i=(y*CW+x)*4;sum+=d[i]+d[i+1]+d[i+2]}if(sum/(CW*3)<14)n++}return n}
   function darkCols(d,x0,x1){var n=0;for(var x=x0;x<x1;x++){var sum=0;for(var y=0;y<CH;y++){var i=(y*CW+x)*4;sum+=d[i]+d[i+1]+d[i+2]}if(sum/(CH*3)<14)n++}return n}
   snap(1).then(function(a){
    snap(3).then(function(b){
     var bars={top:0,bottom:0,left:0,right:0};
     if(a){
      bars.top=Math.round(darkRows(a,0,Math.floor(CH*0.2))/CH*1000)/10;
      bars.bottom=Math.round(darkRows(a,Math.floor(CH*0.8),CH)/CH*1000)/10;
      bars.left=Math.round(darkCols(a,0,Math.floor(CW*0.2))/CW*1000)/10;
      bars.right=Math.round(darkCols(a,Math.floor(CW*0.8),CW)/CW*1000)/10;
     }
     var still=false;
     if(a&&b){var diff=0;for(var i=0;i<a.length;i+=97){if(Math.abs(a[i]-b[i])>6)diff++}still=(diff<3)}
     var meta={width:W,height:H,duration:Math.round(D*10)/10,bars:bars,still:still,has_audio:false};
     fetch(url).then(function(r){return r.arrayBuffer()}).then(function(ab){
      var AC=window.AudioContext||window.webkitAudioContext;
      if(!AC){res(meta);return}
      var ac=new AC();
      ac.decodeAudioData(ab.slice(0)).then(function(buf){meta.has_audio=!!(buf&&buf.numberOfChannels>0);try{ac.close()}catch(e){};res(meta)})
       .catch(function(){meta.has_audio=false;try{ac.close()}catch(e){};res(meta)});
     }).catch(function(){res(meta)});
    });
   });
  };
 });
}
function reelsCheck(){
 var out=q('#rres');if(!out)return;
 var lv=ST.lastVideo;
 if(!lv||!lv.url){out.innerHTML='<div class="sub">اطلع الفيديو الأول من فوق، وبعدها افحصه.</div>';return}
 out.innerHTML='<div class="sub">بنقيس الملف نفسه…</div>';
 reelsMeasure(lv.url).then(function(m){
  return api('/api/reels/check',{method:'POST',body:{description:(q('#rcap')||{}).value||'',file:m,watermark_on:!!ST.wm}});
 }).then(function(d){
  if(!d.ok){out.innerHTML='<div class="sub">تعذّر الفحص.</div>';return}
  var head=d.ready?'<div class="sub" style="color:#79c98b">جاهز للنشر: كل النقاط عدّت.</div>'
   :('<div class="sub" style="color:#e07a7a">مش جاهز: '+ar(d.failed)+' نقطة محتاجة تتصلّح.</div>');
  out.innerHTML=head+d.checks.map(function(c){
   var mark=c.advisory?'•':(c.ok?'✓':'✕');
   var col=c.advisory?'#d9a93a':(c.ok?'#79c98b':'#e07a7a');
   return '<div class="row" style="cursor:default"><span class="t" style="color:'+col+'">'+mark+' '+esc(c.label)+'</span>'+
    '<span class="m"><span class="chip">'+esc(c.value||'')+'</span></span>'+
    (c.note?'<div class="sub" style="width:100%;margin-top:4px">'+esc(c.note)+'</div>':'')+'</div>';
  }).join('');
 }).catch(function(e){out.innerHTML='<div class="sub">تعذّر الفحص: '+esc(e.message)+'</div>'});
}
function renderScenes(){
 var tl=q('#tl');if(!tl)return;
 tl.innerHTML=ST.scenes.map(function(sc,i){
  var cut=(sc.clip_start!=null||sc.clip_end!=null)?('مقطع '+ar(sc.clip_start!=null?sc.clip_start:0)+'–'+ar(sc.clip_end!=null?sc.clip_end:'؟')+' ث'):'المقطع كله';
  return '<div class="scene '+(i===ST.sel?'on':'')+'">'+
   '<button class="ghost" style="padding:4px 9px;min-height:0" data-act="studio-sel" data-id="'+i+'">'+ar(i+1)+'</button>'+
   '<span>'+esc(String(sc.title||'مشهد'))+'<br><span class="sub">'+esc(cut)+' · '+ar(String(sc.text||'').length)+' حرف</span></span>'+
   '<button class="ghost" style="padding:2px 8px;min-height:0" data-act="studio-up" data-id="'+i+'" title="قدّم المشهد">▲</button>'+
   '<button class="ghost" style="padding:2px 8px;min-height:0" data-act="studio-down" data-id="'+i+'" title="أخّر المشهد">▼</button></div>';
 }).join('')||'<div class="empty">مفيش مشاهد. اضغط «إضافة مشهد».</div>';
 var ta=q('#sct');if(ta)ta.value=(ST.scenes[ST.sel]&&ST.scenes[ST.sel].text)||'';
 var cur=ST.scenes[ST.sel]||{};
 var cs=q('#cs');if(cs)cs.value=(cur.clip_start==null?'':cur.clip_start);
 var ce=q('#ce');if(ce)ce.value=(cur.clip_end==null?'':cur.clip_end);
}
function studioTrim(which,v){
 var sc=ST.scenes[ST.sel];if(!sc)return;
 var n=parseFloat(v);if(!isFinite(n)||n<0)n=null;
 if(which==='start')sc.clip_start=n;else sc.clip_end=n;
 ST.dirty=true;
 var st=q('#sts');if(st)st.textContent='تعديل غير محفوظ — اضغط «حفظ في D1».';
}
function studioMove(i,dir){
 var j=i+dir;if(j<0||j>=ST.scenes.length)return;
 var a=ST.scenes.splice(i,1)[0];ST.scenes.splice(j,0,a);ST.sel=j;ST.dirty=true;renderScenes();
 var st=q('#sts');if(st)st.textContent='ترتيب المشاهد اتغيّر — اضغط «حفظ في D1».';
}
function studioText(v){if(!ST.scenes[ST.sel])return;ST.scenes[ST.sel].text=v;ST.dirty=true;
 var st=q('#sts');if(st)st.textContent='تعديل غير محفوظ — اضغط «حفظ في D1».';}
function studioPick(inp){
 var f=inp.files&&inp.files[0];if(!f)return;
 if(ST.vurl)URL.revokeObjectURL(ST.vurl);
 ST.vurl=URL.createObjectURL(f);
 var pv=q('#prev');
 pv.style.aspectRatio='';pv.style.height='';
 pv.innerHTML='<video controls playsinline preload="metadata" src="'+ST.vurl+'"></video>';
 var vv=pv.querySelector('video');
 if(vv)vv.addEventListener('loadedmetadata',function(){
  var ar=(vv.videoWidth&&vv.videoHeight)?(vv.videoWidth/vv.videoHeight):0;
  var capH=Math.max(220,Math.round((window.innerHeight||700)*0.62));
  var needH=ar?(pv.clientWidth||0)/ar:0;
  if(ar&&needH>capH){pv.style.aspectRatio='auto';pv.style.height=capH+'px';pv.style.width='100%'}
  else if(ar){pv.style.aspectRatio=String(ar);pv.style.height=''}
  syncHeaderOffset();
 });
 q('#sts').textContent='اتحمّل «'+f.name+'» للمعاينة في المتصفح بس. الملف ما اترفعش على أي خادم.';
}
function studioPlay(){var v=q('#prev video');if(!v){toast('حمّل ملف فيديو أولًا للمعاينة',1);return}
 if(v.paused)v.play();else v.pause();}
function studioSave(){
 var id=ST.proj&&ST.proj.id;if(!id)return;
 var st=q('#sts');st.textContent='جاري الحفظ في D1...';
 api('/api/studio/projects/'+id,{method:'POST',body:{name:(q('#pn')||{}).value||ST.proj.name,scenes:ST.scenes,preview_name:(q('#vf')&&q('#vf').files&&q('#vf').files[0])?q('#vf').files[0].name:null,size:ST.size||'auto',audio:ST.audio||'mute',page_id:ST.pageId||null,page_name:ST.pageName||null,watermark:ST.wm?1:0,subtitles:ST.subs?1:0}})
 .then(function(r){ST.dirty=false;toast('اتحفظ في D1 · '+ar(r.scenes)+' مشهد');st.textContent='آخر حفظ: '+fmt(r.saved_at);studioView(id)})
 .catch(function(e){st.textContent='تعذّر الحفظ: '+e.message});
}
function studioPlayback(){
 var v=ST.lastVideo;var vst=q('#vst');
 if(!v||!v.url){toast('مفيش مخرج لسه. اضغط «إخراج الفيديو» الأول.',1);return}
 vst.innerHTML='<video id="outv" controls playsinline src="'+v.url+'" style="width:100%;max-height:46vh;background:#000;border-radius:12px"></video>'+
  '<div class="sub" id="outm" style="margin-top:6px">جاري فحص الملف…</div>';
 var el=q('#outv');
 if(!el)return;
 el.muted=true;
 el.addEventListener('loadedmetadata',function(){
  q('#outm').textContent='المخرج بيشتغل: مدة '+ar(Math.round(el.duration))+' ثانية · '+ar(el.videoWidth)+'×'+ar(el.videoHeight)+' · '+ar((v.size/1048576).toFixed(2))+' ميجا';
 });
 el.addEventListener('error',function(){q('#outm').textContent='المتصفح مش قادر يشغّل الملف ده.'});
 el.play().catch(function(){});
}
function studioExport(){
 var data={name:(q('#pn')||{}).value||'',scenes:ST.scenes,exported_at:new Date().toISOString(),note:'ملف مشروع (JSON) وليس فيديو.'};
 var blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json'});
 var a=document.createElement('a');a.href=URL.createObjectURL(blob);
 a.download='mersad-project-'+(ST.proj?ST.proj.id:'new')+'.json';a.click();URL.revokeObjectURL(a.href);
 q('#sts').textContent='اتصدّر ملف المشروع JSON (بيانات المشاهد، مش فيديو).';
}

/* ---------- إخراج فيديو من المتصفح: كانفس + MediaRecorder ---------- */
function pickVideoMime(withAudio){
 // مع الصوت بنطلب AAC جوه MP4. الصوت بصيغة opus جوه MP4 كان بيطلّع ملف
 // بيتقطع بعد ثانية تقريبًا، وAAC هو اللي بيشتغل صح في نفس الحاوية.
 // MP4 بصوت في كروم بيتقطع بعد ثانية تقريبًا مهما كانت صيغة الصوت،
 // فالفيديو اللي فيه صوت بيتسجل WebM (كامل الطول) وبنقولها له صريحة.
 var c=(withAudio?['video/webm;codecs=vp9,opus','video/webm;codecs=vp8,opus','video/webm']:[])
  .concat(['video/mp4;codecs=avc1.42E01E','video/mp4;codecs=avc1','video/mp4','video/webm;codecs=vp9','video/webm;codecs=vp8','video/webm']);
 if(!window.MediaRecorder||!MediaRecorder.isTypeSupported)return '';
 for(var i=0;i<c.length;i++){try{if(MediaRecorder.isTypeSupported(c[i]))return c[i]}catch(e){}}
 return '';
}
function wrapAr(ctx,text,maxW){
 var words=String(text||'').replace(/\s+/g,' ').trim().split(' ');
 var lines=[],cur='';
 for(var i=0;i<words.length;i++){
  var t=cur?cur+' '+words[i]:words[i];
  if(ctx.measureText(t).width>maxW&&cur){lines.push(cur);cur=words[i]}else cur=t;
 }
 if(cur)lines.push(cur);
 return lines;
}
function studioRender(){
 var vst=q('#vst'),btn=q('[data-act="studio-video"]');
 if(!vst)return;
 if(!window.MediaRecorder||!HTMLCanvasElement.prototype.captureStream){vst.textContent='المتصفح ده مش بيدعم التسجيل من كانفس، فمش ممكن نعمل فيديو من غير خادم.';return}
 var mime=pickVideoMime(ST.audio!=='mute');
 if(!mime){vst.textContent='المتصفح مش بيقول إنه يقدر يسجّل فيديو من كانفس.';return}
 var plan=(ST.scenes||[]).map(function(sc){
  var a=parseFloat(sc.clip_start),b=parseFloat(sc.clip_end);
  var st=isFinite(a)?Math.max(0,a):0;
  var en=(isFinite(b)&&b>st)?b:null;
  return {sc:sc,st:st,en:en,dur:en?Math.max(0.4,en-st):3.5};
 }).filter(function(x){return String((x.sc.text||'')+(x.sc.title||'')).trim()||x.en});
 if(!plan.length){vst.textContent='اكتب مشهد واحد على الأقل، أو حدّد مقطع من الفيديو، الأول.';return}
 if(!ST.vurl){plan.forEach(function(x){x.en=null;x.dur=3.5})}
 var total=plan.reduce(function(a,x){return a+x.dur},0);
 var W=720,H=1280;
 var SIZES={'916':[720,1280],'11':[1080,1080],'169':[1280,720]};
 var srcEl=q('#prev video');
 if(SIZES[ST.size]){W=SIZES[ST.size][0];H=SIZES[ST.size][1]}
 else if(ST.vurl&&srcEl&&srcEl.videoWidth){var kk=Math.min(1,720/Math.max(srcEl.videoWidth,srcEl.videoHeight));W=Math.round(srcEl.videoWidth*kk/2)*2;H=Math.round(srcEl.videoHeight*kk/2)*2}
 var cv=document.createElement('canvas');cv.width=W;cv.height=H;
 var ctx=cv.getContext('2d');
 function draw(sc,img,tSec,durSec){
  ctx.fillStyle='#0a1428';ctx.fillRect(0,0,W,H);
  if(img){try{
   var iw=img.videoWidth||img.width,ih=img.videoHeight||img.height;
   if(iw&&ih){var kf=Math.max(W/iw,H/ih),dw=iw*kf,dh=ih*kf;ctx.drawImage(img,(W-dw)/2,(H-dh)/2,dw,dh)}
   else ctx.drawImage(img,0,0,W,H);
  }catch(e){}}
  sc=sc||{};
  var band=Math.round(H*0.36);
  var g=ctx.createLinearGradient(0,H-band,0,H);
  g.addColorStop(0,'rgba(5,11,20,0)');g.addColorStop(0.35,'rgba(5,11,20,.82)');g.addColorStop(1,'rgba(5,11,20,.95)');
  ctx.fillStyle=g;ctx.fillRect(0,H-band,W,band);
  ctx.direction='rtl';ctx.textAlign='center';
  var fs=Math.round(W*0.052);
  if(ST.subs){
   // ترجمة موقوتة: النص بيتقسم لقطع، وكل قطعة بتظهر في وقتها جوه مدة المشهد.
   var chs=subChunks(sc.text);
   if(chs.length){
    var tt=Math.max(0,Number(tSec)||0),dd=Math.max(0.2,Number(durSec)||1);
    var idx=Math.min(chs.length-1,Math.floor((tt/dd)*chs.length));
    var line=chs[Math.max(0,idx)];
    var sfs=Math.round(W*0.043);
    ctx.font='600 '+sfs+'px "IBM Plex Sans Arabic","Noto Sans Arabic",system-ui,sans-serif';
    var tw2=ctx.measureText(line).width;
    var bx=W/2-tw2/2-16, by=H-Math.round(H*0.145);
    ctx.fillStyle='rgba(0,0,0,.66)';
    ctx.fillRect(bx,by-sfs*1.1,tw2+32,Math.round(sfs*1.7));
    ctx.fillStyle='#ffffff';
    ctx.fillText(line,W/2,by);
   }
  } else {
   ctx.font='700 '+fs+'px "IBM Plex Sans Arabic","Noto Sans Arabic",system-ui,sans-serif';
   var lines=wrapAr(ctx,String(sc.text||sc.title||''),W*0.86).slice(0,4);
   var lh=Math.round(fs*1.45);
   var y=H-Math.round(H*0.075)-lh*(lines.length-1);
   ctx.fillStyle='#ffffff';
   for(var i2=0;i2<lines.length;i2++)ctx.fillText(lines[i2],W/2,y+i2*lh);
  }
  ctx.font='600 '+Math.round(fs*0.6)+'px "IBM Plex Sans Arabic",system-ui,sans-serif';
  ctx.fillStyle='#d9a93a';
  ctx.fillText(String(sc.title||''),W/2,H-Math.round(H*0.03));
  if(ST.wm&&ST.logoImg&&ST.logoImg.width){try{
   var lw=Math.round(W*0.16),lh=Math.round(lw*ST.logoImg.height/Math.max(1,ST.logoImg.width));
   ctx.globalAlpha=0.92;ctx.drawImage(ST.logoImg,Math.round(W*0.05),Math.round(H*0.035),lw,lh);ctx.globalAlpha=1;
  }catch(e){}}
 }
 var V=[];
 function mkVideo(){
  var v=document.createElement('video');
  v.src=ST.vurl;v.muted=(ST.audio==='mute');v.playsInline=true;v.preload='auto';v.style.display='none';
  document.body.appendChild(v);return v;
 }
 function ready(v){return new Promise(function(res){
  if(v.readyState>=2)return res();
  var done=false;function on(){if(done)return;done=true;v.removeEventListener('loadeddata',on);res()}
  v.addEventListener('loadeddata',on);setTimeout(on,2500);
 })}
 function seek(v,t){return new Promise(function(res){
  if(Math.abs((v.currentTime||0)-t)<0.08&&v.readyState>=2)return res();
  var done=false;function on(){if(done)return;done=true;v.removeEventListener('seeked',on);res()}
  v.addEventListener('seeked',on);try{v.currentTime=t}catch(e){return res()}
  setTimeout(on,2000);
 })}
 var wantAudio=(ST.audio!=='mute');
 var stream=null,vtrack=null;
 try{
  // مع الصوت بنسيب المتصفح ياخد ٣٠ فريم في الثانية لوحده؛ الوضع اليدوي (requestFrame)
  // مع مسار صوت كان بيوقف التسجيل بعد أقل من ثانية ويسلّم ملف ناقص.
  stream=cv.captureStream(wantAudio?30:0);
  if(!wantAudio){
   vtrack=stream.getVideoTracks()[0];
   if(!vtrack||typeof vtrack.requestFrame!=='function'){stream=cv.captureStream(30);vtrack=null}
  }
 }catch(e){stream=cv.captureStream(30);vtrack=null}
 function push(){if(vtrack&&vtrack.requestFrame){try{vtrack.requestFrame()}catch(e){}}}
 var needVideo = plan.some(function(x){return x.en});
 var actx=null,audioAdded=false;
 if(needVideo&&wantAudio){
  try{
   actx=new (window.AudioContext||window.webkitAudioContext)();
   var adst=actx.createMediaStreamDestination();
   V.forEach(function(vv){try{var sn=actx.createMediaElementSource(vv);sn.connect(adst)}catch(e){}});
   var at=adst.stream.getAudioTracks()[0];
   if(at){stream.addTrack(at);audioAdded=true}
  }catch(e){audioAdded=false}
 }
 (async function(){
  var needVideo=plan.some(function(x){return x.en});
  if(needVideo){
   V=[mkVideo(),mkVideo()];
   await Promise.all([ready(V[0]),ready(V[1])]);
   await seek(V[0],plan[0].st);
   draw(plan[0].sc,V[0],0,plan[0].dur);push();
  }
  // المتصفح ممكن يقول إنه بيدعم صيغة وبعدين يرفض يبدأ التسجيل بيها،
  // فبنجرّب الصيغ واحدة واحدة لحد ما واحدة تشتغل فعلاً.
  var rec=null;
  var cands=[mime,'video/mp4;codecs=avc1.42E01E','video/mp4','video/webm;codecs=vp9,opus','video/webm'];
  for(var ci=0;ci<cands.length&&!rec;ci++){
   try{rec=new MediaRecorder(stream,{mimeType:cands[ci],videoBitsPerSecond:4500000});mime=cands[ci]}catch(e){rec=null}
  }
  if(!rec&&audioAdded){
   try{
    stream.getAudioTracks().forEach(function(t){stream.removeTrack(t)});audioAdded=false;
    rec=new MediaRecorder(stream,{mimeType:'video/mp4',videoBitsPerSecond:4500000});mime='video/mp4';
   }catch(e2){rec=null}
  }
  if(!rec){vst.textContent='المتصفح ده مش قادر يبدأ التسجيل من الكانفس، فمش ممكن نطلع فيديو هنا.';return}
  var chunks=[],t0=Date.now();
  rec.ondataavailable=function(e){if(e.data&&e.data.size)chunks.push(e.data)};
  rec.onstop=function(){
   var bl=chunks[0]?new Blob(chunks,{type:chunks[0].type||mime}):new Blob([],{type:mime});
   var ext=/mp4/.test(mime)?'mp4':'webm';
   var url=URL.createObjectURL(bl);
   var secs=Math.round((Date.now()-t0)/1000);
   ST.lastVideo={url:url,size:bl.size,ext:ext,secs:secs,plan:Math.round(total*10)/10};
   if(actx){try{actx.close()}catch(e){}}
   vst.innerHTML='خلص في '+ar(secs)+' ثانية · '+ar((bl.size/1048576).toFixed(2))+' ميجا · '+ar(W)+'×'+ar(H)+' · الصيغة: '+(ext==='mp4'?'MP4':'WebM')+(audioAdded?' · بالصوت من الفيديو المحمّل':' · من غير صوت')+
    ' · <a href="'+url+'" download="mersad-video-'+(ST.proj?ST.proj.id:'new')+'.'+ext+'">نزّل الملف</a>'+
    ' · <button class="ghost" data-act="studio-playback">▶ اتفرج على المخرج هنا</button>'+
    (ext==='mp4'?'':' — المتصفح ده ما بيسجّلش MP4، وWebM مش مقبول على فيسبوك.');
   btn.disabled=false;
   V.forEach(function(v){try{v.remove()}catch(e){}});
  };
  btn.disabled=true;
  vst.textContent='جاري الرندر… ('+Math.round(total)+' ثانية · '+ar(plan.length)+' مشهد) — سيب الصفحة مفتوحة.';
  rec.start(500);
  t0=Date.now();
  for(var n=0;n<plan.length;n++){
   var p2=plan[n];
   if(p2.en){
    var a=V[n%2],b=V[(n+1)%2],next=plan[n+1];
    await seek(a,p2.st);
    var started=false;
    try{ await a.play(); started=true }catch(e){ started=false }
    if(!started){
     // المتصفح بيرفض يشغّل فيديو بصوت من غير لمسة من المستخدم. بنكمل من غير صوت
     // بدل ما الرندر يعلّق للأبد على فيديو واقف.
     try{ a.muted=true }catch(e){}
     if(audioAdded&&stream){ try{ stream.getAudioTracks().forEach(function(t){stream.removeTrack(t)}) }catch(e){} audioAdded=false }
     try{ await a.play() }catch(e){}
    }
    await new Promise(function(res){
     var tw=Date.now();
     function loop(){
      draw(p2.sc,a,(a.currentTime||0)-p2.st,(p2.en-p2.st));push();
      if(!a.paused&&a.currentTime>=p2.en-0.02)return res();
      if(a.ended)return res();
      if(Date.now()-tw>(p2.en-p2.st)*1000+4000)return res();
      requestAnimationFrame(loop);
     }
     loop();
    });
    try{a.pause()}catch(e){}
    if(next&&next.en)seek(b,next.st);
   } else {
    await new Promise(function(res){
     var t1=Date.now();
     function loop(){draw(p2.sc,null,(Date.now()-t1)/1000,p2.dur);push();if(Date.now()-t1>=p2.dur*1000)return res();requestAnimationFrame(loop)}
     loop();
    });
   }
  }
  try{rec.stop()}catch(e){}
 })();
}

function syncHeaderOffset(){
 var h=document.querySelector('header'),n=document.querySelector('nav');
 var hh=h?Math.round(h.getBoundingClientRect().height):0;
 var nh=n?Math.round(n.getBoundingClientRect().height):0;
 var root=document.documentElement;
 root.style.setProperty('--hh',hh+'px');
 root.style.setProperty('--hhn',(hh+nh+6)+'px');
 if(n)n.style.top=hh+'px';
}
function initHeaderSync(){
 syncHeaderOffset();
 window.addEventListener('resize',syncHeaderOffset);
 window.addEventListener('orientationchange',function(){setTimeout(syncHeaderOffset,250)});
 if(window.ResizeObserver){
  var ro=new ResizeObserver(function(){syncHeaderOffset()});
  var h=document.querySelector('header'),n=document.querySelector('nav');
  if(h)ro.observe(h);
  if(n)ro.observe(n);
 }
 if(document.fonts&&document.fonts.ready&&document.fonts.ready.then)document.fonts.ready.then(syncHeaderOffset).catch(function(){});
}

/* ---------- خطة الأسبوع وتقريره ---------- */
function weekView(part){
 setTab('week');loading();
 api('/api/week').then(function(d){
  var days=d.days||[],pages=d.pages||[],queue=d.queue||[],waiting=d.waiting||[];
  var total=pages.reduce(function(s2,p){return s2+p.total},0);
  var idle=pages.filter(function(p){return p.total===0}).length;
  ST.week={days:days,pages:pages,queue:queue,waiting:waiting,posts:d.posts||[]};
  var s='<div class="card"><h3>خطة المحتوى والتقرير الأسبوعي</h3>'+
   '<div class="sub">محسوبين من D1: آخر ٧ أيام ('+esc(days[0])+' إلى '+esc(days[days.length-1])+'). مفيش رقم متقدّر.</div>'+
   '<div class="m" style="margin-top:8px">'+
   '<button class="chipbtn" data-act="wk-posts" aria-expanded="false">إجمالي المنشور: '+ar(total)+'</button>'+
   '<button class="chipbtn '+(idle?'warn':'ok')+'" data-act="wk-idle" aria-expanded="false">صفحات بدون نشر: '+ar(idle)+'</button>'+
   '<button class="chipbtn" data-act="wk-queue" aria-expanded="false">مجدول: '+ar(queue.length)+'</button>'+
   '<button class="chipbtn '+(waiting.length?'warn':'')+'" data-act="wk-wait" aria-expanded="false">ينتظر موافقة: '+ar(waiting.length)+'</button>'+
   '<button class="chipbtn" data-act="wk-csv">تصدير التقرير (CSV)</button>'+
   '</div><div id="wkpanel"></div></div>';
  if(part!=='report'){
   s+='<div class="sec">خطة الأسبوع — اللي اتنشر فعلاً يوم بيوم</div>';
   pages.forEach(function(p){
    s+='<div class="card"><div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px">'+
     '<div style="font-weight:600">'+esc(p.name)+'</div><span class="chip">'+ar(p.total)+' منشور / ٧ أيام</span></div>'+
     '<div class="days">'+days.map(function(dd,i2){return '<button class="'+(p.series[i2]?'':'z')+'" data-act="wk-day" data-id="'+esc(p.name)+'" data-v="'+esc(dd)+'"><b>'+ar(p.series[i2])+'</b>'+esc(dd.slice(5))+'</button>'}).join('')+'</div>'+
     '<div class="sub">متوسط يومي: '+arAvg(p.avg)+' · أيام بدون نشر: '+ar(p.empty_days)+' · منشور جوه مركز القيادة: '+ar(p.published_in_platform)+'</div></div>';
   });
   s+='<div class="card"><h3>المجدول القادم</h3>';
   if(!queue.length)s+='<div class="empty">مفيش حاجة مجدولة. الجدولة من تبويب «النشر».</div>';
   queue.forEach(function(x){s+='<div class="it"><div>'+esc(String(x.title||('#'+x.id)).slice(0,100))+'</div><div class="m" style="margin-top:4px"><span class="chip">'+esc(x.destination||'بدون وجهة')+'</span><span class="chip">'+fmt(x.run_at)+'</span><span class="chip '+(x.status==='queued'?'ok':'warn')+'">'+esc(x.status)+'</span></div></div>'});
   s+='<div class="sub" style="margin-top:6px">اقتراح موضوعات الأسبوع الجاي: غير متاح — محتاج مساعد ذكاء اصطناعي مفعّل على الخادم، ومفيش مفتاح مضبوط.</div></div>';
  }
  if(part!=='plan'){
   s+='<div class="sec">تقرير الأسبوع — أداء كل صفحة</div>';
   pages.forEach(function(p){
    s+='<div class="card"><div style="font-weight:600">'+esc(p.name)+'</div>'+
     '<div class="kv"><b>منشورات ٧ أيام</b><span>'+ar(p.total)+'</span></div>'+
     '<div class="kv"><b>متوسط يومي</b><span>'+arAvg(p.avg)+'</span></div>'+
     metricRow('متابعين',p.followers,null,'مفيش لقطة قياس للصفحة دي')+
     metricRow('تفاعل ٢٨ يوم',p.eng28,null,'مفيش لقطة قياس')+
     metricRow('مشاهدات ٢٨ يوم',p.views28,null,'مفيش لقطة قياس')+
     metricRow('منشورات ١٤ يوم',p.posts14,null,'مفيش لقطة قياس')+
     '<div class="kv"><b>آخر منشور</b><span>'+(p.last_post_at?fmt(p.last_post_at):na('مفيش منشور مسجّل'))+'</span></div>'+
     '<div class="kv"><b>نمو المتابعين</b><span>'+na('لقطة واحدة، ما فيش سلسلة زمنية')+'</span></div>'+
     '<div class="kv"><b>الوصول اليومي</b><span>'+na('ما فيش سلسلة يومية محفوظة')+'</span></div>'+
     (p.note?'<div class="sub" style="margin-top:6px">ملاحظة: '+esc(p.note)+'</div>':'')+'</div>';
   });
   s+='<div class="card"><h3>ملاحظة على النشر</h3><div class="sub">«منشور جوه مركز القيادة» معناه منشور مسجّل في D1. بعد ربط فيسبوك، اللي بيتبعت فعلاً على الصفحة بيتسجّل بمعرّف المنشور ولينكه، والتقرير بيعرض الاتنين من غير ما يخلط بينهم.</div></div>';
  }
  q('#app').innerHTML=s;
 }).catch(function(e){fail('تقرير الأسبوع',e)});
}

/* لوحة أرقام الأسبوع: كل رقم بيفتح تفصيله. مفيش رقم بيدّعي إنه زرار وخلاص. */
function wkKind(k){return {post:'منشور',video:'فيديو',reel:'ريل',story:'ستوري'}[k]||k}
function wkItemRow(x){
 return '<button class="row" data-act="open-editor" data-id="'+esc(x.id)+'"><span class="t">'+esc(String(x.title||('عنصر #'+x.id)).slice(0,110))+'</span>'+
  '<span class="m"><span class="chip g">'+esc(x.page||'بدون صفحة')+'</span><span>'+esc(String(x.day||'').slice(5))+'</span>'+
  (x.kind?'<span class="chip">'+esc(wkKind(x.kind))+'</span>':'')+'</span></button>';
}
function wkPanelOpen(act,id,v){
 var box=q('#wkpanel');if(!box)return;
 var W=ST.week||{days:[],pages:[],queue:[],waiting:[],posts:[]};
 var key=act+'|'+(id||'')+'|'+(v||'');
 var all=document.querySelectorAll('.chipbtn[data-act^="wk-"]');
 for(var i=0;i<all.length;i++)all[i].setAttribute('aria-expanded','false');
 if(box.getAttribute('data-k')===key){box.innerHTML='';box.removeAttribute('data-k');return}
 box.setAttribute('data-k',key);
 var btn=null;try{btn=document.querySelector('[data-act="'+act+'"]'+(id?'[data-id="'+id+'"]':'')+'[data-v="'+(v||'')+'"]')}catch(e){btn=null}
 if(btn)btn.setAttribute('aria-expanded','true');
 var h='';
 if(act==='wk-posts'){
  var ps=W.posts||[];
  var names={};(W.pages||[]).forEach(function(p){names[p.name]=1});
  var onp=ps.filter(function(x){return names[x.page]}).length;
  h='<div class="wkh">منشورات آخر ٧ أيام ('+ar(ps.length)+'): '+ar(onp)+' على صفحات مسجّلة و'+ar(ps.length-onp)+' من مصادر مش مربوطة بصفحة — كل صف بيفتح العنصر</div>';
  h+=ps.length?ps.map(wkItemRow).join(''):'<div class="empty">مفيش منشورات مسجّلة في الأسبوع ده.</div>';
 }else if(act==='wk-idle'){
  var idle=W.pages.filter(function(p){return p.total===0});
  h='<div class="wkh">صفحات مفيش عليها منشور في آخر ٧ أيام ('+ar(idle.length)+')</div>';
  h+=idle.length?idle.map(function(p){return '<div class="it"><div style="font-weight:600">'+esc(p.name)+'</div>'+
   '<div class="m" style="margin-top:4px"><span class="chip bad">'+ar(p.empty_days)+' يوم بدون نشر من ٧</span>'+
   '<span class="chip">آخر منشور: '+(p.last_post_at?fmt(p.last_post_at):'غير متاح')+'</span></div></div>'}).join(''):
   '<div class="empty">كل الصفحات نشرت في الأسبوع ده.</div>';
 }else if(act==='wk-queue'){
  var qq=W.queue||[];
  h='<div class="wkh">المجدول ('+ar(qq.length)+')</div>';
  if(qq.length){
   h+=qq.map(function(x){return '<div class="it"><div style="font-weight:600">'+esc(String(x.title||('#'+x.id)).slice(0,100))+'</div>'+
    '<div class="m" style="margin-top:4px"><span class="chip">'+esc(x.destination||'بدون وجهة')+'</span><span class="chip">'+fmt(x.run_at)+'</span>'+
    '<span class="chip '+(x.status==='queued'?'ok':'warn')+'">'+esc(x.status)+'</span></div></div>'}).join('');
  }else{
   h+='<div class="empty">مفيش حاجة مجدولة دلوقتي. الجدولة من تبويب «النشر»: تختار العنصر والوجهة والوقت وتضغط «جدولة».</div>'+
    '<div class="btns"><button class="ghost" data-act="tab" data-id="agenda">افتح تبويب النشر</button></div>';
  }
 }else if(act==='wk-wait'){
  var wt=W.waiting||[];
  h='<div class="wkh">ينتظر موافقة ('+ar(wt.length)+') — افتح العنصر عشان تعتمد أو ترفض</div>';
  h+=wt.length?wt.map(function(x){return '<button class="row" data-act="open-editor" data-id="'+esc(x.id)+'">'+
   '<span class="t">'+esc(String(x.title||('عنصر #'+x.id)).slice(0,110))+'</span>'+
   '<span class="m"><span class="chip warn">'+esc(stateAr(x.status))+'</span><span>'+fmt(x.updated_at)+'</span></span></button>'}).join(''):
   '<div class="empty">مفيش عناصر مستنية موافقة.</div>';
 }else if(act==='wk-day'){
  var rows=(W.posts||[]).filter(function(x){return x.page===id&&x.day===v});
  h='<div class="wkh">'+esc(id)+' · '+esc(String(v||'').slice(5))+' — '+ar(rows.length)+' منشور</div>';
  h+=rows.length?rows.map(wkItemRow).join(''):'<div class="empty">مفيش منشور للصفحة دي في اليوم ده.</div>';
 }
 box.innerHTML=h;
 if(act==='wk-day'){try{box.scrollIntoView({block:'start'})}catch(e){}}
}

function taskDetail(id){
 setTab('tasks');loading();
 api('/api/tasks/'+id).then(function(d){
  var t=d.task,it=d.item;
  var s='<button class="back" data-act="tab" data-id="tasks">→ المهام والسجل</button>';
  s+='<div class="card"><div style="font-weight:600">'+esc(t.body)+'</div>'+
   '<div class="m" style="margin:6px 0"><span class="chip '+(t.status==='open'?'warn':'ok')+'">'+esc(taskAr(t.status))+'</span>'+
   '<span class="chip">'+esc(taskKind(t.kind))+'</span><span class="chip">'+fmt(t.created_at)+'</span></div>'+
   '<div class="sub">السبب: '+esc(reasonAr(t.reason))+'</div>'+
   '<div class="btns">'+(t.status==='open'
     ?'<button class="ghost" data-act="task" data-id="'+t.id+'" data-v="closed">إغلاق المهمة</button>'
     :'<button class="ghost" data-act="task" data-id="'+t.id+'" data-v="open">إعادة فتح</button>')+'</div></div>';

  s+='<div class="sec">العنصر اللي المهمة بتتكلم عنه</div>';
  if(!it||!it.id){s+='<div class="card empty">المهمة مش مربوطة بعنصر.</div>';}
  else{
   s+='<div class="card"><div style="font-weight:600">'+esc(it.title||('عنصر #'+it.id))+'</div>'+
    '<div class="m" style="margin:6px 0"><span class="chip">عنصر #'+ar(it.id)+'</span>'+
    '<span class="chip '+(it.status==='draft'?'warn':'ok')+'">'+esc(stateAr(it.status))+'</span>'+
    '<span class="chip">'+esc(it.verification==='checking'?'التحقق: قيد الفحص':(it.verification||'التحقق: غير متاح'))+'</span>'+
    (it.claims?'<span class="chip">'+ar(it.claims)+' ادعاء</span>':'')+
    (it.rights_pending?'<span class="chip bad">'+ar(it.rights_pending)+' حق معلّق</span>':'')+'</div>'+
    '<div class="kv"><b>النص</b><span>'+esc((it.body||'لا نص محفوظ').slice(0,600))+'</span>'+
    '<b>المصدر</b><span>'+esc(it.source_name||'غير متاح')+'</span>'+
    '<b>الصفحة/الوجهة</b><span>'+esc(it.destination||'بدون وجهة (عنصر رصد)')+'</span>'+
    '<b>وقت الرصد</b><span>'+(it.observed_at?fmt(it.observed_at):'غير متاح')+'</span></div>';
   if(it.source_url)s+='<div class="sub" style="margin-top:6px;word-break:break-all" dir="ltr">'+esc(it.source_url)+'</div>';
   s+='<div class="btns"><button class="act" data-act="open-editor" data-id="'+it.id+'">افتح المحرر</button>'+
    (it.claims?'<button class="ghost" data-act="open-claims" data-id="'+it.id+'">افحص الادعاءات</button>':'')+'</div></div>';
  }
  if(d.related&&d.related.length>1){
   s+='<div class="sec">مهام تانية على نفس العنصر</div><div class="card">';
   d.related.forEach(function(x){
    s+='<div class="sub" style="border-bottom:1px solid var(--ln);padding:6px 0"><button class="back" data-act="open-task" data-id="'+x.id+'">'+esc(String(x.body).slice(0,80))+'</button></div>';
   });
   s+='</div>';
  }
  q('#app').innerHTML=s;
 }).catch(function(e){fail('المهمة',e)});
}

/* ---------- الرصد والتتبع والتنبؤ: تاب واحد، وتلات شاشات ---------- */
function trackStateAr(s){return {new:'جديد',transcribing:'قيد التفريغ',checking:'قيد الفحص',tracking:'قيد التتبع',complete:'مكتمل',failed:'فشل'}[s]||s||'جديد'}
function trackStateChip(s){var cls=s==='complete'?'ok':s==='failed'?'bad':s==='checking'||s==='tracking'?'warn':'';return '<span class="chip '+cls+'">'+trackStateAr(s)+'</span>'}
function materialKindAr(k){return {testimony:'شهادة',news:'خبر',evidence:'دليل'}[k]||'غير محدد'}
function materialKindChip(k){return '<span class="chip g">'+materialKindAr(k)+'</span>'}
function audioChips(i){var s='';if(i.source_audio_at)s+='<span class="chip">صوت المصدر: '+fmt(i.source_audio_at)+'</span>';if(i.audio_reused)s+='<span class="chip bad">صوت معاد استخدام</span>';return s}
function trackWatchChips(i){var s='';if(i.track_due_at)s+='<span class="chip">فحص مستحق: '+fmt(i.track_due_at)+'</span>';if(i.track_owner)s+='<span class="chip">المسؤول: '+esc(i.track_owner)+'</span>';return s}
function miniSpark(series){
 var vals=(series||[]).map(function(x){return Number(x.v)||0});
 if(vals.length<2)return '<span class="sub">فحص واحد بس</span>';
 var w=104,h=24,mx=Math.max.apply(null,vals),mn=Math.min.apply(null,vals),sp=(mx-mn)||1;
 var pts=vals.map(function(v,i){return (i/(vals.length-1)*w).toFixed(1)+','+(h-((v-mn)/sp)*(h-6)-3).toFixed(1)}).join(' ');
 return '<svg width="'+w+'" height="'+h+'" viewBox="0 0 '+w+' '+h+'" style="display:block" aria-hidden="true"><polyline points="'+pts+'" fill="none" stroke="#d9a93a" stroke-width="1.6"/></svg>';
}
function fcVerdict(v){return v==='right'?'<span class="chip ok">صح</span>':v==='wrong'?'<span class="chip bad">غلط</span>':v==='partial'?'<span class="chip warn">جزئي</span>':v==='unresolved'?'<span class="chip">مش محسوم</span>':'<span class="chip">لسه</span>'}

function watchHub(){
 setTab('watch');loading();
 Promise.all([api('/api/radar'),api('/api/track'),api('/api/forecast'),api('/api/news')]).then(function(r){
  var rad=r[0],tr=r[1],fc=r[2],nw=r[3];
  var s='<div class="card"><h3>الرصد والتتبع والتنبؤ</h3><div class="sub">تلاتة في مكان واحد: اللي دخل الرصد، اللي بيتفحص دوريًا من العامل، واللي متوقع يحصل.</div></div>';
  s+='<button class="row" data-act="tab" data-id="radar"><span class="t">الرصد</span><span class="m"><span class="chip">'+ar(rad.counts.intake)+' مادة</span><span class="chip">'+ar(rad.counts.claims)+' ادعاء</span></span></button>';
  s+='<button class="row" data-act="tab" data-id="track"><span class="t">التتبع</span><span class="m"><span class="chip">'+(tr.last_run?('آخر فحص: '+fmt(tr.last_run.started_at)):'لسه مفيش فحص')+'</span><span class="chip">'+ar((tr.posts||[]).length)+' منشور</span><span class="chip">'+ar((tr.pages||[]).length)+' صفحة</span></span></button>';
  s+='<button class="row" data-act="tab" data-id="forecast"><span class="t">التنبؤ</span><span class="m"><span class="chip">'+ar(fc.stats.open)+' توقع مفتوح</span><span class="chip">'+ar(fc.stats.scored)+' متصحح</span><span class="chip">'+ar(fc.ready_threads)+' خيط جاهز</span></span></button>';
  s+='<button class="row" data-act="tab" data-id="news"><span class="t">أخبار من برّه</span><span class="m"><span class="chip">'+ar(nw.counts.items)+' مادة</span><span class="chip">'+ar(nw.counts.today)+' النهاردة</span><span class="chip '+(nw.counts.sources_bad?'bad':'ok')+'">'+ar(nw.counts.sources_ok)+' مصدر شغال</span></span></button>';
  q('#app').innerHTML=s;
 }).catch(function(e){fail('الرصد والتتبع والتنبؤ',e)});
}

function trackView(){
 setTab('track');loading();
 api('/api/track').then(function(d){
  var lr=d.last_run;
  var s='<div class="card"><h3>التتبع — الفحص الدوري</h3>'+
   '<div class="sub">العامل بيفحص بنفسه كل ٣٠ دقيقة: أرقام صفحاته، أرقام منشوراته، والأسعار. كل فحص بيتحفظ، ومفيش رقم متقدّر.</div>'+
   '<div class="m" style="margin-top:8px">'+
   (lr?'<span class="chip '+(lr.ok?'ok':'bad')+'">'+(lr.ok?'آخر فحص نجح':'آخر فحص فيه فشل')+'</span><span class="chip">'+fmt(lr.started_at)+'</span><span class="chip">'+ar(lr.checked||0)+' فحص</span><span class="chip '+(lr.failed?'bad':'')+'">'+ar(lr.failed||0)+' فشل</span>':'<span class="chip warn">لسه مفيش فحص مسجّل</span>')+
   '</div>'+
   (lr&&lr.detail?'<div class="sub" style="margin-top:6px;color:var(--warn)">'+esc(lr.detail)+'</div>':'')+
   '<div class="btns"><button class="act" data-act="track-run">افحص الآن</button></div></div>';

  s+='<div class="card"><div style="font-weight:600;margin-bottom:6px">حالات مواد الرصد</div><div class="m">'+
   '<span class="chip">جديد: '+ar(d.states.new||0)+'</span>'+
   '<span class="chip warn">قيد التفريغ: '+ar(d.states.transcribing||0)+'</span>'+
   '<span class="chip warn">قيد الفحص: '+ar(d.states.checking||0)+'</span>'+
   '<span class="chip ok">مكتمل: '+ar(d.states.complete||0)+'</span>'+
   '<span class="chip bad">فشل: '+ar(d.states.failed||0)+'</span></div>'+
   '<div class="sub" style="margin-top:6px">التفريغ بيحصل على جهازك بره العامل، فالمادة بتفضل «قيد التفريغ» لحد ما النص يوصل.</div></div>';

  s+='<div class="sec">منشوراتي — أرقام كل منشور</div>';
  if(!d.posts.length)s+='<div class="card empty">مفيش منشور مسجّل بمعرّف فيسبوك لسه.</div>';
  d.posts.forEach(function(p){
   s+='<div class="card"><div style="font-weight:600">'+esc(String(p.title||('منشور '+p.ref)).slice(0,100))+'</div>'+
    '<div class="m" style="margin:6px 0"><span class="chip g">'+esc(p.page||'صفحة غير معروفة')+'</span>'+
    (p.ok?'':'<span class="chip bad">فشل الفحص</span>')+
    '<span class="chip">تفاعلات: '+ar(p.reactions==null?0:p.reactions)+'</span>'+
    '<span class="chip">تعليقات: '+ar(p.comments==null?0:p.comments)+'</span>'+
    '<span class="chip">مشاركات: '+ar(p.shares==null?0:p.shares)+'</span>'+
    (p.clicks==null?'':'<span class="chip">كليكات: '+ar(p.clicks)+'</span>')+
    '<span class="chip">آخر فحص: '+fmt(p.checked_at)+'</span></div>'+
    miniSpark(p.series)+
    (p.reason?'<div class="sub" style="color:var(--warn);margin-top:4px">'+esc(p.reason)+'</div>':'')+
    '<div class="btns">'+(p.url?'<a class="ghost" style="display:inline-block;text-decoration:none;padding:10px 13px;border:1px solid var(--ln);border-radius:10px" href="'+esc(p.url)+'" target="_blank" rel="noreferrer">افتح المنشور</a>':'')+
    '<button class="ghost" data-act="track-item" data-id="'+esc(p.item_id)+'">الخط الزمني</button></div></div>';
  });

  s+='<div class="sec">صفحاتي — أرقام اليوم</div>';
  if(!d.pages.length)s+='<div class="card empty">مفيش فحص صفحات لسه.</div>';
  d.pages.forEach(function(p){
   s+='<div class="card"><div style="font-weight:600">'+esc(p.page||'صفحة')+'</div>'+
    '<div class="m" style="margin:6px 0">'+
    (p.ok?'<span class="chip ok">القراءة شغالة</span>':'<span class="chip bad">فشل</span>')+
    '<span class="chip">تفاعل الصفحة: '+ar(p.engagements==null?0:p.engagements)+'</span>'+
    '<span class="chip">زيارات: '+ar(p.views==null?0:p.views)+'</span>'+
    '<span class="chip">متابعين: '+ar(p.followers==null?0:p.followers)+'</span>'+
    '<span class="chip">'+fmt(p.checked_at)+'</span></div>'+
    miniSpark(p.series)+
    (p.reason?'<div class="sub" style="color:var(--warn);margin-top:4px">'+esc(p.reason)+'</div>':'')+'</div>';
  });

  s+='<div class="sec">مواد الرصد — الحالة وآخر فحص</div>';
  d.intake.forEach(function(x){
   s+='<div class="card"><div style="font-weight:600">'+esc(String(x.publisher||'ناشر غير متاح'))+' · '+esc(x.platform||'')+'</div>'+
    '<div class="m" style="margin:6px 0">'+trackStateChip(x.track_state)+
    '<span class="chip">اتجلب: '+(x.fetched_at?fmt(x.fetched_at):'غير متاح')+'</span>'+
    '<span class="chip">نُشر: '+(x.published_at?fmt(x.published_at):'غير متاح')+'</span></div>'+
    (x.track_reason?'<div class="sub" style="color:var(--bad)">'+esc(x.track_reason)+'</div>':'')+
    '<div class="btns"><button class="ghost" data-act="open-radar" data-id="'+x.id+'">افتح المادة</button>'+
    (x.url?'<a class="ghost" style="display:inline-block;text-decoration:none;padding:10px 13px;border:1px solid var(--ln);border-radius:10px" href="'+esc(x.url)+'" target="_blank" rel="noreferrer">المصدر</a>':'')+'</div></div>';
  });

  if(d.failures&&d.failures.length){
   s+='<div class="sec">آخر الفحوص اللي فشلت</div><div class="card">';
   d.failures.forEach(function(f){
    s+='<div class="sub" style="border-bottom:1px solid var(--ln);padding:6px 0"><b>'+esc(f.scope)+'</b> · '+esc(f.page||f.ref)+' · '+esc(f.reason||'')+' · '+fmt(f.checked_at)+'</div>';
   });
   s+='</div>';
  }
  if(d.prices&&d.prices.length){
   s+='<div class="sec">آخر نقاط الأسعار المحفوظة</div><div class="card">';
   d.prices.slice(0,12).forEach(function(p){
    s+='<div class="kv"><b>'+esc(p.kind)+' · '+esc(p.day)+'</b><span>'+ar(p.value)+(p.unit?' '+esc(p.unit):'')+'</span></div>';
   });
   s+='</div>';
  }
  q('#app').innerHTML=s;
 }).catch(function(e){fail('التتبع',e)});
}

function forecastView(){
 setTab('forecast');loading();
 api('/api/forecast').then(function(d){
  var st=d.stats;
  var s='<div class="card"><h3>التنبؤ — من الأخبار اللي بتتجمع</h3>'+
   '<div class="sub">التوقع بيتكتب من خيط فيه ٣ مواد على الأقل من مصدرين مختلفين، وبيتحسم عند ميعاده بالأدلة اللي ظهرت بعده.</div>'+
   '<div class="m" style="margin-top:8px">'+
   (d.ai.bound?'<span class="chip ok">Workers AI مربوط</span>':'<span class="chip bad">Workers AI مش مربوط</span>')+
   '<span class="chip">'+esc(d.ai.model)+'</span>'+
   '<span class="chip">'+ar(d.ready_threads)+' خيط جاهز للتوقع</span></div>'+
   '<div class="btns"><button class="act" data-act="fc-run">ولّد توقعات</button><button class="ghost" data-act="fc-score">راجع المستحقة</button></div></div>';

  s+='<div class="card"><div style="font-weight:600;margin-bottom:6px">الدقة</div>';
  if(!st.scored){
   s+='<div class="sub">لسه مفيش أي توقع اتصحح، فمفيش نسبة دقة تُعرض.</div>';
  }else{
   s+='<div class="kv"><b>توقعات محسومة</b><span>'+ar(st.right+st.wrong+st.partial)+'</span>'+
    '<b>صح</b><span>'+ar(st.right)+'</span><b>غلط</b><span>'+ar(st.wrong)+'</span>'+
    '<b>جزئي</b><span>'+ar(st.partial)+'</span>'+
    '<b>مش محسوم</b><span>'+ar(st.unresolved)+'</span></div>';
   s+='<div class="sub">'+(st.hit_rate==null?'مفيش نسبة: مفيش توقع محسوم لسه.':'نسبة الصح: '+ar(String(st.hit_rate).replace('.','٫'))+'٪ من '+ar(st.right+st.wrong+st.partial)+' توقع محسوم.')+'</div>';
  }
  s+='</div>';

  var open=d.forecasts.filter(function(f){return f.status==='open'});
  var scored=d.forecasts.filter(function(f){return f.status!=='open'});
  s+='<div class="sec">توقعات مفتوحة ('+ar(open.length)+')</div>';
  if(!open.length)s+='<div class="card empty"><b>مفيش توقع عدّى الفحص لسه.</b><br>'+
   'القاعدة اللي بيمشي عليها الموديل: التوقع لازم يقول حدث هيحصل، ومكتوب فيه ميعاد، وعلامات تثبته بميعاد، وشرط يبطله بميعاد، ومن غير كلام مطاط زي «بشكل كبير» أو «الأيام الجاية». '+
   'أي توقع مش كامل كده بيترفض وما بيتسجلش، فالصفحة فاضية عن قصد — ده معيار، مش عطل.</div>';
  open.forEach(function(f){s+=forecastCard(f,false)});
  s+='<div class="sec">توقعات اتصححت ('+ar(scored.length)+')</div>';
  if(!scored.length)s+='<div class="card empty">لسه مفيش توقع وصل ميعاده.</div>';
  scored.forEach(function(f){s+=forecastCard(f,true)});

  if(d.threads&&d.threads.length){
   s+='<div class="sec">الخيوط اللي بتتغذى عليها التوقعات</div>';
   d.threads.slice(0,10).forEach(function(t){
    s+='<details class="card"><summary>'+esc(String(t.title||'').slice(0,80))+'</summary>'+
     '<div class="m" style="margin:6px 0"><span class="chip">'+ar(t.item_count)+' مادة</span><span class="chip">'+ar(t.source_count)+' مصدر</span>'+
     '<span class="chip">أهمية: '+ar(t.importance)+'</span></div>'+
     '<div class="sub" style="margin-bottom:6px">ليه مهم: '+esc(t.importance_reason||'')+'</div>';
    (t.items||[]).forEach(function(x){
     s+='<div class="sub" style="border-top:1px solid var(--ln);padding:5px 0"><a href="'+esc(x.source_url||'#')+'" target="_blank" rel="noreferrer">'+esc(String(x.title||'').slice(0,120))+'</a><br>'+esc(x.source_name||'')+' · '+fmt(x.published_at)+'</div>';
    });
    s+='</details>';
   });
  }
  q('#app').innerHTML=s;
 }).catch(function(e){fail('التنبؤ',e)});
}

function forecastCard(f,scored){
 var ev=[];
 try{ev=JSON.parse(f.evidence||'[]')}catch(e){ev=[]}
 var s='<div class="card"><div style="font-weight:600">'+esc(f.scenario_ar)+'</div>'+
  '<div class="m" style="margin:6px 0"><span class="chip '+(scored?'':'warn')+'">'+(scored?'اتحسم':'مفتوح')+'</span>'+
  '<span class="chip">يتحسم في: '+fmt(f.horizon_at)+'</span><span class="chip">'+ar(f.horizon_days)+' يوم</span>'+
  (scored?fcVerdict(f.verdict):'')+'</div>'+
  '<div class="kv"><b>علامات المتابعة</b><span>'+esc(f.indicators_ar||'')+'</span>'+
  '<b>اللي يبطله</b><span>'+esc(f.refute_ar||'')+'</span></div>'+
  '<div class="sec" style="margin:10px 0 4px">الأدلة ('+ar(ev.length)+')</div>';
 ev.forEach(function(x){
  s+='<div class="sub" style="border-top:1px solid var(--ln);padding:5px 0"><a href="'+esc(x.url||'#')+'" target="_blank" rel="noreferrer">'+esc(String(x.title||'').slice(0,120))+'</a><br>'+esc(x.source||'')+' · '+fmt(x.at)+'</div>';
 });
 if(scored&&f.score_note)s+='<div class="sub" style="margin-top:8px;border-top:1px solid var(--ln);padding-top:6px">الحكم: '+esc(f.score_note)+' <span class="chip">مراجعة آلية</span></div>';
 s+='</div>';
 return s;
}

function newsView(){
 setTab('news');loading();
 api('/api/news').then(function(d){
  var c=d.counts;
  var s='<div class="card"><h3>أخبار من برّه</h3>'+
   '<div class="sub">خلاصات RSS من قائمة مصادره، بتتسحب من العامل نفسه. كل صف فيه المصدر واللينك ووقت النشر ووقت السحب.</div>'+
   '<div class="m" style="margin-top:8px"><span class="chip">'+ar(c.items)+' مادة محفوظة</span><span class="chip">'+ar(c.today)+' النهاردة</span>'+
   '<span class="chip">'+ar(c.threads)+' خيط</span><span class="chip ok">'+ar(c.sources_ok)+' مصدر شغال</span>'+
   (c.sources_bad?'<span class="chip bad">'+ar(c.sources_bad)+' مصدر بيفشل</span>':'')+'</div>'+
   '<div class="btns"><button class="act" data-act="news-run">اسحب الأخبار الآن</button></div></div>';

  s+='<div class="sec">الخيوط المهمة</div>';
  if(!d.threads.length)s+='<div class="card empty">لسه مفيش خيوط اتجمّعت. اسحب الأخبار الأول.</div>';
  d.threads.forEach(function(t){
   s+='<details class="card"'+(t.importance>=6?' open':'')+'><summary>'+esc(String(t.title||'').slice(0,80))+'</summary>'+
    '<div class="m" style="margin:6px 0"><span class="chip">'+ar(t.item_count)+' مادة</span><span class="chip">'+ar(t.source_count)+' مصدر</span>'+
    '<span class="chip">أهمية: '+ar(t.importance)+'</span></div>'+
    '<div class="sub" style="margin-bottom:6px">ليه مهم: '+esc(t.importance_reason||'')+'</div>';
   (t.items||[]).forEach(function(x){
    s+='<div class="sub" style="border-top:1px solid var(--ln);padding:6px 0"><a href="'+esc(x.source_url||'#')+'" target="_blank" rel="noreferrer">'+esc(String(x.title||'').slice(0,130))+'</a><br>'+
     esc(x.source_name||'')+' · نُشر: '+fmt(x.published_at)+'</div>';
   });
   s+='</details>';
  });

  s+='<div class="sec">حالة كل مصدر</div><div class="card">';
  d.sources.forEach(function(x){
   s+='<div class="sub" style="border-bottom:1px solid var(--ln);padding:6px 0;display:flex;justify-content:space-between;gap:8px">'+
    '<span>'+esc(x.name)+'</span><span>'+(x.last_error?'<span class="chip bad">'+esc(String(x.last_error).slice(0,60))+'</span>':(x.last_fetch_at?'<span class="chip ok">'+ar(x.last_count||0)+' مادة</span>':'<span class="chip">لسه ما اتجربش</span>'))+
    ' <span class="chip">'+(x.last_fetch_at?fmt(x.last_fetch_at):'لسه')+'</span></span></div>';
  });
  s+='</div>';

  s+='<div class="sec">أحدث المواد</div>';
  d.items.forEach(function(x){
   s+='<div class="card"><div style="font-weight:600"><a href="'+esc(x.link||'#')+'" target="_blank" rel="noreferrer">'+esc(String(x.title||'').slice(0,120))+'</a></div>'+
    '<div class="m" style="margin-top:6px"><span class="chip g">'+esc(x.source_name||'')+'</span><span class="chip">نُشر: '+fmt(x.published_at)+'</span>'+
    '<span class="chip">اتسحب: '+fmt(x.fetched_at)+'</span></div></div>';
  });
  q('#app').innerHTML=s;
 }).catch(function(e){fail('أخبار من برّه',e)});
}

function trackItemTimeline(id){
 loading();
 api('/api/track/item/'+id).then(function(d){
  var s='<button class="back" data-act="tab" data-id="track">→ التتبع</button>';
  s+='<div class="card"><h3>'+esc(String((d.item&&d.item.title)||('عنصر #'+id)).slice(0,120))+'</h3>';
  if(d.intake)s+='<div class="m" style="margin:6px 0">'+trackStateChip(d.intake.track_state)+'<span class="chip">اتجلب: '+(d.intake.fetched_at?fmt(d.intake.fetched_at):'غير متاح')+'</span>'+
   '<span class="chip">نُشر: '+(d.intake.published_at?fmt(d.intake.published_at):'غير متاح')+'</span></div>'+
   (d.intake.track_reason?'<div class="sub" style="color:var(--bad)">'+esc(d.intake.track_reason)+'</div>':'');
  if(d.intake&&d.intake.url)s+='<div class="sub" style="word-break:break-all" dir="ltr"><a href="'+esc(d.intake.url)+'" target="_blank" rel="noreferrer">'+esc(d.intake.url)+'</a></div>';
  s+='</div>';
  s+='<div class="sec">الخط الزمني ('+ar(d.checks.length)+' فحص)</div>';
  if(!d.checks.length)s+='<div class="card empty">مفيش فحوص محفوظة للعنصر ده.</div>';
  d.checks.forEach(function(c){
   var vals=[];
   if(c.reactions!=null)vals.push('تفاعلات '+ar(c.reactions));
   if(c.comments!=null)vals.push('تعليقات '+ar(c.comments));
   if(c.shares!=null)vals.push('مشاركات '+ar(c.shares));
   if(c.clicks!=null)vals.push('كليكات '+ar(c.clicks));
   if(c.engagements!=null)vals.push('تفاعل الصفحة '+ar(c.engagements));
   if(c.views!=null)vals.push('زيارات '+ar(c.views));
   if(c.followers!=null)vals.push('متابعين '+ar(c.followers));
   if(c.price!=null)vals.push('سعر '+ar(c.price)+(c.price_unit?' '+esc(c.price_unit):''));
   s+='<div class="card"><div class="m"><span class="chip">'+esc(c.scope)+'</span><span class="chip">'+fmt(c.checked_at)+'</span>'+
    (c.ok?'<span class="chip ok">نجح</span>':'<span class="chip bad">فشل</span>')+'</div>'+
    '<div class="sub" style="margin-top:6px">'+(vals.length?vals.join(' · '):'مفيش أرقام في الفحص ده')+'</div>'+
    (c.reason?'<div class="sub" style="color:var(--warn)">'+esc(c.reason)+'</div>':'')+'</div>';
  });
  q('#app').innerHTML=s;
 }).catch(function(e){fail('الخط الزمني',e)});
}

function route(){
 var h=(location.hash||'#/home').replace(/^#\/?/,'');var p=h.split('/');
 try{window.scrollTo(0,0)}catch(e){}
 var t=p[0]||'assets';ST.tab=t;
 if(!token())return loginView();
 if(t==='home')return p[1]?accountView(p[1]):dash();
 if(t==='compose')return p[1]?composeView(p[1]):dash();
 if(t==='studio')return studioView(p[1]?Number(p[1]):null);
 if(t==='week')return weekView(p[1]||null);
 if(t==='assets')return assets();
 if(t==='agenda')return agenda();
 if(t==='content')return p[1]?editorItem(p[1]):content();
 if(t==='radar')return p[1]?radarItem(p[1]):radar();
 if(t==='claims')return p[1]?claimsItem(p[1]):claims();
 if(t==='watch')return watchHub();
 if(t==='track')return p[1]==='item'?trackItemTimeline(Number(p[2])):trackView();
 if(t==='forecast')return forecastView();
 if(t==='news')return newsView();
 if(t==='intel')return intel();
 if(t==='numbers')return numbers();
 if(t==='prices')return prices();
 if(t==='videos')return videos();
 if(t==='rights')return rights();
 if(t==='search')return searchView(decodeURIComponent(p[1]||''));
 if(t==='tasks')return p[1]?taskDetail(p[1]):tasks();
 if(t==='settings')return settings();
 dash();
}
window.addEventListener('hashchange',route);

/* ---------- الأفعال ---------- */
document.addEventListener('click',function(ev){
 var b=ev.target.closest('[data-act]');if(!b)return;
 var act=b.getAttribute('data-act'),id=b.getAttribute('data-id'),v=b.getAttribute('data-v');

 if(act==='intel-topic-add'){var title=(q('#intelTopicTitle')||{}).value||'',slug=(q('#intelTopicSlug')||{}).value||'',keywords=(q('#intelTopicKeys')||{}).value||'';if(!title.trim()||!slug.trim()){toast('اكتب اسم الموضوع والمعرّف الإنجليزي.',1);return}b.disabled=true;api('/api/intel/topics',{method:'POST',body:{title:title,slug:slug,keywords:keywords}}).then(function(){toast('تم إنشاء موضوع الرصد');intelEarlyLoad()}).catch(function(e){toast(e.message,1);b.disabled=false});return}
 if(act==='intel-link-item'){var field=q('#intelItem-'+id),itemId=Number(field&&field.value);if(!itemId){toast('اكتب رقم مادة صحيحًا.',1);return}b.disabled=true;api('/api/intel/topics/'+id+'/items',{method:'POST',body:{item_id:itemId}}).then(function(){toast('تم ربط المادة بالموضوع');intelEarlyLoad()}).catch(function(e){toast(e.message,1);b.disabled=false});return}
 if(act==='intel-scan'){if(!confirm('تشغيل فحص آخر 24 ساعة؟ لن يتم نشر أي شيء تلقائيًا.'))return;b.disabled=true;api('/api/intel/warnings/scan',{method:'POST',body:{topic_id:Number(id),window_hours:24}}).then(function(r){toast(r.raised?'تم إنشاء إنذار للمراجعة':r.reason==='insufficient_evidence'?'الأدلة غير كافية':r.reason==='baseline_too_thin'?'خط الأساس غير كافٍ':r.reason==='already_raised_today'?'إنذار اليوم مسجل بالفعل':'لم تتجاوز البيانات عتبة الإنذار');intelEarlyLoad()}).catch(function(e){toast(e.message,1);b.disabled=false});return}
 if(act==='intel-review'){var decision=v,note=prompt(decision==='confirmed'?'ملاحظة التأكيد (اختياري):':'سبب الرفض (اختياري):','');if(note===null)return;if(!confirm(decision==='confirmed'?'تأكيد الإنذار بعد مراجعة الأدلة؟':'رفض الإنذار بعد مراجعة الأدلة؟'))return;b.disabled=true;api('/api/intel/warnings/'+id+'/review',{method:'POST',body:{decision:decision,note:note}}).then(function(){toast('تم حفظ المراجعة البشرية');intelEarlyLoad()}).catch(function(e){toast(e.message,1);b.disabled=false});return}
 if(act==='intel-evidence'){var target=q('#intelEvidence-'+id);if(!target)return;target.textContent='جاري تحميل الأدلة...';api('/api/intel/warnings/'+id+'/evidence').then(function(r){var items=r.evidence||[];target.innerHTML=items.length?items.map(function(x){return '<div class="sub">• '+esc(x.kind)+': '+esc(x.detail)+'</div>'}).join(''):'لا توجد أدلة مسجلة.'}).catch(function(e){target.textContent='تعذر تحميل الأدلة: '+e.message});return}


 if(act==='graph-extract'){var item_id=Number((q('#graphExtractItem')||{}).value);if(!item_id){toast('رقم المادة مطلوب.',1);return}api('/api/intel/graph/mentions/extract',{method:'POST',body:{item_id:item_id}}).then(function(r){toast('تم العثور على '+ar(r.mentions.length)+' إشارة مطابقة حرفيًا');intelGraphLoad()}).catch(function(e){toast(e.message,1)});return}
 if(act==='graph-merge'){var target_id=Number(prompt('اكتب رقم الكيان الذي سيبقى بعد الدمج:',''));if(!target_id)return;var note=prompt('سبب الدمج بعد التحقق من تطابق الكيانين:','');if(!note||!note.trim())return;if(!confirm('دمج الكيان الحالي في الكيان #'+target_id+'؟ سيتم نقل الإشارات والأدلة وتحديث الروابط.'))return;api('/api/intel/graph/entities/'+id+'/merge',{method:'POST',body:{target_id:target_id,note:note}}).then(function(){toast('تم الدمج مع الاحتفاظ بالأدلة');intelGraphLoad()}).catch(function(e){toast(e.message,1)});return}
 if(act==='graph-split'){var name=prompt('اسم الكيان الجديد الذي ستُنقل إليه الإشارات المختارة:','');if(!name||!name.trim())return;var ids=prompt('أرقام الإشارات التي تريد فصلها، مفصولة بفواصل. اعرض الأدلة والظهور أولاً:','');if(!ids)return;var mention_ids=ids.split(',').map(function(x){return Number(x.trim())}).filter(function(x){return x>0});var item_id=Number(prompt('رقم مادة مرجعية للكيان الجديد:',''));if(!item_id)return;var note=prompt('سبب الفصل وتوضيح الفرق بين الكيانين:','');if(!note||!note.trim())return;if(!confirm('فصل '+mention_ids.length+' إشارة وإنشاء كيان جديد قيد المراجعة؟'))return;api('/api/intel/graph/entities/'+id+'/split',{method:'POST',body:{name:name,mention_ids:mention_ids,item_id:item_id,note:note}}).then(function(){toast('تم إنشاء الكيان الجديد ونقل الإشارات المختارة');intelGraphLoad()}).catch(function(e){toast(e.message,1)});return}
 if(act==='graph-entity-add'){var kind=(q('#graphKind')||{}).value||'',name=(q('#graphName')||{}).value||'',aliases=(q('#graphAliases')||{}).value||'',item_id=Number((q('#graphItem')||{}).value)||null,source_url=(q('#graphUrl')||{}).value||'',excerpt=(q('#graphExcerpt')||{}).value||'';if(!name.trim()||(!item_id&&!/^https?:\/\//i.test(source_url))){toast('اسم الكيان ومادة مرجعية أو رابط مصدر مطلوبون.',1);return}b.disabled=true;api('/api/intel/graph/entities',{method:'POST',body:{kind:kind,name:name,aliases:aliases,item_id:item_id,source_url:source_url,excerpt:excerpt}}).then(function(){toast('تم إرسال الكيان للمراجعة');intelGraphLoad()}).catch(function(e){toast(e.message,1);b.disabled=false});return}
 if(act==='graph-entity-review'){var note=prompt(v==='accepted'?'اكتب ملاحظة توثيق القبول:':'اكتب سبب رفض الكيان:','');if(!note||!note.trim()){toast('ملاحظة المراجعة مطلوبة.',1);return}b.disabled=true;api('/api/intel/graph/entities/'+id+'/review',{method:'POST',body:{decision:v,note:note}}).then(function(){toast('تم حفظ مراجعة الكيان');intelGraphLoad()}).catch(function(e){toast(e.message,1);b.disabled=false});return}
 if(act==='graph-evidence'){var target=q('#graphEvidence-'+id);if(!target)return;target.textContent='جاري تحميل الأدلة...';api('/api/intel/graph/entities/'+id+'/evidence').then(function(r){var out=(r.evidence||[]).map(function(e){return '<div class="sub">'+(e.item_id?'مادة #'+ar(e.item_id):'')+(e.source_url?' · <a href="'+esc(e.source_url)+'" target="_blank" rel="noopener">فتح المصدر</a>':'')+(e.excerpt?' · '+esc(e.excerpt):'')+'</div>'}).join('');out+=(r.mentions||[]).map(function(m){return '<div class="sub">إشارة #'+ar(m.id)+' · مادة #'+ar(m.item_id)+': '+esc(m.title)+' — «'+esc(m.surface)+'»</div>'}).join('');target.innerHTML=out||'لا توجد تفاصيل إضافية.'}).catch(function(e){target.textContent=e.message});return}
 if(act==='graph-rel-add'){var from_id=Number((q('#graphFrom')||{}).value),to_id=Number((q('#graphTo')||{}).value),kind=(q('#graphRelKind')||{}).value||'',evidence_item_id=Number((q('#graphRelItem')||{}).value)||null,evidence_url=(q('#graphRelUrl')||{}).value||'',evidence_note=(q('#graphRelNote')||{}).value||'';if(!kind.trim()||(!evidence_item_id&&!/^https?:\/\//i.test(evidence_url))){toast('نوع العلاقة ودليلها مطلوبان.',1);return}if(from_id===to_id){toast('اختر كيانين مختلفين.',1);return}b.disabled=true;api('/api/intel/graph/relationships',{method:'POST',body:{from_id:from_id,to_id:to_id,kind:kind,evidence_item_id:evidence_item_id,evidence_url:evidence_url,evidence_note:evidence_note}}).then(function(){toast('تم إرسال العلاقة للمراجعة');intelGraphLoad()}).catch(function(e){toast(e.message,1);b.disabled=false});return}
 if(act==='graph-rel-review'){var note=prompt(v==='accepted'?'ملاحظة قبول العلاقة بعد مراجعة الدليل:':'سبب رفض العلاقة:','');if(!note||!note.trim()){toast('ملاحظة المراجعة مطلوبة.',1);return}b.disabled=true;api('/api/intel/graph/relationships/'+id+'/review',{method:'POST',body:{decision:v,note:note}}).then(function(){toast('تم حفظ مراجعة العلاقة');intelGraphLoad()}).catch(function(e){toast(e.message,1);b.disabled=false});return}

 if(act==='case-create'){var code=(q('#caseCode')||{}).value||'',title=(q('#caseTitle')||{}).value||'',summary=(q('#caseSummary')||{}).value||'',sensitivity=(q('#caseSensitivity')||{}).value||'restricted';if(!code.trim()||!title.trim()){toast('كود القضية والعنوان مطلوبان.',1);return}b.disabled=true;api('/api/intel/cases',{method:'POST',body:{code:code,title:title,summary:summary,sensitivity:sensitivity}}).then(function(){toast('تم إنشاء القضية');intelCasesLoad()}).catch(function(e){toast(e.message,1);b.disabled=false});return}
 if(act==='case-open'){intelCaseDetailLoad(id);return}
 if(act==='case-evidence-add'){var kind=(q('#caseEvidenceKind-'+id)||{}).value||'note',description=(q('#caseEvidenceText-'+id)||{}).value||'',ref=(q('#caseEvidenceRef-'+id)||{}).value||'',protected_source=!!(q('#caseProtected-'+id)&&q('#caseProtected-'+id).checked);if(!description.trim()){toast('وصف الدليل مطلوب.',1);return}b.disabled=true;api('/api/intel/cases/'+id+'/evidence',{method:'POST',body:{kind:kind,description:description,ref:ref,protected_source:protected_source}}).then(function(){toast('تم تسجيل الدليل');intelCaseDetailLoad(id)}).catch(function(e){toast(e.message,1);b.disabled=false});return}
 if(act==='case-question-add'){var body=(q('#caseQuestion-'+id)||{}).value||'';if(!body.trim()){toast('اكتب السؤال أولاً.',1);return}b.disabled=true;api('/api/intel/cases/'+id+'/questions',{method:'POST',body:{body:body}}).then(function(){toast('تمت إضافة السؤال');intelCaseDetailLoad(id)}).catch(function(e){toast(e.message,1);b.disabled=false});return}
 if(act==='case-timeline-add'){var at_time=(q('#caseTimelineTime-'+id)||{}).value||'',body=(q('#caseTimelineText-'+id)||{}).value||'';if(!at_time.trim()||!body.trim()){toast('التاريخ ووصف الحدث مطلوبان.',1);return}b.disabled=true;api('/api/intel/cases/'+id+'/timeline',{method:'POST',body:{at_time:at_time,body:body}}).then(function(){toast('تمت إضافة الحدث');intelCaseDetailLoad(id)}).catch(function(e){toast(e.message,1);b.disabled=false});return}
 if(act==='case-answer'){var answer=prompt('اكتب إجابة السؤال بعد التحقق:','');if(!answer||!answer.trim())return;b.disabled=true;api('/api/intel/cases/'+id+'/questions/'+b.getAttribute('data-qid')+'/answer',{method:'POST',body:{answer:answer}}).then(function(){toast('تم حفظ الإجابة');intelCaseDetailLoad(id)}).catch(function(e){toast(e.message,1);b.disabled=false});return}
 if(act==='case-access-log'){var target=q('#caseAccessLog-'+id);if(!target)return;target.textContent='جاري تحميل سجل الوصول...';api('/api/intel/cases/'+id+'/access-log').then(function(r){target.innerHTML=(r.entries||[]).map(function(x){return '<div class="sub">'+esc(x.at)+' · مستخدم #'+ar(x.user_id)+' · '+esc(x.action)+' · '+(x.allowed?'مسموح':'مرفوض')+'</div>'}).join('')||'لا توجد سجلات.'}).catch(function(e){target.textContent=e.message});return}
 if(act==='case-member-add'){var user_id=Number((q('#caseMember-'+id)||{}).value),role=(q('#caseMemberRole-'+id)||{}).value||'viewer';if(!user_id){toast('رقم المستخدم مطلوب.',1);return}b.disabled=true;api('/api/intel/cases/'+id+'/members',{method:'POST',body:{user_id:user_id,role:role}}).then(function(){toast('تم تحديث عضوية القضية');intelCaseDetailLoad(id)}).catch(function(e){toast(e.message,1);b.disabled=false});return}

 if(act==='forensic-upload'){var input=q('#forensicFile'),file=input&&input.files&&input.files[0];if(!file){toast('اختر صورة أو فيديو أولاً.',1);return}if(file.size>10*1024*1024){toast('الحد الأقصى 10 ميجابايت.',1);return}var fd=new FormData();fd.append('file',file);var item=Number((q('#forensicItem')||{}).value)||'';if(item)fd.append('item_id',String(item));b.disabled=true;fetch('/api/intel/forensics/jobs',{method:'POST',headers:token()?{authorization:'Bearer '+token()}: {},body:fd}).then(function(r){return r.json().then(function(j){if(!r.ok)throw new Error(j.error||('HTTP '+r.status));return j})}).then(function(r){toast('تم حساب البصمة وتسجيل الفحص: '+r.sha256);intelForensicsLoad()}).catch(function(e){toast(e.message,1);b.disabled=false});return}
 if(act==='forensic-detail'){var target=q('#forensicDetail-'+id);if(!target)return;target.textContent='جاري تحميل التفاصيل...';api('/api/intel/forensics/jobs/'+id).then(function(r){var j=r.job;var out='<div class="sub">النوع: '+esc(j.kind)+' · الحجم: '+ar(j.byte_size)+' بايت · الحالة: '+esc(j.status)+'</div>';(r.results||[]).forEach(function(x){out+='<div class="it"><b>'+esc(x.method)+'</b><div class="sub" dir="ltr">'+esc(x.result)+'</div><div class="sub">حدود الطريقة: '+esc(x.limitations||'غير محددة')+'</div></div>'});if(r.review)out+='<div class="sub">ملاحظة المراجعة: '+esc(r.review.note)+'</div>';target.innerHTML=out}).catch(function(e){target.textContent=e.message});return}
 if(act==='forensic-review'){var note=prompt('اكتب ملاحظة تحريرية عن سياق الملف أو ما يحتاج تحققًا إضافيًا. لا تصدر حكمًا بأنه مفبرك أو أصلي:','');if(!note||!note.trim())return;api('/api/intel/forensics/jobs/'+id+'/review',{method:'POST',body:{note:note}}).then(function(){toast('تم حفظ ملاحظة المراجعة');intelForensicsLoad()}).catch(function(e){toast(e.message,1)});return}

 if(act==='coverage-scan'){if(!confirm('فحص فجوات التغطية لآخر 24 ساعة؟ سيُسجّل فرصًا تحريرية فقط ولن ينشئ مهامًا تلقائيًا.'))return;b.disabled=true;api('/api/intel/gaps/scan',{method:'POST',body:{window_hours:24}}).then(function(r){toast('الفحص انتهى: '+ar(r.created.length)+' فجوة جديدة');intelCoverageLoad()}).catch(function(e){toast(e.message,1);b.disabled=false});return}
 if(act==='gap-convert'){var body=prompt('اكتب مهمة متابعة تحريرية محددة لهذه الفجوة:','');if(!body||!body.trim())return;var kind=prompt('نوع المهمة: question أو missing_info أو comment_request أو assignment','question')||'question';if(!confirm('تحويل الفجوة إلى مهمة متابعة؟'))return;api('/api/intel/gaps/'+id+'/convert',{method:'POST',body:{body:body,kind:kind}}).then(function(){toast('تم تحويل الفجوة لمهمة متابعة');intelCoverageLoad()}).catch(function(e){toast(e.message,1)});return}
 if(act==='gap-dismiss'){if(!confirm('استبعاد الفجوة من القائمة المفتوحة؟'))return;api('/api/intel/gaps/'+id+'/dismiss',{method:'POST',body:{note:'استبعاد تحريري'}}).then(function(){toast('تم استبعاد الفجوة');intelCoverageLoad()}).catch(function(e){toast(e.message,1)});return}
 if(act==='follow-assign'){var assignee=Number((q('#followAssignee-'+id)||{}).value),due_on=(q('#followDue-'+id)||{}).value||null;if(!assignee){toast('رقم المسؤول مطلوب.',1);return}api('/api/intel/followups/'+id+'/assign',{method:'POST',body:{assignee:assignee,due_on:due_on}}).then(function(){toast('تم تعيين المهمة');intelCoverageLoad()}).catch(function(e){toast(e.message,1)});return}
 if(act==='follow-advance'){var to=v,response='';if(to==='answered'){response=prompt('اكتب الرد الذي وصل أو نتيجة المتابعة:','')||'';if(!response.trim())return}if(!confirm('تحديث حالة المهمة إلى '+to+'؟'))return;api('/api/intel/followups/'+id+'/advance',{method:'POST',body:{to:to,response:response}}).then(function(){toast('تم تحديث المهمة');intelCoverageLoad()}).catch(function(e){toast(e.message,1)});return}

 if(act==='search-page'){searchRun((q('#sq')||{}).value||'',Number(id));return}
 if(act==='search-clear'){['#sfFrom','#sfTo','#sfSource','#sfAuthor','#sfStatus','#sfKind','#sfPlatform'].forEach(function(sel){var el=q(sel);if(el)el.value=''});var sort=q('#sfSort');if(sort)sort.value='newest';searchRun((q('#sq')||{}).value||'',1);return}
 if(act==='tab'){location.hash='#/'+id;return}
 if(act==='chart-days'){chartDays(Number(id));return}
 if(act==='open-account'){location.hash='#/home/'+id;return}
 if(act==='acc-tab'){accTab(Number(id));return}
 if(act==='ai-ask'){var aq=(q('#aiq')||{}).value||'';var aa=q('#aia');
  if(!aq.trim()){aa.textContent='اكتب الطلب الأول.';return}
  aa.textContent='جاري الإرسال...';
  api('/api/ai/ask',{method:'POST',body:{question:aq}})
   .then(function(r){aa.textContent=r.ok?(r.answer||''):(r.reason||'غير متاح');})
   .catch(function(e){aa.textContent='غير متاح: '+e.message});return}
 if(act==='compose'){location.hash='#/compose/'+id;return}
 if(act==='ai'){var md=b.getAttribute('data-v'),box=q('#cpAi'),tx=q('#cpText').value||'';
  box.textContent='جاري...';b.disabled=true;
  api('/api/ai/assist',{method:'POST',body:{mode:md,text:tx,page:(ST.acc&&ST.acc.account?ST.acc.account.name:'')}})
   .then(function(r){b.disabled=false;
    if(!r.ok){box.textContent=r.reason||r.error||'مفيش مساعدة متاحة';return}
    if(md==='rewrite'||md==='shorten'){box.innerHTML='<div class="sub" style="margin-bottom:6px">'+esc(r.note||'اقتراح فقط — النص الأصلي لم يتغير.')+'</div><textarea id="cpAiRewrite" rows="5">'+esc(r.text||tx)+'</textarea><div class="btns"><button class="act" data-act="ai-accept-rewrite">اعتماد الاقتراح في مربع النص</button><button class="ghost" data-act="ai-reject-rewrite">رفض الاقتراح</button></div>';return}
    var note=r.note||'',warn=(r.warnings&&r.warnings.length)?('<div class="sub" style="margin-top:6px">ملاحظات: '+r.warnings.map(function(w){return esc(w)}).join(' · ')+'</div>'):'';
    var cat=r.category?(' · التصنيف: '+esc(r.category)):'';
    var items=(r.items||[]).map(function(x){return (md==='duplicates'||md==='previous_coverage')?'<div class="it">'+esc(x)+'</div>':'<button class="chip" data-act="ai-use" data-v="'+esc(x)+'">'+esc(x)+'</button>'}).join(' ');
    box.innerHTML='<div class="sub" style="margin-bottom:6px">'+esc(note)+cat+'</div><div>'+items+'</div>'+warn;})
   .catch(function(e){b.disabled=false;box.textContent='تعذّرت المساعدة: '+e.message});return}
 if(act==='ai-accept-rewrite'){var proposal=(q('#cpAiRewrite')||{}).value||'',target=q('#cpText');if(!proposal.trim()||!target)return;if(!confirm('استبدال النص الحالي بالاقتراح الذي راجعته؟'))return;target.value=proposal;target.oninput&&target.oninput();var panel=q('#cpAi');if(panel)panel.innerHTML='<div class="sub">تم اعتماد الاقتراح يدويًا. يمكنك مواصلة التعديل قبل النشر.</div>';return}
 if(act==='ai-reject-rewrite'){var panel=q('#cpAi');if(panel)panel.innerHTML='<div class="sub">تم رفض الاقتراح؛ النص الأصلي كما هو.</div>';return}
 if(act==='ai-use'){var v=b.getAttribute('data-v'),ta=q('#cpText');if(ta){ta.value=(ta.value?ta.value+'\n':'')+v;ta.oninput&&ta.oninput()}return}
 if(act==='compose-publish'){
  var msg=q('#cpMsg'),tx2=q('#cpText').value||'';
  var imgs=q('#cpImg').files,vid=q('#cpVid').files&&q('#cpVid').files[0];
  var box=q('#cpPages'),cbs=box?[].slice.call(box.querySelectorAll('input[type=checkbox]')):[],keys=[],names={};
  cbs.forEach(function(cb){names[cb.getAttribute('data-id')]=cb.getAttribute('data-name')||cb.getAttribute('data-id');if(cb.checked&&!cb.disabled)keys.push(cb.getAttribute('data-id'))});
  if(!keys.length){if(msg)msg.textContent='مفيش صفحة مختارة: علّم على الصفحات اللي المنشور يروحلها الأول.';toast('اختار صفحة واحدة على الأقل',1);return}
  if(!tx2.trim()&&(!imgs||!imgs.length)&&!vid&&!((q('#cpLink')||{}).value||'').trim()){toast('اكتب نص أو ضيف صورة أو فيديو أو رابط الأول',1);return}
  if(vid&&imgs&&imgs.length){toast('فيسبوك مش بيقبل صور وفيديو في نفس المنشور: اختار واحد',1);return}
  var lkEl=q('#cpLink'),lkVal=lkEl?String(lkEl.value||'').trim():'';
  if(lkVal&&imgs&&imgs.length){toast('اللينك مينفعش مع صور: الصور بتحل محل كارت اللينك',1);return}
  var list=imgs?[].slice.call(imgs):[];
  var lk=((q('#cpLink')||{}).value||'').trim(),fc=((q('#cpFirst')||{}).value||'').trim(),fit=(q('#cpFit')||{}).value||'';
  if(lk&&!/^https?:\/\/[^\s]+$/i.test(lk)){toast('الرابط لازم يبدأ بـ https://',1);return}
  var ck0=Date.now().toString(36)+Math.random().toString(36).slice(2,10);
  var hd={authorization:'Bearer '+token()};
  var results=keys.map(function(k){return {key:k,name:names[k]||k,state:'wait'}});
  function parse(r){return r.json().catch(function(){return {}}).then(function(j){if(!r.ok)throw new Error(j.error||('HTTP '+r.status));return j})}
  function isNet(e){return !!(e&&(e.name==='TypeError'||/Failed to fetch|Load failed|NetworkError|fetch failed/i.test(String(e.message||''))))}
  function draw(){
   var okN=results.filter(function(r){return r.state==='ok'}).length;
   var badN=results.filter(function(r){return r.state==='fail'}).length;
   var head=(badN&&okN)?('نشر جزئي: نجح '+ar(okN)+' من '+ar(results.length)+' صفحة'):
    ((badN&&!okN)?('فشل على كل الصفحات المختارة ('+ar(badN)+')'):
    ((okN===results.length)?('اتنشر على '+ar(okN)+' صفحة'):('جاري النشر… '+ar(okN+badN)+' من '+ar(results.length))));
   var h='<div style="font-weight:600;margin-bottom:6px">'+esc(head)+'</div>';
   results.forEach(function(r){
    h+='<div style="border-top:1px solid #1b2b4c;padding:7px 0"><div style="font-weight:600">'+esc(r.name)+'</div>';
    if(r.state==='ok'){
     h+='<div class="sub" style="word-break:break-all">اتنشر: <a href="'+esc(r.url||'')+'" target="_blank" rel="noreferrer">'+esc(r.url||'')+'</a>'+(r.duplicate?' (كان اتنشر قبل كده)':'')+(r.fc==='ok'?' · التعليق الأول اتنشر':(r.fc&&r.fc!=='ok'?' · التعليق الأول فشل: '+esc(r.fc):''))+'</div>'+
      (r.fbPostId?'<button class="chip" data-act="compose-delete" data-id="'+esc(String(r.fbPostId))+'" data-key="'+esc(r.key)+'">احذف من '+esc(r.name)+'</button>':'');
    }else if(r.state==='fail'){
     h+='<div class="sub" style="color:#ff8a8a">فشل: '+esc(r.reason||'سبب غير معروف')+'</div>';
    }else if(r.state==='run'){
     h+='<div class="sub">جاري النشر…</div>';
    }else{
     h+='<div class="sub">في الانتظار</div>';
    }
    h+='</div>';
   });
   msg.innerHTML=h;
  }
  function sendTo(key,files){
   var ck=ck0+'-'+key,tried=false;
   function once(){
    var fd=new FormData();fd.append('key',key);fd.append('text',tx2);fd.append('ck',ck);
    if(lk)fd.append('link',lk);if(fc)fd.append('first_comment',fc);
    for(var i=0;i<files.length;i++)fd.append('images',files[i],files[i].name||('image'+i+'.jpg'));
    return uploadWithTimeout('/api/compose/publish',{method:'POST',headers:hd,body:fd},120000).then(parse);
   }
   return once().catch(function(e){
    if(!isNet(e)||tried)throw e;
    tried=true;return new Promise(function(r){setTimeout(r,2500)}).then(once);
   });
  }
  function sendVideo(key){
   var rb=q('#cpReel'),asReel=!!(rb&&rb.checked);
   var route=asReel?'/api/compose/reel':'/api/compose/video';
   return uploadWithTimeout(route+'?key='+encodeURIComponent(key)+'&text='+encodeURIComponent(tx2)+'&name='+encodeURIComponent(vid.name),{method:'POST',headers:Object.assign({'content-type':vid.type||'video/mp4'},hd),body:vid},180000).then(parse);
  }
  b.disabled=true;draw();
  Promise.all(list.map(function(f){return fit?cropImg(f,fit):shrinkImg(f)})).then(function(files){
   var i=0;
   function step(){
    if(i>=results.length)return Promise.resolve();
    var r=results[i++];r.state='run';draw();
    var p=vid?sendVideo(r.key):sendTo(r.key,files);
    return p.then(function(j){r.state='ok';r.url=j.url||'';r.fbPostId=j.fbPostId||'';r.duplicate=!!j.duplicate;r.fc=j.firstComment||'';draw();return step()},
      function(e){r.state='fail';r.reason=netReason(e);draw();return step()});
   }
   return step().then(function(){
    b.disabled=false;draw();
    var bad=results.filter(function(x){return x.state==='fail'}).length;
    toast(bad?((bad===results.length)?'فشل النشر على كل الصفحات':('نشر جزئي: نجح '+ar(results.length-bad)+' من '+ar(results.length))):('اتنشر على '+ar(results.length)+' صفحة'),bad?1:0);
   });
  }).catch(function(e){b.disabled=false;var why=netReason(e);msg.textContent='فشل النشر: '+why;toast('فشل النشر: '+why,1)});
  return}

 if(act==='compose-delete'){var pid=b.getAttribute('data-id'),kk=b.getAttribute('data-key');
  if(!pid)return;if(!confirm('أحذف المنشور من فيسبوك نهائي؟'))return;
  b.disabled=true;var old=b.textContent;b.textContent='جاري الحذف...';
  api('/api/compose/delete',{method:'POST',body:{key:kk,postId:pid}})
   .then(function(){toast('اتحذف من فيسبوك');b.textContent='اتحذف ✓'})
   .catch(function(e){b.disabled=false;b.textContent=old;toast('تعذّر الحذف: '+e.message,1)});return}
 if(act==='approve'){b.disabled=true;
  api('/api/items/'+id+'/decisions',{method:'POST',body:{decision:'approved'}})
   .then(function(){toast('اتعتمد الإصدار الحالي');editorItem(id)})
   .catch(function(e){b.disabled=false;toast('تعذّر الاعتماد: '+e.message,1)});return}
 if(act==='reject'){var rs=prompt('سبب الرفض؟');if(!rs)return;b.disabled=true;
  api('/api/items/'+id+'/decisions',{method:'POST',body:{decision:'rejected',reason:rs}})
   .then(function(){toast('اترفض');editorItem(id)})
   .catch(function(e){b.disabled=false;toast('تعذّر الرفض: '+e.message,1)});return}
 if(act==='publish'){var sel=q('#pbd');var st2=q('#pbs');
  if(!sel||!sel.value){toast('اختار وجهة أول',1);return}
  var pg=pubPage(sel.value);
  if(pg&&!pg.connected){if(st2)st2.textContent='مش هينشر: '+(pg.reason||'الوجهة مش جاهزة');toast('الوجهة مش جاهزة للنشر',1);return}
  b.disabled=true;if(st2)st2.textContent='جاري النشر...';
  api('/api/items/'+id+'/publish',{method:'POST',body:{destinationId:Number(sel.value)}})
   .then(function(r){var m=r.external?('اتنشر على فيسبوك: '+r.url):(r.note||'اتسجّل النشر جوه مركز القيادة');
     if(st2)st2.textContent=m;toast('تم: '+m)})
   .catch(function(e){b.disabled=false;if(st2)st2.textContent=e.message;toast(e.message,1)});return}
 if(act==='studio-new'){api('/api/studio/projects',{method:'POST',body:{name:'مشروع '+new Date().toLocaleDateString('ar-EG')}})
  .then(function(r){toast('اتعمل مشروع جديد');studioView(r.id)})
  .catch(function(e){toast('تعذّر إنشاء المشروع: '+e.message,1)});return}
 if(act==='studio-open'){studioOpen(id);return}
 if(act==='studio-sel'){ST.sel=Number(id);renderScenes();return}
 if(act==='studio-add'){ST.scenes.push({title:'مشهد جديد',text:''});ST.sel=ST.scenes.length-1;renderScenes();studioSave();return}
 if(act==='studio-del'){if(!ST.scenes.length)return;if(!confirm('حذف المشهد المحدد؟'))return;
  ST.scenes.splice(ST.sel,1);ST.sel=Math.max(0,Math.min(ST.sel,ST.scenes.length-1));renderScenes();studioSave();return}
 if(act==='studio-save'){studioSave();return}
 if(act==='studio-export'){studioExport();return}
 if(act==='studio-up'){studioMove(Number(id),-1);return}
 if(act==='studio-playback'){studioPlayback();return}
 if(act==='studio-down'){studioMove(Number(id),1);return}
 if(act==='studio-play'){studioPlay();return}
 if(act==='studio-video'){studioRender();return}
 if(act==='studio-logo-reset'){studioLogoReset();return}
 if(act==='search-run'){searchRun((q('#sq')||{}).value||'');return}
 if(act==='ops-csv'){exportCsv('ops');return}
 if(act==='dups-load'){dupsLoad();return}
 if(act==='wk-csv'){exportCsv('week');return}
 if(act==='content-csv'){exportCsv('content');return}
 if(act==='go'){var hh=b.getAttribute('data-href');if(hh)location.hash=hh;return}
 if(act==='reels-shorten'){reelsShorten();return}
 if(act==='reels-check'){reelsCheck();return}
 if(act==='studio-delproj'){if(!ST.proj)return;if(!confirm('حذف المشروع من D1؟'))return;
  api('/api/studio/projects/'+ST.proj.id,{method:'DELETE'}).then(function(){toast('اتحذف المشروع');studioView(null)})
  .catch(function(e){toast('تعذّر الحذف: '+e.message,1)});return}
 if(act==='open-radar'){location.hash='#/radar/'+id;return}
 if(act==='open-claims'){location.hash='#/claims/'+id;return}
 if(act==='open-editor'){location.hash='#/content/'+id;return}
 if(act==='wk-posts'||act==='wk-idle'||act==='wk-queue'||act==='wk-wait'||act==='wk-day'){wkPanelOpen(act,id,v);return}
 if(act==='open-task'){location.hash='#/tasks/'+id;return}
 if(act==='search'){ST.q=(q('#q').value||'').trim();ST.offset=0;content();return}
 if(act==='more'){ST.offset+=20;content();return}
 if(act==='prev'){ST.offset=Math.max(0,ST.offset-20);content();return}
 if(act==='review'){b.disabled=true;
  api('/api/claims/'+id+'/review',{method:'POST',body:{decision:v,note:null}})
   .then(function(r){toast('تم تسجيل المراجعة: '+(r.status==='verified'?'يثبت':r.status==='disputed'?'متعارض':r.status==='refuted'?'يسقط':'غير متحقق'));claimsItem(location.hash.split('/')[2])})
   .catch(function(e){b.disabled=false;toast('تعذّر تسجيل المراجعة: '+e.message,1)});return}
 if(act==='save'){b.disabled=true;
  api('/api/items/'+id+'/save',{method:'POST',body:{title:q('#ti').value,body:q('#bo').value}})
   .then(function(r){toast('تم حفظ إصدار '+ar(r.version));editorItem(id)})
   .catch(function(e){b.disabled=false;toast('تعذّر الحفظ: '+e.message,1)});return}
 if(act==='submit'){b.disabled=true;
  api('/api/items/'+id+'/submit',{method:'POST',body:{}})
   .then(function(){toast('أُرسل للموافقة');editorItem(id)})
   .catch(function(e){b.disabled=false;toast('تعذّر الإرسال: '+e.message,1)});return}
 if(act==='draft'){b.disabled=true;
  api('/api/items/'+id+'/draft',{method:'POST',body:{title:q('#ti').value,body:q('#bo').value}})
   .then(function(r){toast('أُنشئت مسودة #'+ar(r.id));location.hash='#/content/'+r.id})
   .catch(function(e){b.disabled=false;toast('تعذّر إنشاء المسودة: '+e.message,1)});return}
 if(act==='rights'){b.disabled=true;
  api('/api/rights/'+id+'/status',{method:'POST',body:{status:v}})
   .then(function(){toast('تم تحديث حالة الحقوق');rights()})
   .catch(function(e){b.disabled=false;toast('تعذّر التحديث: '+e.message,1)});return}
 if(act==='task'){b.disabled=true;
  api('/api/tasks/'+id+'/status',{method:'POST',body:{status:v}})
   .then(function(){toast('تم تحديث المهمة');tasks()})
   .catch(function(e){b.disabled=false;toast('تعذّر التحديث: '+e.message,1)});return}
 if(act==='schedule'){var item=q('#pi')?q('#pi').value:'',dest=q('#pd')?q('#pd').value:'',when=q('#pt')?q('#pt').value:'';
  if(!item){toast('لا عنصر جاهز للجدولة',1);return}
  if(!when){toast('اختر موعداً أولاً',1);return}
  b.disabled=true;
  api('/api/publish/schedule',{method:'POST',body:{item_id:+item,destination_id:+dest,run_at:new Date(when).toISOString()}})
   .then(function(r){toast(r.status==='blocked'?('لم تُجدول: '+r.reason):'تمت الجدولة');agenda()})
   .catch(function(e){b.disabled=false;toast('تعذّرت الجدولة: '+e.message,1)});return}
 if(act==='schedule-fb'){var fi=q('#pi')?q('#pi').value:'',fd=q('#pd')?q('#pd').value:'',fw=q('#pf')?q('#pf').value:'';
  if(!fi){toast('لا عنصر جاهز للجدولة',1);return}
  if(!fw){toast('اختر موعداً أولاً',1);return}
  var dt=(new Date(fw).getTime()-Date.now())/60000;
  if(dt<10){toast('الموعد لازم يبقى بعد ١٠ دقايق على الأقل من دلوقتي',1);return}
  if(dt>30*24*60){toast('فيسبوك بيرفض أي موعد أبعد من ٣٠ يوم من دلوقتي',1);return}
  b.disabled=true;
  api('/api/publish/schedule-fb',{method:'POST',body:{item_id:+fi,destination_id:+fd,when_local:fw}})
   .then(function(r){toast('اتجدول على فيسبوك في '+fmt(r.at));agenda()})
   .catch(function(e){b.disabled=false;toast('تعذّرت الجدولة: '+e.message,1)});return}
 if(act==='run-all'){b.disabled=true;
  api('/api/jobs/run',{method:'POST',body:{}})
   .then(function(r){toast(r.already?'الطلب مسجل بالفعل — مش محتاج تدوس تاني':'اتسجل، الدورة هتشتغل خلال ٥ دقايق');tasks()})
   .catch(function(e){b.disabled=false;toast('تعذّر تسجيل الطلب: '+e.message,1)});return}
 if(act==='cancel'){b.disabled=true;
  api('/api/publish/cancel',{method:'POST',body:{id:+id}})
   .then(function(){toast('أُلغيت الجدولة');agenda()})
   .catch(function(e){b.disabled=false;toast('تعذّر الإلغاء: '+e.message,1)});return}
 if(act==='src-state'){b.disabled=true;api('/api/sources/'+id+'/state',{method:'POST',body:{active:Number(v)}}).then(function(){toast('تم — يتنفّذ في دورة الجمع القادمة');intel()}).catch(function(e){b.disabled=false;toast(e.message,1)});return}
 if(act==='src-del'){if(!confirm('حذف المصدر من القائمة؟'))return;b.disabled=true;api('/api/sources/'+id,{method:'DELETE'}).then(function(){toast('اتحذف — يتنفّذ في دورة الجمع القادمة');intel()}).catch(function(e){b.disabled=false;toast(e.message,1)});return}
 if(act==='src-add'){b.disabled=true;api('/api/sources',{method:'POST',body:{name:(q('#sn')||{}).value,url:(q('#su')||{}).value}}).then(function(){toast('تمت الإضافة');intel()}).catch(function(e){b.disabled=false;toast(e.message,1)});return}
 if(act==='revoke-link'){b.disabled=true;
  api('/api/admin/login-links/'+id+'/revoke',{method:'POST',body:{}})
   .then(function(){toast('أُبطل الرابط');settings()})
   .catch(function(e){b.disabled=false;toast('تعذّر الإبطال: '+e.message,1)});return}
 if(act==='dest'){b.disabled=true;
  var body=v==='active'?{active:(b.textContent.indexOf('إيقاف')===0?0:1)}:{approval_required:(b.textContent.indexOf('إلغاء')===0?0:1)};
  api('/api/destinations/'+id,{method:'POST',body:body})
   .then(function(){toast('تم تحديث الوجهة');settings()})
   .catch(function(e){b.disabled=false;toast('تعذّر التحديث: '+e.message,1)});return}
 if(act==='track-run'){b.disabled=true;toast('بيجري الفحص…');
  api('/api/track/run',{method:'POST',body:{}}).then(function(r){b.disabled=false;var t2=r.result&&r.result.track;toast('خلص: '+(t2?ar(t2.checked):'0')+' فحص، '+(t2?ar(t2.failed):'0')+' فشل');trackView()}).catch(function(e){b.disabled=false;toast(e.message,1)});return}
 if(act==='track-item'){location.hash='#/track/item/'+id;return}
 if(act==='news-run'){b.disabled=true;toast('بيسحب الخلاصات…');
  api('/api/news/run',{method:'POST',body:{}}).then(function(r){b.disabled=false;toast('اتضاف '+ar((r.news&&r.news.added)||0)+' مادة من '+ar((r.news&&r.news.sources)||0)+' مصدر');newsView()}).catch(function(e){b.disabled=false;toast(e.message,1)});return}
 if(act==='fc-run'){b.disabled=true;toast('بيولّد توقعات…');
  api('/api/forecast/run',{method:'POST',body:{}}).then(function(r){b.disabled=false;toast(r.ok?('اتولد '+ar(r.created||0)+' توقع'):('ماحصلش: '+(r.reason||'سبب غير معروف')));forecastView()}).catch(function(e){b.disabled=false;toast(e.message,1)});return}
 if(act==='fc-score'){b.disabled=true;toast('بيراجع المستحق…');
  api('/api/forecast/score',{method:'POST',body:{}}).then(function(r){b.disabled=false;toast('اتصصح '+ar(r.scored||0)+' توقع من '+ar(r.due||0)+' مستحق');forecastView()}).catch(function(e){b.disabled=false;toast(e.message,1)});return}

 if(act==='passkey-add'){passkeyEnroll();return}
 if(act==='passkey-rename'){var label=prompt('اسم الجهاز الجديد:','');if(!label||!label.trim())return;api('/api/auth/passkeys/'+encodeURIComponent(id)+'/label',{method:'POST',body:{label:label}}).then(function(){toast('تم تغيير اسم المفتاح');settings()}).catch(function(e){toast(e.message,1)});return}
 if(act==='passkey-revoke'){if(!confirm('إبطال مفتاح المرور المحدد؟ سيظل رابط الدخول الاحتياطي متاحًا.'))return;api('/api/auth/passkeys/'+encodeURIComponent(id)+'/revoke',{method:'POST',body:{}}).then(function(){toast('تم إبطال مفتاح المرور');settings()}).catch(function(e){toast(e.message,1)});return}
 if(act==='session-revoke'){if(!confirm('إبطال هذه الجلسة على الجهاز الآخر؟'))return;api('/api/auth/sessions/revoke',{method:'POST',body:{id:id}}).then(function(){toast('تم إبطال الجلسة');settings()}).catch(function(e){toast(e.message,1)});return}
 if(act==='logout'){
  api('/api/sessions',{method:'DELETE',body:{}}).then(function(){localStorage.removeItem(K);boot()})
   .catch(function(){localStorage.removeItem(K);boot()});return}
});

initHeaderSync();
boot();
</script></body></html>`;
