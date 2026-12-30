// Apply one saved section at a time. Source identity survives reordering.
// A preview binds both content and the exact set of affected classroom records.
import {randomUUID} from 'node:crypto';
import {version,prepareTasks,taskContent,taskVersion,checkVersion,requireValid,prepareBank,bankVersion} from './assessment.mjs';
import R from './assessment-rules.js';

const {rows,text,taskList}=R, allowed=/^[a-z0-9_-]{1,96}$/i;
const unique=items=>{
  requireValid(new Set(items.map(i=>i.sourceKey)).size===items.length,'课程包条目编号重复，请删除重复编号后保存');
  return items;
};
function identity(item,index,type,writing){
  return allowed.test(item?.sourceKey||'')?item.sourceKey:writing?randomUUID():'prior-'+type+'-'+(index+1);
}
export function packageWorks(items,writing=false){
  requireValid(Array.isArray(items)&&items.length<=6,'课程包的作业清单应为最多 6 项的数组');
  const normalized=items.map((raw,i)=>{
    requireValid(raw&&typeof raw==='object','请填写第 '+(i+1)+' 份作业');
    const absent=!raw.rubric||Array.isArray(raw.rubric)&&!raw.rubric.length;
    if(!absent)requireValid(Array.isArray(raw.rubric)&&raw.rubric.every(x=>x&&typeof x==='object'),'请核对评分标准');
    const task=R.templateTask(raw);
    if(writing){
      const error=R.taskIssue(task);
      requireValid(!error,'作业 '+(i+1)+' · '+error);
    }
    return {...task,sourceKey:identity(raw,i,'task',writing),needsConfirmation:absent||raw.needsConfirmation===true};
  });
  if(writing)requireValid(new Set(normalized.map(x=>x.title)).size===items.length,'作业标题重复');
  return unique(normalized);
}
export function packageQuestions(input,writing=false){
  if(writing){
    requireValid(input&&typeof input==='object'&&!Array.isArray(input)&&Object.keys(input).every(t=>R.types.includes(t)&&Array.isArray(input[t])),'请用标准题库格式');
    if(rows(input).length)prepareBank({},{action:'replace',bank:input});
  }
  const bank=R.byType(t=>(input?.[t]||[]).map((raw,i)=>{
    const sourceKey=identity(raw,i,t,writing);
    const q=writing?R.question({...raw,type:t}):raw;
    return {...q,sourceKey};
  }));
  unique(rows(bank));
  return bank;
}
export function packageMaterials(items,writing=false){
  requireValid(Array.isArray(items)&&items.length<=100,'素材清单应为最多 100 项的数组');
  return unique(items.map((item,i)=>{
    const title=text(item?.title),content=text(item?.content);
    if(writing)requireValid(title&&title.length<=100&&content.length<=200000,'请核对素材名称和正文长度');
    return {sourceKey:identity(item,i,'material',writing),title,content};
  }));
}

function fingerprint(type,x){
  if(type==='homework')return version(taskContent(x));
  if(type==='quiz'){
    const q=R.question(x);
    // IDs and spreadsheet locations are provenance, not new questions.
    delete q.sourceId;delete q.source;delete q.keepVariant;
    return version(q);
  }
  return x.digest;
}
function list(st,meta,type){
  if(type==='homework')return taskList(st);
  if(type==='quiz')return rows(st.quiz?.bank);
  return meta.files||[];
}
const title=(type,x)=>type==='quiz'?x.q:x.title||x.name;
const short=(type,x)=>type==='homework'?x.rubric.map(c=>c.t+' '+c.pts+' 分').join(' · '):
  type==='quiz'?[R.names[x.type],...(x.options||[]),'答案 '+(x.ref||x.answer),x.explanation].filter(Boolean).join(' · '):
  x.size+' 字节';
const published=(type,x)=>['materials','course'].includes(type)&&(x.released!==false||x.projectable!==false);

export function compareSection(st,meta,source){
  const {type,pkg,items,sourceRevision}=source;
  requireValid(items.length,'课程包这一栏还没有内容');
  const current=list(st,meta,type);
  const addressed=new Set(),isWork=type==='homework',quiz=type==='quiz';
  const stats=new Map();
  if(isWork)for(const key of Object.keys(st.submissions||{})){
    const task=key.split('||')[1];stats.set(task,(stats.get(task)||0)+1);
  }
  const fromHere=x=>x.origin?.pkg===pkg&&x.origin.type===type;
  const byKey=new Map(current.map((x,i)=>[fromHere(x)?x.origin.key:null,i]));
  const byContent=new Map(current.map((x,i)=>[fingerprint(type,x),i]));
  const byTitle=new Map(current.map((x,i)=>[title(type,x),i]));
  const changes=items.map((x,i)=>{
    const digest=fingerprint(type,x);
    const origin={pkg,type,key:x.sourceKey,digest,revision:sourceRevision,title:source.title};
    const related=byKey.get(x.sourceKey);
    const equal=byContent.get(digest);
    const sameName=(isWork||quiz)?byTitle.get(title(type,x)):undefined;
    const candidate=related??equal??sameName;
    const j=candidate!=null&&!addressed.has(candidate)?candidate:-1;
    const prior=current[j],previous=prior&&fingerprint(type,prior);
    if(prior)addressed.add(j);
    const status=!prior?'add':digest===previous?'same':related!==j||previous!==prior.origin?.digest?'conflict':'update';
    const fields=isWork&&prior?['标题','学习目标','内部参考','任务场景','交付物','验收标准','任务要求','评分维度与给分依据']
      .filter((_,n)=>version(taskContent(x)[n])!==version(taskContent(prior)[n])).join('、'):'';
    return {index:i,j,origin,prior,item:x,status,entry:{fields:fields?'变更项　'+fields:'',key:origin.key,label:title(type,x),detail:short(type,x),
      status,prev:prior?title(type,prior)+' · '+short(type,prior):'',affected:stats.get(prior?.id)||0,
      needsConfirmation:!!x.needsConfirmation,public:!!prior&&published(type,prior)}};
  });
  const removed=current.map((x,j)=>({x,j})).filter(({x,j})=>!addressed.has(j)&&(isWork||quiz||fromHere(x)));
  const q=st.quiz||{};
  const active=quiz&&!!q.paper?.active,pending=quiz?Object.values(q.answers||{}).filter(x=>x.pending).length:0;
  const open=isWork&&!!st.config?.hwOpen;
  const revision=version([type,pkg,isWork?[taskVersion(st),Array.from(stats)]:quiz?[bankVersion(st),q.plan?.id,q.config]:
    [meta.files,st.config?.courseFile],open,active,pending]);
  const preview={revision,sourceRevision,active,pending,open,count:current.length,
    changes:changes.map(x=>x.entry),removed:removed.map(({x})=>({label:title(type,x),affected:stats.get(x.id)||0,public:published(type,x)}))};
  return {preview,changes,current,removed};
}

export function actions(st,meta,source,b){
  const {preview,changes,current,removed}=compareSection(st,meta,source);
  const {type}=source;
  checkVersion(b.revision,preview.revision,true);
  checkVersion(b.sourceRevision,source.sourceRevision,true);
  requireValid(['merge','replace'].includes(b.mode),'请选择比较更新或整套替换');
  const replace=b.mode==='replace';
  const chosen=new Set(Array.isArray(b.selected)?b.selected:[]);
  const selected=changes.filter(c=>chosen.has(c.origin.key));
  requireValid(selected.length===chosen.size&&chosen.size,'请选择有效的条目');
  requireValid(!replace||selected.length===changes.length,'整套替换需要选择全部条目');
  const edited=selected.filter(c=>c.status!=='same');
  const deleted=replace?removed:[];
  const writes=edited.length+deleted.length;
  const applied=selected.map(x=>x.origin.key);
  if(!writes)return {writes,applied};
  requireValid(!preview.active&&!preview.pending,'请先结束并完成本轮阅卷，再修改题库',409);
  requireValid(!preview.open,'作业正在收件。请先关闭提交，再应用并核对新要求',409);
  requireValid(!edited.some(c=>c.status==='conflict')||b.confirmConflicts===true,'有本场修改或同名内容，须确认覆盖');
  requireValid(!edited.some(c=>c.item.needsConfirmation)||b.confirmRubrics===true,'请先核准作业的建议分配');
  const changed=new Map(edited.filter(x=>x.prior).map(x=>[x.j,x]));
  const added=edited.filter(x=>!x.prior);
  const order=replace?selected:current.map((prior,j)=>changed.get(j)||{prior,status:'same'}).concat(added);
  if(type==='homework'){
    const tasks=order.map(c=>c.status==='same'?c.prior:{...R.templateTask(c.item),id:c.prior?.id});
    const patch=prepareTasks(st,{tasks});
    order.forEach((c,i)=>{if(c.status!=='same')patch.tasks[i].origin=c.origin;});
    return {writes,applied,patch};
  }
  if(type==='quiz'){
    const bank=R.empty();
    for(const c of order){
      if(c.status==='same'){bank[c.prior.type].push(c.prior);continue;}
      const q=R.question(c.item);
      bank[q.type].push({...q,id:q.type+'-'+randomUUID(),origin:c.origin});
    }
    // Verify the entire bank, but retain the IDs of untouched questions.
    prepareBank(st,{action:'replace',bank});
    return {writes,applied,patch:{quiz:{...st.quiz,bank}}};
  }
  const retired=[...edited.filter(c=>c.prior).map(c=>c.prior),...deleted.map(c=>c.x)];
  const at=new Date().toISOString(),retiring=new Set(retired.map(x=>x.stored));
  requireValid(!retiring.has(st.config?.courseFile),'课件正在使用，请先结束投影或切换课件',409);
  const copies=edited.map(c=>{
    const {name,body,ext,digest}=c.item;
    requireValid(body?.length,'素材正文为空，请先补齐');
    const stored=randomUUID()+'.'+ext;
    return {body,file:{stored,name,size:body.length,type:ext,source:type==='course'?'course':'material',origin:c.origin,
      at,batch:0,projectable:false,released:false,digest,assetId:c.prior?.assetId||version([source.pkg,type,c.origin.key])}};
  });
  const files=[...current.filter(x=>!retiring.has(x.stored)),...copies.map(x=>x.file)];
  const retiredFiles=[...(meta.retiredFiles||[]),...retired.map(x=>({...x,removedAt:at}))];
  return {writes,applied,meta:{...meta,files,retiredFiles},copies};
}
