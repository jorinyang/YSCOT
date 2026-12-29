// Keep the large per-student archive outside the regular classroom poll.
window.YSHistory=(()=>{
  'use strict';
  const {R,$,e,api,icon,dialog,run,msg}=YSStudio;
  const {date,modeName}=YSExamReview;
  const root=$('historyBox'), headings={quizzes:'往期考试',submissions:'作业版本',polls:'投票记录'};
  const reasons={removed:'讲师移出',resubmit:'重新提交',text_resubmit:'重新提交',replaced:'切换活动',reset:'课堂重置',cleared:'已归档',resetbank:'已归档',student_delete:'移除学员',students_clear:'清空名册'};
  let history,tab='',query='',page=1,onlyAnswers=false,match=[],loadId=0;
  function shell(){
    root.innerHTML=`<div class="st-title"><div><div class="st-tag">本场历史 · ${e(YSStudio.room())}</div><h2>教学记录</h2></div>
      <button class="btn sm ghost" id="reloadHistory">${icon('refresh')} 刷新</button></div>
      <div class="st-row"><div class="st-button-row" id="historyTabs"></div><input id="histQuery" type="search" aria-label="查找历史记录" placeholder="按日期或关键词查找"></div>
      <div class="st-row"><span class="st-hint" id="historyCount" role="status"></span>
        <label class="hist-empty"><input id="hideEmpty" type="checkbox">仅有答卷</label></div>
      <div id="historyList" class="st-stack"></div><div id="historyPages" class="st-end"></div>`;
    $('reloadHistory').onclick=load;
    $('histQuery').oninput=ev=>{query=ev.target.value.trim().toLowerCase();page=1;render();};
    $('hideEmpty').onchange=ev=>{onlyAnswers=ev.target.checked;page=1;render();};
    root.onclick=ev=>{
      const b=ev.target.closest('button');
      if(!b)return;
      const ds=b.dataset;
      if(ds.tabHist){
        tab=ds.tabHist;page=1;query='';$('histQuery').value='';render();YS.reveal($('historyList'));
      }
      if(ds.pageHist){page+=Number(ds.pageHist);render();root.scrollIntoView({block:'start'});}
      if(ds.historyIndex!==undefined){
        const x=match[+ds.historyIndex];
        run(b,()=>tab==='quizzes'?exam(x):submission(x));
      }
    };
  }
  function item(x,i){
    if(tab==='polls'){
      return `<details class="st-preview"><summary>${e(x.question)} · ${x.total||0} 票</summary><div class="st-hint">${e(date(x.startedAt||x.at))}</div>
        ${(x.options||[]).map((o,j)=>`<div class="st-row"><span>${e(o)}</span><b>${x.results?.[j]||0} 票</b></div>`).join('')}</details>`;
    }
    const quiz=tab==='quizzes';
    const name=quiz?modeName(x.mode)+' · '+x.questionCount+' 道 · '+x.answered+' 份答卷':x.name+' '+x.tail+' · '+x.task;
    const meta=quiz?date(x.publishedAt||x.at):date(x.archivedAt||x.at);
    const score=quiz?(x.avg==null?'暂无已评成绩':'均分 '+x.avg+(x.pending?' · '+x.pending+' 份待评':'')):
      (x.files?.length?x.files.length+' 个附件':'文字记录')+' · '+(x.score?.total==null?'未评分':x.score.total+' 分');
    return `<article class="hist-entry"><div><b>${e(name)}</b>
      <p class="st-hint">${e(meta)} · ${e(reasons[x.reason]||'归档记录')}</p></div>
      <span class="st-hint">${e(score)}</span>
      <button class="btn sm ghost" data-history-index="${i}">${quiz?'查看考试':'查看原件'} ${icon('arrow')}</button></article>`;
  }
  function render(){
    $('historyTabs').innerHTML=Object.entries(headings).map(([k,v])=>`<button data-tab-hist="${k}" aria-pressed="${k===tab}">${v} ${history[k].length}</button>`).join('');
    $('hideEmpty').parentElement.hidden=tab!=='quizzes';
    $('hideEmpty').checked=onlyAnswers;
    $('histQuery').placeholder=tab==='submissions'?'姓名、尾号、作业或日期':tab==='quizzes'?'日期或组卷方式':'题目或日期';
    match=history[tab].filter(x=>{
      if(tab==='quizzes'&&onlyAnswers&&!x.answered)return false;
      return [date(x.at),date(x.publishedAt),date(x.startedAt),x.name,x.tail,x.question,x.task,x.mode&&modeName(x.mode)].join(' ').toLowerCase().includes(query);
    }).reverse();
    const n=Math.max(1,Math.ceil(match.length/12));page=Math.min(page,n);
    $('historyCount').textContent='共 '+match.length+' 条 · 按归档时间倒序';
    const start=(page-1)*12;
    $('historyList').innerHTML=match.slice(start,start+12).map((x,i)=>item(x,start+i)).join('')||'<div class="st-empty">暂无符合条件的记录</div>';
    $('historyPages').innerHTML=n<=1?'':`<button class="btn sm" data-page-hist="-1" ${page<=1?'disabled':''}>上一页</button> ${page} / ${n} <button class="btn sm" data-page-hist="1" ${page===n?'disabled':''}>下一页</button>`;
  }
  async function submission(x){
    const data=await api('history/submission',{id:x.id});
    dialog({title:x.name+' · '+x.task,kicker:'作业原件 · '+date(x.submittedAt||x.at),
      html:`<div class="st-row"><b>${x.score?.total==null?'未评分':x.score.total+' 分'}</b><span class="st-hint">${e(reasons[x.reason]||'已归档')}</span></div>
        ${data.score?.feedback?`<p>讲师反馈　${e(data.score.feedback)}</p>`:''}
        ${data.files.map((f,i)=>f.available?
          `<a class="st-inline" href="/api/file?record=${encodeURIComponent(x.id)}&amp;i=${i}&amp;room=${encodeURIComponent(YSStudio.room())}" target="_blank" rel="noopener">${icon('download')} ${e(f.name)}</a>`:
          `<span class="st-danger">${e(f.name)} · 原附件未找到</span>`).join('')}
        <p class="st-confirm">${e(data.text||'没有可展示的正文，请查看附件。')}</p>`,foot:'<button class="btn" data-dismiss>关闭</button>'});
  }
  async function exam(x){
    const data=await api('history/quiz',{id:x.id});
    const dlg=dialog({title:modeName(x.mode)+' · '+x.questionCount+' 道试题',kicker:date(x.publishedAt||x.at),wide:true,
      html:`<div class="st-row"><input type="search" data-search aria-label="查找历史答卷" placeholder="学员姓名或尾号"><span class="st-hint" data-count></span></div>
        ${data.summaryOnly?'<p class="st-feedback" data-tone="warn">仅有成绩汇总，未找到原卷文件。</p>':''}
        <div data-list></div>`,
      foot:`<button class="btn" data-inspect ${data.summaryOnly||!x.answered?'disabled':''}>逐题分析</button><button class="btn primary" data-dismiss>关闭</button>`});
    const rows=Object.entries(data.answers||{}).map(([key,a])=>({key,...a}));
    function show(search=''){
      const list=rows.filter(s=>s.key.toLowerCase().includes(search.toLowerCase().trim()));
      dlg.q('[data-count]').textContent=list.length+' / '+rows.length+' 份';
      dlg.q('[data-list]').innerHTML=list.map(s=>`<div class="hist-entry"><b>${e(s.key.replace('|',' · '))}</b>
        <span>${s.pending?'未完成复核':s.score+' / '+s.total}</span><button class="btn sm ghost" data-hist-student="${e(s.key)}" ${s.available?'':'disabled'}>${s.available?'查看原卷':'只有汇总'}</button></div>`).join('')||'<div class="st-empty">没有匹配的答卷</div>';
    }
    show();
    dlg.q('[data-search]').oninput=ev=>show(ev.target.value);
    dlg.q('[data-inspect]').onclick=ev=>run(ev.currentTarget,()=>YSExamReview.insights(x.id,dlg.node),dlg.status);
    dlg.q('[data-list]').onclick=ev=>{
      const b=ev.target.closest('button');
      if(b)run(b,()=>YSExamReview.open(b.dataset.histStudent,x.id,null,null,dlg.node),dlg.status);
    };
  }
  async function load(){
    const id=++loadId;
    try{
      const data=await api('history?view=index');
      if(id!==loadId)return;
      history=data;
      if(!tab){tab=Object.keys(headings).find(k=>data[k]?.length)||'quizzes';onlyAnswers=data.quizzes.some(q=>q.answered>0);}
      shell();$('histQuery').value=query;render();
    }catch(err){
      root.innerHTML='<div class="st-feedback" role="status">记录未加载。'+e(err.message)+'</div><button class="btn" id="histRetry">重试</button>';
      $('histRetry').onclick=load;
    }
  }
  return {load};
})();
