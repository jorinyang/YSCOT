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
