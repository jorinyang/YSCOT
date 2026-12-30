window.YSBank=(()=>{
  'use strict';
  const {R,$,e,icon,api,dialog,confirm,run,update,msg,modelLink,exportJson}=YSStudio;
  const {types,names}=R;
  const required={
    choice:[/^(题目|题干|问题)$/,/^(答案|选项)?A$/,/^(答案|选项)?B$/,/^(答案|选项)?C$/,/^(答案|选项)?D$/,/^(正确答案|答案|标准答案)(字母)?$/],
    judge:[/^(题目|题干|问题)$/, /^(正确答案|答案|标准答案)(\(对\/错\))?$/],
    blank:[/^(题目|题干|问题)$/, /^(正确答案|答案|标准答案)$/],
    short:[/^(题目|题干|问题)$/, /^(参考答案|答案|标准答案)$/]
  };
  const provenance=['题号','知识点','出处','材料摘录','原始位置'];
  async function exportExcel(rows){
    await ensureXLSX();
    const book=XLSX.utils.book_new();
    const headers={
      choice:['题目','答案A','答案B','答案C','答案D','正确答案','解析'],
      judge:['题目','正确答案（对/错）','解析'],
      blank:['题目','答案','解析','匹配方式','指定单位','绝对容差','其他可接受答案'],
      short:['题目','参考答案','评分要点']
    };
    for(const type of types){
      const data=[[...headers[type],...provenance]];
      for(const raw of rows.filter(x=>x.type===type)){
        const q=R.question(raw),row=[q.q];
        if(type==='choice')for(let i=0;i<4;i++)row.push(q.options[i]||'');
        row.push(type==='short'?q.ref:q.answer,q.explanation);
        if(type==='blank'){
          const r=q.rule;
          row.push(r?r.mode==='number'?'数字':'严格':'',r?.unit,r?.tolerance,r?.accepted?.join('\n'));
        }
        row.push(q.sourceId,q.topic,q.citation,q.quote,q.source);
        data.push(row.map(cell=>String(cell??'')));
      }
      const sheet=XLSX.utils.aoa_to_sheet(data);
      sheet['!cols']=data[0].map((v,i)=>({wch:i===0?44:['解析','参考答案','评分要点','材料摘录','出处'].includes(v)?36:20}));
      XLSX.utils.book_append_sheet(book,sheet,names[type]);
    }
    const buffer=XLSX.write(book,{type:'array',bookType:'xlsx',compression:true});
    const href=URL.createObjectURL(new Blob([buffer],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
    const link=document.createElement('a');
    link.href=href;link.download='弈策-题库-'+YSStudio.room()+'.xlsx';link.click();
    setTimeout(()=>URL.revokeObjectURL(href),3500);
  }
  function fromSheet(workbook){
    const list=[],warnings=[];
    for(const title of workbook.SheetNames){
      if(/^(填写说明|模板说明|说明)$/.test(title.trim()))continue;
      const type=types.find(t=>title.trim().startsWith(names[t]));
      const sheet=workbook.Sheets[title];
      if(!type){warnings.push('未读取工作表「'+title+'」');continue;}
      if(!sheet?.['!ref'])continue;
      const range=XLSX.utils.decode_range(sheet['!fullref']||sheet['!ref']);
      if(range.e.r>3000||range.e.c>99)throw Error('「'+title+'」范围过大，请移除多余空行和空列后重试');
      const data=XLSX.utils.sheet_to_json(sheet,{header:1,range:0,blankrows:true,defval:'',raw:false});
      const headers=(data[0]||[]).map(v=>String(v).normalize('NFKC').trim().replace(/\s/g,'').toUpperCase());
      const mismatch=required[type].findIndex((match,i)=>!match.test(headers[i]||''));
      if(mismatch!==-1)throw Error('「'+title+'」第 '+String.fromCharCode(65+mismatch)+' 列表头不匹配，请对照导入模板');
      const extra=required[type].length;
      const hasExtra=/^(解析|答案解析|评分要点|评分标准|说明)$/.test(headers[extra]||'');
      const extended=type==='blank'&&headers[3]==='匹配方式';
      const v2=['匹配方式','指定单位','绝对容差','其他可接受答案'];
      if(extended&&(!hasExtra||!v2.every((label,j)=>headers[j+3]===label)))throw Error('填空题 D 至 G 列请使用最新模板的判分表头');
      const start=extended?7:extra+(hasExtra?1:0);
      let width=start;
      while(width-start<provenance.length&&headers[width]===provenance[width-start])width++;
      for(let i=1;i<data.length;i++){
        const fields=(data[i]||[]).map(v=>String(v).trim());
        if(!fields.some(Boolean))continue;
        const source=title+' · 第 '+(i+1)+' 行';
        if(fields.slice(width).some(Boolean))throw Error(source+' 有未识别的列，请核对解析或评分要点表头');
        for(let c=0;c<Math.max(width,fields.length);c++)if(sheet[XLSX.utils.encode_cell({r:i,c})]?.f)throw Error(source+' 含公式，请先粘贴为值');
        const [sourceId,topic,citation,quote,origin]=fields.slice(start,width);
        const q={type,q:fields[0],explanation:hasExtra?fields[extra]:'',source:origin||source,sourceId,topic,citation,quote};
        if(origin&&origin!==source)q.importRow=source;
        if(type==='choice'){q.options=fields.slice(1,5);q.answer=fields[5]?.replace(/^答案\s*/,'');}
        else if(type==='short')q.ref=fields[1];
        else q.answer=fields[1];
        if(extended&&fields.slice(3,7).some(Boolean)){
          const m=fields[3]||'严格';
          q.rule={mode:({严格:'strict',数字:'number'})[m]||m,unit:fields[4]||'',tolerance:fields[5]||'0',
            accepted:(fields[6]||'').split(/\r?\n/).map(R.text).filter(Boolean)};
        }
        list.push(q);
      }
    }
    if(!list.length)throw Error('没有读到题目。请在四个题型工作表的第二行起填写内容。');
    if(list.length>2000)throw Error('每次最多导入 2000 道题，请缩小文件范围');
    return {list,warnings};
  }
  async function parse(file){
    if(file.size>8*1024*1024)throw Error('文件超过 8 MB，请拆分后导入');
    if(/\.json$/i.test(file.name)){
      let data;
      try{data=JSON.parse(await file.text());}catch{throw Error('JSON 结构不完整，请检查题库文件');}
      const bank=data?.bank||data;
      if(!bank||Object.keys(bank).some(t=>!types.includes(t)||!Array.isArray(bank[t])))throw Error('请选择导出的题库 JSON 文件');
      const list=R.rows(bank).map((x,i)=>({...x,keepVariant:false,source:x.source||'JSON · 第 '+(i+1)+' 题'}));
      if(!list.length||list.length>2000)throw Error('请导入 1 至 2000 道题');
      return {list,warnings:[]};
    }
    if(!/\.xlsx?$/i.test(file.name))throw Error('请选择 .xlsx、.xls 或导出的题库 JSON 文件');
    await ensureXLSX();
    let wb;
    try{wb=XLSX.read(await file.arrayBuffer(),{type:'array',sheetRows:3002,cellFormula:true});}
    catch{throw Error('无法打开工作簿，请另存为未加密的 .xlsx 后重试');}
    return fromSheet(wb);
  }
  function describe(q){
    const answers=q.type==='choice'?(q.options||[]).map((v,i)=>`<span><b>${String.fromCharCode(65+i)}</b> ${e(v)}</span>`).join(''):'';
    return `<div class="exam-question"><p>${e(q.q||'（题干为空）')}</p>
     ${answers?'<div class="exam-choices">'+answers+'</div>':''}
     <p class="exam-answer"><b>${q.type==='short'?'参考答案':'答案'}</b> ${e(q.type==='short'?q.ref:q.answer)}</p>
     ${q.type==='blank'?`<p class="st-hint">${q.rule?.mode==='number'?'数字 · 绝对容差 '+e(q.rule.tolerance||0)+(q.rule.unit?' · 单位 '+e(q.rule.unit):''):'严格匹配'}${q.rule?.accepted?.length?' · 也接受 '+q.rule.accepted.map(e).join('、'):''}</p>`:''}
     ${q.explanation?`<p class="st-hint">${q.type==='short'?'评分要点':'解析'}　${e(q.explanation)}</p>`:''}
     ${q.topic||q.citation?`<p class="brief-reference">${q.topic?'<b>'+e(q.topic)+'</b>':''} ${q.citation?'出处　'+e(q.citation):''}</p>`:''}
     ${q.quote?`<blockquote class="brief-quote">${e(q.quote)}</blockquote>`:''}</div>`;
  }
  function editor(original,save){
    const existing=original||{type:'choice'};
    let type=existing.type,dirty=false;
    const dlg=dialog({title:original?'编辑题目':'手工录题',kicker:existing.source||'题库草稿',confirmClose:()=>dirty,
      html:`<div class="st-button-row">${types.map(t=>`<button data-type="${t}">${names[t]}</button>`).join('')}</div>
        <label>题干<textarea rows="3" data-question maxlength="1500" placeholder="输入一道完整、清晰的问题">${e(existing.q||'')}</textarea></label>
        <div class="st-stack" data-answer-fields></div>
        <label><span data-reason-label></span><textarea data-explanation rows="3" maxlength="1600" placeholder="写下正确依据，简答题建议按要点列出分值">${e(existing.explanation)}</textarea></label>
        <div class="st-pair">
          <label>知识点<input data-edit-topic maxlength="48" value="${e(existing.topic)}"></label>
          <label>出处<input data-edit-citation maxlength="160" value="${e(existing.citation)}"></label>
        </div>
        <label>材料摘录 · 仅供备题<textarea maxlength="180" rows="2" data-edit-quote>${e(existing.quote)}</textarea></label>`,
      foot:`<button class="btn ghost" data-dismiss>取消</button><button class="btn primary" data-apply>${original?'确认修改':'加入草稿'}</button>`});
    const values={choice:[],judge:'',blank:'',short:'',answer:''};
    const clean=R.question(existing);
    let rule=clean.rule||{};
    if(type==='choice'){values.choice=clean.options;values.answer=clean.answer;}
    else values[type]=clean.ref||clean.answer||'';
    function select(t){
      type=t;
      dlg.node.querySelectorAll('[data-type]').forEach(el=>el.setAttribute('aria-pressed',String(el.dataset.type===t)));
      const choice=t==='choice',short=t==='short',opts=choice?['A','B','C','D']:['对','错'];
      dlg.q('[data-answer-fields]').innerHTML=choice||t==='judge'?`
        ${choice?`<div class="st-pair">${opts.map((v,i)=>`<label>选项 ${v}${i>1?'（可选）':''}<input data-option="${i}" value="${e(values.choice[i]||'')}" maxlength="500"></label>`).join('')}</div>`:''}
        <label>正确答案<select data-answer><option value="">请选择</option>${opts.map(v=>`<option ${v===(choice?values.answer:values.judge)?'selected':''}>${v}</option>`).join('')}</select></label>`:
        short?`<label>参考答案<textarea data-answer rows="4" maxlength="3000">${e(values.short)}</textarea></label>`:
          `<div class="st-pair"><label>标准答案<input data-answer maxlength="500" value="${e(values.blank)}" placeholder="例如 45"></label>
          <label>判分规则<select data-blank-mode><option value="strict">严格匹配</option><option value="number" ${rule.mode==='number'?'selected':''}>数字等价</option></select></label></div>
          <div class="st-pair" data-numeric ${rule.mode==='number'?'':'hidden'}>
            <label>指定单位（可选）<input data-unit maxlength="24" placeholder="例如 分钟" value="${e(rule.unit||'')}"></label>
            <label>绝对容差<input data-tolerance inputmode="decimal" value="${e(rule.tolerance||'0')}"></label></div>
          <p class="st-hint" data-rule-help></p>
          <label>其他可接受答案 · 每行一个<textarea rows="2" data-accepted>${e((rule.accepted||[]).join('\n'))}</textarea></label>`;
      if(t==='blank'){
        const mode=dlg.q('[data-blank-mode]');
        mode.onchange=()=>{
          const numeric=mode.value==='number';
          dlg.q('[data-numeric]').hidden=!numeric;
          dlg.q('[data-rule-help]').textContent=numeric?'全半角数字等价。允许省略指定单位，不换算单位。容差为两数允许相差的最大值。':'仅忽略首尾空格。大小写和前导零均保留，适用于编号和代码。';
        };
        mode.onchange();
      }
      dlg.q('[data-reason-label]').textContent=short?'评分要点':'解析（可选）';
      YS.reveal(dlg.q('[data-answer-fields]'));
    }
    select(type);
    function read(){
      if(type==='choice'){
        values.choice=Array.from(dlg.node.querySelectorAll('[data-option]')).map(el=>el.value);
        values.answer=dlg.q('[data-answer]').value;
      }else values[type]=dlg.q('[data-answer]').value;
      if(type==='blank'){
        const mode=dlg.q('[data-blank-mode]').value;
        rule={mode,unit:mode==='number'?dlg.q('[data-unit]').value:'',tolerance:mode==='number'?dlg.q('[data-tolerance]').value:'0',
          accepted:dlg.q('[data-accepted]').value.split(/\r?\n/).map(R.text).filter(Boolean)};
      }
    }
    dlg.node.oninput=()=>{dirty=true;};
    dlg.node.querySelectorAll('[data-type]').forEach(el=>el.onclick=()=>{read();dirty=true;select(el.dataset.type);});
    dlg.q('[data-apply]').onclick=()=>{
      read();
      const q=R.question({type,rule,sourceId:clean.sourceId,topic:dlg.q('[data-edit-topic]').value,
        citation:dlg.q('[data-edit-citation]').value,quote:dlg.q('[data-edit-quote]').value,q:dlg.q('[data-question]').value,options:values.choice,
        answer:type==='choice'?values.answer:values[type],ref:values.short,explanation:dlg.q('[data-explanation]').value});
      const issue=R.questionIssue(q);
      if(issue){msg(dlg.status,issue,'error');return;}
      dlg.close();save({...q,source:existing.source||'手工录入',importRow:existing.importRow});
    };
  }
  function group(list){
    const bank=R.empty();
    for(const q of list)bank[q.type].push(R.question(q));
    return bank;
  }
  function needsCheck({q,solution,hints}){
    if(hints?.length)return true;
    if(!solution)return false;
    return !!solution.issue||(q.type!=='short'&&(q.type==='blank'?!R.acceptsBlank(q,solution.answer):solution.answer!==q.answer));
  }
  function reviewGap(draft,rows){
    if(!draft?.brief)return '';
    const pending=rows.filter(row=>!row.solution);
    const compared=rows.filter(row=>row.solution?.basis).length;
    const progress='独立试做 '+(rows.length-pending.length)+'/'+rows.length+' 道，已对照材料 '+compared+' 道。';
    return progress+(pending.length?'第 '+pending.map(row=>row.i+1).join('、')+' 题尚未试做。可按页试做或自行核对。':'请另行核实算式、题意和跨题提示。');
  }
  function blindVerdict(q,solution){
    if(!solution)return '';
    const same=q.type==='blank'?R.acceptsBlank(q,solution.answer):solution.answer===q.answer;
    const mismatch=q.type!=='short'&&!same;
    const label=mismatch?'答案有分歧':solution.issue?'试做有疑点':q.type==='short'?'对照评分要点':'客观答案一致';
    return `<div class="blind-result" data-check="${mismatch||solution.issue?'warn':'ok'}">
      <div class="st-row"><b>${label}</b><span class="st-hint">独立试做 · ${e(solution.model)}${solution.withQuote?' · 含摘录':''}</span></div>
      <p><strong>${e(solution.answer||'条件不足')}</strong>　${e(solution.reason)}</p>
      ${solution.basis?`<p><b>原材料 · ${e(solution.alignment)}</b>　${e(solution.basis)}</p>`:''}
      ${solution.issue?`<p class="st-hint" data-tone="warn">请核对　${e(solution.issue)}</p>`:''}</div>`;
  }
  function checkDraft(rows,model,done,original=''){
    const dlg=dialog({title:'先试做，再核对',kicker:'题库校对 · 本页 '+rows.length+' 道',wide:true,
      html:`<div class="st-row">${modelLink(model)}<span class="st-hint">本次为一次单独的模型请求</span></div>
        <p class="st-hint">默认只发送所选题目的题型、题干与选项。原答案、解析和判分规则留在本机比对。简答题请对照复核，试做结果不会改写题库。</p>
        <label class="st-check"><input type="checkbox" data-with-quotes> 同时发送所选题目的材料摘录</label>
        <label class="st-check"><input type="checkbox" data-compare-source> 对照原材料核查题设、对象和数据口径</label>
        <label data-source-row hidden>本次一并发送的材料 · 请先脱敏
          <textarea rows="5" data-audit-source maxlength="12000" placeholder="粘贴可外发的原始材料，不要填写答案或解析">${e(original)}</textarea>
          <span class="st-hint">用于复算原始条件。原文不会保存到题库，仍需讲师确认。</span></label>
        <div class="blind-choices">${rows.map(({q,i},j)=>`<div>
          <label class="st-check"><input type="checkbox" data-solve="${j}" checked> 第 ${i+1} 题 · ${names[q.type]}</label>
          <p>${e(q.q)}</p>
          ${q.options?.map((o,n)=>`<p class="st-hint">${'ABCD'[n]}　${e(o)}</p>`).join('')||''}
          ${q.quote?`<blockquote class="brief-quote" hidden>${e(q.quote)}</blockquote>`:''}
          </div>`).join('')}</div>`,
      foot:`<button class="btn ghost" data-dismiss>取消</button><button class="btn primary" data-solve-now>发送所选题目试做</button>`});
    const compare=dlg.q('[data-compare-source]');
    compare.onchange=()=>dlg.q('[data-source-row]').hidden=!compare.checked;
    const withQuotes=dlg.q('[data-with-quotes]');
    withQuotes.closest('label').hidden=!rows.some(r=>r.q.quote);
    withQuotes.onchange=()=>dlg.node.querySelectorAll('blockquote').forEach(el=>el.hidden=!withQuotes.checked);
    dlg.q('[data-solve-now]').onclick=ev=>dlg.act(ev.currentTarget,async()=>{
      const selected=[...dlg.node.querySelectorAll('[data-solve]:checked')].map(el=>rows[+el.dataset.solve]);
      if(!selected.length)throw Error('请至少选择一道题');
      const includeQuotes=withQuotes.checked;
      const material=compare.checked?dlg.q('[data-audit-source]').value.trim():'';
      if(compare.checked&&!material)throw Error('请先填写可发送的原材料');
      const questions=selected.map(({q})=>({type:q.type,q:q.q,options:q.options,...(includeQuotes?{quote:q.quote}:{})}));
      dlg.body.inert=true;
      try{
        const result=await api('assist',{kind:'question-check',questions,includeQuotes,...(material?{compareSource:true,source:material}:{}),modelRevision:model?.revision});
        if(!dlg.node.open)return;
        dlg.close();
        done(selected,result,includeQuotes);
      }finally{dlg.body.inert=false;}
    },'正在独立试做');
  }
  function listHtml(rows,{prefix,page,limit=8,preview=false,editable=false}){
    const start=(page-1)*limit;
    const body=rows.slice(start,start+limit).map(({q,error,source,i,peer,variant,duplicate,solution,hints})=>`<article class="exam-bank-row" data-issue="${!!error}">
      <div class="exam-number">${String(i+1).padStart(2,'0')}</div><div class="st-stack">
        <div class="st-actions"><span class="st-chip">${names[q.type]}</span>${source?`<span class="st-hint">${e(source)}</span>`:''}
          ${error?`<b class="st-danger">${e(error)}</b>`:''}</div>
        ${q.sourceId?`<span class="st-hint">题号 ${e(q.sourceId)}</span>`:''}
        ${peer?`<div class="question-contrast">
          <section><b>${peer.inBank?'本场题库':'已有草稿'} · ${e(peer.q.source||'第 '+(peer.i+1)+' 题')}</b>${describe(peer.q)}</section>
          <section><b>本题 · ${e(source||'第 '+(i+1)+' 题')}</b>${describe(q)}</section>
        </div>${variant?`<button class="btn sm" data-variant="${i}" aria-pressed="${!!q.keepVariant}">${q.keepVariant?'已确认保留两题 · 撤销':'比较后保留两题'}</button>`:duplicate?'<span class="st-hint">题干、答案、选项、解析及判分规则一致。可从草稿移除这题。</span>':''}`:describe(q)}${hints?.length?`<p class="st-hint" data-tone="warn" data-cue>${e(hints.join('。'))}。</p>`:''}${blindVerdict(q,solution)}</div>
      ${editable?`<div class="st-actions"><button class="btn sm ghost" data-${prefix}-edit="${i}">编辑</button>
      ${preview?`<button class="btn sm ghost st-icon" aria-label="移除第 ${i+1} 题" data-${prefix}-remove="${i}">${icon('trash')}</button>`:''}</div>`:''}
      </article>`).join('');
    const pages=Math.ceil(rows.length/limit);
    return (body||'<div class="st-empty">没有匹配的题目</div>')+(pages>1?`<div class="st-end exam-pages">
      <button class="btn sm ghost" data-${prefix}-page="${page-1}" ${page<=1?'disabled':''}>上一页</button>
      <span>${page} / ${pages}</span><button class="btn sm" data-${prefix}-page="${page+1}" ${page>=pages?'disabled':''}>下一页</button></div>`:'');
  }
  function mount(root,{getState,getBank,reload,toPlan,setPlan}){
    let bank=[],revision='',draft=null,checked=[],onlyIssues=false,query='',type='',page=1,previewPage=1;
    const solutions=new WeakMap(),sources=new WeakMap();
    let visible=[];
    const storageKey='exam-draft-v1';
    const remembered=YSStudio.storage(storageKey);
    if(remembered?.list?.length && remembered.list.every(x=>x&&types.includes(x.type)))draft=remembered;
    root.innerHTML=`<div class="exam-origins">
      <div class="st-block exam-origin from-model"><div class="st-row"><span class="exam-symbol">${icon('bolt')}</span><span id="quizModel"></span></div><div><h3>命题模板</h3><p class="st-hint">保存命题要求，按知识点出题或套用题量与分值。</p></div>
        <button class="btn st-glow" id="quizGen">设定要求与出题 ${icon('arrow')}</button></div>
      <div class="st-block exam-origin from-sheet"><div class="st-row"><span class="exam-symbol">${icon('grid')}</span><a class="st-inline st-hint" id="quizTpl" href="/assets/yscot-quiz.xlsx" download="弈策-题库导入模板.xlsx">${icon('download')} Excel 模板</a></div>
        <div><h3>导入题库</h3><p class="st-hint">支持 Excel 和题库 JSON，在本机预览并校验。</p></div>
        <button class="btn" id="pickQuizFile">选择题库文件 ${icon('folder')}</button>
        <a class="st-inline st-hint" href="/demo#practice" target="_blank" rel="noopener">样例题库与组卷方案 ${icon('upRight')}</a>
        <input id="quizFile" type="file" hidden aria-label="选择题库" accept=".xlsx,.xls,.json"></div>
      <div class="st-block exam-origin"><div class="st-row"><span class="exam-symbol">${icon('edit')}</span><a class="st-inline st-hint" href="${YSStudio.route('/flow')}#exam/1" target="_blank" rel="noopener">考试流程 ${icon('upRight')}</a></div>
        <div><h3>手工录题</h3><p class="st-hint">逐道编辑题干、选项、标准答案与解析。</p></div>
        <button class="btn" id="quizManual">新增题目 ${icon('plus')}</button></div>
      </div>
      <div id="bankNotice" class="st-feedback" role="status" hidden></div>
      <section class="st-block exam-preview" id="examPreview" hidden>
        <div class="st-title"><div><div class="st-tag" id="quizSource"></div><h3 id="examPreviewTitle" tabindex="-1">题目草稿</h3></div>
          <div class="st-actions"><button class="btn ghost sm" id="quizExportDraft">导出草稿</button><button class="btn ghost sm" id="quizDiscard">放弃草稿</button></div></div>
        <div class="st-row"><div class="st-button-row"><button data-mode="append">追加到题库</button><button data-mode="replace">替换整库</button></div>
          <div class="st-actions"><button class="btn sm" id="quizBlind">本页独立试做</button><button class="btn ghost sm" id="examIssues">只看问题</button><button class="btn ghost sm" id="examDedupe">移除重复题</button></div></div>
        <div id="briefCoverage" hidden></div>
        <div class="st-feedback" id="examWarning" hidden></div>
        <div id="examPreviewList"></div>
        <div class="st-dock" data-dirty="true"><span id="examDecision" class="st-hint" role="status"></span><div class="st-actions">
          <button class="btn sm ghost" id="moreManual">${icon('plus')} 再添一题</button>
          <button class="btn primary" id="quizCommit">确认入库</button></div></div>
        <div class="st-feedback" id="examCommitMessage" role="status" hidden></div>
      </section>
      <section class="st-block" id="savedBank">
        <div class="st-title"><h3 id="savedBankTitle">本场题库</h3>
          <div class="st-actions"><button id="excelBank" class="btn ghost sm">导出 Excel</button><button id="exportBank" class="btn ghost sm">${icon('download')} 导出 JSON</button><button class="btn primary sm" id="toPlan">组卷 ${icon('arrow')}</button></div>
        </div>
        <div id="bankTools" class="st-row"><div class="st-button-row" id="bankFilters"></div>
          <input type="search" id="bankSearch" aria-label="搜索题干、题号、知识点或出处" placeholder="题干、题号、知识点或出处"></div>
        <div id="savedQuestions"></div>
      </section>`;
    function remember(){
      const ok=YSStudio.storage(storageKey,draft);
      if(!ok)msg($('bankNotice'),'当前标签页无法暂存题库，请离开前导出草稿','warn');
    }
    function drawBank(){
      const state=getState();
      update($('quizModel'),modelLink(state.model));
      $('excelBank').disabled=$('exportBank').disabled=$('toPlan').disabled=!bank.length;
      $('savedBankTitle').textContent='本场题库 · '+bank.length+' 道';
      $('bankTools').hidden=!bank.length;
      if(!bank.length){
        update($('savedQuestions'),'<div class="st-empty"><b>还没有试题</b>从上方选择一种方式备题，校对后再组卷。</div>');return;
      }
      update($('bankFilters'),['',...types].map(t=>`<button data-filter="${t}" aria-pressed="${t===type}">${names[t]||'全部'} ${t?bank.filter(x=>x.type===t).length:bank.length}</button>`).join(''));
      const display=bank.map((q,i)=>({q,i,source:q.source})).filter(({q})=>(!type||q.type===type)&&[q.q,q.sourceId,q.citation,q.topic].join(' ').toLowerCase().includes(query));
      page=Math.min(page,Math.max(1,Math.ceil(display.length/8)));
      update($('savedQuestions'),listHtml(display,{prefix:'saved',page,editable:!state.closed&&!state.quiz.paper?.active&&!draft}));
    }
    function drawDraft(scroll=false){
      const pane=$('examPreview');
      pane.hidden=!draft;
      const closed=!!getState().closed;
      $('quizGen').disabled=$('pickQuizFile').disabled=closed||!!draft;
      $('quizManual').disabled=closed;
      if(!draft){drawBank();return;}
      const hints=R.draftHints(draft.list,draft.mode==='append'?bank:[]);
      checked=R.inspect(draft.list,draft.mode==='append'?bank:[]).map((row,i)=>({...row,i,hints:hints[i],solution:solutions.get(draft.list[i]),source:[draft.list[i].importRow,draft.list[i].source].filter(Boolean).join(' · ')}));
      const invalid=checked.filter(row=>row.error), duplicates=checked.filter(row=>row.duplicate);
      $('briefCoverage').hidden=!draft.brief;
      if(draft.brief)update($('briefCoverage'),YSBrief.progress(draft.brief,draft.list));
      $('quizSource').textContent=draft.title;
      $('examPreviewTitle').textContent='待校对 '+checked.length+' 道 · '+invalid.length+' 道需处理';
      pane.querySelectorAll('[data-mode]').forEach(el=>{
        el.setAttribute('aria-pressed',String(el.dataset.mode===draft.mode));
        el.disabled=draft.editing&&el.dataset.mode==='append';
      });
      const issues=checked.filter(row=>row.error||needsCheck(row));
      $('examIssues').hidden=!issues.length;
      if(!issues.length)onlyIssues=false;
      $('examIssues').textContent=onlyIssues?'看全部':'只看问题';
      $('examDedupe').hidden=!duplicates.length;
      const display=onlyIssues?issues:checked;
      previewPage=Math.max(1,Math.min(previewPage,Math.ceil(display.length/8)));
      visible=display.slice((previewPage-1)*8,previewPage*8);
      $('quizBlind').disabled=!visible.length||closed;
      update($('examPreviewList'),listHtml(display,{prefix:'draft',page:previewPage,preview:true,editable:true}));
      const stale=draft.revision!==revision;
      const active=getState().quiz.paper?.active;
      const size=draft.list.length+(draft.mode==='append'?bank.length:0);
      const warn=[...(draft.warnings||[])];
      if(active)warn.push('考试中，收卷后才可入库。');
      if(stale)warn.push('本场题库已更新，请导出草稿后放弃编辑，再按当前题库重新导入。');
      if(size>2000)warn.push('题库将超过 2000 道，请减少题数。');
      if(!size)warn.push('至少保留一道题。');
      const cues=checked.filter(row=>row.hints.length).map(row=>row.i+1);
      if(cues.length)warn.push('第 '+cues.slice(0,10).join('、')+(cues.length>10?' 等':'')+' 题有命题提示，请在入库前核对。');
      if(draft.brief)warn.push(reviewGap(draft,checked));
      msg($('examWarning'),warn.join('\n'),'warn');
      $('quizCommit').disabled=closed||!!invalid.length||stale||!!active||size>2000||!checked.length;
      $('quizCommit').textContent=draft.mode==='replace'?'确认替换':'确认追加';
      $('examDecision').textContent=invalid.length?'请先处理 '+invalid.length+' 道问题题目':bank.length+' 道 → '+size+' 道 · '+(draft.mode==='replace'?'将替换本场题库':'原有试题保留');
      drawBank();
      if(scroll){
        $('examPreviewTitle').focus({preventScroll:true});
        pane.scrollIntoView({block:'start',behavior:YS.reduce.matches?'auto':'smooth'});YS.reveal(pane);
      }
    }
    function start(title,list,warnings=[],preset,editing=false,brief=null,material=''){
      draft={title,list,warnings,preset,editing,brief,revision,mode:editing?'replace':'append'};
      if(material)sources.set(draft,material); // Never persist the source in the draft or in a portable template.
      onlyIssues=false;previewPage=1;remember();msg($('bankNotice'));msg($('examCommitMessage'));drawDraft(true);
    }
    function add(){
      editor(null,q=>{
        if(!draft){start('手工录入',[q]);return;}
        draft.list.push(q);onlyIssues=false;previewPage=Math.ceil(draft.list.length/8);remember();drawDraft();
        $('examPreviewList').querySelector('.exam-bank-row:last-of-type')?.scrollIntoView({block:'center'});
      });
    }
    $('quizManual').onclick=$('moreManual').onclick=add;
    $('quizGen').onclick=()=>YSBrief.open(getState().model,(list,brief,source)=>start(brief.name+' · 模型草稿',list,[],undefined,false,brief,source),
      brief=>{setPlan(brief);toPlan();});
    $('pickQuizFile').onclick=()=>$('quizFile').click();
    $('quizFile').onchange=async ev=>{
      const file=ev.target.files?.[0];ev.target.value='';
      if(!file)return;
      const parsed=await run($('pickQuizFile'),()=>parse(file),$('bankNotice'),'正在读取');
      if(parsed&&!draft)start(file.name,parsed.list,parsed.warnings);
      else if(parsed)msg($('bankNotice'),'请先处理当前草稿，再导入文件','warn');
    };
    $('quizBlind').onclick=()=>{
      const snapshot=draft;
      checkDraft(visible,getState().model,(chosen,result,includeQuotes)=>{
        if(!draft||draft!==snapshot||chosen.some(({i,q})=>R.questionKey(q)!==R.questionKey(draft.list[i]))){
          YS.notice('草稿已有变化，试做结果未套用',true);return;
        }
        chosen.forEach(({i,q},n)=>{
          const next={...result.draft.items[n],model:result.model,withQuote:includeQuotes&&!!q.quote};
          const prior=solutions.get(draft.list[i]);
          // A new blind attempt cannot clear an earlier source discrepancy.
          if(!next.basis&&prior?.basis&&prior.sourceIssue){
            Object.assign(next,{alignment:prior.alignment,basis:prior.basis,sourceIssue:prior.sourceIssue});
            next.issue=[prior.sourceIssue,next.issue].filter(Boolean).join(' · ');
          }else if(next.basis)next.sourceIssue=next.issue;
          solutions.set(draft.list[i],next);
        });
        drawDraft();
        YS.reveal($('examPreviewList'));
        $('examPreviewList').querySelector('[data-check="warn"],.blind-result')?.scrollIntoView({block:'nearest'});
      },sources.get(snapshot));
    };
    $('examIssues').onclick=()=>{onlyIssues=!onlyIssues;previewPage=1;drawDraft();};
    $('examDedupe').onclick=async()=>{
      const duplicates=checked.filter(x=>x.duplicate).length;
      if(!await confirm('移除 '+duplicates+' 道重复题？','仅移除选项、答案、解析、规则和知识点依据都相同的题。内容有差异的同题干试题将保留，等待比较。','从草稿移除'))return;
      draft.list=draft.list.filter((x,i)=>!checked[i].duplicate);
      remember();drawDraft();
    };
    $('quizDiscard').onclick=async()=>{
      if(!await confirm('放弃整份题库草稿？','已保存题库与考试结果不会改变。','放弃草稿',true))return;
      draft=null;remember();drawDraft();
    };
    $('quizExportDraft').onclick=()=>exportJson('弈策-题库草稿-'+YSStudio.room(),group(draft.list));
    $('excelBank').onclick=ev=>run(ev.currentTarget,()=>exportExcel(bank),$('bankNotice'),'正在导出');
    $('exportBank').onclick=()=>exportJson('弈策-题库-'+YSStudio.room(),group(bank));
    $('toPlan').onclick=toPlan;
    $('quizCommit').onclick=async ev=>{
      const btn=ev.currentTarget;
      let applied;
      if(!draft || checked.some(x=>x.error))return;
      const concerns=checked.filter(needsCheck);
      const gap=draft.brief&&checked.some(row=>!row.solution);
      if(concerns.length||gap){
        const title=concerns.length?'已核对 '+concerns.length+' 道题的提示？':'已自行核对未试做的题目？';
        const note=concerns.length?'第 '+concerns.slice(0,20).map(r=>r.i+1).join('、')+(concerns.length>20?' 等':'')+' 题有命题或试做提示。':'';
        if(!await confirm(title,note+reviewGap(draft,checked)+'请检查题干、考点和答案。继续将按草稿原答案入库。','已核对，沿用原答案'))return;
      }
      const overwrite=draft.mode==='replace'&&bank.length;
      if(overwrite&&!await confirm('替换当前 '+bank.length+' 道试题？','将保存 '+draft.list.length+' 道题。已经结束的考试仍可查看原卷。可先取消并导出原题库。','确认替换',true))return;
      const payload={bank:group(draft.list),action:draft.mode,revision:draft.revision};
      const preset=draft.preset,brief=draft.brief;
      root.inert=true;
      try{applied=await run(btn,()=>api('quizbank',payload),$('examCommitMessage'),'保存中');}
      finally{root.inert=false;}
      if(!applied)return;
      draft=null;remember();drawDraft();
      query='';type='';page=1;$('bankSearch').value='';
      await reload();
      if(preset!==undefined)setPlan(preset);
      if(brief&&applied.accepted?.length<=200&&await confirm('只用本批候选题组卷？',
        '已保存到题库。确定后，将用本批 '+applied.accepted.length+' 题和命题分值替换本机组卷草稿。请核对后再保存为本场待发卷。','限定为本批题目'))
        setPlan({...brief,counts:R.counts(payload.bank),pool:applied.accepted});
      msg($('bankNotice'),'已保存 '+R.rows(payload.bank).length+' 道题，可继续备题或前往组卷。','good');
      YS.notice('题库已更新');
    };
    $('bankSearch').oninput=ev=>{query=ev.target.value.trim().toLowerCase();page=1;drawBank();};
    root.addEventListener('click',ev=>{
      const ds=ev.target.closest('button')?.dataset;
      if(!ds)return;
      if(ds.mode){draft.mode=ds.mode;remember();drawDraft();}
      if(ds.filter!==undefined){type=ds.filter;page=1;drawBank();}
      if(ds.savedPage){page=+ds.savedPage;drawBank();$('savedBank').scrollIntoView();}
      if(ds.draftPage){previewPage=+ds.draftPage;drawDraft(true);}
      if(ds.variant!==undefined){
        const x=draft.list[+ds.variant];
        x.keepVariant=!x.keepVariant;remember();drawDraft();
      }
      if(ds.draftEdit!==undefined){
        const idx=+ds.draftEdit;
        editor(draft.list[idx],q=>{draft.list[idx]=q;remember();drawDraft();});
      }
      if(ds.draftRemove!==undefined){
        draft.list.splice(+ds.draftRemove,1);remember();drawDraft();
      }
      if(ds.savedEdit!==undefined){
        const idx=+ds.savedEdit;
        editor(bank[idx],q=>{
          const list=bank.slice();list[idx]=q;start('编辑本场题库',list,[],undefined,true);
          previewPage=Math.floor(idx/8)+1;drawDraft();
        });
      }
    });
    root.inert=true;
    return {
      sync(){
        root.inert=false;
        const latest=getBank();
        if(latest?.revision!==revision){
          revision=latest?.revision||'';bank=R.rows(latest?.bank);
          if(!draft)msg($('bankNotice'));
        }
        drawBank();drawDraft();
      },
      hasDraft:()=>!!draft
    };
  }
  return {mount,describe,fromSheet};
})();
