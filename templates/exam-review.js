window.YSExamReview=(()=>{
  'use strict';
  const {R,e,icon,api,run,dialog,confirm,msg,update,reviewTools,reviewParams}=YSStudio;
  const date=s=>s&&/^\d{4}-\d{2}-\d{2}T/.test(s)?new Date(s).toLocaleString('zh-CN'):s||'—';
  const modeName=m=>m==='random'?'随机组卷':'统一试卷';
  const method={rule:'客观判分',model:'历史模型分',pending:'待讲师复核',teacher:'讲师核定',assisted:'模型建议经讲师确认'};
  function renderItem(q,readOnly,closed){
    const description=YSBank.describe({type:q.type,q:q.question,options:q.options,answer:q.reference,ref:q.reference,rule:q.rule,explanation:q.explanation});
    const via=q.via==='rule'&&q.type==='short'?'空答或历史判分':method[q.via]||'历史记录';
    return `<article class="exam-item" data-exam-index="${q.no-1}" data-open="${q.score==null}">
      <div class="st-row"><b>${q.no} · ${R.names[q.type]||'试题'}</b><span class="st-chip ${q.score==null?'warn':''}">${e(via)}</span></div>
      ${description}
      <div class="exam-response"><span>学员作答</span><p>${e(q.userAnswer||'未作答')}</p></div>
      ${readOnly?`<p>得分　<b>${q.score??'—'} / ${q.max}</b>　${e(q.feedback)}</p>`:`<div class="exam-score-fields">
        <label>得分 / ${q.max}<input data-quiz-score type="number" step=".1" min="0" max="${q.max}" aria-label="第 ${q.no} 题得分" inputmode="decimal" placeholder="待评" value="${q.score??''}"></label>
        <label>给学员的反馈<textarea data-quiz-feedback rows="1" placeholder="评分依据或改进建议（可选）" maxlength="1000">${e(q.feedback)}</textarea></label></div>`}
      ${q.type==='blank'&&q.userAnswer&&!readOnly&&closed?'<button type="button" class="btn sm ghost" data-compare-blank>核对同题同答案</button>':''}
    </article>`;
  }
  async function compareBlank(q,paperId,finish){
    const dlg=dialog({title:'同题同答案复核',kicker:'仅调整本轮自动判分，保留人工复核结果',
      html:`<p>${e(q.question)}</p><p class="st-hint">原作答　<strong>${e(q.userAnswer)}</strong>　·　标准答案　${e(q.reference)}</p>
        <label>统一得分（满分 ${q.max}）<input data-target type="number" value="${q.score===q.max?0:q.max}" step=".1" min="0" max="${q.max}"></label>
        <label>调整理由<textarea data-batch-note rows="2" maxlength="500" placeholder="例如，原题没有限定必须使用半角数字"></textarea></label>
        <div class="st-stack" data-effects></div>`,
      foot:`<button class="btn ghost" data-dismiss>取消</button><button class="btn" data-check>预览影响</button><button class="btn primary" data-batch disabled>确认调整</button>`});
    const apply=dlg.q('[data-batch]'),preview=dlg.q('[data-check]'),target=dlg.q('[data-target]');
    let impact;
    const params=()=>({itemId:q.id,paperId,answer:q.userAnswer,score:target.value});
    target.oninput=()=>{impact=null;apply.disabled=true;dlg.q('[data-effects]').textContent='分值已变动，请重新预览';};
    preview.onclick=()=>dlg.act(preview,async()=>{
      const request=params();
      const result=await api('quiz/adjust',{...request,preview:true});
      if(request.score!==target.value)return;
      impact=result;
      dlg.q('[data-effects]').innerHTML=`<b>将调整 ${impact.affected} 人 · 保留人工评分 ${impact.protectedCount} 人</b>`+
        impact.rows.map(x=>`<div class="st-row"><span>${e(x.name)} · ${e(x.tail)}</span><b>${x.old} → ${x.score} 分</b></div>`).join('');
      apply.disabled=!impact.affected;
    });
    apply.onclick=()=>dlg.act(apply,async()=>{
      const reason=dlg.q('[data-batch-note]').value.trim();
      if(!reason||!impact?.affected)throw Error('请填写理由并预览调整名单');
      const result=await api('quiz/adjust',{...params(),reason,revision:impact.revision});
      dlg.close();YS.notice('已更新 '+result.affected+' 人的得分，原始作答保留');await finish();
    });
  }
  function excerptPreview(items){
    return `<div class="review-excerpts st-stack">
      <p class="st-hint">只发送勾选的题目和下列副本。请先删除姓名和敏感内容，修改不会写回原卷。</p>
      ${items.map(x=>`<section data-copy-row="${x.no}" class="personal-draft">
        <label class="review-select"><input type="checkbox" data-include checked> 第 ${x.no} 题 · ${x.max} 分</label>
        <details ${items.length<=2?'open':''}><summary>核对或遮盖本题送评内容</summary>
        <div class="st-stack"><label>题干<textarea rows="2" maxlength="1500" data-copy="question">${e(x.question)}</textarea></label>
        <div class="st-pair"><label>参考答案<textarea rows="3" maxlength="3000" data-copy="reference">${e(x.reference)}</textarea></label>
        <label>评分要点<textarea rows="3" maxlength="1600" data-copy="criteria">${e(x.explanation)}</textarea></label></div>
        <label>学员作答副本<textarea rows="3" maxlength="5000" data-copy="answer">${e(x.userAnswer)}</textarea></label></div>
        </details>
      </section>`).join('')}</div>`;
  }
  async function open(key,archive,model,after,owner,amend=false,original=false){
    const data=await api('quiz/student',{key,archive,original});
    if(owner&&!owner.open)return;
    const {student,items,revision}=data;
    const closed=document.body.hasAttribute('data-ended'),readOnly=closed||!!archive&&!amend||!items.length;
    const short=items.filter(q=>q.type==='short'&&String(q.userAnswer||'').trim());
    const canAssist=short.length&&!readOnly&&!archive;
    let dirty=false,proposal;
    const dlg=dialog({title:student.name+' · '+student.tail,kicker:(archive?amend?'补评 · 保留原卷':original?'原始答卷 · 只读':'历史答卷 · 只读':'答卷复核')+' / '+modeName(data.mode),wide:true,
      confirmClose:()=>dirty,
      html:`<div class="st-row"><span class="st-hint">${e(date(data.at))} · ${items.length} 道题</span>
        <b>${data.pending?'待阅卷':(archive?data.amended&&!original?'补评成绩 ':'原始成绩 ':'已保存 ')+data.score+' / '+data.total+' 分'}</b></div>
        ${data.reviews?.length?`<details><summary>评分调整记录 · ${data.reviews.length} 次</summary>
        ${data.reviews.map(x=>`<p class="st-hint">${e(date(x.at))}　${e(x.by?.name||'旧记录')} · ${e(x.reason||'无备注')}　调整前 ${x.previous==null?'待评':x.previous+' 分'}</p>`).join('')}</details>`:''}
        ${canAssist?reviewTools(model,'勾选题目的题干、参考、评分点与作答副本','建议简答题得分',excerptPreview(short)):''}
        ${items.length?`<div class="st-row"><div class="st-button-row" data-scope><button data-part="all" aria-pressed="true">全部试题</button>${items.some(q=>q.type==='short')?'<button data-part="short" aria-pressed="false">只看简答</button>':''}</div>
        <span class="st-hint">${closed?'本场已结束，原卷与成绩仅供查看':readOnly?'已归档，原卷与原分保持不变':archive?'另记补评，已公布的成绩会同步更新。':'可逐题调整，收卷并公布成绩后可查看反馈。'}</span></div>`:''}
        ${items.length?items.map(q=>renderItem(q,readOnly,!closed&&!archive&&!data.active)).join(''):'<div class="st-empty">这份历史记录只有成绩汇总，未保留对应试卷。</div>'}
        ${readOnly?'':YSReview.recorder(amend||!data.pending)}`,
      foot:`<b id="reviewSum" class="st-hint" role="status"></b><button class="btn ghost" data-dismiss>${readOnly?'关闭':'取消'}</button>
        ${archive&&readOnly&&!original&&data.amended?'<button class="btn ghost" data-hist-original>查看原分</button>':''}
        ${!closed&&archive&&readOnly&&!original&&items.length?'<button class="btn" data-amend-exam>另记补评</button>':''}
        ${readOnly?'':'<button class="btn primary" id="reviewSave">确认成绩</button>'}`});
    const cards=Array.from(dlg.node.querySelectorAll('[data-exam-index]'));
    dlg.node.querySelectorAll('[data-part]').forEach(b=>b.onclick=()=>{
      const part=b.dataset.part;
      dlg.node.querySelectorAll('[data-part]').forEach(el=>el.setAttribute('aria-pressed',String(el===b)));
      cards.forEach((el,i)=>el.hidden=part!=='all'&&items[i].type!==part);
      YS.cascade(cards.filter(x=>!x.hidden));
    });
    if(readOnly){
      for(const btn of dlg.node.querySelectorAll('[data-amend-exam],[data-hist-original]')){
        btn.onclick=()=>{dlg.close();run(btn,()=>open(key,archive,null,after,owner,btn.hasAttribute('data-amend-exam'),btn.hasAttribute('data-hist-original')));};
      }
      return;
    }
    cards.forEach((el,i)=>{
      const button=el.querySelector('[data-compare-blank]');
      if(!button)return;
      button.onclick=()=>{
        if(dirty){msg(dlg.status,'请先保存本份评分，再统一核对同答案。','warn');return;}
        compareBlank(items[i],data.paperId,async()=>{dlg.close();if(after)await after();});
      };
    });
    const read=()=>cards.map((el,i)=>({id:items[i].id,score:el.querySelector('[data-quiz-score]').value,
      feedback:el.querySelector('[data-quiz-feedback]').value.trim(),assisted:el.dataset.assisted==='true'}));
    const write=(no,x)=>{
      const el=cards[no-1];
      el.dataset.assisted=String(!!x.assisted);
      el.querySelector('[data-quiz-score]').value=x.score;
      el.querySelector('[data-quiz-feedback]').value=x.feedback||'';
    };
    const recorder=YSReview.mount(dlg.node,{
      kind:'quiz',key,archive,slot:data.slot,revision,read:()=>({items:read()}),
      apply:d=>d.items.forEach((x,i)=>write(i+1,x)),changed:()=>{dirty=true;totals();proposal?.sync();},park:()=>{dirty=false;}
    });
    function totals(){
      const rows=read(), blanks=rows.filter((x,i)=>!R.points(x.score,items[i].max,true));
      const sum=R.sum(rows.filter((x,i)=>R.points(x.score,items[i].max,true)).map(x=>x.score));
      dlg.q('#reviewSum').textContent=blanks.length?'还有 '+blanks.length+' 道待核对 · 暂计 '+sum+' 分':'合计 '+sum+' / '+data.total+' 分';
      dlg.q('#reviewSave').disabled=!!blanks.length||(!dirty&&!data.pending);
      for(const [i,row] of rows.entries())cards[i].dataset.open=String(!R.points(row.score,items[i].max,true));
    }
    totals();
    dlg.node.addEventListener('input',ev=>{
      if(ev.target.matches('[data-quiz-score]'))ev.target.closest('[data-exam-index]').dataset.assisted='false';
      if(ev.target.closest('[data-exam-index]'))recorder.auto();
    });
    if(canAssist){
      const button=dlg.q('[data-assist]'),copies=dlg.q('.review-excerpts');
      const collect=()=>[...copies.querySelectorAll('[data-copy-row]')].filter(r=>r.querySelector('[data-include]').checked)
        .map(r=>({no:Number(r.dataset.copyRow),...Object.fromEntries([...r.querySelectorAll('[data-copy]')].map(x=>[x.dataset.copy,x.value]))}));
      copies.oninput=()=>{
        button.disabled=!collect().length;
        dlg.q('.st-recommend').hidden=true;
      };
      button.onclick=()=>run(button,async()=>{
        const excerpts=collect();
        copies.inert=true;
        try{
          const result=await api('assist',{key,kind:'quiz-grade',revision,excerpts,...reviewParams(dlg.node)});
          if(!dlg.node.open)return;
          proposal=YSReview.compare(dlg.node,result,{
            label:no=>'第 '+no+' 题 · '+items[no-1].max+' 分',current:no=>read()[no-1],write,complete:recorder.auto
          });
          dlg.q('.st-recommend').scrollIntoView({block:'nearest'});
        }finally{copies.inert=false;}
      },dlg.status,'正在核对');
    }
    const save=dlg.q('#reviewSave');
    save.onclick=async()=>{
      const rows=read(), total=R.sum(rows.map(x=>x.score));
      if((amend||!data.pending)&&!recorder.reason()){msg(dlg.status,'请填写本次调整的理由','warn');dlg.q('[data-change-note]').focus();return;}
      if(amend&&!await confirm('登记补评？','本次确认 '+total+' 分，保留原卷和原始评分。','确认补评'))return;
      if(!amend&&!data.pending && !await confirm('更新这份成绩？','原成绩 '+data.score+' 分，本次确认 '+total+' 分。上次分数会保留在调整记录。','确认更新'))return;
      dlg.body.inert=true;
      try{
        await dlg.act(save,async()=>{
          const saved=await api('quiz/review',{key,archive,revision,items:rows,...recorder.metadata(),proposals:proposal?.audit()});
          recorder.clear();
          dirty=false;dlg.close();YS.notice('已确认 '+student.name+' 的成绩 · '+saved.score+' / '+saved.total+' 分');
          if(after)await after();
        },'正在保存');
      }finally{dlg.body.inert=false;}
    };
  }
  async function insights(archive,owner){
    const {items,missing}=await api('quiz/insights',{archive});
    if(owner&&!owner.open)return;
    const dlg=dialog({title:'逐题分析',kicker:(archive?'历史试卷':'本次考试')+' / '+items.length+' 道试题',wide:true,
      html:`<p class="st-hint">按各题已评分的得分率从低到高排列。分配按实际试卷统计，打开按学员设备显示试卷的回执统计。空答计零，未交和待评不计分。</p>
        ${missing?`<div class="st-feedback" data-tone="warn">${missing} 份答卷缺少原卷，保留成绩汇总。</div>`:''}
        <div class="st-button-row">${['',...R.types].map(t=>`<button data-insight="${t}" aria-pressed="${!t}">${R.names[t]||'全部'}</button>`).join('')}</div>
        <div class="st-stack" data-analysis></div>`,
      foot:'<button class="btn primary" data-dismiss>完成</button>'});
    function show(type){
      const group=items.filter(q=>!type||type===q.type);
      dlg.node.querySelectorAll('[data-insight]').forEach(b=>b.setAttribute('aria-pressed',String(type===b.dataset.insight)));
      dlg.q('[data-analysis]').innerHTML=group.map(x=>`<article class="exam-insight">
        <div class="st-row"><span class="st-tag">${e(R.names[x.type])}</span><strong>${x.rate==null?'未出分':x.rate+'%'}</strong></div>
        <b>${e(x.q)}</b><div class="exam-track"><i style="--pct:${Math.min(100,Math.max(0,x.rate||0))}%"></i></div>
        <p class="st-hint">分配 ${x.assigned??'未记录'}　打开 ${x.opened??'未记录'}　交卷 ${x.submitted}　空答 ${x.blank}　已评 ${x.graded}　待评 ${x.pending}</p>
        ${x.explanation?`<p class="st-hint">讲解提示　${e(x.explanation)}</p>`:''}</article>`).join('')||'<div class="st-empty">还没有该题型的作答数据。</div>';
      YS.cascade(dlg.node.querySelectorAll('.exam-insight'));
    }
    dlg.node.querySelectorAll('[data-insight]').forEach(b=>b.onclick=()=>show(b.dataset.insight));
    show('');
  }
  function mount(root,getState,refresh){
    const initial=new URLSearchParams(location.search).get('exam');
    let filter=['pending','missing','graded'].includes(initial)?initial:'all',query='',page=1;
    root.innerHTML=`<section class="st-block" id="examRoster">
        <div class="st-title"><div><div class="st-tag">答卷与成绩</div><h3 id="reviewProgress">本次考试</h3></div>
          <div class="st-actions"><button class="btn sm" id="quizInsights">${icon('chart')} 逐题分析</button>
            <a class="btn sm ghost" id="quizCsv" href="${YSStudio.route('/api/quiz-export.csv')}">${icon('download')} 导出成绩</a>
            <button class="btn sm primary" id="nextQuiz">复核下一份 ${icon('arrow')}</button></div>
        </div>
        <div class="st-row"><div id="examFilters" class="st-button-row"></div>
          <input type="search" id="quizSearch" aria-label="搜索姓名、尾号或分组" placeholder="姓名、尾号或分组"></div>
        <div id="quizStudents" class="exam-list"></div>
        <details><summary>分组得分与完成情况</summary><div id="quizGroups"></div></details>
      </section>`;
    const id=k=>document.getElementById(k);
    function sync(){
      const state=getState(),q=state.quiz, students=state.students;
      const n={all:students.length,pending:q.pending,graded:q.graded,missing:students.filter(s=>s.quizAssigned&&!s.quizAnswered).length};
      const labels={all:'全班',pending:'待阅',graded:'已评',missing:'未交'};
      update(id('examFilters'),Object.keys(n).map(k=>`<button data-qfilter="${k}" aria-pressed="${filter===k}">${labels[k]} ${n[k]}</button>`).join(''));
      id('nextQuiz').disabled=!q.pending;
      id('quizInsights').disabled=!q.answered;
      id('quizCsv').hidden=!q.answered||!YSAccess.can(getState().role,'export');
      id('reviewProgress').textContent=q.paper?modeName(q.paper.mode||q.config.mode)+' · '+q.answered+' 份答卷 · 已评均分 '+(q.avg??'—'):'尚未发卷';
      const matches=s=>[s.name,s.tail,s.group].join(' ').toLowerCase().includes(query);
      const rows=students.filter(s=>matches(s) && (filter==='all'||s.quizAssigned&&filter===(s.quizPending?'pending':s.quizAnswered?'graded':'missing')))
        .sort((a,b)=>Number(b.quizPending)-Number(a.quizPending)||Number(b.quizAnswered)-Number(a.quizAnswered)||b.quizScore-a.quizScore);
      const pages=Math.max(1,Math.ceil(rows.length/30));
      page=Math.min(page,pages);
      const list=rows.slice((page-1)*30,page*30).map(s=>`<div class="exam-person">
        <div><b>${e(s.name)}</b><span class="st-hint">${e(s.tail)}　${s.group?e(s.group)+' 组':'未分组'}</span></div>
        <span class="st-hint">${e(date(s.quizAt))}</span>
        <span class="st-chip ${s.quizPending?'warn':s.quizAnswered?'good':''}">${s.quizPending?'待阅卷':s.quizAnswered?s.quizScore+' / '+s.quizTotal:s.quizAssigned?'未提交':'未分配'}</span>
        <button class="btn sm ${s.quizPending?'primary':'ghost'}" data-quiz-detail="${e(s.key)}" ${s.quizAnswered?'':'disabled'}>${s.quizPending?'复核':'查看'}</button>
      </div>`).join('')||'<div class="st-empty">没有匹配的学员</div>';
      update(id('quizStudents'),list+(pages>1?`<div class="st-end exam-pages"><button class="btn sm" data-qpage="-1" ${page===1?'disabled':''}>上一页</button><span>${page} / ${pages}</span><button class="btn sm" data-qpage="1" ${page===pages?'disabled':''}>下一页</button></div>`:''));
      update(id('quizGroups'),q.groups.map(g=>`<div class="exam-person">
        <b>${e(g.name||g.id||'未分组')}</b><span class="st-hint">已交 ${g.answered} / ${g.members}</span>
        <span class="st-hint">待阅 ${g.pending}</span><span>已评均分 ${g.avg??'—'}</span></div>`).join('')||'<p class="st-hint">还没有分组数据</p>');
    }
    id('quizSearch').oninput=ev=>{query=ev.target.value.trim().toLowerCase();page=1;sync();};
    root.onclick=ev=>{
      const b=ev.target.closest('button');
      if(!b)return;
      if(b.id==='quizInsights'){run(b,()=>insights());return;}
      if(b.dataset.qfilter){filter=b.dataset.qfilter;page=1;sync();return;}
      if(b.dataset.qpage){page+=Number(b.dataset.qpage);sync();id('examRoster').scrollIntoView();return;}
      const key=b.id==='nextQuiz'?getState().students.find(x=>x.quizPending)?.key:b.dataset.quizDetail;
      if(key)run(b,()=>open(key,null,getState().model,refresh));
    };
    return {sync};
  }
  return {open,insights,mount,modeName,date};
})();
