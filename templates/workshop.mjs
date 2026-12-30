import {randomUUID} from 'node:crypto';
import Clock from './lesson-clock.js';
import {requireValid,checkVersion} from './assessment.mjs';

const examples=[
 {t:'T1 活动策划方案',p:'20 分',inp:'需求要点 + 往期方案',act:'框架生成 / 内容填充 / 风险审查',out:'可送审方案',ok:'六要素齐全、可执行',files:[['T1 任务简报','t1-brief.md']]},
 {t:'T2 表格协作',p:'20 分',inp:'报名表 / 对账表等原始表',act:'清洗 / 校验 / 统计 / 透视',out:'干净数据 + 汇总表',ok:'数值可复核',files:[['T2 报名表示例','t2-sample.csv'],['T2 规则卡','t2-rules.md']]},
 {t:'T3 汇报与推介 PPT',p:'15 分',inp:'素材包（《目标剧目》等）',act:'结构生成 / 文案精炼 / 排版',out:'成稿 PPT',ok:'叙事线清晰、可直接讲',files:[['T3 素材包','t3-pack.md']]},
 {t:'T4 对外宣传',p:'10 分 + 加分',inp:'活动素材 + 参考片',act:'选题 / 脚本 / 分镜 /（成片）',out:'宣传物料包',ok:'符合传播逻辑',files:[['T4 任务卡','t4-brief.md'],['T4 参考素材','t4-reference.md']]},
 {t:'T5 项目协作',p:'15 分',inp:'项目信息、人员、资料',act:'建项目 / 拆任务 / 排期 / 归档',out:'项目工作台',ok:'责任到人、进度可视',files:[['T5 任务简报','t5-brief.md'],['T5 项目信息','t5-info.md']]},
 {t:'T6 对外核对',p:'20 分',inp:'多方账目与资料',act:'交叉比对 / 差异定位',out:'对账差异报告',ok:'差异全找到、口径清楚',files:[['T6 核对规则','t6-rules.md'],['T6 结算单 A','t6-settlement-a.csv'],['T6 结算单 B','t6-settlement-b.csv']]}
];

export function sampleCards(){
  return examples.map((w,i)=>({id:'example-'+(i+1),theme:w.t,type:'行动卡',attrs:w.p,example:true,files:w.files,
    content:['输入　'+w.inp,'动作　'+w.act,'产物　'+w.out,'验收线　'+w.ok].join('\n')}));
}
export function activeCard(st){
  const id=st.config?.activeCard;
  if(!st.config?.workshopOpen||!id)return null;
  const c=(st.cards||[]).find(x=>x.id===id);
  if(!c)return null;
  return {id:c.id,theme:c.theme,type:c.type,content:c.content,attrs:c.attrs,
    files:st.config.exampleCourse&&c.example?c.files:undefined};
}
export function changeCard(st,action,id){
  const config={...st.config},cards=st.cards||[];
  if(action==='push'||action==='delete')requireValid(cards.some(x=>x.id===id),'卡片不存在，请刷新',404);
  if(action==='delete'){
    const card=cards.find(x=>x.id===id);
    if(config.activeCard===id)Object.assign(config,{activeCard:'',workshopOpen:false});
    return {config,cards:cards.filter(x=>x.id!==id),
      retiredCards:[...(st.retiredCards||[]),{...card,removedAt:new Date().toISOString()}]};
  }
  requireValid(['push','withdraw','wait'].includes(action),'请指定卡片操作');
  config.workshopOpen=action!=='withdraw';
  config.activeCard=action==='push'?id:action==='wait'&&activeCard(st)?config.activeCard:'';
  return {config};
}
export function changeTimer(raw,b,now=Date.now()){
  const t=Clock.state(raw,now);
  checkVersion(b.revision,t.revision);
  const action=b.action;
  let timer;
  if(action==='start'||action==='restart'){
    const minutes=Number(b.minutes??90);
    requireValid(Number.isInteger(minutes)&&minutes>=1&&minutes<=240,'请选择 1 至 240 分钟的整数时长');
    requireValid(action==='restart'||!['running','paused'].includes(t.status),'计时器已启动，请选择继续或重新计时',409);
    timer={running:true,status:'running',endAt:now+minutes*60000,duration:minutes*60000};
  }else if(action==='pause'){
    requireValid(t.running,'计时已结束或暂停，请刷新',409);
    timer={status:'paused',running:false,remaining:t.remaining,endAt:0,duration:t.duration};
  }else if(action==='resume'){
    requireValid(t.status==='paused','没有可继续的计时，请刷新',409);
    timer={status:'running',running:true,endAt:now+t.remaining,duration:t.duration};
  }else if(action==='reset'){
    timer={status:'idle',running:false,endAt:0,duration:0,remaining:0};
  }else requireValid(false,'请指定开始、暂停、继续、重开或重置');
  return {...timer,revision:randomUUID()};
}
export function activity(st){
  const live=[];
  if(st.poll?.active)live.push('投票');
  if(st.quiz?.paper?.active)live.push('考试');
  if(st.buzz?.enabled&&st.buzz.running&&!st.buzz.winner)live.push('抢答');
  if(st.roll?.active)live.push('点名');
  if(activeCard(st))live.push('工作坊');
  const clock=Clock.state(st.timer);
  if(clock.running)live.push('计时');
  const grading=Object.values(st.submissions||{}).filter(s=>s.score?.total==null).length;
  const reviewing=Object.values(st.quiz?.answers||{}).filter(a=>a.pending).length;
  const corrections=(st.corrections||[]).filter(x=>!x.answeredAt).length;
  return {active:live.length>0,live,collecting:!!st.config?.hwOpen,clock:clock.status,
    closed:!!st.closure,grading,reviewing,corrections,pending:grading+reviewing+corrections};
}
