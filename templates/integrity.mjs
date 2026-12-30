// Shared classroom transitions. Every check runs again on the server at the time of the change.
import { version, requireValid, checkVersion } from './assessment.mjs';

export function pollRound(poll) {
  // Rooms already open during deployment have no stored round ID.
  return poll?.roundId || version([poll?.startedAt,poll?.question,poll?.options]);
}

export function cleanupImpact(st,scope,key='',files=[]) {
  const one=scope==='student', exam=scope==='exam';
  requireValid(['student','roster','reset','exam','room'].includes(scope),'请选择清理范围');
  requireValid(!one||st.students?.[key],'该学员已不在名单中',409);
  const answers=Object.entries(st.quiz?.answers||{}).filter(([k])=>!one||k===key);
  const work=exam?[]:Object.entries(st.submissions||{}).filter(([k])=>!one||k.startsWith(key+'||'));
  const x={
    scope, students:one?1:exam?0:Object.keys(st.students||{}).length,
    exams:answers.length, pending:answers.filter(([,a])=>a.pending).length,
    work:work.length, ungraded:work.filter(([,s])=>s.score?.total==null).length,
    active:!!st.quiz?.paper?.active, receiving:!!st.config?.hwOpen, releasing:!!st.config?.materialOpen,
    scores:Object.values(st.groups||{}).filter(g=>g.perf).length,
    materials:[...files,...(st.materials||[])].filter(visible).length
  };
  x.blockers=[];
  if(x.active)x.blockers.push('请先收卷');
  if(x.pending)x.blockers.push(x.pending+' 份待阅卷，请先完成复核');
  if(x.ungraded)x.blockers.push(x.ungraded+' 份作业待评，请先完成评审');
  const people=one?[[key,st.students[key]]]:Object.entries(st.students||{});
  if(!exam){
    const ids=new Set(people.map(([,p])=>p.learnerId).filter(Boolean));
    const corrections=(st.corrections||[]).filter(x=>!x.answeredAt&&ids.has(x.learnerId));
    const waiting=Object.values(st.handoffs||{}).filter(x=>x.assignment&&ids.has(x.assignment.learner));
    const late=Object.values(st.handoffs||{}).filter(x=>x.extension&&ids.has(x.extension.learner)&&Date.parse(x.extension.until)>Date.now());
    if(corrections.length)x.blockers.push(corrections.length+' 条核分请求尚未回复');
    if(waiting.length)x.blockers.push(waiting.length+' 项分派待复核，请先处理或撤回分派');
    if(late.length)x.blockers.push(late.length+' 份作业仍可补交，请先核对截止时间或取消补交');
  }
  x.revision=version([x,key,people,st.quiz?.paper?.id||st.quiz?.paper?.at,answers,work.map(([id,s])=>[id,s.id,s.at,s.score?.at]),
    exam?st.quiz?.bank:one?null:[st.groups,st.poll,files,st.materials,st.tasks,st.closure]]);
  return x;
}
export function guardCleanup(st,scope,b,files) {
  const impact=cleanupImpact(st,scope,b.key,files);
  requireValid(!impact.blockers.length,impact.blockers.join('。'),409);
  checkVersion(b.impactRevision,impact.revision,true);
  return impact;
}
export function closeActivities(st) {
  st.config={...st.config,hwOpen:false,materialOpen:false,workshopOpen:false,activeCard:'',screenView:'data',screenDataTab:'base'};
  st.timer={running:false,status:'idle',duration:0,endAt:0,remaining:0};
  st.buzz={enabled:false,running:false,winner:'',winnerKey:'',round:Date.now(),at:'',counts:{}};
  st.roll={active:false,key:'',name:'',round:0,at:0};
  st.poll={active:false,question:'',options:[],votes:{},startedAt:''};
  for(const g of Object.values(st.groups||{}))g.perf=0;
}
export const visible = f=>f.released!==false;
export function materials(st,meta={}) {
  const files=(meta.files||[]).map(f=>({id:f.stored,name:f.name,type:f.type,source:f.source||'legacy',origin:f.origin?.title||f.referencedFrom?.title||'',projectable:f.projectable!==false,
    released:visible(f),verify:visible(f)&&!f.releasedAt&&!f.batch,batch:f.batch||0}));
  const links=(st.materials||[]).map(f=>({id:f.id,name:f.name,type:'link',source:'link',origin:f.referencedFrom?.title||'',url:f.url,
    released:visible(f),verify:visible(f)&&!f.releasedAt,batch:f.batch||0}));
  const items=[...files,...links],open=!!st.config?.materialOpen;
  return {items,open,revision:version([items,open])};
}
export function releasePlan(st,meta,b) {
  const list=materials(st,meta);
  checkVersion(b.revision,list.revision);
  const selected=new Set((Array.isArray(b.stored)?b.stored:[]).map(String));
  const activate=b.open===true,release=b.released===true;
  requireValid(selected.size||activate,'请选择素材');
  const changed=list.items.filter(f=>selected.has(f.id));
  requireValid(changed.length===selected.size,'所选素材已变化，请刷新后重新确认',409);
  const final=list.items.filter(f=>selected.has(f.id)?release:f.released);
  const batch=Number(st.config?.materialBatch||0)+(release&&changed.length?1:0);
  return {selected,changed,final,batch,release,open:activate||release||list.open,revision:list.revision};
}
