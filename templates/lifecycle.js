/* A confirmation is bound to the same room and dispositions that the operator reviewed. */
window.YSLifecycle=(()=>{
  async function inspect(room,scope,key=''){
    const params=new URLSearchParams({room,view:'cleanup',scope,key});
    const x=await YS.json('/api/admin/state?'+params);
    const counts=`本次涉及 ${x.exams} 份答卷（${x.pending} 份待阅）`+
      (scope==='exam'?'':`、${x.work} 份作业（${x.ungraded} 份待评）和 ${x.students} 名学员`)+'。';
    const operations={
      student:'学员将离开本场。已评答卷和作业原件转入历史，当前排名与提交数会相应变化。只需改名或换组时，请使用编辑。',
      roster:`将结束互动、停止收件和发放，清零 ${x.scores} 组表现分。已评答卷与作业归档。保留分组设置、题库和 ${x.materials} 份已选素材。换班请优先新建场次。`,
      reset:'已评记录归档，互动、收件、发放及分组积分关闭或清零。清除本场题库和活动设置，保留模型配置、文件与历史。换班建议新建场次。',
      room:'完整场次和文件将从工作台移至服务端留存目录，链接停止使用。需要恢复时请联系管理员。',
      exam:'当前答卷和反馈将按原卷转入历史。'
    };
    x.summary=[counts,operations[scope],...x.blockers].join('\n\n');
    return x;
  }
  async function retire(code,after){
    try{
      const x=await inspect(code,'room');
      if(x.blockers.length)return GTSC.alert(x.summary,'请先完成教学交接');
      GTSC.confirm({title:'移出场次 '+code+'？',message:x.summary,submitText:'移出并留存',danger:true,
        onConfirm:async()=>{await YS.json('/api/rooms/delete',{code,impactRevision:x.revision});await after();}});
    }catch(e){YS.notice(e.message,true);}
  }
  async function roster(room,key,after){
    const scope=key?'student':'roster';
    try{
      const x=await inspect(room,scope,key);
      if(x.blockers.length)return GTSC.alert(x.summary,'请先完成教学交接');
      GTSC.confirm({title:key?'将 '+key.split('|')[0]+' 移出课堂？':'清空本场名单？',width:510,message:x.summary,
        danger:true,submitText:key?'移出并归档':'归档后清空名单',onConfirm:async()=>{
          await YS.json('/api/admin/student?room='+encodeURIComponent(room),{action:key?'delete':'clear',key,impactRevision:x.revision});
          await after();YS.notice('相关记录已归档');
        }});
    }catch(e){YS.notice(e.message,true)}
  }
  async function release(room,body,after){
    const endpoint=(body.open?'/api/admin/material':'/api/admin/material-release')+'?room='+encodeURIComponent(room);
    try{
      const preview=await YS.json(endpoint,{...body,preview:true});
      const names=a=>a.length?a.map(x=>x.name+(x.verify?'（旧版默认，请核对）':'')).join('、'):'无';
      const label=body.open?'开启发放':body.released?'发送选中素材':'撤回选中素材';
      const summary=body.open?'':`本次${body.released?'发送':'撤回'} ${preview.selected.length} 份\n${names(preview.selected)}\n\n`;
      const final=preview.open?`完成后学员可见 ${preview.final.length} 份\n${names(preview.final)}`:'发放已关闭，学员当前看不到素材。';
      GTSC.confirm({title:label,width:540,message:summary+final,submitText:label,onConfirm:async()=>{
        const result=await YS.json(endpoint,{...body,revision:preview.revision});
        await after(result);
      }});
    }catch(e){YS.notice(e.message,true)}
  }
  return {inspect,roster,release,retire};
})();
