// Personal transcripts use enrolment identities, never a historical name match.
// Index only the published marks and feedback. Raw answers stay in the archive.
import {randomUUID} from 'node:crypto';
import {version,checkVersion,requireValid} from './assessment.mjs';
import Rules from './assessment-rules.js';

export function markSummary(a,learnerId) {
  return {learnerId,score:a.pending?null:a.score??null,pending:!!a.pending,total:a.total,
    at:a.at,reviewedAt:a.reviewedAt||a.submittedAt||a.at,
    comments:(a.detail||[]).flatMap((x,i)=>x.feedback?[{no:i+1,text:x.feedback}]:[])};
}
export function amendedExam(st,paper) {
  const update=st.supplements?.[paper.id];
  const released=paper.published!==false||!!update?.releasedAt;
  return {paper:{...paper,published:released,releasedAt:update?.releasedAt||paper.releasedAt},
    answers:{...paper.answers,...update?.answers},audience:paper.audience,papers:paper.papers};
}
export function amendedWork(st,sub){
  return st.supplements?.[sub.id]?.score||sub.score;
}
export function withSupplement(st,id,patch){
  return {...st.supplements,[id]:{...st.supplements?.[id],...patch}};
}

export function transcript(st,person) {
  const id=st.students[person]?.learnerId;
  requireValid(id,'需向讲师领取本场学习记录查看码',403);
  const rounds=[],works=[];
  const archives=st.history?.quizzes||[];
  const add=(q,current=false)=>{
    if(!q?.paper)return;
    const p=q.paper;
    // In old records an audience may be absent. Never infer an identity.
    const key=current?person:Object.keys(q.answers||{}).find(k=>
      (q.audience?.[k]?.learnerId||p.answers?.[k]?.learnerId)===id);
    if(!key)return;
    const a=q.answers?.[key];
    if(!a&&(!current||q.audience?.[key]?.learnerId!==id))return;
    const confirmed=!!a&&!a.pending&&a.score!=null&&p.published!==false;
    const grade=a&&(a.detail?markSummary(a,id):a);
    const paper=p.paperId||p.id||p.at;
    const item={domain:'quiz',id:version(['quiz',id,paper]),current,paper,
      round:p.round||null,at:p.publishedAt||p.at,submittedAt:a?.at,
      status:!a?'本轮未交':a.pending?'待阅卷':!confirmed?'待公布':'已公布',
      key,archive:current?'':p.id};
    if(confirmed)Object.assign(item,{score:a.score,max:a.total,confirmedAt:grade.reviewedAt||a.at,
      comments:p.active?[]:grade.comments||[],releasedAt:p.releasedAt||''});
    rounds.push(item);
  };
  for(const item of archives)add(amendedExam(st,item));
  add(st.quiz,true);

  function addWork(sub,key,current,archive){
    const score=current?sub.score:amendedWork(st,sub);
    const task=key.split('||')[1];
    const snap=sub.taskSnapshot;
    const at=sub.submittedAt||sub.at;
    const entry={domain:'homework',id:version(['homework',id,sub.receiptId||[task,at,sub.batch]]),
      title:snap?.title||task,version:snap?.versionNo||null,current,at,task,key,archive,
      files:(sub.files||[]).map(f=>f.name),status:score?.total!=null?'已公布':'待评审'};
    if(score?.total!=null)Object.assign(entry,{score:score.total,max:score.max,confirmedAt:score.at||'',
      feedback:score.feedback||'',comments:(score.items||[]).filter(x=>x.reason).map(x=>({label:x.t,text:x.reason}))});
    works.push(entry);
  }
  for(const s of st.history?.submissions||[]){
    if(s.learnerId===id)addWork(s,s.key,false,s.id);
  }
  for(const [key,sub] of Object.entries(st.submissions||{})){
    if(key.startsWith(person+'||')&&sub.learnerId===id)addWork(sub,key,true,'');
  }

  const confirmed=rounds.filter(x=>x.score!=null&&x.max>0);
  // Highest normalised score, preferring the later attempt on a tie.
  const best=confirmed.reduce((a,b)=>!a||a.score*b.max<=b.score*a.max?b:a,null);
  const entries=[...rounds.reverse(),...works.reverse()];
  const requests=(st.corrections||[]).filter(x=>x.learnerId===id);
  const rows=entries.map(({key,archive,...x})=>{
    const log=requests.filter(q=>q.record===x.id);
    const revision=version([x.id,x.score,x.max,x.confirmedAt,x.comments,x.feedback,log.at(-1)?.id]);
    return {...x,revision,requests:log.map(({at,text,reply,answeredAt})=>({at,text,reply,answeredAt}))};
  });
  return {entries,public:{rounds:rows.filter(x=>x.domain==='quiz'),works:rows.filter(x=>x.domain==='homework'),
    best:best?.id,final:confirmed.at(-1)?.id}};
}
export function requestCorrection(st,key,b){
  const id=st.students[key]?.learnerId;
  const result=transcript(st,key);
  const mark=[...result.public.rounds,...result.public.works].find(x=>x.id===b.record);
  requireValid(mark?.score!=null,'只能申请核对已公布的成绩',409);
  checkVersion(b.revision,mark.revision,true);
  requireValid(!mark.requests.some(x=>!x.answeredAt),'本项已有待处理的更正申请',409);
  const text=Rules.text(b.text);
  requireValid(text&&text.length<=500,'请用 1 至 500 字说明需要核对的内容');
  const at=new Date().toISOString(),item=result.entries.find(x=>x.id===mark.id);
  return [...st.corrections||[],{id:randomUUID(),at,learnerId:id,key,record:mark.id,domain:mark.domain,
    paper:mark.paper,task:mark.task,archive:item.archive,submittedAt:mark.at,score:mark.score,max:mark.max,text}];
}
export function correctionList(st) {
  const people=new Map(Object.entries(st.students||{}).map(([key,p])=>[p.learnerId,key]));
  return (st.corrections||[]).map(({learnerId,...c})=>{
    const key=people.get(learnerId);
    let archive=c.archive,recordKey='';
    if(key){
      const item=transcript(st,key).entries.find(x=>x.id===c.record);
      if(item){archive=item.archive;recordKey=item.key;}
    }else if(c.domain==='quiz'){
      const item=st.history?.quizzes?.find(q=>q.paperId===c.paper&&Object.values(q.answers||{}).some(a=>a.learnerId===learnerId));
      if(item){archive=item.id;recordKey=Object.keys(item.answers).find(k=>item.answers[k].learnerId===learnerId);}
    }else{
      const item=st.history?.submissions?.find(s=>s.learnerId===learnerId&&s.task===c.task&&s.submittedAt===c.submittedAt);
      if(item){archive=item.id;recordKey=item.key;}
    }
    return {...c,key:key||c.key,archive,recordKey};
  }).reverse();
}
export function answerCorrection(st,b,by){
  const item=st.corrections?.find(x=>x.id===b.id);
  requireValid(item&&!item.answeredAt,'申请已处理或记录已变化，请刷新',409);
  const reply=Rules.text(b.reply);
  requireValid(reply&&reply.length<=500,'请填写 1 至 500 字的处理说明');
  return st.corrections.map(x=>x===item?{...x,reply,answeredAt:new Date().toISOString(),by}:x);
}
