(function(){
  'use strict';
  const $=id=>document.getElementById(id),esc=YS.escape;
  const room=(new URLSearchParams(location.search).get('room')||'ROOM0').toUpperCase();
  const query='?room='+encodeURIComponent(room);
  const names={display:'投屏控制',action:'课堂互动',score:'小组计分',work:'工作坊'};
  const views={course:'课件',workshop:'工作坊',base:'课堂概况',poll:'现场投票',groups:'积分榜',homework:'作业提交',quiz:'在线答题'};
  const pads=Object.keys(names);
  let current='',state=null,version=0,writing=false,dirtyTime=false;
  $('room').textContent=room;
  $('roomLink').href='/room?code='+encodeURIComponent(room);
  $('screenLink').href='/screen'+query;
  $('adminLink').href='/ops'+query;
  const signal=document.querySelector('.signal');
  signal.innerHTML='<i></i>'.repeat(28);
  function show(){
    const hash=location.hash.slice(1);
    const key=pads.includes(hash)?hash:'display';
    if(key===current)return;
    pads.forEach(k=>{$(k).hidden=k!==key});
    document.querySelectorAll('[data-pad]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.pad===key)));
    $('remoteTitle').textContent=names[key];
    YS.slideMark($('padNav'),document.querySelector('[data-pad="'+key+'"]'));
    YS.reveal($(key),current?Math.sign(pads.indexOf(key)-pads.indexOf(current)):0);
    current=key;window.scrollTo(0,0);
  }
  document.querySelectorAll('[data-pad]').forEach(b=>b.onclick=()=>{location.hash=b.dataset.pad});
  addEventListener('hashchange',show);
  addEventListener('resize',()=>YS.slideMark($('padNav'),document.querySelector('[data-pad][aria-pressed=true]')));
  show();
  function status(key,value,on){
    const el=$(key);el.textContent=value;el.classList.toggle('active',!!on);
  }
  function setChoices(select,items,label,empty){
    const sig=JSON.stringify(items.map(i=>[i.id,label(i)]));
    if(select.dataset.signature===sig)return;
    const prev=select.value;
    select.dataset.signature=sig;
    select.replaceChildren(...items.map(item=>new Option(label(item),item.id)));
    if(!items.length)select.add(new Option(empty,''));
    if(items.some(i=>String(i.id)===prev))select.value=prev;
    select.disabled=!items.length;
  }
  function syncChoices(){
    if(!state)return;
    const card=(state.cards||[]).find(c=>String(c.id)===$('cardSel').value);
    $('cardPush').disabled=!card;
    $('cardBody').textContent=card?.content||'在课堂后台添加行动卡或场景卡后即可推送。';
    $('presetStart').disabled=!$('presetSel').value;
    $('presetHint').textContent=$('presetSel').value?'':'请先在课堂后台的投票题库添加题目。';
  }
  function renderScores(d){
    const box=$('groupScores'),groups=d.groups||[];
    if(!d.groupsEnabled||!groups.length){
      box.textContent=!d.groupsEnabled?'当前按个人计分，分组功能已关闭。':'请在课堂后台添加分组。';
      delete box.dataset.signature;return;
    }
    const sig=JSON.stringify(groups.map(g=>[g.id,g.name]));
    if(box.dataset.signature!==sig){
      box.innerHTML=groups.map(g=>`<div class="grow"><b class="gid">${esc(g.id)}</b><span class="gname">${esc(g.name||g.id+' 组')}<small></small></span>
        <span class="points" aria-live="polite">${Number(g.perf)||0}</span>
        <button class="btn" data-g="${esc(g.id)}" data-d="-1" aria-label="${esc(g.id)} 组减一分">−1</button>
        <button class="btn" data-g="${esc(g.id)}" data-d="1" aria-label="${esc(g.id)} 组加一分">+1</button></div>`).join('');
      box.dataset.signature=sig;
    }
    groups.forEach((g,i)=>{
      const row=box.children[i];
      row.querySelector('small').textContent=g.count+' 人 · 积分 '+g.groupScore;
      YS.change(row.querySelector('.points'),Number(g.perf)||0);
    });
  }
  function timer(){
    const current=YSLessonClock.controls(document,state?.timer);
    $('clock').textContent=current.clock;
    $('clockLabel').textContent=current.label;
  }
  function showSlides(d,view){
    $('slides').hidden=view!=='course';
    if(view!=='course')return;
    const cfg=d.config||{},files=d.courseFiles||[];
    const selected=files.find(f=>f.id===cfg.courseFile)||files[0];
    const inSync=selected&&selected.id===cfg.courseFile;
    const pages=(inSync&&cfg.coursePages)||selected?.pages||0;
    const index=inSync?Math.min(Math.max(0,pages-1),Number(cfg.slide)||0):0;
    setChoices($('courseFile'),files,f=>f.name,'还没有可展示的课件');
    if(selected)$('courseFile').value=selected.id;
    const pptx=selected&&/\.pptx$/i.test(selected.name);
    $('slideControls').hidden=!pptx||!pages;
    $('prepareSlides').hidden=!pptx||!!pages||!!inSync;
    $('prevSlide').disabled=index<=0;
    $('nextSlide').disabled=index>=pages-1;
    $('pagePicker').dataset.pages=pages;
    $('pagePicker').dataset.index=index;
    YS.change($('pagePicker'),(index+1)+' / '+pages);
    $('courseHint').textContent=!selected?'请先在课程内容页上传 PPTX 或 HTML 文件。':
      pptx&&inSync&&!pages?'没有读到页数，请检查课件格式。':
      /\.ppt$/i.test(selected.name)?'旧版 PPT 需要转为 PPTX 才能翻页。':'';
    if(selected)$('detail').textContent=selected.name;
  }
  function slide(button,props){
    const file=$('courseFile').value;
    if(!file||!state||writing||!$('offline').hidden)return;
    return send(button,'slide',{file,...props});
  }
  $('courseFile').onchange=function(){slide(this,{value:0})};
  function render(d){
    const cfg=d.config||{}, p=d.poll||{}, roll=d.roll||{}, quiz=d.quiz||{}, bz=d.buzz||{};
    const count=p.count??Object.keys(p.votes||{}).length,view=['workshop','course'].includes(cfg.screenView)?cfg.screenView:'data';
    const tab=cfg.screenDataTab||'base',scene=view==='data'?tab:view;
    $('offline').hidden=true;$('connect').classList.remove('is-error');$('connect').textContent='已连接';
    $('remoteEnded').hidden=!d.closed;
    $('remoteHandoff').href='/collaboration'+query+'#overview/6';
    $('remoteControls').disabled=!!d.closed;
    $('present').textContent=(d.studentCount??d.students?.length??0)+' 名学员';
    YS.change($('onAir'),views[scene]||'课堂概况');
    $('detail').textContent=({poll:p.question?(p.active?'进行中，':'已结束，')+count+' 人已投票':'暂无投票',quiz:(quiz.answered||0)+' 人已答题',homework:(d.submissionCount??d.submissions?.length??0)+' 份作业',workshop:YSLessonClock.read(d.timer).label,groups:d.groupsEnabled?(d.groups||[]).length+' 个小组':'个人计分',course:'课件由授课大屏展示'})[scene]||'场次 '+room;
    showSlides(d,view);
    const n=Object.keys(views).indexOf(scene);
    Array.from(signal.children).forEach((line,i)=>{
      line.style.transform='scaleY('+(.13+Math.abs(Math.sin(i*.37+n*.6)*Math.sin(i*.115))*.84)+')';
    });
    document.querySelectorAll('[data-view]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.view===view)));
    document.querySelectorAll('[data-tab]').forEach(b=>b.setAttribute('aria-pressed',String(view==='data'&&b.dataset.tab===tab)));
    $('matToggle').setAttribute('aria-checked',String(!!cfg.materialOpen));
    $('hwToggle').setAttribute('aria-checked',String(!!d.hwOpen));
    status('pollStat',p.active?count+' 人已投票':p.question?'已结束':'未发起',p.active);
    $('question').textContent=p.active?p.question:'';
    $('presetStart').textContent=p.active?'更换投票':'开始投票';$('pollStop').disabled=!p.active;
    status('rollStat',roll.active?'第 '+roll.round+' 轮':'未点名',roll.active);
    YS.change($('rollName'),roll.active?roll.name:'');
    $('rollStop').disabled=!roll.active;$('rollStart').textContent=roll.active?'重新抽取':'抽一位学员';
    status('buzzStat',bz.enabled?'第 '+bz.round+' 轮，'+(bz.running?'抢答中':'已开启'):'未开启',bz.enabled);
    $('buzzToggle').textContent=bz.enabled?'关闭抢答':'开启抢答';
    $('buzzStart').textContent=bz.round?'下一轮抢答':'开始抢答';
    $('buzzStart').disabled=!bz.enabled||bz.running;
    YS.change($('buzzWinner'),bz.winner?'抢答成功 · '+bz.winner:'');
    const next=quiz.next;
    status('quizStat',quiz.paper?.active?'进行中 · 已交 '+quiz.answered+' 份':quiz.pending?'待阅卷 '+quiz.pending+' 份':
      next?next.count+' 道 · '+next.points+' 分':quiz.issue||'未发布',quiz.paper?.active);
    $('quizManage').href='/ops'+query+'#quiz/'+(quiz.paper?.active||quiz.pending?'review':'plan');
    $('quizManage').innerHTML=(quiz.paper?.active||quiz.pending?'检查答卷与待评项':'查看题库与组卷设置')+YS.icon('upRight');
    $('quizClose').disabled=!quiz.paper?.active;
    $('planStamp').hidden=!quiz.plan;
    if(quiz.plan)$('planStamp').textContent=(quiz.plan.mode==='seq'?'统一卷':'每人随机抽题')+(quiz.plan.config.pool?' · 限 '+quiz.plan.config.pool.length+' 题':' · 全库')+(quiz.plan.config.results==='manual'?' · 统一公布':' · 确认即公布')+' · 版本 '+quiz.plan.id.slice(0,7)+' · '+quiz.plan.by+' 于 '+new Date(quiz.plan.at).toLocaleString('zh-CN',{hour12:false})+' 保存';
    $('quizStart').disabled=!next;
    $('quizStart').textContent=quiz.paper?.active?'考试进行中':quiz.pending?'请先阅卷':'确认发卷';
    const min=$('wsMin');
    if(!dirtyTime&&document.activeElement!==min)min.value=cfg.wsMinutes||90;
    timer();
    $('cardWithdraw').disabled=!cfg.workshopOpen;
    status('wsStat',cfg.activeCard?'已推送':cfg.workshopOpen?'等待推送':'未推送',!!cfg.activeCard);
    setChoices($('presetSel'),d.votePresets||[],item=>item.question,'暂无投票题');
    setChoices($('cardSel'),d.cards||[],item=>item.theme+' · '+item.type,'暂无卡片');
    syncChoices();renderScores(d);
  }
  let loading=false;
  async function refresh(force=false){
    if(!force&&(loading||writing||document.hidden))return;
    loading=true;const request=++version;
    try{
      const result=await YS.json('/api/admin/state'+query+'&view=remote');
      if(request!==version)return;
      state=result;render(state);
    }catch(e){
      if(request!==version)return;
      $('offline').hidden=false;$('connect').classList.add('is-error');$('connect').textContent='连接中断';
    }finally{if(request===version)loading=false}
  }
  async function send(button,path,params,feedback){
    if(!state||state.closed||writing||button.disabled)return;
    writing=true;version++;loading=false;
    if(path==='slide')$('courseFile').disabled=true;
    button.setAttribute('aria-busy','true');
    try{
      const result=await YS.json('/api/admin/'+path+query,params);
      if(path==='slide'&&result.courseFile!==params.file)throw Error('该服务尚未启用课件选择');
      if(path==='perf'&&Number.isFinite(result.perf))YS.change(button.closest('.grow').querySelector('.points'),result.perf);
      if(path==='timer'&&result.timer){state.timer=result.timer;timer();}
      if(feedback)YS.notice(feedback);
      await refresh(true);
    }catch(e){YS.notice(e.message,true);if(['slide','quiz','timer','cards'].includes(path))await refresh(true)}
    finally{writing=false;button.removeAttribute('aria-busy');if(path==='slide')$('courseFile').disabled=!state.courseFiles?.length}
  }
  function confirmIf(button,condition,message,action){
    if(!condition)return action();
    GTSC.confirm({title:button.textContent.trim(),message,submitText:'继续',danger:true,onConfirm:action});
  }
  $('wsMin').oninput=()=>{dirtyTime=true};
  $('cardSel').onchange=$('presetSel').onchange=syncChoices;
  $('retry').onclick=()=>refresh(true);
  document.querySelector('main').addEventListener('click',e=>{
    const b=e.target.closest('.pad button');if(!b)return;
    if(!state||!$('offline').hidden){YS.notice('请先恢复课堂连接',true);return}
    if(writing){YS.notice('上一项操作正在同步');return}
    const {tab,view,g,d}=b.dataset;
    if(tab||view)return send(b,'screen',{view:view||'data',tab},'已发送切换指令');
    if(g)return send(b,'perf',{group:g,delta:Number(d)});
    if(b.id==='prevSlide'||b.id==='nextSlide')return slide(b,{action:b.id==='prevSlide'?'prev':'next'});
    if(b.id==='prepareSlides')return slide(b,{value:0});
    if(b.id==='pagePicker'){
      const pages=Number(b.dataset.pages);
      return GTSC.dialog({title:'跳到指定页',fields:[
        {name:'page',type:'number',label:'页码（1–'+pages+'）',value:Number(b.dataset.index)+1,required:true,full:true}
      ],submitText:'跳转',onSubmit:values=>{
        const n=Number(values.page);
        if(!Number.isInteger(n)||n<1||n>pages)throw Error('页码超出范围');
        return slide(b,{value:n-1});
      }});
    }
    const cfg=state.config||{};
    if(b.id==='matToggle'&&!cfg.materialOpen)return YSLifecycle.release(room,{open:true},()=>refresh());
    const controls={
      matToggle:['material',{open:!cfg.materialOpen}],hwToggle:['hw',{open:!state.hwOpen}],
      rollStart:['roll',{action:'start'}],rollStop:['roll',{action:'stop'}],
      pollStop:['poll',{action:'stop'},'已结束投票'],buzzStart:['buzz',{action:'start'}],
      buzzToggle:['buzz',{action:state.buzz?.enabled?'disable':'enable'}],
      cardPush:['cards',{action:'push',id:$('cardSel').value},'已推送卡片'],
      cardWithdraw:['cards',{action:'withdraw'},'已撤回卡片']
    };
    if(controls[b.id])return send(b,...controls[b.id]);
    const revision=state.timer?.revision,statusNow=YSLessonClock.read(state.timer).status;
    if(b.id==='wsReset')return confirmIf(b,true,'本轮倒计时将被清空。',()=>send(b,'timer',{action:'reset',revision}));
    if(b.id==='wsPause')return send(b,'timer',{action:statusNow==='paused'?'resume':'pause',revision});
    if(b.id==='wsStart'){
      if(!$('wsMin').reportValidity())return;
      const minutes=Number($('wsMin').value),action=statusNow==='idle'?'start':'restart';
      return confirmIf(b,['running','paused'].includes(statusNow),'本轮剩余时间将被替换为 '+minutes+' 分钟。',()=>send(b,'timer',{action,minutes,revision}));
    }
    if(b.id==='presetStart'){
      const item=state.votePresets.find(x=>String(x.id)===$('presetSel').value);
      if(!item)return;
      return confirmIf(b,state.poll?.active,'当前投票将结束，并开始新一轮投票。',()=>send(b,'poll',{action:'start',question:item.question,options:item.options},'已发起投票'));
    }
    if(b.id==='quizClose'){
      const quiz=state.quiz;
      return confirmIf(b,true,'已交 '+quiz.answered+' 份。收卷后，未交学员无法继续提交本轮试卷。',()=>send(b,'quiz',{action:'close',paperId:quiz.paper.id},'已收卷'));
    }
    if(b.id==='quizStart'){
      const plan=state.quiz?.next;
      if(!plan)return;
      const detail=room+' · '+(plan.mode==='seq'?'统一试卷':'每人随机抽题')+' · '+plan.count+' 道 · 满分 '+plan.points+' 分。'+(plan.config.pool?'从限定的 '+plan.config.pool.length+' 题中抽取。':'')+(plan.config.results==='manual'?'成绩由讲师统一公布。':'成绩确认即公布。');
      GTSC.confirm({title:'确认向本场学员发卷？',message:detail+(state.quiz.paper?'上一轮将移入历史。':''),submitText:'确认发卷',
        onConfirm:()=>send(b,'quiz',{action:'startPreset',revision:plan.revision},'已发卷')});
    }
  });
  refresh();setInterval(refresh,2500);setInterval(timer,500);
  document.addEventListener('visibilitychange',()=>refresh());
})();
