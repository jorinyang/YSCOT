// One work item per learner and task version. Replaced attempts live in the
// audit history, never in a leaderboard or a cumulative total.
import Rules from './assessment-rules.js';
const {sum,mean,percent}=Rules;
export const scopeOf=value=>value==='all'?'all':'current';
const marked=sub=>sub.score?.total!=null && Number.isFinite(Number(sub.score.total));
const groupLimit=st=>Math.max(1,Math.min(10,Number(st.config?.groupMax)||3));
export function readWork(st,selected){
  const scope=scopeOf(selected),now=Rules.taskList(st),current=new Set(now.map(t=>t.id));
  const tasks=new Map(),learners=new Map(),records=[];
  function register(t){
    if(!tasks.has(t.id))tasks.set(t.id,{
      id:t.id,title:t.title||t.id,max:t.pts??null,versionNo:t.versionNo||1,historical:!current.has(t.id),
      count:0,scored:0,total:0,avg:null,rate:null
    });
  }
  now.forEach(register);
  let older=0,pastPending=0,scored=0,feedback=0,gradedMax=0,rated=0;
  for(const [key,sub] of Object.entries(st.submissions||{})){
    const [studentKey,id]=key.split('||');
    const historical=!current.has(id),isGraded=marked(sub);
    if(historical){
      older++;
      if(!isGraded)pastPending++;
      if(scope==='current')continue;
    }
    if(!tasks.has(id))register(st.retiredTasks?.[id]||sub.taskSnapshot||{id,title:'历史作业 '+id,pts:sub.score?.max});
    const t=tasks.get(id);
    const person=learners.get(studentKey)||{count:0,scored:0,total:0,feedback:0};
    person.count++;t.count++;
    const score=isGraded?Number(sub.score.total):null;
    const max=sub.score?.max??(sub.taskSnapshot?.unverified?null:sub.taskSnapshot?.pts)??null;
    if(isGraded){
      t.scored++;person.scored++;scored++;
      t.total=sum([t.total,score]);person.total=sum([person.total,score]);
      if(sub.score.feedback){feedback++;person.feedback++;}
      if(max>0){gradedMax=sum([gradedMax,max]);rated++;t.knownMax=sum([t.knownMax,max]);t.known=(t.known||0)+1;}
    }
    learners.set(studentKey,person);
    records.push({key,studentKey,task:id,title:t.title,versionNo:t.versionNo,historical,scored:isGraded,
      total:score,max,rate:isGraded?percent(score,max):null,at:sub.at});
  }
  const byTask=Array.from(tasks.values(),t=>({...t,avg:mean(t.total,t.scored),
    rate:t.scored===t.known?percent(t.total,t.knownMax):null}));
  const people=[...learners.values()],total=sum(byTask.map(t=>t.total));
  const work={scope,current:now.length,older,pastPending,byTask,count:records.length,total,
    avg:mean(total,scored),rate:scored&&rated===scored?percent(total,gradedMax):null,
    submitted:learners.size,scored,pending:records.length-scored,feedback,
    gradedPeople:people.filter(p=>p.scored).length,pendingPeople:people.filter(p=>p.count>p.scored).length,
    feedbackPeople:people.filter(p=>p.feedback).length};
  return {work,records,learners,current};
}

// Presentation and export code receive named components. No frontend has to
// reconstruct a team total from selected people or use an undefined 'score'.
export function classroomMetrics(st,scope){
  const index=readWork(st,scope);
  const groups=new Map(Object.entries(st.groups||{}).map(([id,g])=>[id,{
    id,name:g.name||id,perf:Number(g.perf)||0,hwScore:0,groupScore:Number(g.perf)||0,
    count:0,limit:groupLimit(st),overLimit:false
  }]));
  const members=new Map();
  for(const [key,p] of Object.entries(st.students||{})){
    const g=groups.get(p.group),work=index.learners.get(key),a=st.quiz?.answers?.[key];
    const hwScore=work?.total||0,quizPending=!!a?.pending;
    const quizScore=a&&!quizPending&&a.score!=null?Number(a.score):null;
    const individualScore=sum([hwScore,quizScore]);
    if(g){
      g.count++;g.overLimit=g.count>g.limit;
      g.hwScore=sum([g.hwScore,hwScore]);g.groupScore=sum([g.perf,g.hwScore]);
    }
    members.set(key,{hwScore,hwCount:work?.count||0,hwGraded:work?.scored||0,hwFeedback:work?.feedback||0,
      quizAssigned:!!st.quiz?.paper&&(!st.quiz.audience||!!st.quiz.audience[key]||!!a),
      quizAnswered:!!a,quizAt:a?.at||'',quizPending,quizScore,quizTotal:a?.total??null,individualScore});
  }
  for(const [key,p] of members){
    const g=groups.get(st.students[key].group);
    Object.assign(p,{groupScore:g?.groupScore??null,groupPerf:g?.perf??null,groupHomework:g?.hwScore??null,
      groupMembers:g?.count||0,overLimit:g?.overLimit||false});
  }
  return {...index,members,groups:[...groups.values()]};
}

export function quizGroupStats(st){
  const records=new Map();
  for(const [key,s] of Object.entries(st.students||{})){
    if(st.quiz?.audience&&!st.quiz.audience[key]&&!st.quiz?.answers?.[key])continue;
    const id=s.group||'',a=st.quiz?.answers?.[key];
    if(!records.has(id))records.set(id,{id,name:st.groups?.[id]?.name||id||'未分组',
      members:0,answered:0,graded:0,pending:0,total:0});
    const r=records.get(id);r.members++;
    if(!a)continue;
    r.answered++;
    if(a.pending||a.score==null)r.pending++;
    else{r.graded++;r.total=sum([r.total,a.score]);}
  }
  return [...records.values()].map(r=>({...r,avg:mean(r.total,r.graded),
    avgAll:st.quiz?.paper&&!st.quiz.paper.active&&!r.pending&&r.graded?mean(r.total,r.members):null,
    completion:Math.round(percent(r.answered,r.members))}))
    .sort((a,b)=>!a.id?1:!b.id?-1:a.id.localeCompare(b.id));
}

export function reportSummary(st,scope){
  const m=classroomMetrics(st,scope),w=m.work;
  return {kind:'summary',scope:w.scope,generatedAt:new Date().toISOString(),students:m.members.size,
    groups:m.groups,homework:{tasks:w.byTask.length,submitted:w.submitted,count:w.count,
      pending:w.pending,graded:w.scored,total:w.scored?w.total:null,feedback:w.feedback,
      status:!w.byTask.length?'未布置':!w.count?'未提交':!w.scored?'待评':w.pending?'部分已评':'已评完'}};
}
