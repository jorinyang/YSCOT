(()=>{
  'use strict';
  const $=id=>document.getElementById(id);
  const {stories,links,roles}=YSGuide;
  const {icon,escape:e}=YS;
  const touch=matchMedia('(max-width:840px)');
  const offline=location.protocol==='file:';
  const base=offline?'https://yscot.clawshell.online':'';
  const query=new URLSearchParams(location.search);
  const code=String(query.get('room')||query.get('code')||'').toUpperCase();
  const room=!offline&&/^(?:ROOM0|[A-Z0-9]{4})$/.test(code)?code:'';
  const assigned=document.documentElement.dataset.role||'';
  const current=room?YSAccess.landing(assigned||'manager',room):'/home';
  $('brand').href=$('return').href=base+current;
  $('film').href=base+'/demo';
  if(room)$('return').lastElementChild.textContent=room+' 场次';
  $('return').setAttribute('aria-label',room?'返回场次 '+room:'工作台');
  const pad=n=>String(n).padStart(2,'0');
  const tone=key=>'var(--'+roles[key][2]+')';
  const hash=(s,index)=>'#'+s.id+'/'+(index+1);
  let story=null,cursor=-1,timer=0;
  let nodes=[];
  $('stories').innerHTML=stories.map(s=>`<a href="${hash(s,0)}" data-id="${s.id}">${e(s.tab)}</a>`).join('');
  // offsetLeft on a story link is already relative to the scrolling navigation.
  const nav=$('stories');
  function showActive(animate=false){
    const link=nav.querySelector('[aria-current]');
    if(!link||!nav.clientWidth)return;
    const start=link.offsetLeft, end=start+link.offsetWidth;
    if(start<nav.scrollLeft||end>nav.scrollLeft+nav.clientWidth){
      nav.scrollTo({left:start-(nav.clientWidth-link.offsetWidth)/2,
        behavior:animate&&!YS.reduce.matches?'smooth':'instant'});
    }
  }
  function graph(animate){
    $('title').textContent=story.title;
    $('summary').textContent=story.summary;
    $('lanes').innerHTML=story.lanes.map(k=>`<div class="lane" style="--tone:${tone(k)}"><b>${icon(roles[k][1])} ${roles[k][0]}</b></div>`).join('');
    const grid=$('steps');
    grid.style.setProperty('--cols',story.steps.length);
    grid.style.setProperty('--rows',story.lanes.length);
    grid.innerHTML=story.steps.map((s,i)=>`<li style="--column:${i+1};--lane:${story.lanes.indexOf(s.role)+1};--tone:${tone(s.role)}"><button
      class="node" aria-label="第 ${i+1} 步，${roles[s.role][0]}，${e(s.title)}" aria-controls="detail">
      <small>${pad(i+1)}</small> ${e(s.title)} <em>${icon(roles[s.role][1])} ${roles[s.role][0]}</em></button></li>`).join('');
    nodes=Array.from(grid.querySelectorAll('button'));
    nodes.forEach((b,i)=>{
      b.onclick=()=>go(story,i);
    });
    for(const link of $('stories').children){
      if(link.dataset.id!==story.id){link.removeAttribute('aria-current');continue}
      link.setAttribute('aria-current','page');
    }
    showActive(animate);
    $('printout').innerHTML=story.steps.map((s,i)=>`<article><h2>${pad(i+1)}　${e(s.title)} · ${roles[s.role][0]}</h2>
      <p>${e(s.doThis)}</p><p>${e(s.source)}　→　${e(s.result)}</p><p>${e(s.tip)}　｜　入口　${links[s.action][0]}</p></article>`).join('');
  }
  // Orthogonal connectors with rounded elbows. Read untransformed offsets for stable positions during animations.
  function draw(flash=false){
    const svg=$('routes');
    const rect=svg.getBoundingClientRect();
    if(!rect.width||!rect.height)return;
    const pts=nodes.map(b=>{
      const box=b.parentElement.getBoundingClientRect();
      const x=box.left-rect.left+box.width/2;
      const y=box.top-rect.top+box.height/2;
      return {x,y,left:x-b.offsetWidth/2,right:x+b.offsetWidth/2,top:y-b.offsetHeight/2,bottom:y+b.offsetHeight/2};
    });
    svg.innerHTML=pts.slice(1).map((b,i)=>{
      const a=pts[i],mid=(a.right+b.left)/2,dy=Math.sign(b.y-a.y),rad=Math.min(13,Math.max((b.left-a.right)/2-2,1));
      let d=`M${a.right-2} ${a.y} H${b.left+2}`;
      if(touch.matches)d=`M${a.x} ${a.bottom} V${b.top}`;
      else if(Math.abs(a.y-b.y)>1)d=`M${a.right-2} ${a.y} H${mid-rad} Q${mid} ${a.y} ${mid} ${a.y+rad*dy} V${b.y-rad*dy} Q${mid} ${b.y} ${mid+rad} ${b.y} H${b.left+2}`;
      const attr=`d="${d}" style="--wire:${tone(story.steps[i+1].role)}"`;
      return `<path class="${i<cursor?'used':'wire'}" ${attr}/>`+(i+1===cursor&&flash&&!YS.reduce.matches&&!touch.matches?`<path class="pulse" pathLength="100" ${attr}/>`:'');
    }).join('');
  }
  function render(next,index){
    const update=story!==next;
    const dir=index<cursor?-1:1;
    story=next;cursor=index;
    if(update)graph(nodes.length>0);
    const step=story.steps[cursor],role=roles[step.role];
    document.title=step.title+' · '+story.tab+' · 弈策协作流程图';
    Array.from($('lanes').children).forEach((lane,i)=>lane.classList.toggle('current',story.lanes[i]===step.role));
    nodes.forEach((b,i)=>{
      b.classList.toggle('passed',i<cursor);
      if(i===cursor)b.setAttribute('aria-current','step');else b.removeAttribute('aria-current');
    });
    draw(!update);
    if(update)YS.cascade(nodes);
    $('panel').style.setProperty('--tone',tone(step.role));
    $('counter').innerHTML=`<b>${pad(cursor+1)}</b> / ${pad(nodes.length)}`;
    $('progress').innerHTML=nodes.map((_,i)=>`<i class="${i===cursor?'here':i<cursor?'done':''}"></i>`).join('');
    $('prev').disabled=cursor===0;
    $('next').innerHTML=cursor===nodes.length-1?icon('refresh')+'从头看':'下一步'+icon('arrow');
    const [label,url]=links[step.action],pick=!room&&url.includes('~');
    const hold=YSAccess.step(assigned,step.action,document.documentElement.dataset.admin==='true');
    const fallback=hold||assigned==='viewer'&&step.action==='room';
    const href=base+(fallback?current:pick?'/home':url.replace('~',room));
    $('detail').innerHTML=`<div><div class="step-title"><span>${icon(step.icon)} ${role[0]}</span><h2>${e(step.title)}</h2></div>
      <p>${e(step.doThis)}</p></div>
      <div class="io"><dl><dt>输入</dt><dd>${e(step.source)}</dd><dt>产出</dt><dd>${e(step.result)}</dd></dl>
      <a class="btn primary" id="openStep" href="${e(href)}" target="_blank" rel="noopener">${fallback?(assigned==='viewer'?'查看报告':'返回本场'):(pick?'选场次 · ':url.includes('~')?room+' · ':'')+label} ${icon('upRight')}</a></div>
      <div class="tip"><b>操作提醒</b><p>${hold?e(hold)+'。':''}${e(step.tip)}</p></div>`;
    $('openStep').onclick=pause;
    window.YSTeamFlow?.step(story,cursor,pause);
    YS.reveal($('detail'),update?0:dir);
  }
  function load(){
    const [key,n]=location.hash.slice(1).split('/');
    const s=stories.find(x=>x.id===key)||stories[0];
    const i=Number(n)-1;
    pause();render(s,Number.isInteger(i)&&i>=0&&i<s.steps.length?i:0);
  }
  function go(s,i,auto=false){
    if(!auto)pause();
    const index=(i+s.steps.length)%s.steps.length;
    if(location.hash!==hash(s,index))history.replaceState(null,'',hash(s,index));
    render(s,index);
    if(auto&&index===s.steps.length-1)pause();
  }
  function pause(){
    clearInterval(timer);timer=0;
    $('play').setAttribute('aria-pressed','false');
    $('play').innerHTML=icon('signal')+'演示';
    $('cue').textContent='选择任一步骤或使用方向键';
  }
  $('play').onclick=()=>{
    if(timer)return pause();
    if(cursor===story.steps.length-1)go(story,0);
    $('play').setAttribute('aria-pressed','true');
    $('play').textContent='暂停';
    $('cue').textContent='正在演示 · 每 9 秒前进一步';
    timer=setInterval(()=>go(story,cursor+1,true),9000);
  };
  $('prev').onclick=()=>go(story,cursor-1);
  $('next').onclick=()=>go(story,cursor+1);
  $('share').onclick=async()=>{
    const link=(offline?base+'/flow':location.origin+'/flow')+hash(story,cursor);
    if(await YS.copy(link))YS.notice('已复制本步链接，不含场次码');
    else window.prompt('请复制本步链接',link);
  };
  $('print').onclick=()=>{pause();window.print()};
  $('full').hidden=!document.fullscreenEnabled;
  $('full').onclick=async()=>{
    try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen()}
    catch{YS.notice('当前浏览器未允许全屏，可使用浏览器的全屏模式',true)}
  };
  document.addEventListener('fullscreenchange',()=>{
    const on=!!document.fullscreenElement,btn=$('full');
    btn.innerHTML=icon(on?'contract':'expand');
    btn.title=on?'退出全屏':'全屏展示';btn.setAttribute('aria-label',btn.title);
  });
  function search(){
    const words=$('query').value.trim().toLowerCase().split(/\s+/);
    let count=0;
    $('results').innerHTML=stories.map(s=>{
      const found=s.steps.map((x,i)=>{
        const haystack=[s.tab,x.title,roles[x.role][0],links[x.action][0],x.doThis,x.source,x.result,x.tip].join(' ').toLowerCase();
        if(!words.every(q=>haystack.includes(q)))return '';
        count++;
        return `<a class="hit" style="--tone:${tone(x.role)}" href="${hash(s,i)}"><i>${icon(x.icon)}</i>${e(x.title)}<small>${roles[x.role][0]}　·　${links[x.action][0]}</small>${icon('arrow')}</a>`;
      }).join('');
      return found?`<h3>${s.tab}</h3>${found}`:'';
    }).join('');
    $('results').scrollTop=0;
    $('matches').textContent=count?'共 '+count+' 个步骤，点击查看操作说明':'没有匹配的步骤，可尝试「题库」「投票」或「附件」';
  }
  const finder=$('finder');
  $('browse').onclick=()=>{pause();search();finder.showModal();$('query').focus();$('query').select();YS.reveal(finder)};
  $('query').oninput=search;
  $('query').onkeydown=event=>{if(event.key==='Enter')$('results').querySelector('a')?.click()};
  $('close').onclick=()=>finder.close();
  $('results').onclick=event=>{
    const a=event.target.closest('a');
    if(!a||event.ctrlKey||event.metaKey)return;
    event.preventDefault();
    finder.close();
    const [id,i]=a.hash.slice(1).split('/');
    go(stories.find(s=>s.id===id),Number(i)-1);
    nodes[cursor].focus({preventScroll:true});
  };
  addEventListener('keydown',event=>{
    if(finder.open||document.querySelector('dialog[open]')||event.target.matches('input,textarea,select')||event.altKey||event.ctrlKey||event.metaKey)return;
    if(event.key==='/'){event.preventDefault();$('browse').click();return}
    if(event.key==='Escape')pause();
    const dir=event.key==='ArrowLeft'?-1:event.key==='ArrowRight'?1:0;
    if(dir&&cursor+dir>=0&&cursor+dir<nodes.length){
      event.preventDefault();
      go(story,cursor+dir);
      nodes[cursor].focus({preventScroll:true});
    }
  });
  document.addEventListener('visibilitychange',()=>{if(document.hidden)pause()});
  addEventListener('hashchange',load);
  load();
  new ResizeObserver(()=>draw()).observe($('steps'));
  new ResizeObserver(()=>showActive()).observe(nav);
})();
