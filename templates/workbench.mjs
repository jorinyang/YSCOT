// Staff workload and one-time extensions share the same task and learner identity.
// Links in this queue are short references. They never contain a learner's name or tail.
import {randomUUID} from 'node:crypto';
import {requireValid,version} from './assessment.mjs';
import {operator} from './reviews.mjs';
import Rules from './assessment-rules.js';

const identity=(learner,task)=>version(['work',learner,task]);
const attempt=s=>!s?'none':s.receiptId||s.id||version([s.at,s.batch]);
const marked=s=>s?.score?.total!=null;
export function extension(st,k,id,now=Date.now()){
  const learner=st.students?.[k]?.learnerId;
  if(!learner)return null;
  const item=st.handoffs?.[identity(learner,id)]?.extension;
  const sub=st.submissions?.[k+'||'+id];
  if(!item||item.attempt!==attempt(sub)||Date.parse(item.until)<=now)return null;
  return {reason:item.reason,until:item.until,replace:!!sub};
}
// Closing the class-wide window freezes who could actually submit it. Never count
// a later join, a saved draft, or somebody else's one-off extension as overdue.
export function freezeAudience(st,tasks){
  const students={...st.students},audience={...st.workAudience};
  for(const [key,student] of Object.entries(students)){
    if(!student.learnerId)students[key]={...student,learnerId:randomUUID()};
  }
  const roster=Object.fromEntries(Object.values(students).map(s=>[s.learnerId,true]));
  for(const task of tasks)audience[task.id]=roster;
  return {students,workAudience:audience};
}
export function issued(st,key,id){
  if(st.config?.hwOpen||st.submissions?.[key+'||'+id])return true;
  const learner=st.students?.[key]?.learnerId;
  return !!learner&&(!!st.workAudience?.[id]?.[learner]||!!st.handoffs?.[identity(learner,id)]?.extension);
}
export function accepting(st,k,id){
  return !!st.config?.hwOpen||!!extension(st,k,id);
}
export function receipt(sub){
  const note=sub.note||(!sub.files?.length&&sub.text)||[sub.q1,sub.q2,sub.q3].filter(Boolean).join(' ');
  const short=String(note||'').trim().replace(/\s+/g,' ');
  return {versionNo:sub.taskSnapshot?.versionNo||null,replaced:sub.replaced,
    summary:short.slice(0,140)+(short.length>140?'…':''),
    attachments:(sub.files||[]).map(f=>({name:f.name,size:f.size})),receipt:sub.receiptId?.slice(0,8)};
}
export function reviewers(meta,directory,teacher){
  const staff=new Map();
  function add(t){
    const person=operator(t);
    staff.set(person.id,{...person,role:t.role==='assistant'?'助教':'负责人'});
  }
  if(meta.owner==='local'||(!meta.owner&&teacher?.id==='local'))add({id:'local',name:'本地讲师'});
  for(const t of directory){
    if((meta.owner===t.id&&['teacher','admin'].includes(t.role))||
      (t.role==='assistant'&&meta.collaborators?.includes(t.id)))add(t);
  }
  if(teacher?.role==='admin')add(teacher);
  return [...staff.values()];
}
export function reviewFor(state,student,task,s){
  if(!s||!student?.learnerId)return null;
  const item=state.handoffs?.[identity(student.learnerId,task)]?.assignment;
  if(!item||item.attempt!==attempt(s)||item.prior!==version(s.score||null))return null;
  return {to:item.to,at:item.at,by:item.by,recheck:item.recheck,reason:item.reason};
}
export function worklist(st,team,teacher,canAssign,now=Date.now()){
  const tasks=Rules.taskList(st).map(t=>({id:t.id,versionNo:t.versionNo||1,title:t.title,points:t.pts}));
  const rows=[],me=operator(teacher);
  for(const [k,student] of Object.entries(st.students||{})){
    const learner=student.learnerId||k;
    for(const task of tasks){
      const key=k+'||'+task.id,sub=st.submissions?.[key],isGraded=marked(sub);
      const extra=extension(st,k,task.id,now);
      const status=!sub?(issued(st,k,task.id)?'missing':'planned'):!isGraded?'pending':sub.score.feedback?.trim()?'feedback':'scored';
      const assignment=reviewFor(st,student,task.id,sub);
      const ref=identity(learner,task.id);
      const token=version([ref,task,student.name,student.tail,student.group,attempt(sub),sub?.score,extra,assignment,status]);
      rows.push({ref,token,key,person:k,task:task.id,name:student.name,tail:student.tail,group:student.group,
        status,at:sub?.at,files:sub?.files?.length||0,points:sub?.score?.total??null,max:sub?.score?.max,
        feedback:sub?.score?.feedback?.slice(0,360),gradedBy:sub?.score?.by?.name,
        extension:extra,assignment,mine:!!assignment&&assignment.to.id===me.id});
    }
  }
  return {tasks,rows,team,canAssign,me,closed:!!st.closure,open:!!st.config?.hwOpen,review:st.config?.reviewEnabled!==false,
    revision:version([rows.map(x=>x.token),team,canAssign,st.closure?.id,st.config?.hwOpen,st.config?.reviewEnabled])};
}
export function changeWork(st,desk,body){
  const {action,selected,until}=body;
  const reason=Rules.text(body.reason);
  const assigning=['assign','unassign'].includes(action);
  requireValid(assigning||['extend','cancel'].includes(action),'请选择收件或复核操作');
  if(assigning)requireValid(desk.canAssign,'请由场次负责人分派评审',403);
  const to=desk.team.find(x=>x.id===body.to);
  if(action==='assign')requireValid(to,'请在本场负责人与助教中选择评阅人',409);
  if(action==='extend'){
    requireValid(reason,'请说明补交或重做要求');
    requireValid(typeof until==='string'&&Date.parse(until)>Date.now(),'请选择未来的截止时间');
  }
  requireValid(reason.length<=500,'说明最多 500 字');
  const chosen=new Set(Array.isArray(selected)?selected:[]);
  requireValid(chosen.size&&chosen.size<=500,'一次选择 1 至 500 份作业');
  const targets=desk.rows.filter(x=>chosen.has(x.token));
  requireValid(targets.length===chosen.size,'收件、分派或成绩已变化，请重新核对所选学员',409);
  const handoffs={...st.handoffs},students={...st.students},log=[...st.workEvents||[]];
  const opened=new Set(st.config?.openedTasks||[]);
  const at=new Date().toISOString(),by=desk.me;
  for(const r of targets){
    const student={...students[r.person]};
    student.learnerId??=randomUUID();
    students[r.person]=student;
    const ref=identity(student.learnerId,r.task),s=st.submissions?.[r.key];
    const next={...handoffs[ref]},entry={at,by,action,reason,attempt:attempt(s),task:r.task,learner:student.learnerId};
    if(action==='extend'){
      entry.until=new Date(until).toISOString();
      next.extension=entry;opened.add(r.task);
    }else if(action==='cancel'){
      requireValid(r.extension,'已有补交许可到期或已使用，请重新选择',409);
      delete next.extension;
    }else if(action==='assign'){
      requireValid(s,'只能分派已收件的作业');
      entry.to=to;entry.prior=version(s.score||null);entry.recheck=marked(s);
      next.assignment=entry;
    }else{
      requireValid(r.assignment,'评审已完成或分派已取消',409);
      delete next.assignment;
    }
    handoffs[ref]=next;
    log.push(entry);
  }
  return {students,handoffs,workEvents:log,config:{...st.config,openedTasks:[...opened]}};
}

export function closeHandoff(st,learner,task,sub,by=null){
  const ref=identity(learner,task),pending=st.handoffs?.[ref];
  if(!pending)return {};
  const handoffs={...st.handoffs},next={...pending},events=[];
  const at=new Date().toISOString();
  if(!by&&pending.extension){
    events.push({at,task,learner,action:'received',attempt:attempt(sub)});
    delete next.extension;
  }
  if(pending.assignment){
    events.push({at,task,learner,action:by?'reviewed':'superseded',by,attempt:attempt(sub)});
    delete next.assignment;
  }
  if(!events.length)return {};
  if(next.extension||next.assignment)handoffs[ref]=next;
  else delete handoffs[ref];
  return {handoffs,workEvents:[...st.workEvents||[],...events]};
}

// Keep search text (including names) out of request URLs and access logs.
// A poll compares just this page, so unrelated changes don't resend the roster.
export function queuePage(desk,request={}){
  const {rows,...info}=desk;
  const size=48;
  const {query='',filter='all',task='',known}=request;
  requireValid(typeof query==='string'&&query.length<=128,'请缩短搜索词');
  const needle=query.trim().toLowerCase();
  const names=new Map(desk.tasks.map(t=>[t.id,t.title]));
  const matches=rows.filter(r=>{
    if(task&&task!==r.task)return false;
    if(needle&&![r.name,r.tail,r.group,names.get(r.task),r.assignment?.to?.name].join(' ').toLowerCase().includes(needle))return false;
    switch(filter){
      case 'all':return true;
      case 'mine':return r.mine;
      case 'extended':return !!r.extension;
      case 'sent':return !['planned','missing'].includes(r.status);
      case 'assigned':return !!r.assignment;
      default:return filter===r.status;
    }
  });
  const total=matches.length,pages=Math.max(1,Math.ceil(total/size));
  const page=Math.max(1,Math.min(pages,Number.isInteger(request.page)?request.page:1));
  const list=matches.slice((page-1)*size,page*size);
  // The whole-class revision stays on the full API and in closure checks.
  delete info.revision;
  const revision=version([info,list,total,page,query,filter,task,rows.length]);
  if(known===revision)return {revision,unchanged:true};
  return {...info,rows:list,revision,total,page,pages,size,unfiltered:rows.length};
}
