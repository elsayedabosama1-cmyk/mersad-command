import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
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

  await t.test('global search is paginated and only lists cases the user can access',async()=>{
    const r=await call(env,viewerToken,'/api/search?q=النقل&page=1&limit=5');
    assert.equal(r.status,200);assert.equal(r.body.page,1);assert.equal(r.body.limit,5);
    const caseGroup=r.body.groups.find(x=>x.key==='cases');
    assert.ok(caseGroup);assert.equal(caseGroup.count,0);
  });
});
