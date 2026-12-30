window.YSExam=(()=>{
  'use strict';
  const {R,$,e,icon,api,clone,storage,dialog,confirm,update,msg,run,segments}=YSStudio;
  const shell=$('examStudio'), labels={bank:'准备题库',plan:'组卷发布',review:'答卷复核'},steps=Object.keys(labels);
  let state,bank,bankPanel,reviewPanel,step='bank',plan,dirty=false,entered=false,loading,assigned=false;
  let planBasis='',saving=false,lastConfig='',lastPaper='',lastActive=false;
  const storageKey='exam-plan-v1';
  function mount(){
    shell.innerHTML=`<section class="exam-head">
      <div><div class="st-tag">考试 · ${e(YSStudio.room())}</div><h2 id="examTitle">题库与组卷</h2>
        <p class="st-hint" id="examStatus"></p></div>
      <div class="st-kpis"><div><b id="bankTotal">—</b>题库总量</div><div><b id="examAnswered">—</b>已交卷</div>
        <div><b id="examPending">—</b>待阅卷</div><div><b id="examAverage">—</b>已评均分</div></div>
      <button id="quizClose" class="btn primary" hidden>结束收卷 ${icon('check')}</button>
      <button id="releaseGrades" class="btn primary" hidden>公布成绩</button>
      <div class="exam-head-track" aria-hidden="true"><i></i></div>
      </section>
      <nav class="exam-nav" aria-label="考试步骤">${steps.map((s,i)=>`<button data-step="${s}"><small>0${i+1}</small>${labels[s]}<b></b></button>`).join('')}</nav>
      <div class="st-feedback" id="examStatusMsg" role="status" hidden></div>
      <section class="st-stack" id="exam-bank" aria-label="准备题库" hidden></section>
      <section class="st-stack" id="exam-plan" aria-label="组卷发布" hidden>
        <div class="exam-grid">
          <div class="st-block">
            <div class="st-title"><h3>组卷设置</h3><button class="btn sm ghost" id="adjustStock">按库存调整</button></div>
            <div class="st-button-row" id="paperPresets">${R.examPresets.map((p,i)=>`<button data-preset="${i}">${e(p.name)}</button>`).join('')}</div>
            <div class="exam-pool st-row"><span class="st-hint" id="poolInfo"></span>
              <div class="st-actions"><button id="choosePool" class="btn sm ghost">选题</button><button id="clearPool" class="btn sm ghost" hidden>恢复全库</button></div></div>
            <div class="exam-plan-fields">
              <div class="exam-plan-line heading" aria-hidden="true"><span>题型</span><span>库存</span><span>题量</span><span>每题分值</span><span>小计</span></div>
              ${R.types.map(t=>`<div class="exam-plan-line" data-type="${t}">
                <b>${R.names[t]}</b><span id="qa-${t}"></span>
                <input type="number" id="qc-${t}" data-t="${t}" data-key="counts" min="0" max="200" step="1" inputmode="numeric" aria-label="${R.names[t]}数量">
                <input type="number" id="qs-${t}" data-t="${t}" data-key="scores" min="0" max="1000" step=".1" inputmode="decimal" aria-label="${R.names[t]}每题分值">
                <b id="qp-${t}"></b></div>`).join('')}
            </div>
            <label>出卷方式<select id="quizMode"><option value="random">随机组卷 · 每人独立抽题</option><option value="seq">统一试卷 · 依题库顺序出卷</option></select></label>
            <label>成绩公布<select id="resultMode"><option value="auto">确认即公布 · 收卷后显示逐题反馈</option><option value="manual">统一公布 · 收卷复核后手动公布</option></select></label>
            <div class="st-actions"><button id="savePaperTpl" class="btn sm ghost">${icon('download')} 导出模板</button>
              <button id="loadPaperTpl" class="btn sm ghost">${icon('folder')} 载入模板</button><input type="file" accept=".json" id="paperTpl" hidden aria-label="载入组卷模板"></div>
          </div>
          <aside class="st-block exam-summary"><div class="st-row"><h3>试卷预览</h3><button class="btn sm ghost" id="previewPaper">查看样卷</button></div>
            <div class="exam-numberline"><b id="planCount">0</b> 道题　<b id="planPoints">0</b> 分</div>
            <div id="paperBalance"></div>
            <div class="st-hint" id="scorePolicy"></div>
            <div id="planIssue" role="status" class="st-feedback" hidden></div>
            <div class="exam-saved st-stack"><div class="st-tag">本场待发卷</div>
              <div id="roomPlanText" class="st-hint" role="status"></div>
              <div class="st-actions"><button class="btn sm" id="saveRoomPlan">${icon('check')} 保存到本场</button>
                <button class="btn sm ghost" id="loadRoomPlan" hidden>载入已保存版本</button></div>
            </div>
            <button class="btn primary" id="quizPublish">确认发卷 ${icon('arrow')}</button>
            <p class="st-hint">发卷后，学员可在课堂页直接作答。上次试卷和成绩会转入历史记录。</p>
          </aside>
        </div>
      </section>
      <section class="st-stack" id="exam-review" aria-label="答卷复核" hidden></section>
      <details class="exam-actions"><summary>本次考试与题库管理</summary>
        <p class="st-hint">收卷并完成复核后，才能归档本次答卷或清空题库。建议先导出题库和成绩。</p>
        <div class="st-actions"><button class="btn sm ghost" id="quizClear">归档本次考试</button>
          <button class="btn sm danger" id="quizResetBank">清空题库并归档考试</button><span data-restriction="manage" hidden class="st-hint">归档与清空请联系场次负责人</span></div>
      </details>`;
    bankPanel=YSBank.mount($('exam-bank'),{getState:()=>state,getBank:()=>bank,reload:refresh,toPlan:()=>select('plan'),setPlan});
    reviewPanel=YSExamReview.mount($('exam-review'),()=>state,refresh);
    for(const b of shell.querySelectorAll('[data-step]'))b.onclick=()=>select(b.dataset.step);
    $('paperPresets').onclick=ev=>{
      const btn=ev.target.closest('[data-preset]');
      if(btn)setPlan(+btn.dataset.preset);
    };
    $('exam-plan').oninput=ev=>{
      const ds=ev.target.dataset;
      if(ds.t){plan[ds.key][ds.t]=ev.target.value;}
      else if(ev.target.id==='quizMode')plan.mode=ev.target.value;
      else if(ev.target.id==='resultMode')plan.results=ev.target.value;
      else return;
      remember();drawPlan();
    };
    $('choosePool').onclick=pickPool;
    $('clearPool').onclick=()=>{delete plan.pool;remember();fill();};
    $('adjustStock').onclick=()=>{
      const available=R.counts(R.selectedBank(bank?.bank,plan.pool));
      plan.counts=R.byType(t=>Math.min(available[t],Math.max(0,Math.floor(Number(plan.counts[t])||0))));
      remember();fill();
    };
    $('savePaperTpl').onclick=()=>{
      const x=R.paperPlan(plan);
      if(x.errors.length){YS.notice(x.errors[0],true);return;}
      if(x.config.pool){
        delete x.config.pool;YS.notice('通用模板只保存方式、题量和分值，不包含本场限定的试题编号');
      }
      YSStudio.exportJson('弈策-组卷-'+x.count+'题-'+x.points+'分',{format:'yscot-paper-v1',config:x.config});
    };
    $('loadPaperTpl').onclick=()=>$('paperTpl').click();
    $('paperTpl').onchange=async ev=>{
      const f=ev.target.files[0];ev.target.value='';
      if(!f)return;
      try{
        if(f.size>50000)throw Error();
        const record=JSON.parse(await f.text());
        if(record.format!=='yscot-paper-v1')throw Error();
        const checked=R.paperPlan(record.config);
        if(checked.errors.length)throw Error();
        plan={...checked.config,pool:plan.pool};remember();fill();YS.notice('组卷模板已载入，请核对本场选题范围和题量');
      }catch{YS.notice('请选择有效的组卷模板 JSON 文件',true);}
    };
    $('previewPaper').onclick=preview;
    $('saveRoomPlan').onclick=saveRoomPlan;
    $('loadRoomPlan').onclick=async()=>{
      if(!state.quiz.plan)return;
      if(dirty&&!await confirm('重新载入本场试卷？','本标签页未保存的组卷设置会被替换。可以先导出模板。','重新载入'))return;
      dirty=false;planBasis=state.quiz.plan.revision;plan=clone(state.quiz.plan.config);
      storage(storageKey,null);fill();
    };
    $('quizPublish').onclick=publish;
    $('quizClose').onclick=close;
    $('releaseGrades').onclick=async ev=>{
      const q=state.quiz,paperId=q.paper?.id;
      if(!paperId||q.paper.published!==false||q.pending||q.paper.active)return;
      if(!await confirm('向本轮学员公布成绩？','将向 '+q.answered+' 名已交卷学员公布各自的成绩与讲师反馈，大屏恢复展示成绩统计。','统一公布'))return;
      const result=await run($('releaseGrades'),()=>api('quiz',{action:'release',paperId}),$('examStatusMsg'),'公布中');
      if(result){YS.notice('本轮成绩已公布');await refresh();}
    };
    $('quizClear').onclick=()=>retire(false);
    $('quizResetBank').onclick=()=>retire(true);
  }
  function remember(){dirty=true;storage(storageKey,{...plan,planBasis});}
  function setPlan(i){
    const p=typeof i==='number'?R.examPresets[i]:i;
    plan={mode:plan?.mode||'random',results:plan?.results,counts:clone(p.counts),scores:clone(p.scores),pool:typeof i==='number'?plan?.pool:p.pool};
    remember();fill();
  }
  function fill(){
    $('quizMode').value=plan.mode;
    $('resultMode').value=plan.results==='manual'?'manual':'auto';
    for(const t of R.types){
      $('qc-'+t).value=plan.counts[t]??0;
      $('qs-'+t).value=plan.scores[t]??0;
    }
    drawPlan();
  }
  function pickPool(){
    const basis=bank.revision;
    const rows=R.rows(bank.bank).map((q,i)=>({...q,i})), ids=new Set(plan.pool||[]);
    const dlg=dialog({title:'限定抽题范围',kicker:'本场题库 · '+rows.length+' 道',wide:true,
      html:`<div class="st-pair"><label>查找试题<input type="search" data-find placeholder="题号、题干、出处或知识点"></label>
        <label>题型<select data-part><option value="">全部题型</option>${R.types.map(t=>`<option value="${t}">${R.names[t]}</option>`).join('')}</select></label></div>
        <div class="st-row"><div class="st-actions"><button class="btn sm" data-all>选中搜索结果</button><button class="btn sm ghost" data-none>全部取消</button></div>
        <label class="pool-check"><input type="checkbox" data-chosen>只看已选</label></div>
        <p class="st-hint">在此范围内按题型出卷。题量等于所选数时每题都会出现，随机组卷仅改变同类题顺序。最多限定 200 题。</p>
        <div data-choices></div>
        <div class="st-row"><button class="btn sm ghost" data-prev>上一页</button><span data-pagecount></span><button class="btn sm ghost" data-next>下一页</button></div>`,
      foot:`<span class="st-hint" role="status" data-total></span><button class="btn ghost" data-dismiss>取消</button><button class="btn primary" data-commit>按所选题量组卷</button>`});
    const q=dlg.q;
    let page=0, filtered=[];
    function totals(){
      const found=rows.filter(x=>ids.has(x.id));
      q('[data-total]').textContent='选中 '+found.length+' / '+rows.length+' 道'+(found.length!==ids.size?' · '+(ids.size-found.length)+' 道已失效，请重新选题':'');
      q('[data-commit]').disabled=!ids.size||found.length!==ids.size||ids.size>200;
    }
    function paint(){
      const needle=q('[data-find]').value.trim().toLowerCase(),type=q('[data-part]').value;
      filtered=rows.filter(x=>(!type||type===x.type)&&(!q('[data-chosen]').checked||ids.has(x.id))&&
        [x.q,x.topic,x.sourceId,x.citation].join(' ').toLowerCase().includes(needle));
      const pages=Math.max(1,Math.ceil(filtered.length/10));
      page=Math.max(0,Math.min(page,pages-1));
      q('[data-choices]').innerHTML=filtered.slice(page*10,page*10+10).map(x=>`<label class="pool-row">
        <input type="checkbox" data-index="${x.i}" ${ids.has(x.id)?'checked':''}>
        <span><span class="st-hint">${[R.names[x.type],x.sourceId,x.topic,x.citation].filter(Boolean).map(e).join(' · ')}</span>${e(x.q)}</span></label>`).join('')||
        '<div class="st-empty">没有符合条件的题目</div>';
      q('[data-prev]').disabled=!page;q('[data-next]').disabled=page+1>=pages;
      q('[data-pagecount]').textContent=filtered.length+' 道 · '+(page+1)+' / '+pages+' 页';
      q('[data-all]').disabled=!filtered.length||filtered.length>200;
      totals();
    }
    for(const key of ['find','part','chosen'])q('[data-'+key+']').oninput=()=>{page=0;paint();};
    for(const key of ['next','prev'])q('[data-'+key+']').onclick=()=>{
      page+=key==='next'?1:-1;paint();dlg.body.scrollTop=0;
    };
    q('[data-none]').onclick=()=>{ids.clear();paint();};
    q('[data-all]').onclick=()=>{
      if(new Set([...ids,...filtered.map(x=>x.id)]).size>200){msg(dlg.status,'累计最多选 200 道题','error');return;}
      filtered.forEach(x=>ids.add(x.id));msg(dlg.status);paint();
    };
    q('[data-choices]').onchange=ev=>{
      const x=rows[ev.target.dataset.index];if(!x)return;
      if(ev.target.checked)ids.add(x.id);else ids.delete(x.id);
      msg(dlg.status,ids.size>200?'最多可选 200 道题':'','error');totals();
    };
    q('[data-commit]').onclick=()=>{
      if(state.quiz.revision!==basis){msg(dlg.status,'题库已更新，请关闭后重新选择','error');return;}
      plan.pool=rows.filter(x=>ids.has(x.id)).map(x=>x.id);
      plan.counts=R.counts(R.selectedBank(bank.bank,plan.pool));
      remember();fill();dlg.close();YS.pop($('planCount'));
    };
    paint();
  }
  function drawPlan(){
    const q=state.quiz,available=plan.pool?R.counts(R.selectedBank(bank?.bank,plan.pool)):q.bank;
    const {errors,count,points,config}=R.paperPlan(plan,available,bank?.bank);
    const loaded=bank?.revision===q.revision,held=bankPanel.hasDraft();
    $('poolInfo').textContent=plan.pool?'限选 '+plan.pool.length+' 道 · 按题型抽取':'抽题范围 · 本场全部题库';
    $('clearPool').hidden=!plan.pool;
    $('choosePool').disabled=!loaded||!Object.values(q.bank).some(Boolean)||held;
    $('adjustStock').disabled=!loaded;
    for(const t of R.types){
      $('qa-'+t).textContent=available[t]||0;
      $('qc-'+t).setAttribute('aria-invalid',String(config.counts[t]>available[t] || config.counts[t]<0 || !Number.isInteger(config.counts[t])));
      const subtotal=config.scores[t]*config.counts[t];
      YS.change($('qp-'+t),Number.isFinite(subtotal)?R.sum([subtotal]):'—');
    }
    for(const el of $('paperPresets').querySelectorAll('button')){
      const p=R.examPresets[el.dataset.preset];
      el.setAttribute('aria-pressed',String(R.types.every(t=>p.counts[t]===config.counts[t]&&p.scores[t]===config.scores[t])));
    }
    YS.change($('planCount'),count||0);YS.change($('planPoints'),points||0);
    const values=R.types.map(t=>config.counts[t]*config.scores[t]);
    update($('paperBalance'),segments(values,points)+`<div class="exam-legend">${R.types.map((t,i)=>`<span>${R.names[t]}　${R.sum([values[i]])} 分</span>`).join('')}</div>`);
    const message=state.closed?'本场已结束，仍可预览试题。重新开启后才能保存待发卷。':q.paper?.active?'本场考试进行中，请先收卷。':q.pending?'还有 '+q.pending+' 份答卷待复核，请先确认成绩。':
      held?'有未入库的草稿，请先返回题库确认或放弃。':!loaded?'正在核对题库版本…':errors.join('，');
    $('scorePolicy').textContent='选择、判断、填空按标准答案判分。'+(config.counts.short?'已作答的简答题由讲师复核，可选用模型建议。':'讲师可在阅卷时纠正单题评分。');
    msg($('planIssue'),message,'warn');
    const live=q.plan,conflict=dirty&&planBasis!==(live?.revision||'');
    const matches=!!live&&!live.stale&&JSON.stringify(live.config)===JSON.stringify(config);
    const report=live?`${YSExamReview.modeName(live.mode)} · ${live.count} 道 · ${live.points} 分 · ${live.config.results==='manual'?'统一公布':'确认即公布'}\n${live.config.pool?'限选 '+live.config.pool.length+' 道':'全库'} · 版本 ${live.id.slice(0,7)} · ${live.by} 保存于 ${new Date(live.at).toLocaleString('zh-CN',{hour12:false})}`:'还没有待发卷。保存后，手机和其他讲师将看到同一份试卷。';
    const issue=conflict?'其他页面已更新本场设置，请先载入已保存版本。':live?.stale?'题库有变化，请检查样卷后重新保存。':live&&!matches?'本地修改尚未同步到本场。':'';
    $('roomPlanText').textContent=report+(issue?'\n'+issue:'');
    $('roomPlanText').dataset.tone=issue?'warn':matches?'good':'';
    $('loadRoomPlan').hidden=!live||matches&&!dirty;
    $('saveRoomPlan').disabled=saving||!!message||conflict||matches&&!dirty;
    $('quizPublish').disabled=!!message||!matches||conflict||saving;
    $('previewPaper').disabled=!!errors.length||!loaded;
  }
  function preview(){
    const config=R.paperPlan(plan).config;
    const selected=R.selectedBank(bank.bank,config.pool);
    const qs=R.types.flatMap(t=>selected[t].slice(0,config.counts[t]).map(q=>({...q,type:t,score:config.scores[t]})));
    const random=config.mode==='random';
    const dlg=dialog({title:random?'随机样卷':'统一试卷预览',kicker:qs.length+' 道 · '+R.sum(qs.map(q=>q.score))+' 分',wide:true,
      html:`<p class="st-hint">${random?'按题库顺序展示同等题量的样卷，每位学员将独立随机抽取。':'按以下顺序发给全部学员。'}预览不会发布或归档考试。</p>
        ${qs.map((q,i)=>`<article class="exam-item"><b>${i+1} · ${R.names[q.type]} · ${q.score} 分</b>${YSBank.describe(q)}</article>`).join('')}`,
      foot:'<button class="btn" data-show-key>显示答案</button><button class="btn primary" data-dismiss>返回组卷</button>'});
    dlg.body.classList.add('hide-key');
    dlg.q('[data-show-key]').onclick=ev=>ev.target.textContent=dlg.body.classList.toggle('hide-key')?'显示答案':'隐藏答案';
  }
  async function saveRoomPlan(){
    const snapshot=R.paperPlan(plan,state.quiz.bank,bank?.bank), revision=bank?.revision;
    if(snapshot.errors.length||!revision||saving)return;
    const planRevision=planBasis, old=state.quiz.plan;
    if(old&&!await confirm(old.stale?'确认已重新核对题库？':'更新本场待发卷？',
      YSExamReview.modeName(snapshot.config.mode)+' · '+snapshot.count+' 道 · 满分 '+snapshot.points+' 分。其他讲师和手机端将同步更新，学员暂时看不到题目。','保存到本场'))return;
    saving=true;
    try{
      const result=await run($('saveRoomPlan'),()=>api('quiz',{action:'savePlan',...snapshot.config,revision,planRevision}),$('planIssue'),'同步中');
      if(result){
        state.quiz.plan=result.plan;planBasis=result.plan.revision;
        if(JSON.stringify(snapshot.config)===JSON.stringify(R.paperPlan(plan).config)){
          dirty=false;storage(storageKey,null);
        }else remember();
        YS.notice('已保存到 '+YSStudio.room()+'，可用手机确认发卷');
        await refresh();
      }
    }finally{saving=false;drawPlan();}
  }
  async function publish(){
    const snapshot=R.paperPlan(plan,state.quiz.bank,bank?.bank), revision=bank?.revision;
    const live=state.quiz.plan;
    if(snapshot.errors.length||!revision||!live||live.stale||JSON.stringify(snapshot.config)!==JSON.stringify(live.config))return;
    const name=YSExamReview.modeName(plan.mode);
    if(!(await confirm('向 '+YSStudio.room()+' 发卷？',name+' · '+snapshot.count+' 道 · 满分 '+snapshot.points+' 分。'+(live.config.results==='manual'?'收卷后手动公布成绩。':'成绩确认即公布。')+'\n发卷后学员可立即作答。'+(state.quiz.paper?'本次会将上一份试卷和成绩转入历史。':''),'确认发卷')))return;
    const result=await run($('quizPublish'),()=>api('quiz',{action:'startPreset',revision:live.revision}),$('planIssue'),'发卷中');
    if(result){
      dirty=false;storage(storageKey,null);
      YS.notice('已发布 '+result.count+' 道题 · 满分 '+result.points+' 分');
      await refresh();select('review');
    }
  }
  async function close(){
    const paperId=state.quiz.paper?.id||state.quiz.paper?.at;
    if(!await confirm('结束本次考试？','已提交 '+state.quiz.answered+' 份答卷。收卷后未提交的学员将无法交卷，已交的答卷仍可继续复核。','确认收卷',true))return;
    const result=await run($('quizClose'),()=>api('quiz',{action:'close',paperId}),$('examStatusMsg'),'收卷中');
    if(result){await refresh();select('review');YS.notice('已收卷，答卷与成绩已保留');}
  }
  async function retire(reset){
    const q=state.quiz,action=reset?'resetbank':'clear';
    const title=reset?'清空本场题库？':'归档本次考试？';
    const message=reset?'将移除本场题库中的全部试题。建议先导出 JSON。已有考试会转入历史记录。':'成绩和答卷移入历史记录，当前排名会清空。题库仍可继续使用。';
    let impact;
    try{impact=await YSLifecycle.inspect(window.ROOM,'exam')}catch(e){YS.notice(e.message,true);return}
    if(!await confirm(title,impact.summary+'\n'+message,reset?'确认清空':'移入历史',true))return;
    const result=await run($(reset?'quizResetBank':'quizClear'),()=>api('quiz',{action,impactRevision:impact.revision,revision:q.revision,paperId:q.paper?.id||q.paper?.at||''}),$('examStatusMsg'));
    if(result){await refresh();select('bank');YS.notice(reset?'题库已清空':'考试已归档');}
  }
  function header(){
    const q=state.quiz,active=!!q.paper?.active;
    YS.change($('examTitle'),active?'考试进行中':q.pending?'收卷待复核':q.paper?'本次考试已结束':'准备考试');
    $('examStatus').textContent=q.paper?YSExamReview.modeName(q.paper.mode||q.config.mode)+' · '+q.paper.count+' 道 · 满分 '+q.paper.points+' 分':'先准备题库，再设置题量与分值';
    YS.change($('bankTotal'),R.sum(Object.values(q.bank)));
    YS.change($('examAnswered'),q.answered);YS.change($('examPending'),q.pending);
    YS.change($('examAverage'),q.avg??'—');
    $('quizClose').hidden=!active;
    $('releaseGrades').hidden=active||q.paper?.published!==false;
    $('releaseGrades').disabled=!!q.pending||!!state.closed;
    if(q.paper?.published===false)$('examStatus').textContent+=' · 成绩待统一公布';
    $('quizClear').disabled=!!state.closed||!YSAccess.can(state.role,'manage')||active||!q.paper||!!q.pending;
    $('quizResetBank').disabled=!!state.closed||!YSAccess.can(state.role,'manage')||active||!!q.pending||!R.sum(Object.values(q.bank))||bankPanel.hasDraft();
    const progress=state.students.length?Math.min(1,q.answered/state.students.length):0;
    shell.querySelector('.exam-head-track i').style.transform='scaleX('+progress+')';
    const mark=shell.querySelector('[data-step=review] b');
    mark.textContent=q.pending||'';mark.hidden=!q.pending;
    $('examStudio').dataset.live=String(active);
  }
  function select(next,anchor=true){
    const previous=step;
    step=steps.includes(next)?next:'bank';
    shell.querySelectorAll('[data-step]').forEach(b=>{
      const selected=b.dataset.step===step;
      b.setAttribute('aria-pressed',String(selected));
      $('exam-'+b.dataset.step).hidden=!selected;
    });
    if(step==='plan'&&plan)drawPlan();
    if(step==='review')reviewPanel.sync();
    if(step==='bank'&&bank)bankPanel.sync();
    if(previous!==step)YS.reveal($('exam-'+step),Math.sign(steps.indexOf(step)-steps.indexOf(previous)));
    history.replaceState(null,'','#quiz/'+step);
    if(anchor){
      if(!shell.closest('.hidden') && shell.getBoundingClientRect().top<-80)shell.scrollIntoView({block:'start',behavior:YS.reduce.matches?'auto':'smooth'});
    }
  }
  async function load(){
    if(loading)return loading;
    loading=api('quizbank').then(result=>{
      bank=result;bankPanel.sync();
      if(plan)drawPlan();
      msg($('examStatusMsg'));
    }).catch(err=>msg($('examStatusMsg'),'题库读取失败，将自动重试。'+err.message,'error')).finally(()=>{loading=null;});
    return loading;
  }
  function refresh(){
    return window.refresh().then(()=>loading);
  }
  function enter(target){
    entered=true;assigned=steps.includes(target)?target:'';
    if(state)sync(state);
  }
  function sync(d){
    state=d;
    if(!entered||$('pane-quiz').classList.contains('hidden'))return;
    if(!bankPanel)mount();
    const q=state.quiz, config=JSON.stringify([q.config,q.plan?.revision]);
    const first=!plan;
    if(!plan||(!dirty&&lastConfig!==config)){
      const saved=storage(storageKey);
      planBasis=q.plan?.revision||'';
      if(saved&&saved.counts&&saved.scores){plan=saved;planBasis=saved.planBasis||'';dirty=true;}
      else if(q.plan)plan=clone(q.plan.config);
      else{
        const fallback=R.examPresets[0];
        plan=clone({mode:q.config.mode||'random',results:q.config.results,counts:q.config.counts||fallback.counts,scores:q.config.scores||fallback.scores});
      }
      lastConfig=config;fill();
    }
    if(first||assigned){select(assigned||((q.paper?.active||q.pending)&&!bankPanel.hasDraft()?'review':'bank'),false);assigned=false;}
    header();
    const active=!!q.paper?.active, key=[q.paper?.id||q.paper?.at||'',!!state.closed].join(':');
    if(!bank||bank.revision!==q.revision)load();
    else if(active!==lastActive||key!==lastPaper||first)bankPanel.sync();
    if(step==='review')reviewPanel.sync();
    if(step==='plan')drawPlan();
    lastPaper=key;lastActive=active;
  }
  return {sync,enter};
})();
