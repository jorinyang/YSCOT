(()=>{
  'use strict';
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
    homework:[['','作业',[['title','作业名'],['scenario','场景','paragraph'],['requirements','具体要求','list'],['deliverable','交付物'],['acceptance','验收标准']]]]
  };
  const examples={
    course:{title:'课程名',subtitle:'',sections:[{type:'cover',title:'开场',text:'导语'},{type:'bullets',title:'要点',items:['第一点']}]},
    promo:{headline:'主标题',subline:'副标题',intro:'简介',modules:[{title:'模块',points:['要点']}],outcomes:['学习收获'],schedule:[{time:'09:00',text:'开场'}],cta:'报名'},
    quiz:{choice:[{q:'题目',options:['选项一','选项二'],answer:'A'}],judge:[{q:'题目',answer:'对'}],blank:[{q:'题目',answer:'答案'}],short:[{q:'题目',ref:'参考答案'}]},
    materials:[{title:'素材名',content:'正文'}],
    homework:[{title:'作业名',scenario:'场景',requirements:['要求'],deliverable:'交付物',acceptance:'验收标准'}]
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
    $('applyQuiz').disabled=$('applyHw').disabled=working||!$('room').value||dirty(type);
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
        if(!forSave)return;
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
          box.append(controls(item,spec,rename),bar);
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
      const value=key==='sections'?{type:values.length?'bullets':'cover'}:key==='judge'?{answer:'对'}:{};
      values.push(value);update();draw(values.length-1);
    },'btn sm');
    add.dataset.add=key||type;
    heading.append(title,add);parent.append(heading,rows);draw();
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
    $('target').hidden=type!=='quiz'&&type!=='homework';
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
    if(!['quiz','homework'].includes(type)||dirty(type)||!$('room').value)return;
    const quiz=type==='quiz',label=quiz?'题库':'作业';
    const room=$('room').value,destination=$('room').selectedOptions[0].text;
    const data=JSON.parse(saved[type]);
    const count=quiz?lists.quiz.reduce((n,[key])=>n+(data[key]?.length||0),0):data.length;
    if(!count){$('applyMsg').textContent='请先添加并保存'+label;return}
    let before;
    lock(true);
    try{
      before=await YS.json('/api/admin/package-impact?room='+encodeURIComponent(room)+'&type='+type);
      if(before.room!==room)throw Error('场次已变化，请重新选择');
      if(before.active)throw Error('考试进行中，请先在目标场次收卷');
      if(before.pending)throw Error('有 '+before.pending+' 份待阅卷，请先在目标场次复核');
    }catch(e){$('applyMsg').textContent=e.message;return}
    finally{lock(false)}
    const detail=quiz?'将覆盖 '+before.count+' 道题，按新题库调整抽题数并恢复预设分值，不会发卷。':
      '将替换 '+before.count+' 份作业。'+(before.submitted?'已有 '+before.submitted+' 份提交保留在历史作业中。':'')+
      (before.open?'当前提交已开放，更新后学员会立即看到新要求。':'提交仍然关闭。');
    GTSC.confirm({title:'应用'+label+'到课堂',message:'将 '+count+(quiz?' 道试题':' 份作业')+'应用到「'+destination+'」。'+detail,submitText:'确认应用',
      onConfirm:async()=>{
        const result=await YS.json('/api/generate/apply-'+type+'?room='+encodeURIComponent(room),{pkg,revision:before.revision,sourceRevision:revisions[type]});
        const n=quiz?Object.values(result.counts).reduce((a,b)=>a+b,0):result.count;
        $('applyMsg').textContent=room+' · 已应用 '+n+' 道'+(quiz?'试题':'作业题');
        YS.notice($('applyMsg').textContent);
      }
    });
  }
  $('applyQuiz').onclick=$('applyHw').onclick=apply;
  $('room').onchange=()=>{$('applyMsg').textContent='';status()};
  YS.json('/api/rooms').then(data=>{
    data.rooms.filter(r=>r.code==='ROOM0'||r.hasMetadata!==false).forEach(r=>$('room').add(new Option(r.code+' · '+r.title,r.code)));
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
