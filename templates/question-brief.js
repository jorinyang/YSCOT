// The reusable instructions stay separate from this generation's private text.
window.YSBrief=(()=>{
  'use strict';
  const {R,e,icon,api,dialog,confirm,msg,update,modelLink,exportJson}=YSStudio;
  const {types,names}=R;
  const format='yscot.question-brief.v1';
  const bars=rows=>`<div class="brief-track" aria-hidden="true">${rows.map(x=>`<span style="flex-grow:${x.weight}"></span>`).join('')}</div>`;
  function progress(brief,list){
    const plan=R.blueprint(brief),check=R.coverage(brief,list);
    if(check.errors.length)return '';
    const missing=list.filter(x=>!x.quote).length;
    const diff=check.matches.some(m=>m.target!==m.count);
    return `<div class="brief-report">
      <div class="st-row"><strong>${e(brief.name)} · ${e(brief.level)}</strong><span>候选 ${list.length} / ${plan.count} 题 · 按模板 ${check.points} / ${plan.points} 分</span></div>
      <p class="st-hint">${e(brief.focus)}${brief.citation?'　出处 '+e(brief.citation):''}</p>
      <div class="brief-tags">${check.matches.map(x=>`<span data-diff="${x.target!==x.count}">${e(x.label)} <b>${x.count} / ${x.target}</b></span>`).join('')}</div>
      ${diff?'<p class="brief-caution">覆盖与要求不一致，可逐题修改知识点、补题或移除。确认前请检查差异。</p>':''}
      ${missing?`<p class="brief-caution">${missing} 题缺少可核对的材料摘录，请核实依据。摘录仅供备题。</p>`:''}
      <p class="st-hint">比例核对本批候选。组卷仍按题型从整库抽取，需要限于本批时请先核对题库范围。</p>
    </div>`;
  }
  async function open(model,onSuccess,apply){
    const dlg=dialog({wide:true,title:'命题要求',kicker:'准备题库 · 命题模板',confirmClose:()=>dirty||!!value('source'),html:`
      <div class="st-row"><div class="st-button-row">${R.examPresets.map((p,i)=>`<button data-preset="${i}">${e(p.name)}</button>`).join('')}</div>${modelLink(model)}</div>
      <div class="brief-library"><label>本场模板<select data-library disabled><option value="">正在读取…</option></select></label>
        <div class="st-actions">
          <button class="btn sm" data-brief-save disabled>保存模板</button><button class="btn sm ghost" data-copy hidden>另存</button>
          <button class="btn sm ghost" data-import>导入</button><input type="file" accept=".json" data-file hidden aria-label="导入命题模板">
          <button class="btn sm ghost" data-export>导出</button><button class="btn sm ghost" data-remove hidden>移除</button>
        </div>
      </div>
      <div class="brief-cols">
        <section class="st-stack">
          <label>模板名称<input data-name maxlength="64"></label>
          <div class="st-pair">
            <label>授课对象<input data-audience maxlength="150" placeholder="如 新入职的项目经理"></label>
            <label>难度<select data-level><option>基础</option><option>应用</option><option>综合</option></select></label>
          </div>
          <label>教学目标与考核边界<textarea data-focus rows="3" maxlength="500" required></textarea></label>
          <label>出处<input data-citation maxlength="160" placeholder="如 课程讲义第三节 · 2026 版，第 10 至 14 页"></label>
          <p class="st-hint">模板供本场讲师和助教复用。保存、导出均不含下方素材。出处留在题库，不发送给模型。</p>
        </section>
        <section class="st-stack">
          <div class="brief-units">
            <div><span>题型</span><span>数量</span><span>每题分值</span><span>小计</span></div>
            ${types.map(t=>`<div><label for="brief-n-${t}">${names[t]}</label>
              <input aria-label="${names[t]}数量" id="brief-n-${t}" data-count="${t}" type="number" min="0" max="20" step="1">
              <input aria-label="${names[t]}每题分值" data-score="${t}" type="number" min="0" max="1000" step="0.1">
              <b data-subtotal="${t}"></b></div>`).join('')}
          </div>
          <div class="st-row"><h3>知识点占比</h3><button class="btn sm ghost" data-add>${icon('plus')} 增加知识点</button></div>
          <div data-topics></div>
          <div class="st-hint" data-allocation></div>
        </section>
      </div>
      <label>本次命题素材<textarea data-source maxlength="12000" rows="4" placeholder="粘贴已脱敏的讲义、案例或知识点。只组卷或保存模板时可留空。"></textarea></label>
      <p class="st-hint">点击「生成候选题」才会把素材、教学目标、授课对象、难度、知识点题量和题型分值送至上方模型。每次最多 20 题。需校对后再入库。</p>`,
      foot:`<span class="st-hint" id="generateCount" role="status"></span>
        <button class="btn ghost" data-plan-only>仅套用题量与分值</button>
        <button class="btn primary" data-generate>${icon('bolt')} 生成候选题</button>`});
    const {node,q,body,status,act}=dlg;
    node.classList.add('brief-dialog');
    const field=k=>q('[data-'+k+']'),value=k=>field(k).value.trim();
    const units=(k,t)=>q('[data-'+k+'="'+t+'"]');
    const library=field('library'),save=field('brief-save'),topics=field('topics');
    const keys=['name','level','focus','audience','citation'];
    let dirty=false,lib=null,selected='',basis='';
    function readTopics(){
      return [...topics.children].map(row=>({label:row.querySelector('[data-topic]').value.trim(),weight:row.querySelector('[data-weight]').value}));
    }
    function current(){
      return R.blueprint({...Object.fromEntries(keys.map(k=>[k,value(k)])),topics:readTopics(),
        counts:R.byType(t=>units('count',t).value),scores:R.byType(t=>units('score',t).value)});
    }
    function recount(){
      const {config,count,points,errors,targets}=current();
      const invalid=!!errors.length,rows=config.topics;
      dirty=JSON.stringify(config)!==basis;
      for(const t of types)units('subtotal',t).textContent=R.sum([config.counts[t]*config.scores[t]]);
      msg(q('#generateCount'),invalid?errors[0]:count+' 道 · '+points+' 分',invalid?'error':'');
      for(const key of ['generate','export','plan-only'])field(key).disabled=invalid;
      save.disabled=invalid||!lib;
      field('add').disabled=rows.length>=10;
      update(field('allocation'),!rows.length?'不限定知识点。也可指定比例，系统会将题量分配为整数。':
        (targets.length?bars(rows):'')+'合计 '+R.sum(rows.map(x=>x.weight))+'%　'+targets.map(x=>e(x.label)+' '+x.count+' 题').join(' · '));
    }
    function drawTopics(rows){
      topics.innerHTML=rows.map(({label,weight},i)=>`<div class="brief-topic">
        <input aria-label="知识点 ${i+1}" data-topic maxlength="48" placeholder="知识点 ${i+1}" value="${e(label)}">
        <input aria-label="知识点 ${i+1} 占比" data-weight type="number" min="1" max="100" step="1" value="${e(weight)}"><span>%</span>
        <button class="btn sm ghost st-icon" aria-label="删除知识点 ${i+1}" data-drop="${i}">${icon('close')}</button>
      </div>`).join('');
    }
    function load(config,id='',index=-1){
      selected=id;
      library.value=id;
      save.textContent=id?'更新模板':'保存模板';
      field('copy').hidden=field('remove').hidden=!id;
      for(const key of keys)field(key).value=config[key]||'';
      for(const t of types)for(const k of ['count','score'])units(k,t).value=config[k+'s'][t]??0;
      drawTopics(config.topics||[]);
      node.querySelectorAll('[data-preset]').forEach(b=>b.setAttribute('aria-pressed',String(+b.dataset.preset===index)));
      basis=JSON.stringify(current().config);
      msg(status);recount();
      YS.pop(q('#generateCount'));
    }
    function replace(){
      return !dirty||confirm('切换命题要求？','未保存的要求将被替换。本次命题素材仍会保留。','切换');
    }
    function setLibrary(data){
      lib=data;library.disabled=false;
      library.innerHTML='<option value="">选择已保存的模板</option>'+data.items.map(x=>`<option value="${e(x.id)}">${e(x.name)} · 第 ${x.versionNo} 版 · ${e(x.editor.name)}</option>`).join('');
      library.value=selected;recount();
    }
    const guard=async handler=>{
      body.inert=true;
      try{return await handler();}finally{body.inert=false;}
    };
    node.addEventListener('input',ev=>{
      if(![library,field('file')].includes(ev.target))recount();
    });
    node.querySelectorAll('[data-preset]').forEach(b=>b.onclick=async()=>{
      if(await replace())load(R.examPresets[+b.dataset.preset],'',+b.dataset.preset);
    });
    library.onchange=async()=>{
      const item=lib.items.find(x=>x.id===library.value);
      if(item&&await replace())load(item,item.id);
      else library.value=selected;
    };
    field('add').onclick=()=>{
      const rows=readTopics();
      const assigned=R.sum(rows.map(x=>x.weight));
      if(rows.length===1&&assigned===100)rows[0].weight=50;
      rows.push({label:'',weight:Math.max(1,100-R.sum(rows.map(x=>x.weight)))});
      drawTopics(rows);recount();
      topics.lastElementChild.querySelector('input').focus();
      YS.reveal(topics.lastElementChild);
    };
    topics.onclick=ev=>{
      const btn=ev.target.closest('[data-drop]');
      if(!btn)return;
      const rows=readTopics();rows.splice(+btn.dataset.drop,1);
      drawTopics(rows);recount();field('add').focus();
    };
    field('copy').onclick=()=>{
      const config=current().config;config.name=config.name.slice(0,59)+' · 副本';
      load(config);basis='';recount();
      field('name').select();field('name').focus();
    };
    save.onclick=()=>act(save,()=>guard(async()=>{
      const {config,errors}=current();
      if(errors.length)throw Error(errors[0]);
      const result=await api('quizbrief',{action:'save',id:selected,revision:lib.revision,brief:config});
      if(!node.open)return;
      setLibrary(result);load(config,result.id);
      msg(status,'已保存为本场模板。未保存本次素材，也未调用模型。','good');
    }),'保存中').then(()=>{save.textContent=selected?'更新模板':'保存模板';});
    field('remove').onclick=()=>act(field('remove'),()=>guard(async()=>{
      const prev=lib.items.find(v=>v.id===selected);
      if(!prev||!await confirm('移除「'+prev.name+'」？','仅移除本场模板，不会修改题库和试卷。表单内容暂时保留。','移除模板',true))return;
      setLibrary(await api('quizbrief',{action:'remove',id:prev.id,revision:lib.revision}));
      selected='';library.value='';field('copy').hidden=field('remove').hidden=true;
      save.textContent='保存模板';basis='';recount();msg(status,'本场模板已移除','good');
    }),'移除中');
    field('export').onclick=()=>exportJson('弈策-命题要求-'+YSStudio.room(),{format,brief:current().config});
    field('import').onclick=()=>field('file').click();
    field('file').onchange=ev=>{
      const file=ev.target.files[0];ev.target.value='';
      if(file)act(field('import'),()=>guard(async()=>{
        if(file.size>80000)throw Error('模板应在 80 KB 以内');
        let json;
        try{json=JSON.parse((await file.text()).replace(/^\uFEFF/,''));}catch{}
        if(json?.format!==format||!json.brief)throw Error('请选择命题要求导出的 JSON 文件。题库文件请使用「导入题库」。');
        const {config,errors}=R.blueprint(json.brief);
        if(errors.length)throw Error(errors[0]);
        if(await replace()){
          load(config);basis='';recount();
          msg(status,'已读取模板，确认后可保存到本场。','good');
        }
      }),'正在读取');
    };
    field('plan-only').onclick=async()=>{
      if(node.dataset.saving)return;
      const {config,count,points}=current();
      if(!await confirm('把 '+count+' 题、'+points+' 分带入组卷？','替换本机组卷草稿的题量和分值。按题型抽取本场库存，不限制知识点。不会保存待发卷、发题或调用模型。未保存的命题要求和素材将清空。','带入组卷'))return;
      dlg.close();apply(config);
    };
    field('generate').onclick=ev=>{
      if(node.dataset.saving)return;
      act(ev.currentTarget,()=>guard(async()=>{
        const {config,errors}=current();
        if(errors.length)throw Error(errors[0]);
        const source=value('source');
        if(!source)throw Error('请先填写本次命题素材');
        const payload={kind:'questions',brief:config,source,modelRevision:q('.st-model')?.dataset.revision||undefined};
        const result=await api('assist',payload);
        if(!node.open)return;
        dlg.close();onSuccess(result.draft,config);
      }),'正在生成');
    };
    load(R.examPresets[0],'',0);
    try{
      const data=await api('quizbrief');
      if(node.open)setLibrary(data);
    }catch(err){
      if(node.open)msg(status,'本场模板暂不可用。可先导出文件。'+err.message,'error');
    }
  }
  return {open,progress};
})();
