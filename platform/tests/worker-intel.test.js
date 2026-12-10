import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createHash, webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
import worker from '../worker/src/index.js';

class D1Statement {
  constructor(db, sql) { this.db=db; this.sql=sql; this.args=[]; }
  bind(...args) { this.args=args; return this; }
  async first() { return this.db.prepare(this.sql).get(...this.args) ?? null; }
  async all() { return { results:this.db.prepare(this.sql).all(...this.args) }; }
  async run() {
    const r=this.db.prepare(this.sql).run(...this.args);
    return { success:true, meta:{ changes:Number(r.changes), last_row_id:Number(r.lastInsertRowid||0) } };
  }
}
class D1Database {
  constructor(db) { this.db=db; }
  prepare(sql) { return new D1Statement(this.db,sql); }
  async batch(statements) {
    this.db.exec('BEGIN');
    try {
      const out=[];
      for(const statement of statements)out.push(await statement.run());
      this.db.exec('COMMIT');
      return out;
    } catch(e) { this.db.exec('ROLLBACK'); throw e; }
  }
}
function session(db,id) {
  const token=String(id).padStart(64,'a').slice(-64);
  const hash=createHash('sha256').update(token).digest('hex');
  db.prepare('INSERT INTO sessions (token_hash,user_id,expires_at) VALUES (?,?,?)')
    .run(hash,id,new Date(Date.now()+86400000).toISOString());
  return token;
}
async function call(env,token,path,{method='GET',body=null,form=null}={}) {
  const headers={authorization:'Bearer '+token};
  let payload;
  if(form)payload=form;
  else if(body!==null){headers['content-type']='application/json';payload=JSON.stringify(body)}
  const req=new Request('https://mersad.test'+path,{method,headers,body:payload});
  const res=await worker.fetch(req,env,{waitUntil(){}});
  return {status:res.status,body:await res.json()};
}
function item(db,userId,title,ageHours,status='draft',source='مصدر') {
  const at=new Date(Date.now()-ageHours*3600000).toISOString();
  const r=db.prepare(`INSERT INTO content_items
    (kind,title,body,status,created_by,source_url,source_name,observed_at)
    VALUES ('news',?,'نص مرجعي',?,?,?, ?,?)`)
    .run(title,status,userId,'https://source.example/'+encodeURIComponent(title),source,at);
  return Number(r.lastInsertRowid);
}


function b64url(bytes){return Buffer.from(bytes).toString('base64url')}
function cborHead(major,n){
  if(n<24)return Uint8Array.of((major<<5)|n);
  if(n<256)return Uint8Array.of((major<<5)|24,n);
  if(n<65536)return Uint8Array.of((major<<5)|25,n>>8,n&255);
  throw new Error('test CBOR value too large');
}
function cbor(value){
  if(typeof value==='number')return value>=0?cborHead(0,value):cborHead(1,-1-value);
  if(typeof value==='string'){const b=new TextEncoder().encode(value),h=cborHead(3,b.length);return new Uint8Array([...h,...b])}
  if(value instanceof Uint8Array){const h=cborHead(2,value.length);return new Uint8Array([...h,...value])}
  if(value instanceof Map){const h=cborHead(5,value.size),parts=[h];for(const [k,v] of value){parts.push(cbor(k),cbor(v))}return new Uint8Array(parts.flatMap(x=>[...x]))}
  throw new Error('unsupported test CBOR value');
}
function joinBytes(...parts){const out=new Uint8Array(parts.reduce((n,x)=>n+x.length,0));let p=0;for(const x of parts){out.set(x,p);p+=x.length}return out}

test('Cloudflare Worker D1 intelligence workflows: auth, review, provenance, privacy and deduplication', async (t) => {
  const db=new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys=ON');
  db.exec(readFileSync(new URL('../d1/001_schema.sql',import.meta.url),'utf8'));
  const owner=Number(db.prepare("INSERT INTO users(email,name,role) VALUES('owner@test.local','Owner','owner')").run().lastInsertRowid);
  const editor=Number(db.prepare("INSERT INTO users(email,name,role) VALUES('editor@test.local','Editor','editor')").run().lastInsertRowid);
  const viewer=Number(db.prepare("INSERT INTO users(email,name,role) VALUES('viewer@test.local','Viewer','viewer')").run().lastInsertRowid);
  const ownerToken=session(db,owner),editorToken=session(db,editor),viewerToken=session(db,viewer);
  const env={DB:new D1Database(db)};
  let topicId,warningId,caseId,gapId,followId,entityA,entityB;


  await t.test('WebAuthn passkey registration, signature login, single-use challenge and revocation',async()=>{
    const keyPair=await webcrypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
    const jwk=await webcrypto.subtle.exportKey('jwk',keyPair.publicKey);
    const fromUrl=(s)=>new Uint8Array(Buffer.from(s,'base64url'));
    const credentialId=webcrypto.getRandomValues(new Uint8Array(24));
    const cose=new Map([[1,2],[3,-7],[-1,1],[-2,fromUrl(jwk.x)],[-3,fromUrl(jwk.y)]]);
    const rpHash=new Uint8Array(await webcrypto.subtle.digest('SHA-256',new TextEncoder().encode('mersad.test')));
    const regAuth=new Uint8Array([...rpHash,0x45,0,0,0,0,...new Uint8Array(16),0,credentialId.length,...credentialId,...cbor(cose)]);
    const regAtt=cbor(new Map([['fmt','none'],['authData',regAuth],['attStmt',new Map()]]));
    let r=await call(env,ownerToken,'/api/auth/passkeys/register/options',{method:'POST',body:{}});
    assert.equal(r.status,200);
    const regHandle=r.body.user.id;
    const second=await call(env,ownerToken,'/api/auth/passkeys/register/options',{method:'POST',body:{}});
    assert.notEqual(second.body.user.id,regHandle,'المقبض لازم يتغير كل محاولة، عشان مفتاح يتيمه على الجهاز ما يمنعش التسجيل');
    const regClient=new TextEncoder().encode(JSON.stringify({type:'webauthn.create',challenge:r.body.challenge,origin:'https://mersad.test',crossOrigin:false}));
    r=await call(env,ownerToken,'/api/auth/passkeys/register/verify',{method:'POST',body:{label:'هاتف الاختبار',credential:{
      id:b64url(credentialId),rawId:b64url(credentialId),type:'public-key',response:{clientDataJSON:b64url(regClient),attestationObject:b64url(regAtt),transports:['internal']}}}});
    assert.equal(r.status,201);
    const list=await call(env,ownerToken,'/api/auth/passkeys');assert.equal(list.body.passkeys.length,1);
    const credentialPath=encodeURIComponent(b64url(credentialId));
    r=await call(env,ownerToken,'/api/auth/passkeys/'+credentialPath+'/label',{method:'POST',body:{label:'هاتف العمل'}});
    assert.equal(r.status,200);
    let options=await call(env,'','/api/auth/passkeys/login/options',{method:'POST',body:{}});
    assert.equal(options.status,200);
    const authData=new Uint8Array([...rpHash,0x05,0,0,0,1]);
    const clientRaw=new TextEncoder().encode(JSON.stringify({type:'webauthn.get',challenge:options.body.challenge,origin:'https://mersad.test',crossOrigin:false}));
    const clientHash=new Uint8Array(await webcrypto.subtle.digest('SHA-256',clientRaw));
    const signed=joinBytes(authData,clientHash);
    const signature=new Uint8Array(await webcrypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},keyPair.privateKey,signed));
    const wrongClient=new TextEncoder().encode(JSON.stringify({type:'webauthn.get',challenge:options.body.challenge,origin:'https://attacker.example',crossOrigin:false}));
    const wrongHash=new Uint8Array(await webcrypto.subtle.digest('SHA-256',wrongClient));
    const wrongSig=new Uint8Array(await webcrypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},keyPair.privateKey,joinBytes(authData,wrongHash)));
    const wrongOrigin=await call(env,'','/api/auth/passkeys/login/verify',{method:'POST',body:{credential:{id:b64url(credentialId),rawId:b64url(credentialId),type:'public-key',response:{clientDataJSON:b64url(wrongClient),authenticatorData:b64url(authData),signature:b64url(wrongSig)}}}});
    assert.equal(wrongOrigin.status,401,'origin binding must reject cross-origin assertions');
    const assertion={credential:{id:b64url(credentialId),rawId:b64url(credentialId),type:'public-key',response:{
      clientDataJSON:b64url(clientRaw),authenticatorData:b64url(authData),signature:b64url(signature),userHandle:regHandle}}};
    r=await call(env,'','/api/auth/passkeys/login/verify',{method:'POST',body:assertion});
    assert.equal(r.status,200);
    const logged=await call(env,r.body.token,'/api/me');assert.equal(logged.status,200);
    const replay=await call(env,'','/api/auth/passkeys/login/verify',{method:'POST',body:assertion});
    assert.equal(replay.status,401,'challenge must be single use');
    const sessions=await call(env,r.body.token,'/api/auth/sessions');
    assert.ok(sessions.body.sessions.some(x=>x.current));
    const ownerSessions=await call(env,ownerToken,'/api/auth/sessions');
    const otherSession=ownerSessions.body.sessions.find(x=>!x.current);
    assert.ok(otherSession);
    const revokeSession=await call(env,ownerToken,'/api/auth/sessions/revoke',{method:'POST',body:{id:otherSession.id}});
    assert.equal(revokeSession.status,200);
    const revokedSession=await call(env,r.body.token,'/api/me');
    assert.equal(revokedSession.status,401);
    const revoked=await call(env,ownerToken,'/api/auth/passkeys/'+credentialPath+'/revoke',{method:'POST',body:{}});
    assert.equal(revoked.status,200);
    options=await call(env,'','/api/auth/passkeys/login/options',{method:'POST',body:{}});
    const raw=new TextEncoder().encode(JSON.stringify({type:'webauthn.get',challenge:options.body.challenge,origin:'https://mersad.test',crossOrigin:false}));
    const rawHash=new Uint8Array(await webcrypto.subtle.digest('SHA-256',raw));
    const sig=new Uint8Array(await webcrypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},keyPair.privateKey,joinBytes(authData,rawHash)));
    const revokedLogin=await call(env,'','/api/auth/passkeys/login/verify',{method:'POST',body:{credential:{id:b64url(credentialId),rawId:b64url(credentialId),response:{
      clientDataJSON:b64url(raw),authenticatorData:b64url(authData),signature:b64url(sig)}}}});
    assert.equal(revokedLogin.status,401);
  });

  await t.test('topic validation, role enforcement and early-warning review',async()=>{
    let r=await call(env,viewerToken,'/api/intel/topics',{method:'POST',body:{title:'الطرق',slug:'roads'}});
    assert.equal(r.status,403);
    r=await call(env,ownerToken,'/api/intel/topics',{method:'POST',body:{title:'الطرق',slug:'bad slug'}});
    assert.equal(r.status,400);
    r=await call(env,ownerToken,'/api/intel/topics',{method:'POST',body:{title:'الطرق',slug:'roads',keywords:'طرق,محلة'}});
    assert.equal(r.status,201);topicId=r.body.id;
    const ids=[];
    for(let i=0;i<12;i++)ids.push(item(db,owner,'خبر حديث '+i,1,'draft','مصدر '+(i%3)));
    for(let i=0;i<7;i++)ids.push(item(db,owner,'خبر سابق '+i,48,'draft','مصدر قديم'));
    for(const id of ids){
      r=await call(env,editorToken,'/api/intel/topics/'+topicId+'/items',{method:'POST',body:{item_id:id}});
      assert.equal(r.status,200);
    }
    r=await call(env,ownerToken,'/api/intel/warnings/scan',{method:'POST',body:{topic_id:topicId,window_hours:24}});
    assert.equal(r.status,200);assert.equal(r.body.raised,true);warningId=r.body.warning.id;
    r=await call(env,ownerToken,'/api/intel/warnings/scan',{method:'POST',body:{topic_id:topicId,window_hours:24}});
    assert.equal(r.body.reason,'already_raised_today');
    r=await call(env,ownerToken,'/api/intel/warnings/'+warningId+'/review',{method:'POST',body:{decision:'confirmed'}});
    assert.equal(r.status,400);
    r=await call(env,ownerToken,'/api/intel/warnings/'+warningId+'/review',{method:'POST',body:{decision:'confirmed',note:'تأكدت من تعدد المصادر'}});
    assert.equal(r.status,200);
    r=await call(env,ownerToken,'/api/intel/warnings/'+warningId+'/review',{method:'POST',body:{decision:'dismissed',note:'مراجعة ثانية'}});
    assert.equal(r.status,409);
    assert.equal(db.prepare('SELECT count(*) n FROM posts').get().n,0,'warnings must never publish content');
    assert.ok(db.prepare("SELECT count(*) n FROM audit_log WHERE action='intel.warning.review'").get().n>0);
  });

  await t.test('knowledge graph requires evidence and human review',async()=>{
    const refItem=item(db,owner,'مادة عن المحلة',1,'draft','مصدر');
    let r=await call(env,ownerToken,'/api/intel/graph/entities',{method:'POST',body:{kind:'organization',name:'شركة المحلة',item_id:refItem}});
    assert.equal(r.status,201);entityA=r.body.id;
    r=await call(env,ownerToken,'/api/intel/graph/entities/'+entityA+'/review',{method:'POST',body:{decision:'accepted',note:'الاسم وارد في المادة المرجعية'}});
    assert.equal(r.status,200);
    r=await call(env,ownerToken,'/api/intel/graph/entities',{method:'POST',body:{kind:'person',name:'مسؤول الشركة',item_id:refItem}});
    assert.equal(r.status,201);entityB=r.body.id;
    await call(env,ownerToken,'/api/intel/graph/entities/'+entityB+'/review',{method:'POST',body:{decision:'accepted',note:'كيان مستقل مذكور بالنص'}});
    r=await call(env,ownerToken,'/api/intel/graph/relationships',{method:'POST',body:{from_id:entityB,to_id:entityA,kind:'يعمل لدى'}});
    assert.equal(r.status,400);
    r=await call(env,ownerToken,'/api/intel/graph/relationships',{method:'POST',body:{from_id:entityB,to_id:entityA,kind:'يعمل لدى',evidence_item_id:refItem,evidence_note:'علاقة منصوص عليها في المادة'}});
    assert.equal(r.status,201);
    r=await call(env,viewerToken,'/api/intel/graph/entities',{method:'POST',body:{kind:'person',name:'غير مخول',item_id:refItem}});
    assert.equal(r.status,403);

    r=await call(env,ownerToken,'/api/intel/graph/entities',{method:'POST',body:{kind:'organization',name:'شركة المحلة القديمة',item_id:refItem}});
    assert.equal(r.status,201);const duplicateEntity=r.body.id;
    await call(env,ownerToken,'/api/intel/graph/entities/'+duplicateEntity+'/review',{method:'POST',body:{decision:'accepted',note:'اسم بديل مثبت في مادة مستقلة'}});
    const mentionItem=item(db,owner,'شركة المحلة وشركة المحلة القديمة في خبر واحد',1,'draft','مصدر');
    r=await call(env,ownerToken,'/api/intel/graph/mentions/extract',{method:'POST',body:{item_id:mentionItem}});
    assert.equal(r.status,200);assert.equal(r.body.mentions.length,2);
    r=await call(env,ownerToken,'/api/intel/graph/entities/'+duplicateEntity+'/merge',{method:'POST',body:{target_id:entityA,note:'الاسمان يعودان إلى المؤسسة نفسها وفق المستندات'}});
    assert.equal(r.status,200);
    const detail=await call(env,ownerToken,'/api/intel/graph/entities/'+entityA+'/evidence');
    const moved=detail.body.mentions.find(x=>x.surface==='شركة المحلة القديمة');
    assert.ok(moved,'merge keeps and moves source mentions');
    r=await call(env,ownerToken,'/api/intel/graph/entities/'+entityA+'/split',{method:'POST',body:{name:'الاسم المنفصل',mention_ids:[moved.id],item_id:mentionItem,note:'التحقق أظهر أن الإشارة تخص كيانًا مختلفًا'}});
    assert.equal(r.status,201);
  });

  await t.test('case membership gates reads and protected-source evidence',async()=>{
    let r=await call(env,ownerToken,'/api/intel/cases',{method:'POST',body:{code:'CASE-1',title:'تحقيق تجريبي',sensitivity:'confidential'}});
    assert.equal(r.status,201);caseId=r.body.id;
    r=await call(env,ownerToken,'/api/intel/cases/'+caseId+'/evidence',{method:'POST',body:{kind:'note',description:'مصدر محمي',protected_source:true}});
    assert.equal(r.status,201);
    r=await call(env,editorToken,'/api/intel/cases/'+caseId);
    assert.equal(r.status,403,'platform editors do not bypass case membership');
    r=await call(env,ownerToken,'/api/intel/cases/'+caseId+'/members',{method:'POST',body:{user_id:viewer,role:'viewer'}});
    assert.equal(r.status,200);
    r=await call(env,viewerToken,'/api/intel/cases/'+caseId);
    assert.equal(r.status,200);assert.equal(r.body.evidence.length,0,'protected evidence hidden from case viewers');
    r=await call(env,ownerToken,'/api/intel/cases/'+caseId);
    assert.equal(r.status,200);assert.equal(r.body.evidence.length,1);
    assert.ok(db.prepare('SELECT count(*) n FROM investigation_access_log WHERE case_id=? AND allowed=0').get(caseId).n>0);
  });

  await t.test('forensic upload hashes bytes without storing or judging the file',async()=>{
    const form=new FormData();form.append('file',new Blob([new Uint8Array([1,2,3,4])],{type:'image/png'}),'test.png');
    const r=await call(env,ownerToken,'/api/intel/forensics/jobs',{method:'POST',form});
    assert.equal(r.status,201);assert.equal(r.body.kind,'image');assert.equal(r.body.stored_file,false);
    const d=await call(env,ownerToken,'/api/intel/forensics/jobs/'+r.body.id);
    assert.equal(d.status,200);assert.equal(d.body.results[0].method,'sha256');
    assert.match(d.body.results[0].limitations,/لا تثبت صحة المحتوى/);
    const review=await call(env,ownerToken,'/api/intel/forensics/jobs/'+r.body.id+'/review',{method:'POST',body:{note:'يلزم التحقق من سياق النشر الأصلي'}});
    assert.equal(review.status,200);
  });

  await t.test('coverage gaps convert to deduplicated follow-ups with real event provenance',async()=>{
    const gapItems=[];for(let i=0;i<4;i++)gapItems.push(item(db,owner,'مصدر خارجي عن النقل '+i,2,'draft','مصدر خارجي '+i));
    const gapTopic=await call(env,ownerToken,'/api/intel/topics',{method:'POST',body:{title:'النقل',slug:'transport'}});
    assert.equal(gapTopic.status,201);
    for(const id of gapItems)await call(env,ownerToken,'/api/intel/topics/'+gapTopic.body.id+'/items',{method:'POST',body:{item_id:id}});
    let r=await call(env,ownerToken,'/api/intel/gaps/scan',{method:'POST',body:{window_hours:24}});
    assert.equal(r.status,200);assert.ok(r.body.created.some(x=>x.topic_id===gapTopic.body.id));
    r=await call(env,ownerToken,'/api/intel/gaps?status=open');assert.equal(r.status,200);
    gapId=r.body.gaps.find(x=>x.topic_id===gapTopic.body.id).id;
    r=await call(env,ownerToken,'/api/intel/gaps/'+gapId+'/convert',{method:'POST',body:{kind:'question',body:'ما رد الجهة المختصة على مشكلة النقل؟'}});
    assert.equal(r.status,200);followId=r.body.task_id;
    r=await call(env,ownerToken,'/api/intel/followups',{method:'POST',body:{gap_id:gapId,event:'number',kind:'question',body:'متابعة غير موثقة'}});
    assert.equal(r.status,400);
    r=await call(env,ownerToken,'/api/intel/followups',{method:'POST',body:{gap_id:gapId,event:'external_comment',event_ref:'تعليق موثق',kind:'comment_request',body:'طلب تعليق من الجهة'}});
    assert.equal(r.status,201);followId=r.body.id;
    r=await call(env,ownerToken,'/api/intel/followups/'+followId+'/assign',{method:'POST',body:{assignee:editor,due_on:'2026-12-15'}});
    assert.equal(r.status,200);
    for(const [to,response] of [['sent',''],['answered','وصل رد رسمي'],['closed','']]){
      r=await call(env,ownerToken,'/api/intel/followups/'+followId+'/advance',{method:'POST',body:{to,response}});
      assert.equal(r.status,200);
    }
    r=await call(env,ownerToken,'/api/intel/followups?status=closed');assert.ok(r.body.tasks.some(x=>x.id===followId));
  });


  await t.test('editorial AI suggestions remain suggestions and database lookups stay source-grounded',async()=>{
    const text='افتتاح مشروع تطوير طريق المحلة بتكلفة ١٢٠ مليون جنيه اليوم بحضور المسؤولين.';
    for(const mode of ['titles','hashtags','keywords','summary']){
      const r=await call(env,ownerToken,'/api/ai/assist',{method:'POST',body:{mode,text}});
      assert.equal(r.status,200);assert.equal(r.body.ok,true);assert.ok(Array.isArray(r.body.items));
    }
    const advanced=await call(env,ownerToken,'/api/ai/assist',{method:'POST',body:{mode:'rewrite',text}});
    assert.equal(advanced.status,200);assert.equal(advanced.body.ok,false,'rewrite must not silently fabricate when no AI provider is configured');
    const aiEnv={DB:env.DB,AI:{run:async()=>({response:'نسخة مقترحة للمراجعة'})}};
    const generated=await call(aiEnv,ownerToken,'/api/ai/assist',{method:'POST',body:{mode:'rewrite',text}});
    assert.equal(generated.body.ok,true);assert.equal(generated.body.text,'نسخة مقترحة للمراجعة');assert.match(generated.body.note,/النص الأصلي لم يتغير/);
    const prior=await call(env,ownerToken,'/api/ai/assist',{method:'POST',body:{mode:'previous_coverage',text:'شركة المحلة'}});
    assert.equal(prior.status,200);assert.equal(prior.body.source,'database');
  });

  await t.test('global search is paginated and only lists cases the user can access',async()=>{
    const r=await call(env,viewerToken,'/api/search?q=النقل&page=1&limit=5');
    assert.equal(r.status,200);assert.equal(r.body.page,1);assert.equal(r.body.limit,5);assert.equal(r.body.db_ok,true,'an empty but readable content table is a healthy database');
    const caseGroup=r.body.groups.find(x=>x.key==='cases');
    assert.ok(caseGroup);assert.equal(caseGroup.count,0);
  });
});

test('تسجيل البصمة وكود الاسترجاع: المتخزن hash بس، الكود يتحرق بعد أول استخدام، والجلسة ٦٠ يوم', async () => {
  const db=new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys=ON');
  db.exec(readFileSync(new URL('../d1/001_schema.sql',import.meta.url),'utf8'));
  db.exec('CREATE TABLE IF NOT EXISTS app_settings (key TEXT PRIMARY KEY, value TEXT, updated_at TEXT)');
  const owner=Number(db.prepare("INSERT INTO users(email,name,role) VALUES('owner@test.local','Owner','owner')").run().lastInsertRowid);
  const env={DB:new D1Database(db)};
  const ownerToken=session(db,owner);

  const page=await worker.fetch(new Request('https://mersad.test/passkey'),env,{waitUntil(){}});
  assert.equal(page.status,200);
  assert.match(await page.text(),/كود الاسترجاع/);
  const login=await worker.fetch(new Request('https://mersad.test/login'),env,{waitUntil(){}});
  assert.match(await login.text(),/recwrap/);

  const code='ABCD-EFGH-JKMN-PQRS';
  const norm=code.replace(/[^A-Z0-9]/g,'');
  const hash=createHash('sha256').update(norm).digest('hex');
  assert.equal((await call(env,ownerToken,'/api/admin/recovery-code',{method:'POST',body:{hash}})).status,200);
  assert.equal(db.prepare("SELECT value FROM app_settings WHERE key='recovery_code_hash'").get().value,hash);
  assert.equal(db.prepare("SELECT count(*) AS n FROM app_settings WHERE value LIKE ?").get('%'+norm+'%').n,0,'الكود نفسه ما يتخزنش');

  assert.equal((await call(env,'','/api/auth/recovery',{method:'POST',body:{code:'ZZZZ-ZZZZ-ZZZZ-ZZZZ'}})).status,401);
  const ok=await call(env,'','/api/auth/recovery',{method:'POST',body:{code}});
  assert.equal(ok.status,200);
  assert.equal(ok.body.session_days,60);
  assert.ok(ok.body.token);
  assert.equal((await call(env,ok.body.token,'/api/me')).status,200);
  assert.equal((await call(env,'','/api/auth/recovery',{method:'POST',body:{code}})).status,401,'الكود مرة واحدة بس');
  const status=await call(env,ownerToken,'/api/admin/recovery-code');
  assert.equal(status.body.set,true);
  assert.ok(status.body.used_at);

  // كود جديد يتكتب زي ما هو (مثلاً من الخزنة) والـhash بيتحسب على السيرفر.
  const fresh='WXYZ-2345-MNPQ-6789';
  const set2=await call(env,ownerToken,'/api/admin/recovery-code',{method:'POST',body:{code:fresh}});
  assert.equal(set2.status,200);
  assert.equal(db.prepare("SELECT value FROM app_settings WHERE key='recovery_code_hash'").get().value,
    createHash('sha256').update(fresh.replace(/[^A-Z0-9]/g,'')).digest('hex'));
  assert.equal(db.prepare("SELECT count(*) AS n FROM app_settings WHERE key='recovery_code_used_at'").get().n,0,'الكود الجديد يرجّع الحساب قابل للاستخدام');
  assert.equal((await call(env,'','/api/auth/recovery',{method:'POST',body:{code:fresh}})).status,200);
});

test('يوتيوب: توكن الوصول بينجح وبيتكاش، الفشل بيتسجل مرة واحدة، والرفع التجريبي private إجباري', async () => {
  const db=new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys=ON');
  db.exec(readFileSync(new URL('../d1/001_schema.sql',import.meta.url),'utf8'));
  db.exec('CREATE TABLE IF NOT EXISTS app_settings (key TEXT PRIMARY KEY, value TEXT, updated_at TEXT)');
  const owner=Number(db.prepare("INSERT INTO users(email,name,role) VALUES('owner@test.local','Owner','owner')").run().lastInsertRowid);
  const env={DB:new D1Database(db)};
  const ownerToken=session(db,owner);

  for(const [k,v] of [['youtube_refresh_token','rt_test'],['youtube_client_id','cid_test'],['youtube_client_secret','csec_test']]){
    assert.equal((await call(env,ownerToken,'/api/admin/settings',{method:'POST',body:{key:k,value:v}})).status,200);
  }

  const realFetch=globalThis.fetch;
  const uploadBodies=[];
  globalThis.fetch=async (url,init)=>{
    const u=String(url);
    if(u.indexOf('https://oauth2.googleapis.com/token')===0)return new Response(JSON.stringify({access_token:'at_1',expires_in:3600}),{status:200,headers:{'content-type':'application/json'}});
    if(u.indexOf('https://example.test/clip.mp4')===0)return new Response(new Uint8Array([1,2,3]),{status:200,headers:{'content-type':'video/mp4'}});
    if(u.indexOf('upload/youtube/v3/videos')>-1){uploadBodies.push(JSON.parse(init.body));return new Response('',{status:200,headers:{location:'https://up.test/1'}})}
    if(u==='https://up.test/1')return new Response(JSON.stringify({id:'vid123'}),{status:200,headers:{'content-type':'application/json'}});
    throw new Error('unexpected fetch '+u);
  };
  try{
    const check=await call(env,ownerToken,'/api/admin/youtube/token-check',{method:'POST',body:{}});
    assert.equal(check.status,200);assert.equal(check.body.ok,true);
    assert.equal(JSON.stringify(check.body).indexOf('at_1'),-1,'التوكن ما يرجعش في الرد');
    assert.equal(db.prepare("SELECT value FROM app_settings WHERE key='youtube_access_token'").get().value,'at_1');

    const up=await call(env,ownerToken,'/api/admin/youtube/upload-test',{method:'POST',body:{url:'https://example.test/clip.mp4',title:'اختبار'}});
    assert.equal(up.status,201);
    assert.equal(up.body.privacy,'private');
    assert.equal(uploadBodies.length,1);
    assert.equal(uploadBodies[0].status.privacyStatus,'private','الخصوصية لازم تتبعت private في الطلب نفسه');
    assert.equal(db.prepare("SELECT count(*) AS n FROM audit_log WHERE action='youtube.upload_private'").get().n,1);

    globalThis.fetch=async()=>new Response(JSON.stringify({error:'invalid_grant'}),{status:400,headers:{'content-type':'application/json'}});
    const bad=await call(env,ownerToken,'/api/admin/youtube/token-check',{method:'POST',body:{}});
    assert.equal(bad.status,409);assert.equal(bad.body.error,'invalid_grant');
    assert.match(db.prepare("SELECT value FROM app_settings WHERE key='youtube_token_state'").get().value,/invalid_grant/);
    const again=await call(env,ownerToken,'/api/admin/youtube/token-check',{method:'POST',body:{}});
    assert.equal(again.status,409);
    assert.equal(db.prepare("SELECT count(*) AS n FROM audit_log WHERE action='youtube.token_fail'").get().n,1,'الفشل المتكرر ما يعملش ضوضاء في السجل');

    const status=await call(env,ownerToken,'/api/youtube/oauth/status');
    assert.equal(status.body.connected,true);
    assert.equal(status.body.token_state.ok,false);
    assert.equal(JSON.stringify(status.body).indexOf('rt_test'),-1,'الـrefresh token ما يظهرش');
  }finally{globalThis.fetch=realFetch}
});
