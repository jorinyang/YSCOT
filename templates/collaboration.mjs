// Room-only handoffs. No records or roster summaries are embedded in the public guide.
import {randomUUID} from 'node:crypto';
import {checkVersion,requireValid,version} from './assessment.mjs';
import Rules from './assessment-rules.js';
import Guide from './flow-data.js';
import {activity as liveState} from './workshop.mjs';
import {materials} from './integrity.mjs';

const topics={
  overview:['prepare','projection','roster','tasks','returns','finish'],
  prepare:['prepare','entries','decks','projection','remote','roster'],
  live:['roster','groups','act','poll','projection','assets'],
  homework:['tasks','openWork','missingWork','receivedWork','markWork','feedback'],
  exam:['bank','draft','plan','missingExam','receivedExam','markExam'],
  model:['model','tasks','draft','bank','markWork','feedback'],
  package:['source','model','decks','applied','plan','projection'],
  report:['stop','markWork','markExam','feedback','finish','past'],
  recovery:['team','prepare','roster','past','corrections','export']
};
const leadOnly=new Set(['prepare','team','decks','source','applied','model','export','finish']);
const identity=p=>p.name+'|'+p.tail;
const taskLabel=(desk,row)=>desk.tasks.find(t=>t.id===row.task)?.title||row.task;
export function rosterPreview(value,students){
  const lines=String(value||'').split(/\r?\n/),seen=new Set(),rows=[],errors=[];
  requireValid(lines.length<5002,'一次最多核对 5000 行名单');
  for(const [i,line] of lines.entries()){
    if(!line.trim())continue;
    if(!rows.length&&/^姓名[,\t，\s]+(?:手机)?尾号/.test(line.trim()))continue;
    const m=line.trim().match(/^(.+?)[,\t，\s]+(\d{4})$/);
    if(!m||m[1].trim().length<2||m[1].trim().length>20||/[|,\t，]/.test(m[1])){
      errors.push('第 '+(i+1)+' 行请填写姓名与四位尾号');continue;
    }
    const person={name:m[1].trim(),tail:m[2]},k=identity(person);
    if(seen.has(k)){errors.push('第 '+(i+1)+' 行与已有姓名和尾号重复');continue;}
    rows.push(person);seen.add(k);
  }
  requireValid(rows.length||errors.length,'请输入应到名单');
  return {rows,errors,present:rows.filter(p=>students[identity(p)]).length,version:version(rows)};
}

function queues(st,desk){
  const answers=st.quiz?.answers||{},paper=st.quiz?.paper,audience=st.quiz?.audience;
  const q={signed:[],absent:[],notGrouped:[],unvoted:[],quizMissing:[],quizReceived:[],quizPending:[],
    quizGraded:[],workMissing:[],workReceived:[],workPending:[],feedback:[],noFeedback:[],extended:[],assigned:[],mine:[]};
  for(const [k,s] of Object.entries(st.students||{})){
    const p={name:s.name,tail:s.tail,group:s.group};
    q.signed.push(p);
    if(!s.group&&st.config?.groupsEnabled!==false)q.notGrouped.push(p);
    if(st.poll?.active&&st.poll.votes?.[k]===undefined)q.unvoted.push(p);
    if(!paper)continue;
    const a=answers[k];
    if(!a){
      // A member joining after the close was never allocated this round.
      if(!audience||audience[k])q.quizMissing.push({...p,info:audience?.[k]?.openedAt?'已打开试卷':'未交卷'});
      continue;
    }
    const entry={...p,info:a.pending?'待阅卷':'已评阅',ref:version([paper.id||paper.at,k])};
    q.quizReceived.push(entry);
    q[a.pending?'quizPending':'quizGraded'].push(entry);
  }
  for(const p of st.expectedRoster?.rows||[])if(!st.students[identity(p)])q.absent.push(p);
  for(const row of desk.rows){
    const p={name:row.name,tail:row.tail,group:row.group,info:taskLabel(desk,row),ref:row.ref};
    if(row.extension)q.extended.push(p);
    if(row.assignment){
      const handoff={...p,info:p.info+' · '+row.assignment.to.name+(row.assignment.recheck?'复核':'初评')};
      q.assigned.push(handoff);
      if(row.mine)q.mine.push(handoff);
    }
    if(row.status==='planned')continue;
    if(row.status==='missing'){q.workMissing.push(p);continue;}
    q.workReceived.push(p);
    q[row.status==='pending'?'workPending':row.status==='feedback'?'feedback':'noFeedback'].push(p);
  }
  return q;
}

function conditions(st,meta,desk,counts,model,plan){
  const live=liveState(st),q=st.quiz||{},paper=q.paper;
  const assets=materials(st,meta),hasTask=desk.tasks.length;
  const bank=Rules.sum(Object.values(Rules.counts(q.bank)));
  const points=paper?Rules.sum((paper.questions||[]).map(x=>x.score)):0;
  const uploaded=(meta.files||[]).filter(f=>f.projectable!==false&&/\.(pptx?|html?)$/i.test(f.name)).length;
  const current=assets.open?assets.items.filter(f=>f.released).length:0;
  const counted=counts.quizReceived+counts.quizMissing;
  const published=paper&&paper.published!==false;
  const heldRounds=(st.history?.quizzes||[]).filter(x=>x.published===false&&!st.supplements?.[x.id]?.releasedAt&&
    (x.answered||Object.keys(x.answers||{}).length)).length+
    Number(paper?.published===false&&counts.quizReceived>0);
  const hold=[];
  const blocker=(why,step,list)=>{if(why)hold.push({why,step,list});};
  if(paper?.active)blocker('请先收卷','exam/4','quizMissing');
  if(live.collecting)blocker('全班仍可提交作业','homework/2','workMissing');
  if(live.live.some(x=>x!=='考试'))blocker('请先结束'+live.live.filter(x=>x!=='考试').join('、'),'live/3');
  if(live.clock==='paused')blocker('课堂计时仍在暂停','live/6');
  if(live.grading)blocker(live.grading+' 份作业待评（含往期）','homework/5','workPending');
  if(live.reviewing)blocker(live.reviewing+' 份答卷待阅','exam/6','quizPending');
  if(counts.extended)blocker(counts.extended+' 份作业仍在补交期','homework/4','extended');
  if(counts.assigned)blocker(counts.assigned+' 份作业分派尚未完成','homework/5','assigned');
  if(live.corrections)blocker(live.corrections+' 条核分请求未答复','recovery/5');
  const examPhase=!paper?'尚未发卷':paper.active?'考试中':!published?'成绩待公布':'已收卷';
  const noWork=hasTask?'':'尚未布置当前任务';
  const noQuiz=paper?'':'尚未发卷';
  const notes={
    prepare:[meta.project||meta.title||'本场已建立',!meta.date?'场次尚未排期':''],
    projection:[uploaded+' 份可投影',!uploaded?'当前没有可投影课件，可使用数据大屏':''],
    roster:[counts.signed+' 人签到',counts.absent?counts.absent+' 人应到未签到':'','signed'],
    tasks:[hasTask+' 项当前任务',noWork,'workReceived'],
    returns:[counts.quizReceived+' 份答卷 · '+counts.workReceived+' 份作业',live.pending?'共 '+live.pending+' 项待评阅或回复':'','quizReceived'],
    finish:[st.closure?'负责人已确认结束':hold.length+' 项待办',hold[0]?.why||'','feedback'],
    entries:['4 个课堂入口',counts.signed?'':'尚无人签到','signed'],
    remote:[live.live.length+' 项进行中',live.live.join('、')],
    decks:[(meta.files||[]).length+' 份文件',!uploaded?'请核对课件的投影范围':''],
    groups:[st.config?.groupsEnabled===false?'分组已关':counts.notGrouped+' 人未分组',counts.notGrouped?'有学员尚未抽签':'','notGrouped'],
    act:[live.live.join('、')||'等待互动',counts.signed?'':'需要先有学员签到','signed'],
    poll:[Object.keys(st.poll?.votes||{}).length+' 人已投票',st.poll?.active?counts.unvoted+' 人未投票':'当前没有开放投票','unvoted'],
    assets:[current+' 份可领取',assets.open?'':'未开启学员领取'],
    openWork:[live.collecting?'全班收件中':'全班提交已关',noWork||(!live.collecting&&counts.extended?counts.extended+' 份仍可定向补交':''),'workMissing'],
    missingWork:[counts.workMissing+' 份已发未交',noWork||(!live.collecting&&counts.workMissing?'如需补交，按任务指定学员与期限':''),'workMissing'],
    receivedWork:[counts.workReceived+' 份已收件',noWork,'workReceived'],
    markWork:[live.grading+' 份待评',!desk.review?'评审已关闭':live.grading>counts.workPending?'还有往期任务，请切换到全部轮次':'','workPending'],
    feedback:[counts.feedback+' 份有评语',counts.noFeedback?counts.noFeedback+' 份已评作业尚无评语':'','feedback'],
    bank:[bank+' 道在库',bank?'':'题库为空，请先录题、导入或生成候选题'],
    draft:[bank+' 道已入库',model.hasKey?'':'模型未配置，可手工录题'],
    plan:[paper?(paper.questions||[]).length+' 题 · '+points+' 分':plan&&!plan.stale?'已有待发卷':'尚未发卷',!bank?'请先备题':!paper&&(!plan||plan.stale)?'请核对待发卷版本与分值':''],
    missingExam:[counts.quizReceived+' / '+counted+' 已交卷',noQuiz||(counts.quizMissing?counts.quizMissing+' 人已签到未交卷':''),'quizMissing'],
    receivedExam:[counts.quizGraded+' 份已评',noQuiz||examPhase,'quizGraded'],
    markExam:[counts.quizPending+' 份待阅',noQuiz||(!published?'成绩未公布':counts.quizPending?'请逐份确认简答题':''),'quizPending'],
    model:[model.hasKey?'已配置模型':'未配置',!model.hasKey?'可以先手工处理，再由负责人配置模型':''],
    source:[(meta.applications||[]).length+' 次应用',meta.packageId?'':'尚未引用课程包，可独立备课'],
    applied:[(meta.applications||[]).length+' 次应用',!meta.packageId?'尚未引用课程包':''],
    stop:[examPhase,live.collecting?'仍在收作业':paper?.active?'仍在收卷':'','quizMissing'],
    past:[(st.history?.quizzes||[]).length+' 轮历史考试',live.corrections?live.corrections+' 条核分请求未回复':''],
    team:[desk.team.length+' 名教学成员',desk.team.length<2?'本场暂无助教':''],
    corrections:[live.corrections+' 条待回复',live.corrections?'请核对原始记录后答复学员':''],
    export:[counts.signed+' 人课堂记录',hold.length?'部分记录可能还会变化':'','signed']
  };
  return {notes,hold,examPhase,live,heldRounds,hasExam:!!paper,hasRoster:!!st.expectedRoster?.rows?.length,
    taskCount:hasTask,totalGrading:live.grading,expected:st.expectedRoster?.rows?.length||0};
}

export function dashboard(st,meta,desk,model,plan,room){
  const lists=queues(st,desk);
  const counts=Object.fromEntries(Object.entries(lists).map(([k,v])=>[k,v.length]));
  const {notes,hold,live,...stats}=conditions(st,meta,desk,counts,model,plan);
  const manager=desk.canAssign,me=desk.me,steps={},todo=[];
  const events=st.collaborationEvents||[];
  const current=st.stepWork||{};
  for(const story of Guide.stories){
    story.steps.forEach((step,index)=>{
      const key=story.id+'/'+(index+1),topic=topics[story.id][index];
      const [count,reason='',list='']=notes[topic];
      const record=current[key];
      const privateStep=leadOnly.has(topic);
      const assigned=record?.to,done=!!record?.done;
      const mine=assigned?.id===me.id;
      const eligible=manager||!privateStep&&(!assigned||mine);
      const permitted=!st.closure&&eligible;
      const who=assigned?.name||(privateStep?'场次负责人':'讲师或助教');
      const result={key,topic,title:step.title,who,mine,done,reason,count,list,
        permitted,privateStep,assigned:!!assigned,by:record?.by?.name,at:record?.at,
        note:eligible?record?.note:undefined,last:record?.done?.name,
        revision:version([key,record,count,reason,st.closure?.id,desk.team])};
      steps[key]=result;
      if(!done&&assigned&&eligible)todo.push(key);
    });
  }
  const incomplete=Object.keys(current).filter(k=>current[k].to&&!current[k].done);
  if(incomplete.length)hold.push({why:incomplete.length+' 个步骤尚未确认交接',step:incomplete[0]});
  if(!st.closure&&steps['overview/6'])steps['overview/6'].count=hold.length+' 项待办';
  const closure=st.closure||null;
  const rosterVersion=version([st.expectedRoster||null,Object.keys(st.students||{})]);
  const revision=version([room,counts,hold,closure,desk.revision,rosterVersion,stats.heldRounds,
    st.quiz?.paper?.id||st.quiz?.paper?.at,st.quiz?.answers,current,st.reviewEvents?.length,st.corrections?.length]);
  return {room,title:meta.title||'课堂 '+room,manager,me,team:desk.team,closure,revision,rosterVersion,stats,
    counts,lists,steps,todo,live:live.live,blockers:hold,events:events.filter(x=>manager||x.by?.id===me.id||x.to?.id===me.id||
       x.action==='finish'||x.action==='reopen').slice(-30).reverse()};
}
const protect=()=>requireValid(false,'请由本场负责人处理',403);
export function change(st,d,b){
  const {action,step}=b,at=new Date().toISOString(),by=d.me;
  const note=Rules.text(b.note);
  requireValid(note.length<=500,'交接说明最多 500 字');
  const patch={updatedAt:at},event={id:randomUUID(),at,by,action,note};
  if(st.closure&&action!=='reopen')requireValid(false,'本场已结束，请先由负责人重新开启',409);
  if(['finish','reopen'].includes(action)){
    if(!d.manager)protect();
    checkVersion(b.revision,d.revision,true);
    requireValid(b.confirm===d.room,'请核对要处理的场次码');
    if(action==='finish'){
      requireValid(!d.blockers.length,'仍有待处理事项，请逐项核对后再结束本场',409);
      requireValid(!d.counts.quizMissing&&!d.counts.workMissing&&!d.counts.absent||note,
        '还有未提交或未签到的记录，请填写处理说明');
      requireValid(!d.stats.heldRounds||note,'还有未公布的成绩，请先公布或说明保留原因');
      event.counts=d.counts;
      event.heldRounds=d.stats.heldRounds;
      patch.closure=event;
    }else{
      requireValid(st.closure,'本场尚未结束',409);
      requireValid(note,'请说明重新开启的原因');
      event.reopens=st.closure.id;
      patch.closure=null;
    }
  }else if(action==='roster'||action==='clearRoster'){
    if(!d.manager)protect();
    checkVersion(b.revision,d.rosterVersion,true);
    const preview=action==='roster'?rosterPreview(b.text,st.students):null;
    if(preview){
      checkVersion(b.preview,preview.version,true);
      requireValid(!preview.errors.length,'请先处理名单中有问题的行');
    }
    event.count=preview?.rows.length||0;
    // No enrollment, group or score is written by importing a roster.
    patch.expectedRoster=preview?{at,by,rows:preview.rows}:null;
  }else{
    const s=Object.hasOwn(d.steps,step)&&d.steps[step];
    requireValid(s,'请指定有效的协作步骤');
    requireValid(s.permitted,'此项请由当前接手人或场次负责人处理',403);
    checkVersion(b.revision,s.revision,true);
    const previous=st.stepWork?.[step];
    const work={...st.stepWork};
    event.step=step;event.title=s.title;event.count=s.count;
    if(action==='assign'||action==='claim'){
      if(action==='assign'&&!d.manager)protect();
      const to=action==='claim'?by:d.team.find(t=>t.id===b.to);
      requireValid(to&&(!s.privateStep||to.role!=='助教'),'请指定能接手此项的本场成员');
      requireValid(!s.done,'请先重新打开该步骤',409);
      requireValid(action!=='claim'||!previous?.to,'步骤已被接手，请刷新',409);
      event.to=to;work[step]=event;
    }else if(action==='complete'){
      requireValid(!s.done,'此步骤已处理',409);
      // A human handoff never changes the underlying pedagogical counts.
      event.to=previous?.to||by;
      event.done=by;
      work[step]=event;
    }else if(action==='release'||action==='resume'){
      requireValid(previous&&(action==='resume'?s.done:!s.done),'步骤已变化，请刷新核对',409);
      event.to=previous.to;
      if(action==='resume')work[step]={...event,done:null};
      else delete work[step];
    }else requireValid(false,'请选择接手、转交或确认');
    patch.stepWork=work;
  }
  patch.collaborationEvents=[...st.collaborationEvents||[],event];
  return patch;
}

// Ending a session is reversible. Keep reports, prior records, model settings,
// correction requests, staff access changes and all original material available.
const closedReads=new Set(['/api/admin/workbench/page','/api/admin/collaboration','/api/admin/history/quiz','/api/admin/history/submission',
  '/api/admin/quiz/student','/api/admin/quiz/insights','/api/admin/homework/excerpt',
  '/api/admin/model','/api/admin/learning','/api/admin/team']);
export function locks(path){
  if(path.startsWith('/api/admin/'))return !closedReads.has(path);
  return ['/api/draw','/api/vote','/api/buzz','/api/quiz/open','/api/quiz/submit','/api/homework','/api/upload',
    '/api/room/upload','/api/room/library','/api/room/deletefile','/api/room/renamefile','/api/screen/perf',
    '/api/screen/tab'].includes(path)||path.startsWith('/api/generate/apply-');
}
