(function(){
  'use strict';
  const $=id=>document.getElementById(id),esc=YS.escape;
  const room=(new URLSearchParams(location.search).get('room')||'ROOM0').toUpperCase();
  const key=encodeURIComponent(room);
  const tabs=['base','poll','groups','homework','quiz'];
  let look='a',view='',tab='',lastData=null,signature='',epoch=0,request=null,pending='',posting=false;
  try{const saved=localStorage.getItem('yscot.look');if(['a','b','c'].includes(saved))look=saved}catch{}
  document.documentElement.dataset.look=look;
  $('room').textContent=room;$('backLink').href=$('backCode').href='/room?code='+key;
  $('remoteLink').href='/remote?room='+key;
  $('fs').onclick=async()=>{
    try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen()}
    catch{YS.notice('当前环境不支持全屏，请使用浏览器全屏功能',true)}
  };
  document.addEventListener('fullscreenchange',()=>{
    const b=$('fs'),full=!!document.fullscreenElement;
    b.title=full?'退出全屏':'全屏';b.setAttribute('aria-label',b.title);b.innerHTML=YS.icon(full?'contract':'expand');
  });
  $('selectLook').onclick=()=>{
    const modal=$('looks');
    modal.querySelectorAll('[data-choice]').forEach(el=>el.setAttribute('aria-pressed',String(el.dataset.choice===look)));
    modal.showModal();modal.querySelector('[aria-pressed=true]').focus();
  };
  $('closeLooks').onclick=()=>$('looks').close();
  $('looks').onclick=e=>{
    const choice=e.target.closest('[data-choice]');
    if(!choice)return;
    look=choice.dataset.choice;document.documentElement.dataset.look=look;
    try{localStorage.setItem('yscot.look',look)}catch{}
    $('looks').close();signature='';
    if(lastData)render(lastData,true);
  };
  function tag(text){return '<span class="tag">'+esc(text)+'</span>'}
  function title(heading,subtitle){
    return '<div class="data-h1">'+esc(heading)+'</div>'+(subtitle?'<div class="data-sub">'+esc(subtitle)+'</div>':'');
  }
  function stats(items){
    return '<div class="stat-grid">'+items.map(([text,n])=>'<div class="stat-card"><b>'+esc(n)+'</b><span>'+text+'</span></div>').join('')+'</div>';
  }
  function basePanel(d){
    const m=d.meta||{},q=d.quiz||{};
    const locationName=[...new Set([m.province,m.city].filter(Boolean))].join(' ');
    const rows=[
      ['场次码',room],['计分模式',d.groupsEnabled?'分组计分':'个人计分'],
      ['课程素材',d.materialOpen?'已开放':'未开放'],['作业提交',(d.hwOpen?'已开放':'未开放')+'　'+(d.reviewEnabled?'评审已开启':'评审已关闭')],
      ['课堂互动',[d.poll?.active?'投票进行中':'',d.buzz?.running?'抢答中':d.buzz?.winner?'抢答成功 · '+d.buzz.winner:'',q.active?'答题进行中':''].filter(Boolean).join('　')||'等待发起']
    ];
    return `<div class="base-panel"><div class="data-kicker">课堂概况</div>
      ${title(d.title||m.title||'课堂 '+room,[m.date,locationName,m.project&&!(d.title||'').includes(m.project)?m.project:''].filter(Boolean).join('　'))}
      ${stats([['在场学员',d.students],['已投票',d.poll?.count||0],['作业提交',d.homework?.count||0],['答题人数',q.answered||0]])}
      <div class="checkin"><div class="data-list">${rows.map(([name,value])=>'<div class="data-row"><span class="name">'+name+'</span>'+tag(value)+'</div>').join('')}</div>
        <div class="checkin-code"><a id="joinQR" href="/join?room=${key}" target="_blank" rel="noopener" aria-label="打开学员入场页"></a><span>扫码加入课堂</span></div>
      </div></div>`;
  }
  function groupsPanel(d){
    const groups=d.groupsEnabled===true;
    const list=groups?(d.groups||[]).slice().sort((a,b)=>b.groupScore-a.groupScore):d.individualTop||[];
    const score=item=>Number(groups?item.groupScore:item.individualScore)||0;
    const max=Math.max(1,...list.map(score));
    const heading=groups?'小组积分榜':'个人积分榜';
    const subtitle=groups?'小组积分 = 课堂表现 + 组员已评作业':'按答题与作业累计分排名'+(list.length<d.students?'，展示前 '+list.length+' 名':'');
    const rows=list.map((item,i)=>{
      const id=groups?item.id:item.key||item.name+item.tail;
      const label=groups?item.id+' 组'+(item.name&&item.name!==item.id+'组'?'　'+item.name:''):item.name;
      const details=groups?item.count+' 人 · 表现 '+item.perf+' + 作业 '+item.hwScore:(item.tail?'尾号 '+item.tail+'　':'')+'抢答 '+item.buzzes+' 次';
      return `<div class="data-row" data-rank="${esc(id)}"><span class="num">${i+1}</span><span class="name">${esc(label)}　${tag(details)}</span><span class="track" aria-hidden="true"><i style="width:${Math.max(0,score(item))/max*100}%"></i></span><b class="points">${score(item)} 分</b></div>`;
    }).join('');
    return title(heading,subtitle)+scopeSelect()+'<div class="data-list rank-list">'+(rows||'<div class="data-note">暂无排名</div>')+'</div>';
  }
  function scopeSelect(){
    return '<div class="ys-score-note"><select aria-label="作业统计范围" class="ys-scope" data-work-scope><option value="current">当前任务</option><option value="all">全部轮次</option></select></div>';
  }
  function homeworkPanel(d){
    const hw=d.homework||{byTask:[]};
    const cards=stats([['提交份数',hw.count||0],['作业评审',d.reviewEnabled?'开启':'关闭'],['任务数',hw.byTask.length],['已评合计',hw.scored?hw.total:'—']]);
    const rows=(hw.byTask||[]).map(t=>`<div class="data-row"><span class="name">${esc(t.id+' '+t.title+' · 第 '+t.versionNo+' 版'+(t.max?' · '+t.max+' 分':''))}</span>${tag(t.count+' 份　已评 '+t.scored+'　均分 '+(t.scored?t.avg:'—')+(t.rate==null?'':'　得分率 '+t.rate+'%'))}</div>`).join('');
    return title('作业提交与分数',d.reviewEnabled?'按评分标准统计':'评审已关闭，仅保存提交')+scopeSelect()+cards+'<div class="data-list">'+(rows||'<div class="data-note">还没有提交</div>')+'</div>';
  }
  let quizPage=0,quizMode='people';
  function quizPanel(d){
    const q=d.quiz;
    if(!q)return '<div class="screen-empty"><b>在线答题</b><span>暂未发布答题</span></div>';
    const cards=stats([['已答人数',q.answered],['已评均分',q.avg??'—'],['题目数',q.count],['满分',q.points]]);
    const groups=q.groups||[];
    if(!groups.length)quizMode='people';
    const personal=quizMode==='people', top=personal?q.top||[]:groups;
    const columns=innerWidth>850?2:1;
    const perPage=columns*(innerHeight<680?6:8);
    const pages=Math.max(1,Math.ceil(top.length/perPage));
    quizPage=Math.min(pages-1,Math.max(0,quizPage));
    const start=quizPage*perPage, end=Math.min(top.length,start+perPage);
    const half=start+Math.ceil((end-start)/columns);
    const buttons=`<div class="rank-switch">
      ${groups.length?'<button id="switchRank">'+(personal?'看小组均分':'看个人排名')+'</button>':''}
      ${pages>1?'<button data-turn="-1" aria-label="上一页" '+(quizPage?'':'disabled')+'>'+YS.icon('back')+'</button><span>'+(quizPage+1)+' / '+pages+'</span><button data-turn="1" aria-label="下一页" '+(quizPage+1===pages?'disabled':'')+'>'+YS.icon('arrow')+'</button>':''}
    </div>`;
    function column(a,b){
      const rows=top.slice(a,b).map((s,i)=>{
        if(personal)return `<div class="data-row"><span class="num"${a+i===0?' data-first':''}>${a+i+1}</span><span class="name">${esc(s.name)} ${tag(s.tail||'')}</span>${tag((s.score||0)+' / '+(s.total||0))}</div>`;
        return `<div class="data-row"><span class="name">${esc(s.name||s.id||'未分组')}</span>${tag((s.answered||0)+' / '+s.members+' 人作答')}${tag(s.graded?'已评均分 '+s.avg:s.pending?'待阅卷':'暂无成绩')}</div>`;
      }).join('');
      return '<div class="quiz-rank-col">'+rows+'</div>';
    }
    const rows=top.length?'<div class="quiz-list data-list quiz-rank-grid">'+column(start,half)+(columns===2?column(half,end):'')+'</div>':'<div class="data-note">'+(q.pending?'已提交，等待讲师复核':'还没有提交')+'</div>';
    return '<div class="quiz-head"><div>'+title(personal?'答题排行':'小组答题均分',(q.active?'答题进行中':'答题已结束')+(q.pending?' · '+q.pending+' 份待阅卷':''))+'</div>'+buttons+'</div>'+cards+rows;
  }
  function turnPage(delta){
    quizPage+=delta;
    dataPanel(lastData,true);
    const active=document.querySelector('[data-turn="'+delta+'"]:not(:disabled)')||document.querySelector('[data-turn]:not(:disabled)');
    if(active)active.focus({preventScroll:true});
  }
  $('dataBody').addEventListener('click',e=>{
    const btn=e.target.closest('button');
    if(!btn||tab!=='quiz')return;
    if(btn.id==='switchRank'){
      quizMode=quizMode==='people'?'groups':'people';
      quizPage=0;dataPanel(lastData,true);$('switchRank')?.focus({preventScroll:true});
    }else if(btn.dataset.turn)turnPage(Number(btn.dataset.turn));
  });
  let redraw;
  addEventListener('resize',()=>{
    clearTimeout(redraw);
    redraw=setTimeout(()=>{if(tab==='quiz'&&view==='data'&&lastData)dataPanel(lastData,true)},150);
  });
  function dataPanel(d,changed){
    const body=$('dataBody');
    if(tab==='poll'){YSPoll.render(body,d,look,changed);return}
    const data={
      base:[d.title,d.meta,d.students,d.groupsEnabled,d.materialOpen,d.hwOpen,d.reviewEnabled,d.homework?.count,d.poll?.active,d.poll?.count,d.buzz,d.quiz?.active,d.quiz?.answered],
      groups:[d.groupsEnabled,d.groups,d.individualTop,d.students,d.homework?.scope],homework:[d.homework,d.hwCount,d.reviewEnabled],quiz:d.quiz
    }[tab];
    const next=JSON.stringify([look,tab,quizPage,quizMode,data]);
    if(!changed&&next===signature)return;
    const positions=new Map();
    if(tab==='groups'&&!changed){
      body.querySelectorAll('[data-rank]').forEach(row=>positions.set(row.dataset.rank,[row.getBoundingClientRect().top,row.querySelector('.points').textContent]));
    }
    const scroll=changed?0:body.scrollTop;
    signature=next;
    body.innerHTML='<div class="data-panel">'+({base:basePanel,groups:groupsPanel,homework:homeworkPanel,quiz:quizPanel}[tab])(d)+'</div>';
    const field=body.querySelector('[data-work-scope]');
    if(field)field.value=d.homework.scope;
    if(tab==='base'){
      const target=$('joinQR');
      try{YS.roomQR(target,room,360)}
      catch{target.parentElement.hidden=true}
    }
    body.scrollTop=scroll;
    if(changed){
      YS.cascade(body.querySelectorAll('.stat-card,.data-row'));
      body.querySelectorAll('.track i').forEach((bar,i)=>YS.animate(bar,[{transform:'scaleX(0)'},{transform:'scaleX(1)'}],420,40*i));
    }else if(positions.size){
      const moves=[];
      body.querySelectorAll('[data-rank]').forEach(row=>{
        const prev=positions.get(row.dataset.rank);if(!prev)return;
        const offset=prev[0]-row.getBoundingClientRect().top;
        moves.push([row,offset,prev[1]!==row.querySelector('.points').textContent]);
      });
      moves.forEach(([row,dy,scored])=>{
        if(dy)YS.animate(row,[{transform:'translateY('+dy+'px)'},{transform:'none'}],420);
        if(scored)YS.pop(row.querySelector('.points'));
      });
    }
  }
  function tick(){
    if(view!=='workshop')return;
    const timer=lastData?.timer||{};
    const time=timer.running?Math.max(0,Math.ceil((timer.endAt-Date.now())/1000)):0;
    const label=timer.running?String(Math.floor(time/60)).padStart(2,'0')+':'+String(time%60).padStart(2,'0'):'--:--';
    if($('wsClock').textContent!==label){
      $('wsClock').textContent=label;
      if(timer.running&&time<=10)YS.pop($('wsClock'));
    }
    $('wsStatus').textContent=!timer.running?'等待开始计时':time?'倒计时进行中':'时间到';
    $('minutes').style.strokeDashoffset=String(time?60-(time%60||60):60);
  }
  function workshop(d,changed){
    tick();
    const card=d.activeCardData;
    const next=JSON.stringify(card||null);
    if(!changed&&signature===next)return;
    signature=next;
    $('wsCard').innerHTML=card?
      `<div class="data-kicker">${esc(card.type||'工作坊')}</div><h2>${esc(card.theme||'工作坊')}</h2><p>${esc(card.content||'')}</p><div class="data-sub">${esc(card.attrs||'')}</div>`:
      '<div class="data-kicker">工作坊</div><h2>'+esc(d.title||'课堂练习')+'</h2><p>等待讲师推送行动卡或场景卡</p>';
    YS.reveal($('wsCard'));
  }

  let localTab='',previousSource='';
  function render(d,replay=false){
    if(d.canOperate!==false||d.screenView!=='data'||d.screenDataTab!==previousSource)localTab='';
    previousSource=d.screenDataTab;
    lastData=d;
    const before=view,previous=tab;
    view=['course','workshop'].includes(d.screenView)?d.screenView:'data';
    tab=localTab||(tabs.includes(d.screenDataTab)?d.screenDataTab:'base');
    const changed=replay||before!==view||previous!==tab;
    if(previous!==tab){quizPage=0;quizMode='people'}
    if(view!=='course'&&before==='course'){
      document.body.classList.remove('focus-course');
      $('viewFrame').contentWindow.YSCourse?.focus(false);
    }
    $('loading').hidden=true;$('connection').hidden=true;
    const root={data:'dataView',course:'viewFrame',workshop:'workshopView'};
    Object.keys(root).forEach(k=>{$(root[k]).hidden=k!==view});
    if(changed){
      signature='';
      document.querySelectorAll('[data-tab]').forEach(b=>b.setAttribute('aria-pressed',String(view==='data'&&b.dataset.tab===tab)));
    }
    if(view==='data')dataPanel(d,changed);
    if(view==='course'){
      const frame=$('viewFrame');
      if(!frame.getAttribute('src'))frame.src='/course-screen?room='+key+'&embed=1';
      else frame.contentWindow.YSCourse?.accept(d);
    }
    if(view==='workshop')workshop(d,changed);
    if(changed){
      const direction=before&&before===view?Math.sign(tabs.indexOf(tab)-tabs.indexOf(previous)):0;
      YS.reveal($(root[view]),direction);
    }
  }
  async function refresh(){
    if(document.hidden||request||posting||pending)return;
    const ctl=new AbortController(),ticket=++epoch;
    request=ctl;
    const timeout=setTimeout(()=>ctl.abort(),8500);
    try{
      const response=await fetch('/api/screen?room='+key+'&scope='+YS.scope(),{cache:'no-store',signal:ctl.signal});
      const data=await response.json();
      if(!response.ok||!data.ok)throw Error('读取失败');
      if(epoch===ticket)render(data);
    }catch(e){
      if(epoch===ticket){
        $('connection').hidden=false;
        if(!lastData)$('loading').textContent='暂时无法读取课堂数据，正在重试…';
      }
    }finally{
      clearTimeout(timeout);
      if(request===ctl)request=null;
    }
  }
  async function select(next){
    if(!tabs.includes(next))return;
    if(lastData?.canOperate===false){
      localTab=next;render(lastData);return;
    }
    pending=next;epoch++;
    if(request){request.abort();request=null}
    document.querySelectorAll('[data-tab]').forEach(b=>b.setAttribute('aria-busy',String(b.dataset.tab===next)));
    if(posting)return;
    posting=true;
    try{
      while(pending){
        const value=pending;pending='';
        try{
          await YS.json('/api/screen/tab?room='+key,{tab:value});
          if(!pending&&lastData)render({...lastData,screenView:'data',screenDataTab:value});
        }catch(e){if(!pending)YS.notice('未能切换大屏，请重试',true)}
      }
    }finally{
      posting=false;document.querySelectorAll('[data-tab]').forEach(b=>b.removeAttribute('aria-busy'));refresh();
    }
  }
  YS.bindScope(refresh);
  $('dataTabs').onclick=e=>{const b=e.target.closest('[data-tab]');if(b)select(b.dataset.tab)};
  window.YSProjectorReady=()=>{if(lastData)$('viewFrame').contentWindow.YSCourse?.accept(lastData)};
  document.addEventListener('keydown',e=>{
    if(view==='course'&&!$('looks').open)return $('viewFrame').contentWindow.YSCourse?.keydown(e);
    if(e.altKey||e.ctrlKey||e.metaKey||$('looks').open||view!=='data')return;
    if(tab==='quiz'&&['PageUp','PageDown'].includes(e.key)){
      e.preventDefault();turnPage(e.key==='PageDown'?1:-1);return;
    }
    if(!['ArrowLeft','ArrowRight'].includes(e.key))return;
    e.preventDefault();
    const busy=document.querySelector('[data-tab][aria-busy=true]');
    const i=tabs.indexOf(busy?busy.dataset.tab:tab);
    const key=tabs[(i+(e.key==='ArrowRight'?1:tabs.length-1))%tabs.length];
    document.querySelector('[data-tab="'+key+'"]').focus();select(key);
  });
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh()});
  function poll(){
    refresh();
    setTimeout(poll,!document.hidden&&view==='course'?850:2500);
  }
  poll();setInterval(tick,250);
})();
