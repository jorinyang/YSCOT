// A downloadable template is a portable set of counts. A classroom plan is a
// specific decision against one version of a bank, shared by all operators.
import {bankVersion, version, checkVersion, requireValid, publishPlan} from './assessment.mjs';
import Rules from './assessment-rules.js';

export function planState(st) {
  const quiz=st.quiz||{},plan=quiz.plan;
  if(!plan)return null;
  const {count,points}=Rules.paperPlan(plan.config);
  const bank=bankVersion(st),stale=plan.bank!==bank;
  return {...plan,count,points,mode:plan.config.mode,stale,
    revision:version([plan.id,bank,quiz.paper?.id||quiz.paper?.at||''])};
}

export function newPlan(st,body,operator) {
  const previous=planState(st);
  checkVersion(body.planRevision,previous?.revision||'',!!previous);
  checkVersion(body.revision,bankVersion(st),true);
  requireValid(body.counts&&body.scores&&['seq','random'].includes(body.mode),'请核对组卷方式、各题型数量及分值');
  const config=publishPlan(st,body);
  const at=new Date().toISOString(),by=Rules.text(operator?.name)||'本地讲师';
  const bank=bankVersion(st);
  return {config,bank,at,by,id:version([config,bank,at,by])};
}

export function confirmedPlan(st,body,requireId=true) {
  const plan=planState(st);
  requireValid(plan,'尚未选择本场试卷，请先在组卷页保存',409);
  requireValid(!plan.stale,'题库有变化，请重新查看样卷并保存到本场',409);
  checkVersion(body.planRevision??body.revision,plan.revision,requireId);
  if(body.mode!=null||body.counts!=null||body.scores!=null||body.pool!==undefined||body.results!=null){
    const candidate=Rules.paperPlan({mode:body.mode??plan.mode,counts:body.counts??plan.config.counts,scores:body.scores??plan.config.scores,results:body.results??plan.config.results,pool:body.pool===undefined?plan.config.pool:body.pool});
    requireValid(!candidate.errors.length&&(!body.mode||body.mode===plan.mode)&&version(candidate.config)===version(plan.config),
      '发卷参数与本场待发卷不一致，请先保存新的组卷方案',409);
  }
  return {...plan.config,revision:plan.bank};
}
