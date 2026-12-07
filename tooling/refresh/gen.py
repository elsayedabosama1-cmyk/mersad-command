import json,os,urllib.request,collections,datetime
P='/downloads/mersad/src'
D='/downloads/pagedata/current'
if not os.path.exists(D+'/meta.json'):
    print('NO SNAPSHOT DATA at '+D+' - page data left untouched')
    raise SystemExit(0)
tok=open('/home/sandbox/.vault/github-token-mersad-command-v2-6db2ac/password').read().strip()
L=lambda f:json.load(open(D+'/'+f))
meta=L('meta.json'); old=json.load(open(P+'/pages.json')) if os.path.exists(P+'/pages.json') else {}
out=[]
postsbyk={}
triage_all=[]
for pg in L('pages.json')['pages']:
    k=pg['key']; ins=L('insights/%s.json'%k)['last_28_days']; ps=L('posts/%s.json'%k)['posts']
    postsbyk[k]=ps
    s=lambda m:sum(x['value'] for x in ins.get(m,[]) if isinstance(x.get('value'),(int,float)))
    c=collections.Counter(int(p['created_cairo'][11:13]) for p in ps); bh=c.most_common(1)
    cm=L('comments/%s.json'%k); cm=cm.get('comments',cm) if isinstance(cm,dict) else cm
    tops=sorted(ps,key=lambda p:-(p['reactions']+p['comments']*2+p['shares']*3))[:5]
    types=collections.Counter(p.get('type','') for p in ps)
    ser=lambda m:[x['value'] for x in ins.get(m,[])][-28:]
    cl=[c for c in cm if not c.get('by_page') and int(c.get('replies') or 0)==0]
    cl.sort(key=lambda c:c.get('created_cairo') or '',reverse=True)
    prof={'id':pg['id'],'url':('https://www.facebook.com/mirsad.news' if k=='mirsad' else 'https://www.facebook.com/'+pg['id']),'top':[{'m':(p.get('message') or '')[:90],'r':p['reactions'],'c':p['comments'],'s':p['shares'],'u':p.get('permalink'),'t':p['created_cairo']} for p in tops],'types':dict(types),'views_series':ser('page_media_view'),'follows_series':ser('page_daily_follows'),'follow_up':len(cl),'follow_top':[{'m':(c.get('message') or '')[:110],'l':int(c.get('likes') or 0),'t':c['created_cairo']} for c in cl[:3]],'activity':[{'t':p['created_cairo'],'m':(p.get('message') or '')[:70],'u':p.get('permalink')} for p in ps[:6]]}
    triage_all.append({'k':k,'name':('مرصد الاقتصادية' if k=='mirsad' else pg['name']),'c':[{'m':(c.get('message') or '')[:120],'l':int(c.get('likes') or 0),'t':c['created_cairo']} for c in cl[:30]]})
    out.append({'profile':prof,'key':k,'name':('مرصد الاقتصادية' if k=='mirsad' else pg['name']),'followers':pg['followers'],'eng28':s('page_post_engagements'),'views28':s('page_media_view'),'visits28':s('page_views_total'),'follows28':s('page_daily_follows'),'posts14':len(ps),'react14':sum(p['reactions'] for p in ps),'comm14':sum(p['comments'] for p in ps),'share14':sum(p['shares'] for p in ps),'comments_stored':len(cm),'best_hour':bh[0][0] if bh else None,'best_hour_posts':bh[0][1] if bh else 0})
new={'generated_cairo':meta['generated_cairo'],'pages':out}

TZ=datetime.timezone(datetime.timedelta(hours=2))
def cms(t):
    return int(datetime.datetime.strptime(t,'%Y-%m-%d %H:%M').replace(tzinfo=TZ).timestamp()*1000)
now=int(datetime.datetime.now(TZ).timestamp()*1000)
BAN=('رادار مصر','عين مصر')
NC='/tmp/news_cache.json'
news=None
try:
    if (not os.path.exists(NC)) or (datetime.datetime.now().timestamp()-os.path.getmtime(NC)>1800):
        urllib.request.urlretrieve('https://elsayedabosama1-cmyk.github.io/mirsad/data/news.json?t=%d'%datetime.datetime.now().timestamp(),NC)
except Exception as e: print('news fetch failed',e)
if os.path.exists(NC):
    try: news=json.load(open(NC))
    except Exception as e: print('news parse failed',e)
ACT={'Seed brands':'تهيئة العلامات','Delete brand':'حذف علامة','Archive brand':'أرشفة علامة'}
items=[]
if news:
    for x in (news.get('news') or []):
        if any(b in ((x.get('t') or '')+(x.get('src') or '')) for b in BAN): continue
        items.append(x)
site=None; channels=[]
if items:
    sl=max((x.get('at') or 0) for x in items)
    site={'last':sl,'published':sum(1 for x in items if x.get('st')=='published'),'drafts':sum(1 for x in items if x.get('st')!='published'),'scheduled':sum(1 for x in items if x.get('later')),'admin':sum(1 for x in items if x.get('by')=='admin'),'auto':sum(1 for x in items if x.get('by')=='auto'),'h24':sum(1 for x in items if now-(x.get('at') or 0)<864e5),'d7':sum(1 for x in items if now-(x.get('at') or 0)<6048e5),'version':news.get('version')}
    channels.append({'key':'site','name':'الموقع الإخباري','type':'الموقع','last':sl,'h24':site['h24'],'d7':site['d7'],'state':'live'})
for pgx in L('pages.json')['pages']:
    ts=[cms(p['created_cairo']) for p in (postsbyk.get(pgx['key']) or []) if p.get('created_cairo')]
    channels.append({'key':pgx['key'],'name':pgx['name'],'type':'فيسبوك','last':max(ts) if ts else 0,'h24':sum(1 for t in ts if now-t<864e5),'d7':sum(1 for t in ts if now-t<6048e5),'state':'live'})
drafts=sorted([{'t':(x.get('t') or '')[:110],'at':x.get('at') or 0,'by':x.get('by') or ''} for x in items if x.get('st')!='published'],key=lambda d:-d['at'])[:10]
log=[]
if news:
    for x in sorted(items,key=lambda y:-(y.get('at') or 0))[:12]:
        log.append({'at':x.get('at') or 0,'ch':'الموقع الإخباري','kind':'site','act':(x.get('t') or '')[:100],'u':''})
    for e in (news.get('log') or [])[:20]:
        log.append({'at':e.get('at') or 0,'ch':'إدارة الموقع','kind':'admin','act':ACT.get(e.get('act') or '',e.get('act') or ''),'u':''})
for pgx in L('pages.json')['pages']:
    for p in (postsbyk.get(pgx['key']) or [])[:4]:
        log.append({'at':cms(p['created_cairo']),'ch':pgx['name'],'kind':'fb','act':(p.get('message') or 'بدون نص')[:100],'u':p.get('permalink') or ''})
log.sort(key=lambda e:-e['at'])
postrows=[]
for pgx in L('pages.json')['pages']:
    for p2 in (postsbyk.get(pgx['key']) or []):
        postrows.append({'k':pgx['key'],'n':pgx['name'],'m':(p2.get('message') or '')[:90],'t':p2.get('created_cairo') or '','r':p2.get('reactions') or 0,'c':p2.get('comments') or 0,'s':p2.get('shares') or 0,'u':p2.get('permalink') or ''})
triage_all.sort(key=lambda p:-len(p['c']))
newslist=[{'t':(x.get('t') or '')[:110],'c':x.get('cat') or '','a':x.get('at') or 0,'s':x.get('st') or '','b':x.get('by') or ''} for x in sorted(items,key=lambda y:-(y.get('at') or 0))[:150]]
cats=collections.Counter(x.get('cat') or '' for x in items)
urgent24=sum(1 for x in items if x.get('cat')=='عاجل' and now-(x.get('at') or 0)<864e5)
new['pub']={'site':site,'channels':channels,'drafts':drafts,'log':log[:40],'news':newslist,'cats':dict(cats),'urgent24':urgent24,'triage':triage_all,'posts':postrows}
try:
    import price_watch as pw
    new['prices']=pw.build(items, now)
    print('prices flagged',len(new['prices']['flagged']),'staples',len(new['prices']['staples']))
    try:
        import alerts
        alerts.run(new['prices'], now)
    except Exception as e:
        print('alerts failed',e)
except Exception as e:
    print('price watch failed',e)
    if old.get('prices'): new['prices']=old['prices']
json.dump(new,open(P+'/pages.json','w'),ensure_ascii=False,indent=1)
print('WROTE',new['generated_cairo'],'ch' if old.get('generated_cairo')!=new['generated_cairo'] else 'same')
# ---- YouTube channel feed (public RSS, no key) ----
try:
    _rq=urllib.request.Request('https://api.github.com/repos/elsayedabosama1-cmyk/mirsad/contents/photos',headers={'Authorization':'Bearer '+tok,'User-Agent':'mersad-command'})
    _ph=json.load(urllib.request.urlopen(_rq,timeout=20))
    new['media']=[{'n':x['name'],'u':'https://elsayedabosama1-cmyk.github.io/mirsad/photos/'+x['name'],'z':x['size']} for x in _ph if x.get('type')=='file' and x['name'].lower().endswith(('.jpg','.jpeg','.png','.webp'))][:40]
except Exception as ex:
    print('media list failed',ex)
    if old.get('media'): new['media']=old['media']
import xml.etree.ElementTree as ET, re as _re
YT_ID='UC_AaGEyOmpe8bmDF1iQDRkg'
yt={'channel':'مرصد الاقتصادية','url':'https://www.youtube.com/@mirsad.economy','platform':'https://files.instinct.com/ej2go3wjx6fy','videos':[],'ok':False}
try:
    rq=urllib.request.Request('https://www.youtube.com/feeds/videos.xml?channel_id='+YT_ID,headers={'User-Agent':'Mozilla/5.0'})
    root=ET.fromstring(urllib.request.urlopen(rq,timeout=20).read())
    ns={'a':'http://www.w3.org/2005/Atom','y':'http://www.youtube.com/xml/schemas/2015','m':'http://search.yahoo.com/mrss/'}
    for e in root.findall('a:entry',ns):
        vid=e.find('y:videoId',ns).text; t=e.find('a:title',ns).text or ''
        pub=e.find('a:published',ns).text
        at=int(datetime.datetime.fromisoformat(pub.replace('Z','+00:00')).timestamp()*1000)
        st=e.find('m:group/m:community/m:statistics',ns)
        v=int(st.get('views')) if st is not None and st.get('views') else None
        if any(b in t for b in BAN): continue
        yt['videos'].append({'id':vid,'t':t,'at':at,'v':v})
    yt['ok']=True
except Exception as ex: print('yt feed failed',ex)
if yt['ok']:
    new['yt']=yt
    json.dump(new,open(P+'/pages.json','w'),ensure_ascii=False,indent=1)
    json.dump({'channel':yt['channel'],'url':yt['url'],'videos':[{'id':x['id'],'t':x['t'],'at':x['at']} for x in yt['videos']]},open('/tmp/videos.json','w'),ensure_ascii=False,indent=1)
    print('yt videos',len(yt['videos']))

g=lambda n: json.load(urllib.request.urlopen(urllib.request.Request('https://elsayedabosama1-cmyk.github.io/mirsad/data/'+n+'?t=%d'%datetime.datetime.now().timestamp(),headers={'User-Agent':'x'})))
fb=g('fb_pages.json'); ss=g('sources_status.json'); nowf=fb['updated']
d={'fb_updated':nowf,'ss_at':ss['at'],'published':ss['published'],'queued':ss['queued'],'sources_total':len(ss['sources']),'sources_ok':sum(1 for s in ss['sources'] if s['ok']),'sources_bad':[],'new_total':0,'pages':{}}
for k,p in fb['pages'].items():
    ps=p['posts']
    d['pages'][k]={'name':p['name'],'n':len(ps),'last':ps[0]['at'],'oldest':ps[-1]['at'],'h24':sum(1 for x in ps if nowf-x['at']<864e5),'d7':sum(1 for x in ps if nowf-x['at']<6048e5),'recent':[{'t':x['t'],'at':x['at'],'url':x['url']} for x in ps[:4]]}
json.dump(d,open(P+'/data.json','w'),ensure_ascii=False,indent=1); print('site data ok')
