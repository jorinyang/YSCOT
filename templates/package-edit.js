(()=>{
  'use strict';
  const R=YSAssessment,e=YS.escape;
  const $=id=>document.getElementById(id), params=new URLSearchParams(location.search);
  const pkg=params.get('pkg')||'', tabs=Array.from(document.querySelectorAll('[data-type]'));
  const pages={course:'课程内容',promo:'宣传文案',quiz:'课堂题库',materials:'素材清单',homework:'作业要求'};
  const kinds={cover:'封面',bullets:'要点',timeline:'时间线',quote:'引言',image:'图片'};
  const fields={
    course:[['title','课程标题'],['subtitle','副标题'],['date','日期']],
    promo:[['headline','主标题'],['subline','副标题'],['intro','课程简介','paragraph'],['outcomes','学习收获','list'],['cta','行动提示']]
  };
  const lists={
    course:[['sections','页面',[['type','版式',kinds],['title','页面标题'],['text','正文','paragraph'],['items','要点','list'],['src','图片地址'],['eyebrow','封面眉题'],['meta','封面备注']]]],
    promo:[['modules','模块',[['title','模块名称'],['points','模块要点','list']]],['schedule','日程',[['time','时间'],['text','安排']]]],
    quiz:[
      ['choice','选择题',[['q','题目','paragraph'],['options','选项（2 至 4 个）','list'],['answer','正确选项（A 至 D）'],['explanation','答案解析','paragraph']]],
      ['judge','判断题',[['q','题目','paragraph'],['answer','正确答案',{'对':'对','错':'错'}],['explanation','答案解析','paragraph']]],
      ['blank','填空题',[['q','题目','paragraph'],['answer','参考答案'],['explanation','答案解析','paragraph']]],
      ['short','简答题',[['q','题目','paragraph'],['ref','参考答案','paragraph'],['explanation','评分要点','paragraph']]]
    ],
    materials:[['','素材',[['title','素材名'],['content','正文','paragraph']]]],
    homework:[['','作业',[['title','作业名'],['goal','学习目标'],['reference','内部参考，仅讲师可见','paragraph'],['scenario','场景','paragraph'],['requirements','具体要求','list'],['deliverable','交付物'],['acceptance','验收标准']]]]
  };
  const examples={
    course:{title:'课程名',subtitle:'',sections:[{type:'cover',title:'开场',text:'导语'},{type:'bullets',title:'要点',items:['第一点']}]},
    promo:{headline:'主标题',subline:'副标题',intro:'简介',modules:[{title:'模块',points:['要点']}],outcomes:['学习收获'],schedule:[{time:'09:00',text:'开场'}],cta:'报名'},
    quiz:{choice:[{q:'题目',options:['选项一','选项二'],answer:'A'}],judge:[{q:'题目',answer:'对'}],blank:[{q:'题目',answer:'答案'}],short:[{q:'题目',ref:'参考答案'}]},
    materials:[{title:'素材名',content:'正文'}],
    homework:[{title:'作业名',scenario:'场景',requirements:['要求'],deliverable:'交付物',acceptance:'验收标准',goal:'目标',reference:'内部参考',rubric:[{t:'复现',pts:20,desc:'按步骤复测'}]}]
  };
  const saved={},draft={},raw={},revisions={},format=d=>JSON.stringify(d,null,2);
  const queryType=params.get('type');
  let type=tabs.some(b=>b.dataset.type===queryType)?queryType:'course';
  let model,htmlOnly=false,working=false,previewUrls={};
  const dirty=t=>draft[t]!==saved[t];
  function message(text='',failed=false){
    $('msg').textContent=text;
    $('msg').classList.toggle('failure',failed);
  }
  function status(){
    tabs.forEach(b=>b.classList.toggle('dirty',dirty(b.dataset.type)));
    $('changed').textContent=dirty(type)?'未保存':'';
    $('save').disabled=working||!dirty(type);
    $('applyMaterials').disabled=$('applyCourse').disabled=$('applyQuiz').disabled=$('applyHw').disabled=working||!$('room').value||dirty(type);
    $('ops').href='/ops'+($('room').value?'?room='+encodeURIComponent($('room').value):'');
  }
  function update(){
    draft[type]=format(model);
    message();status();
  }
  function check(data,forSave=false){
    const array=type==='materials'||type==='homework';
    if(!data||typeof data!=='object'||Array.isArray(data)!==array)throw Error(array?'内容需要使用数组':'内容需要使用对象');
    if(data.outcomes&&!Array.isArray(data.outcomes))throw Error('学习收获需要使用数组');
    for(const [key,label] of lists[type]){
      const values=key?(data[key]??[]):data;
      if(!Array.isArray(values))throw Error(label+'需要使用数组');
      if(key==='sections'&&forSave&&!values.length)throw Error('请至少添加一页课程内容');
      values.forEach((item,i)=>{
        const fail=msg=>{throw Error(label+' '+(i+1)+' · '+msg)};
        if(!item||typeof item!=='object'||Array.isArray(item))fail('请使用对象填写');
        for(const k of ['items','points','options','requirements']){
          if(item[k]!=null&&!Array.isArray(item[k]))fail(k+' 需要使用数组');
        }
        if(type==='homework'&&(!Array.isArray(item.rubric)||!item.rubric.length)){
          item.rubric=R.criteria(item);item.needsConfirmation=true;
        }
        if(!forSave)return;
        if(type==='homework'){
          const issue=R.taskIssue(R.templateTask(item));if(issue)fail(issue);
        }
        if(type==='quiz'&&!String(item.q||'').trim())fail('请填写题目');
        if(type==='homework'||type==='materials'){if(!String(item.title||'').trim())fail('请填写名称')}
        if(key==='choice'){
          const options=item.options||[];
          if(options.length<2||options.length>4||options.some(x=>!String(x||'').trim()))fail('请填写 2 至 4 个选项');
          const answer=String(item.answer||'').trim().toUpperCase();
          if(answer.length!==1||!'ABCD'.slice(0,options.length).includes(answer))fail('请用对应选项的字母填写答案');
        }
        if(key==='judge'&&!['对','错'].includes(item.answer))fail('答案应为对或错');
      });
    }
  }
  function parse(forSave=false){
    let data;
    try{data=JSON.parse(draft[type])}catch(error){throw Error('JSON 格式有误。'+error.message)}
    check(data,forSave);
    return data;
  }
  function element(tag,cls,text){
    const el=document.createElement(tag);
    if(cls)el.className=cls;
    if(text!=null)el.textContent=text;
    return el;
  }
  function action(title,handler,cls='btn sm ghost'){
    const b=element('button',cls,title);
    b.onclick=handler;
    return b;
  }
  function controls(record,spec,refreshTitle){
    const wrap=element('div','form-fields');
    for(const [key,title,mode] of spec){
      const timeline=key==='items'&&record.type==='timeline';
      const multi=mode==='list'||mode==='paragraph';
      const isSelect=typeof mode==='object';
      const label=element('label',multi?'wide':'',timeline?'时间线（每行一项，用 | 分隔时间和安排）':title+(mode==='list'?'（每行一项）':''));
      const input=element(isSelect?'select':multi?'textarea':'input');
      input.dataset.field=key;
      if(multi)input.rows=3;
      if(isSelect){
        for(const [value,name] of Object.entries(mode))input.add(new Option(name,value));
        if(record[key]&&!Object.hasOwn(mode,record[key]))input.add(new Option(record[key],record[key]));
      }
      const current=record[key]??(isSelect?Object.keys(mode)[0]:'');
      input.value=mode==='list'&&current?current.map(x=>typeof x==='object'&&x?((x.time||'')+' | '+(x.text||'')):x).join('\n'):current;
      input.oninput=()=>{
        let value=input.value;
        if(mode==='list')value=value.split(/\r?\n/).map(s=>s.trim()).filter(Boolean).map(s=>{
          if(!timeline)return s;
          const pos=s.indexOf('|');
          return pos<0?{time:'',text:s}:{time:s.slice(0,pos).trim(),text:s.slice(pos+1).trim()};
        });
        record[key]=value;
        refreshTitle?.();update();
        if(key==='type'){
          const box=wrap.closest('details');
          if(record.type!=='timeline'&&Array.isArray(record.items))
            record.items=record.items.map(x=>typeof x==='object'&&x?[x.time,x.text].filter(Boolean).join(' · '):x);
          update();
          wrap.replaceWith(controls(record,spec,refreshTitle));
          box.querySelector('select').focus({preventScroll:true});
        }
      };
      if(key==='type'&&!record.type)input.value='bullets';
      label.append(input);
      if(spec===lists.course[0][2]){
        const visible={src:['image'],eyebrow:['cover'],meta:['cover'],items:['bullets','timeline'],text:['cover','bullets','quote','image']};
        label.hidden=!!visible[key]&&!visible[key].includes(record.type||'bullets');
      }
      wrap.append(label);
    }
    return wrap;
  }
  function rubricEditor(item){
    const area=element('section','package-rubric');
    const entries=element('div'),status=element('strong'),progress=element('div');
    const buttons=element('div','row');
    const recalc=()=>{
      item.pts=R.sum(item.rubric.map(x=>x.pts));
      status.textContent='公开评分维度 · '+(Number.isFinite(item.pts)?item.pts:'—')+' 分';
      progress.innerHTML=YSStudio.segments(item.rubric.map(x=>x.pts),item.pts);
    };
    if(item.needsConfirmation){
      const approve=element('label','pkg-approval');
      approve.innerHTML='<input type="checkbox" data-confirm-task> 待确认的建议分配 · 我已核对分项与总分';
      approve.firstElementChild.onchange=ev=>{item.needsConfirmation=!ev.target.checked;update();};
      area.append(approve);
    }
    const draw=()=>{
      entries.replaceChildren();
      for(const [i,c] of item.rubric.entries()){
        const row=element('div','pkg-criterion');
        for(const [key,name] of [['t','评分维度'],['pts','分值'],['desc','内部给分依据']]){
          const label=element('label','',name);
          const field=element(key==='desc'?'textarea':'input');
          field.setAttribute('aria-label','第 '+(i+1)+' 项'+name);field.dataset.criterion=key;field.value=c[key]??'';
          if(key==='pts'){field.type='number';field.min='.1';field.step='.1';field.max='1000';}
          if(key==='desc')field.rows=1;
          field.oninput=()=>{c[key]=key==='pts'?Number(field.value):field.value;recalc();update();};
          label.append(field);row.append(label);
        }
        const remove=action('移除',()=>{item.rubric.splice(i,1);draw();update();});
        remove.disabled=item.rubric.length===1;remove.setAttribute('aria-label','移除评分项 '+(i+1));
        row.append(remove);entries.append(row);
      }
      recalc();
    };
    const add=action('＋ 评分项',()=>{
      if(item.rubric.length>=20){message('每份作业最多 20 个评分项',true);return;}
      item.rubric.push({t:'',pts:1,desc:''});draw();update();
      entries.lastElementChild.querySelector('input').focus();
    });
    const exportTask=action('导出作业模板',()=>{
      const task=R.templateTask(item),issue=R.taskIssue(task);
      if(issue){message(issue,true);return;}
      if(item.needsConfirmation)task.needsConfirmation=true;
      YSStudio.exportJson('弈策-作业-'+task.title,{format:'yscot-assignment-v1',task});
    });
    exportTask.dataset.exportTemplate='';
    buttons.append(add,exportTask);area.append(status,progress,entries,buttons);
    draw();return area;
  }
  function templatePicker(values,draw){
    const input=element('input');
    input.type='file';input.hidden=true;input.accept='.json';input.dataset.importTemplate='';
    input.onchange=async()=>{
      const file=input.files[0];input.value='';
      if(!file)return;
      try{
        if(values.length>=6)throw Error('课程包已满，最多 6 份作业');
        if(file.size>300000)throw Error('模板过大');
        const data=JSON.parse(await file.text());
        if(data.format!=='yscot-assignment-v1'||!data.task)throw Error('请选择弈策作业模板');
        const t=R.templateTask(data.task),issue=R.taskIssue(t);
        if(issue)throw Error(issue);
        t.needsConfirmation=!!data.task.needsConfirmation||!data.task.rubric?.length;
        values.push(t);draw(values.length-1);update();message('已载入模板，保存后才会更新课程包');
      }catch(err){message(err instanceof SyntaxError?'模板不是有效 JSON':err.message,true);}
    };
    const group=element('div','row');group.append(action('导入作业模板',()=>input.click()),input);
    return group;
  }
  function list([key,label,spec]){
    const parent=element('section'),heading=element('div','pkg-title'),rows=element('div');
    const values=key?(model[key]??=[]):model;
    const title=element('h3');
    function draw(selected){
      rows.replaceChildren();
      title.textContent=label+' · '+values.length;
      values.forEach((item,i)=>{
        const box=element('details','part'),summary=element('summary'),name=element('b');
        const rename=()=>name.textContent=String(item.title||item.q||item.text||'未命名'+label).slice(0,60);
        rename();
        summary.append(element('span','',String(i+1).padStart(2,'0')),name);
        box.append(summary);
        const fill=()=>{
          if(box.childElementCount>1)return;
          const bar=element('div','row');
          const move=delta=>{
            const idx=i+delta;
            values.splice(idx,0,values.splice(i,1)[0]);update();draw(idx);
          };
          const up=action('上移',()=>move(-1)),down=action('下移',()=>move(1));
          up.disabled=i===0;down.disabled=i===values.length-1;
          bar.append(up,down,action('移除',()=>GTSC.confirm({title:'移除'+label,message:'从草稿中移除“'+name.textContent+'”？保存后才会生效。',submitText:'移除',danger:true,
            onConfirm:()=>{values.splice(i,1);update();draw()}
          }),'btn sm danger'));
          box.append(controls(item,spec,rename));
          if(type==='homework')box.append(rubricEditor(item));
          box.append(bar);
        };
        box.ontoggle=()=>{if(box.open)fill()};
        rows.append(box);
        if(selected===i||(selected===undefined&&i===0&&lists[type].length===1)){
          box.open=true;fill();
          if(selected===i){
            YS.reveal(box);
            box.querySelector('input,textarea,select')?.focus();
          }
        }
      });
    }
    const add=action('＋ 添加'+label,()=>{
      if(type==='homework'&&values.length>=6){message('每包最多 6 份作业',true);return;}
      const value=type==='homework'?{needsConfirmation:true,requirements:[],rubric:[{t:'完成交付要求',pts:20,desc:''}]}:key==='sections'?{type:values.length?'bullets':'cover'}:key==='judge'?{answer:'对'}:{};
      values.push(value);update();draw(values.length-1);
    },'btn sm');
    add.dataset.add=key||type;
    heading.append(title,add);if(type==='homework')heading.append(templatePicker(values,draw));
    parent.append(heading,rows);draw();
    return parent;
  }
  function show(t){
    type=t;
    for(const b of tabs){
      b.setAttribute('aria-pressed',String(b.dataset.type===type));
      if(b.dataset.type===type)YS.slideMark(b.parentElement,b);
    }
    params.set('type',type);
    history.replaceState(null,'','?'+params);
    $('hint').textContent=pages[type];
    $('rawNotice').hidden=type!=='course'||!htmlOnly;
    $('schema').textContent=format(examples[type]);
    $('target').hidden=type==='promo';
    $('applyCourse').hidden=type!=='course';
    $('applyMaterials').hidden=type!=='materials';
    $('applyQuiz').hidden=type!=='quiz';
    $('applyHw').hidden=type!=='homework';
    $('applyMsg').textContent='';
    $('preview').hidden=!(type==='course'||(type==='promo'&&saved.promo!=='{}'));
    $('preview').href=previewUrls[type]||previewUrls.course;
    $('visual').replaceChildren();
    message();
    if(!raw[type]){
      try{
        model=parse();
        if(fields[type])$('visual').append(controls(model,fields[type]));
        lists[type].forEach(spec=>$('visual').append(list(spec)));
      }catch(error){message(error.message,true);raw[type]=true}
    }
    $('editor').value=draft[type];
    $('mode').textContent=raw[type]?'返回表单':'编辑 JSON';
    $('visual').hidden=!!raw[type];
    $('editor').hidden=$('guide').hidden=!raw[type];
    YS.reveal(raw[type]?$('editor'):$('visual'));
    status();
  }
  function populate(data,keys){
    if(keys.includes('course'))htmlOnly=!data.course;
    previewUrls=data.urls;
    $('pkgTitle').textContent=data.meta.title||pkg;
    $('sub').textContent=data.id+' · 分页保存，切换时保留草稿';
    for(const key of keys){
      const blank=key==='course'?{title:data.meta.title||'',sections:[]}:{};
      revisions[key]=data.revisions?.[key];
      saved[key]=draft[key]=format(data[key]??blank);
    }
  }
  const get=()=>YS.json('/api/package?pkg='+encodeURIComponent(pkg));
  function lock(busy){
    working=busy;
    $('panel').inert=busy;
    $('panel').setAttribute('aria-busy',String(busy));
    status();
  }
  async function init(){
    $('retry').hidden=true;
    try{
      populate(await get(),Object.keys(pages));
      $('panel').hidden=false;
      show(type);
    }catch(error){
      $('sub').textContent='无法加载课程包。'+error.message;
      $('retry').hidden=false;
    }
  }
  $('retry').onclick=init;
  $('editor').oninput=()=>{draft[type]=$('editor').value;message();status()};
  $('mode').onclick=()=>{raw[type]=!raw[type];show(type)};
  tabs.forEach(b=>b.onclick=()=>show(b.dataset.type));
  async function reload(){
    lock(true);
    try{
      populate(await get(),[type]);show(type);message('已重新加载');
    }catch(error){message(error.message,true);throw error}
    finally{lock(false)}
  }
  $('reload').onclick=()=>{
    if(!dirty(type)){reload().catch(()=>{});return}
    GTSC.confirm({title:'重新加载'+pages[type],message:'当前页的修改会丢失，其他页的草稿仍会保留。',submitText:'放弃当前修改',danger:true,onConfirm:reload});
  };
  async function commit(data){
    lock(true);message('保存中…');
    try{
      await YS.json('/api/package/save',{pkg,type,data,revision:revisions[type]});
      saved[type]=draft[type];
      if(type==='course')htmlOnly=false;
      try{populate(await get(),[type])}
      catch{message('已保存，暂时无法回读。请重新加载本页。',true);return}
      show(type);message('已保存'+pages[type]);YS.notice('已保存'+pages[type]);
    }catch(error){message(error.message,true);throw error}
    finally{lock(false)}
  }
  $('save').onclick=()=>{
    let data;
    try{data=parse(true)}catch(error){message(error.message,true);return}
    if(htmlOnly&&type==='course'){
      GTSC.confirm({title:'替换原始课程页面',message:'这会用当前分页内容覆盖上传的 HTML，原页面无法在此恢复。请确认已保留原文件。',submitText:'替换页面',danger:true,onConfirm:()=>commit(data)});
    }else commit(data).catch(()=>{});
  };
  async function apply(){
    if(!['quiz','homework','materials','course'].includes(type)||dirty(type)||!$('room').value)return;
    const section=type,quiz=type==='quiz',work=type==='homework',asset=!quiz&&!work;
    const room=$('room').value,destination=$('room').selectedOptions[0].text;
    const label=pages[type],revision=revisions[type];
    let before;
    lock(true);
    try{
      before=await YS.json('/api/admin/package-impact?room='+encodeURIComponent(room)+'&type='+type+'&pkg='+encodeURIComponent(pkg));
      if(before.room!==room||before.sourceRevision!==revision)throw Error('来源或场次有变化，请重新加载后比较');
    }catch(err){$('applyMsg').textContent=err.message;return;}
    finally{lock(false);}
    const {changes,removed}=before,rows={add:'新增',update:work?'新要求':'更新',same:'无变化',conflict:'核对差异'};
    const whole=work?'将替换本场当前作业，已有提交与原量表按版本保留。':quiz?'将覆盖本场题库，不改变已交答卷。':
      '只替换本包同一栏目的课堂引用，移出的副本保留在历史。';
    const dialog=YSStudio.dialog({title:'应用'+label+'到课堂',kicker:destination,wide:true,
      html:`<div class="st-button-row" data-compare-mode>
          <button type="button" aria-pressed="true" data-plan="merge">比较并更新</button>
          <button type="button" aria-pressed="false" data-plan="replace">整套替换</button></div>
        <div class="st-hint">比较更新仅更改已选条目。整套替换${whole}
          ${asset?'新增和更新的副本仅讲师可见，须另行发放或投影。':quiz?'应用不会自动发卷，题库有变化时须重新核卷。':'变更已使用的作业会另存新版，不会开放收件。'}</div>
        <div class="st-row"><b data-change-count></b><button type="button" class="btn ghost sm" data-select-all>全部选中</button></div>
        <div class="pkg-comparison">${changes.map((row,i)=>`<div class="pkg-change" data-diff="${row.status}">
          <label><input type="checkbox" data-source="${i}" ${row.status==='conflict'?'':'checked'}>
          <strong>${e(row.label)}</strong><span>${rows[row.status]}</span></label>
          ${row.affected?`<b>${row.affected} 人已交 · 原提交按原标准保留</b>`:''}
          ${row.public?'<b>更新后会停止原引用的发放与投影</b>':''}
          ${row.needsConfirmation?'<b>建议分配 · 待确认</b>':''}
          ${row.status!=='same'?`<p class="st-hint">${e(row.detail)}</p>`:''}
          ${row.prev&&row.status!=='same'?`<details><summary>查看原内容和差异</summary><p class="st-hint">原内容　${e(row.prev)}</p><p>${e(row.fields||'内容已变动')}</p></details>`:''}
        </div>`).join('')}</div>
        <div class="pkg-comparison" data-removed hidden>${removed.length?`<b>整套替换将移出 ${removed.length} 项</b>`:''}
          ${removed.map(x=>`<p class="st-hint">${e(x.label)}${x.affected?' · '+x.affected+' 人已交':''}${x.public?' · 停止展示或领取':''}</p>`).join('')}</div>
        <label class="pkg-approval" hidden><input data-overwrite type="checkbox"> 确认覆盖所选条目在本场的修改</label>
        <label class="pkg-approval" hidden><input data-approve type="checkbox"> 已核对并采用以上作业建议分配</label>
        <p class="st-hint" data-pkg-block></p>`,
      foot:'<button class="btn ghost" data-dismiss data-cancel>取消</button><button type="button" class="btn primary" data-ok>确认应用</button>'});
    const q=dialog.q,ok=q('[data-ok]'),picks=[...dialog.node.querySelectorAll('[data-source]')];
    const approve=q('[data-approve]'),overwrite=q('[data-overwrite]'),all=q('[data-select-all]');
    let mode='merge';
    const selected=()=>changes.filter((x,i)=>mode==='replace'||picks[i].checked);
    function draw(reset=false){
      const replace=mode==='replace';
      dialog.node.querySelectorAll('[data-plan]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.plan===mode)));
      for(const p of picks)p.disabled=replace;
      all.hidden=replace;all.textContent=picks.every(p=>p.checked)?'取消全选':'全部选中';
      q('[data-removed]').hidden=!replace||!removed.length;
      const entries=selected(),edited=entries.filter(x=>x.status!=='same');
      const n=edited.filter(x=>x.status==='add').length;
      const conflicting=edited.some(x=>x.status==='conflict'),suggested=edited.some(x=>x.needsConfirmation);
      approve.parentElement.hidden=!suggested;overwrite.parentElement.hidden=!conflicting;
      if(reset){approve.checked=false;overwrite.checked=false;}
      const total=edited.length+(replace?removed.length:0);
      const block=!entries.length?'请选择条目':!total?'无变化，已有内容与记录保持原样。':
        before.open?'目标场次正在接收作业，请先关闭提交再更新。':
        before.active||before.pending?'目标场次正在考试或有待评答卷，请先收卷并完成复核。':
        work&&!replace&&before.count+n>6?'合并后超过 6 份作业。请减少勾选，或核对整套替换的影响。':'';
      q('[data-change-count]').textContent='已选 '+entries.length+' 项 · 新增 '+n+' · 更新 '+(edited.length-n)+' · 跳过 '+(entries.length-edited.length);
      q('[data-pkg-block]').textContent=block;
      ok.disabled=!!block||suggested&&!approve.checked||conflicting&&!overwrite.checked;
      ok.textContent=replace?'确认整套替换':'确认应用';
    }
    dialog.node.querySelectorAll('[data-plan]').forEach(button=>button.onclick=()=>{
      mode=button.dataset.plan;
      if(mode==='replace')picks.forEach(x=>x.checked=true);
      draw(true);
    });
    all.onclick=()=>{const value=!picks.every(p=>p.checked);picks.forEach(p=>p.checked=value);draw(true);};
    dialog.node.onchange=ev=>draw(ev.target.hasAttribute('data-source'));
    draw();
    ok.onclick=()=>dialog.act(ok,async()=>{
      const body={pkg,mode,revision:before.revision,sourceRevision:revision,selected:selected().map(x=>x.key),
        confirmConflicts:overwrite.checked,confirmRubrics:approve.checked};
      dialog.body.inert=true;
      try{
        const result=await YS.json('/api/generate/apply-'+section+'?room='+encodeURIComponent(room),body);
        const name=quiz?' 道试题':work?' 道作业题':section==='course'?' 份课件':' 份素材';
        const text=room+' · '+(result.writes?'已应用 '+result.count+name+'，变更 '+result.writes+' 项':'无变化')+(asset?' · 仅讲师可见':'');
        dialog.close();$('applyMsg').textContent=text;YS.notice(text);
      }finally{dialog.body.inert=false;}
    });
  }
  $('applyMaterials').onclick=$('applyCourse').onclick=$('applyQuiz').onclick=$('applyHw').onclick=apply;
  $('room').onchange=()=>{$('applyMsg').textContent='';status()};
  YS.json('/api/rooms').then(data=>{
    data.rooms.filter(r=>r.role==='manager'&&(r.code==='ROOM0'||r.hasMetadata!==false)).forEach(r=>$('room').add(new Option(r.code+' · '+r.title,r.code)));
    const room=params.get('room');
    if(room&&data.rooms.some(r=>r.code===room))$('room').value=room;
    status();
  }).catch(error=>{$('room').options[0].text='场次加载失败。'+error.message});
  addEventListener('resize',()=>YS.slideMark(document.querySelector('.pkg-tabs'),document.querySelector('[data-type][aria-pressed=true]')));
  addEventListener('beforeunload',e=>{
    if(Object.keys(pages).some(dirty)){e.preventDefault();e.returnValue=''}
  });
  init();
})();
