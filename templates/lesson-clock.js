// One clock for server, wall display, phone, student and instructor.
// Derive elapsed time from the server's remaining duration. Client clocks
// can differ from the server, especially on phones in guest networks.
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.YSLessonClock=api;
})(globalThis,function(){
  'use strict';
  const received=new WeakMap();
  function state(timer,now=Date.now()){
    timer=timer||{};
    const duration=Number(timer.duration)||0;
    const remaining=timer.running?Math.max(0,(Number(timer.endAt)||0)-now):
      timer.status==='paused'?Math.max(0,Number(timer.remaining)||0):0;
    const status=timer.running?remaining?'running':'finished':
      timer.status==='paused'&&remaining?'paused':timer.status==='finished'?'finished':'idle';
    return {status,running:status==='running',duration,remaining,left:remaining,
      endAt:status==='running'?timer.endAt:0,revision:timer.revision||''};
  }
  const labels={running:'进行中',paused:'已暂停',finished:'时间到',idle:'未开始'};
  function read(timer){
    if(!timer)return {status:'idle',label:labels.idle,clock:'--:--',seconds:0};
    if(!received.has(timer))received.set(timer,Date.now());
    const passed=Math.max(0,Date.now()-received.get(timer));
    const left=timer.running?Math.max(0,(timer.remaining??timer.left??0)-passed):timer.remaining||0;
    const status=timer.running?!left?'finished':'running':timer.status||'idle';
    const seconds=Math.ceil(left/1000);
    const clock=status==='idle'?'--:--':String(Math.floor(seconds/60)).padStart(2,'0')+':'+String(seconds%60).padStart(2,'0');
    return {status,seconds,clock,label:labels[status]};
  }
  function controls(doc,timer){
    const t=read(timer),btn=id=>doc.getElementById(id);
    const badge=btn('wsTimer');
    if(badge){
      const label=t.status==='idle'?t.label:t.label+' · '+t.clock;
      if(badge.textContent!==label)badge.textContent=label;
      badge.dataset.time=t.status;
    }
    const pause=btn('wsPause'),start=btn('wsStart'),reset=btn('wsReset');
    if(pause&&!pause.hasAttribute('aria-busy')){
      pause.disabled=!['running','paused'].includes(t.status);
      pause.textContent=t.status==='paused'?'继续计时':'暂停';
    }
    if(start&&!start.hasAttribute('aria-busy'))start.textContent=t.status==='idle'?'开始计时':'重新计时';
    if(reset&&!reset.hasAttribute('aria-busy'))reset.disabled=t.status==='idle';
    return t;
  }
  return {state,read,controls};
});
