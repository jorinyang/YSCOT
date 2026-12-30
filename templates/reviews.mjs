// The audit contains decisions and public feedback, never source documents,
// answer text, staff records or model requests.
import {randomUUID} from 'node:crypto';
import {requireValid, checkVersion, version, paperItems} from './assessment.mjs';
import Rules from './assessment-rules.js';

export function operator(teacher) {
  return {id:version(['staff',teacher?.id||'local']),name:Rules.text(teacher?.name)||'本地讲师'};
}
function decision(data,exam) {
  if(!data)return null;
  const items=(exam?data.detail:data.items)||[];
  return {
    points:exam?data.score??null:data.total??null,max:exam?data.total:data.max,
    feedback:Rules.text(data.feedback),source:data.source,
    items:items.map((x,i)=>({no:i+1,id:x.id,criterion:x.t,score:x.score??null,max:x.pts,
      feedback:Rules.text(x.feedback||x.reason),via:x.via,proposed:x.proposed??undefined}))
  };
}
export function auditEvent({teacher,domain,record,learner,previous,next,reason,at,affected=1,batch,revision,proposals}) {
  const exam=domain==='quiz',by=operator(teacher);
  const before=decision(previous,exam),after=decision(next,exam);
  const note=Rules.text(reason);
  requireValid(note.length<=500,'调整理由最多 500 字');
  const id=randomUUID();
  const suggested=(Array.isArray(proposals)?proposals:[]).slice(0,200)
    .filter(p=>p&&Number.isInteger(p.no)&&p.no>0&&Rules.points(p.score,1000,true))
    .map(p=>({no:p.no,score:Number(p.score),adopted:p.adopted===true}));
  return {id,at:at||new Date().toISOString(),by,domain,record,learner:version(['learner',learner]),
    revision,reason:note||(before?.points==null?'首次确认':'复核原评分'),before,after,batch,affected,
    suggestions:suggested.length?suggested:undefined};
}
export function blankAdjustment(st,body,teacher) {
  const quiz=st.quiz,paper=quiz?.paper;
  requireValid(paper&&!paper.active,'请先收卷，再统一核对答案',409);
  checkVersion(body.paperId,paper.id||paper.at,true);
  const typed=Rules.text(body.answer),reason=Rules.text(body.reason);
  requireValid(typed&&typed.length<=5000,'请选择有原始作答的填空题');
  const rows=[],targets=[];
  let protectedCount=0;
  for(const [key,answer] of Object.entries(quiz.answers||{})){
    if(Rules.text(answer.answers?.[body.itemId])!==typed)continue;
    const question=paperItems(quiz,key).find(q=>q.id===body.itemId&&q.type==='blank');
    const old=answer.detail?.find(d=>d.id===body.itemId);
    if(!question||!old)continue;
    requireValid(Rules.points(body.score,question.score,true),'目标得分应在 0 至 '+question.score+' 之间');
    if(old.score===Number(body.score))continue;
    if(old.via!=='rule'){protectedCount++;continue;}
    const student=st.students[key]||{};
    rows.push({name:student.name||key.split('|')[0],tail:student.tail||'',old:old.score,score:Number(body.score)});
    targets.push({key,answer,question,old});
  }
  const revision=version([paper.id,body.itemId,typed,Number(body.score),targets.map(x=>[x.key,x.answer])]);
  const scope={affected:rows.length,rows,revision,protectedCount};
  if(body.preview===true)return scope;
  checkVersion(body.revision,revision,true);
  requireValid(rows.length,'没有符合条件的自动评分记录',409);
  requireValid(reason&&reason.length<=500,'请填写统一调整的理由，限 500 字');
  const at=new Date().toISOString(),batch=randomUUID(),answers={...quiz.answers},events=[];
  for(const {key,answer,question,old} of targets){
    const score=Number(body.score),detail=answer.detail.map(d=>d.id===old.id?
      {...d,score,ratio:score/question.score,via:'teacher'}:d);
    const next={...answer,detail,score:answer.pending?null:Rules.sum(detail.map(d=>d.score)),reviewedAt:at};
    const event=auditEvent({teacher,domain:'quiz',learner:st.students[key]?.learnerId||key,
      record:{paper:paper.id||paper.at,question:old.id},previous:answer,next,at,reason,
      affected:rows.length,batch,revision});
    next.reviews=[...(answer.reviews||[]),{at,by:event.by,reason,batch,affected:rows.length,
      previous:answer.score,detail:answer.detail}];
    answers[key]=next;events.push(event);
  }
  return {scope,patch:{quiz:{...quiz,answers},reviewEvents:[...(st.reviewEvents||[]),...events]}};
}

const draftTTL=7*24*3600000;
export function reviewSlot(st,kind,key,teacher,archive='') {
  const quiz=kind==='quiz',person=quiz?key:key.split('||')[0],s=st.students?.[person];
  const by=operator(teacher);
  const record=quiz?st.quiz?.paper?.id||st.quiz?.paper?.at:key.split('||')[1];
  const id=archive?version([kind,archive,key,by.id]):version([kind,record,s?.learnerId||[person,s?.joinedAt],by.id]);
  const old=st.reviewDrafts?.[id];
  const draft=old&&old.expires>Date.now()?old:null;
  return {id,by,draft};
}
function cleanDraft(raw,kind) {
  const cut=(v,n=1000)=>Rules.text(v).slice(0,n);
  requireValid(Array.isArray(raw?.items)&&raw.items.length<=200,'草稿项目不完整');
  const data={items:raw.items.map(item=>({
    id:cut(item?.id,180),score:cut(item?.score,20),feedback:cut(item?.feedback),reason:cut(item?.reason,500),
    assisted:item?.assisted===true
  })),reason:cut(raw.reason,500)};
  if(kind==='homework')Object.assign(data,{mode:raw.mode==='items'?'items':'total',feedback:cut(raw.feedback,1500),
    score:cut(raw.score,20),assisted:raw.assisted===true});
  requireValid(JSON.stringify(data).length<=48000,'草稿过长，请精简反馈后再保存');
  return data;
}
export function editDraft(st,b,teacher,currentRevision){
  const slot=reviewSlot(st,b.kind,b.key,teacher,b.archive),now=Date.now();
  checkVersion(b.draftRevision,slot.draft?.id||'',true);
  requireValid(b.action==='save'||b.action==='clear','请指定暂存或丢弃');
  const drafts=Object.fromEntries(Object.entries(st.reviewDrafts||{}).filter(([,d])=>d.expires>now));
  delete drafts[slot.id];
  if(b.action==='save'){
    checkVersion(b.revision,currentRevision,true);
    drafts[slot.id]={id:randomUUID(),basedOn:b.revision,savedAt:now,expires:now+draftTTL,data:cleanDraft(b.data,b.kind)};
  }
  return {reviewDrafts:drafts};
}

export function reviewPatch(st,b,kind,teacher,event){
  const slot=reviewSlot(st,kind,b.key,teacher,b.archive);
  const drafts={...st.reviewDrafts};
  // Do not erase a draft in another tab or account.
  if(b.draftRevision&&b.draftRevision===slot.draft?.id)delete drafts[slot.id];
  return {reviewEvents:[...(st.reviewEvents||[]),event],reviewDrafts:drafts};
}
