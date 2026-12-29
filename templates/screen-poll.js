const YSPoll=(function(){
  'use strict';
let ringFrame=0, ringValue=0;
function drawRing(to, replay){
  const canvas=document.querySelector('.orbit canvas');
  if(!canvas||!canvas.isConnected)return;
  cancelAnimationFrame(ringFrame);
  const scale=Math.min(2,window.devicePixelRatio||1);
  const size=Math.round(canvas.getBoundingClientRect().width*scale);
  canvas.width=canvas.height=size;
  const ctx=canvas.getContext('2d'),tau=Math.PI*2;
  if(!ctx||!size)return;
  const start=performance.now(),from=replay?0:ringValue;
  const duration=YS.reduce.matches?0:replay?1000:480;
  ctx.setTransform(size/600,0,0,size/600,size/2,size/2);
  function draw(now){
    if(!canvas.isConnected||canvas.closest('[hidden]')){ringFrame=0;return;}
    const t=duration&&!YS.reduce.matches?Math.max(0,Math.min((now-start)/duration,1)):1;
    const amount=1-(1-t)**3,phase=2.2*amount;
    ringValue=from+(to-from)*amount;
    ctx.clearRect(-300,-300,600,600);
    const radial=ctx.createRadialGradient(0,0,113,0,0,285);
    radial.addColorStop(0,'rgba(18,36,40,0)');radial.addColorStop(.52,'rgba(50,177,152,.09)');radial.addColorStop(.77,'rgba(133,211,93,.038)');radial.addColorStop(1,'rgba(86,217,123,0)');
    ctx.fillStyle=radial;ctx.fillRect(-300,-300,600,600);
    ctx.lineCap='round';
    for(let j=0;j<36;j++){
      const z=j/35;
      ctx.beginPath();
      for(let i=0;i<=360;i++){
        const a=tau*i/360;
        const wave=Math.sin(a*3+z*3.5+phase)*21+Math.sin(a*6-z*2+phase)*8+Math.cos(a*2+z*3)*12;
        const r=206+(z-.5)*42+wave*(.55+Math.sin(3*z)*.6);
        const x=Math.cos(a)*r,y=Math.sin(a)*r;
        if(!i)ctx.moveTo(x,y);else ctx.lineTo(x,y);
      }
      ctx.strokeStyle='hsla('+(78+z*118)+',90%,64%,'+(.07+z*.16)+')';ctx.lineWidth=.85;ctx.stroke();
    }
    for(let i=0;i<120;i++){
      const a=tau*i/120-Math.PI/2;
      const hi=(i/120)<ringValue;
      ctx.beginPath();const inner=148,outer=inner+(i%5===0?13:6);
      ctx.moveTo(Math.cos(a)*inner,Math.sin(a)*inner);ctx.lineTo(Math.cos(a)*outer,Math.sin(a)*outer);
      ctx.strokeStyle=hi?'hsl('+(80+88*i/120)+',83%,69%)':'#3d4a56';ctx.lineWidth=i%5===0?3:1.6;ctx.stroke();
    }
    const g=ctx.createLinearGradient(-170,0,180,0);g.addColorStop(0,'#51daf0');g.addColorStop(.55,'#72f5bd');g.addColorStop(1,'#c5fa60');
    ctx.beginPath();ctx.arc(0,0,173,0,tau);ctx.strokeStyle='#26373f';ctx.lineWidth=6;ctx.stroke();
    const edge=-Math.PI/2+tau*ringValue;
    ctx.beginPath();ctx.arc(0,0,173,-Math.PI/2,edge);ctx.strokeStyle=g;ctx.shadowColor='#6ff4cb';ctx.shadowBlur=14*scale;ctx.lineWidth=7;ctx.stroke();
    ctx.beginPath();ctx.arc(Math.cos(edge)*173,Math.sin(edge)*173,6,0,tau);ctx.fillStyle='#ffffff';ctx.fill();ctx.shadowBlur=0;
    for(let i=0;i<80;i++){
      const a=tau*i/80+.07*phase,r=253+Math.cos(i*14)*20;
      ctx.beginPath();ctx.arc(Math.cos(a)*r,Math.sin(a)*r,i%7===0?2:1,0,tau);ctx.fillStyle=i%7===0?'#b7ffaae0':'#77aac588';ctx.fill();
    }
    if(t<1)ringFrame=requestAnimationFrame(draw);else ringFrame=0;
  }
  draw(start);
}
  const letter=i=>String.fromCharCode(65+i);
  const color=i=>'var(--'+['a','b','d','e'][i%4]+')';
  const esc=YS.escape;
  let signature='',lastCount='',lastTotal=0,lastRatio=0;
  const pct='<span class="pct"><span class="pc"></span><small>%</small></span>';
  function render(container, d, look, replay=false){
    const p=d.poll||{},opts=p.options||[],total=Number(p.count)||0;
    const students=Number(d.students)||0,base=Math.max(total,students);
    const counts=opts.map((o,i)=>Number(p.results?.[i])||0);
    const maximum=Math.max(1,...counts);
    const ratio=base?total/base:0;
    const dense=opts.length>5||opts.some(x=>String(x).length>14);
    const mode=look==='b'&&(!dense&&opts.length>=2)?'b':look==='c'&&opts.length<=4&&base<=160?'c':'a';
    const id=JSON.stringify([p.question,opts,look,mode,mode==='c'&&base]);
    const first=id!==signature||!container.querySelector('.stage');
    const body=container;
    const nextCount=JSON.stringify([p.active,counts,total,students,d.title]);
    if(!first&&nextCount===lastCount){if(replay&&body.querySelector('.orbit canvas'))drawRing(ratio,false);return;}
    lastCount=nextCount;
    if(!opts.length){
      if(!body.querySelector('.poll-empty')){
        body.innerHTML='<div class="screen-empty poll-empty"><b>等待发起投票</b><span>讲师在遥控器的「互动」中选择一道投票题后，结果将在这里显示。</span></div>';
        YS.reveal(body.firstChild);
      }
      signature='';return;
    }
    if(first){
      signature=id;
      const question=esc(p.question||'现场投票');
      const heading=`<div class="head"><div class="kicker"><i class="beacon"></i><span data-status></span><span class="topic">${esc(d.title||'')}</span></div><h1>${question}</h1></div>`;
      const items=opts.map((o,i)=>{
        const opt=esc(o);
        const label=letter(i);
        const track='<span class="track"><span class="fill"></span></span>';
        const votes='<span class="count"><span class="num"></span> 票</span>';
        let content;
        if(mode==='b')content=`<span class="b-rack"><span class="value">${pct}${votes}</span><span class="column"></span></span>
           <span class="label"><b>${label}</b><span>${opt}</span></span>`;
        else if(mode==='c') content=`<span class="label"><span class="symbol" aria-hidden="true"></span><b>${label}</b>${opt}</span>${pct}${votes}`;
        else content=`<span class="cap">${label}</span><span><span class="label"><span>${opt}</span><small>${votes}</small></span>${track}</span>${pct}`;
        return `<div class="${mode}-item" data-opt="${i}" style="--c:${color(i)}">${content}</div>`;
      }).join('');
      const counter='<b class="n"></b><span> / <span class="total-people"></span> 人</span>';
      const rate='<strong class="digit"><span class="rate"></span><small>%</small></strong>';
      let content;
      if(mode==='a')content=heading+`<div class="a-body"><div class="orbit"><canvas aria-hidden="true"></canvas>
        <div class="orbit-text"><span>投票参与率</span>${rate}<div class="count">${counter}</div></div>
        </div><div class="a-items">${items}</div></div>`;
      else if(mode==='b') content=`<div class="b-side">${heading}<div class="total"><span class="digit n"></span><b>/ <span class="total-people"></span></b> 人已投票</div>
        <div class="b-bar"><i></i></div><p class="ratio">参与率 <strong class="rate"></strong>%</p></div><div class="b-chart" style="--opts:${opts.length}">${items}</div>`;
      else content=heading+`<div class="c-body"><div><div class="c-counter"><span><strong class="digit"><b class="n"></b> / <span class="total-people"></span></strong> 人已投</span><span>参与率 <b class="rate"></b>%</span></div>
        <div class="seats" style="--cols:${Math.max(1,Math.ceil(Math.sqrt(base*1.6)))}" aria-hidden="true">${'<i></i>'.repeat(base)}</div></div>
        <div class="c-side">${items}</div></div>`;
      body.innerHTML=`<div class="stage ${mode}-stage${dense?' dense':''}${opts.length>=7?' many':''}${String(p.question).length>20?' long':''}">${content}</div>`;
      body.scrollTop=0;
      YS.cascade(body.querySelectorAll('.head,[data-opt]'));
    }
    const find=selector=>body.querySelector(selector);
    find('[data-status]').textContent=p.active?'投票进行中':'投票已结束';
    find('.kicker').classList.toggle('closed',!p.active);
    find('.topic').textContent=d.title||'';
    find('.rate').textContent=Math.round(ratio*100);
    find('.n').textContent=total;find('.total-people').textContent=base;
    if(mode==='a'&&(first||ratio!==lastRatio))drawRing(ratio,first);
    if(mode==='b')find('.b-bar i').style.transform='scaleX('+ratio+')';
    lastRatio=ratio;
    if(!first&&total!==lastTotal)YS.pop(find('.rate').parentElement);
    lastTotal=total;
    body.querySelectorAll('[data-opt]').forEach((el,i)=>{
      const current=counts[i],height=.74*current/maximum,part=total?current/total:0;
      if(!first&&el.querySelector('.num').textContent!==String(current))YS.pop(el.querySelector('.pct'));
      el.querySelector('.pc').textContent=Math.round(part*100);
      el.querySelector('.num').textContent=current;
      const fill=el.querySelector('.fill,.column');
      if(fill){
        const axis=mode==='a'?'scaleX':'scaleY';
        fill.style.transform=axis+'('+(mode==='a'?part:height)+')';
        if(first)YS.animate(fill,[{transform:axis+'(0)'},{transform:fill.style.transform}],480,80+i*35);
        if(mode==='b')el.style.setProperty('--lift',height*100+'%');
      }
    });
    if(mode==='c'){
      let idx=0;
      const dots=find('.seats').children;
      for(let j=0;j<=4;j++){
        const count=j===4?base-total:counts[j]||0;
        for(let k=0;k<count&&idx<base;k++,idx++){
          const dot=dots[idx];
          if(dot.dataset.i===String(j))continue;
          dot.dataset.i=j;dot.style.setProperty('--c',j===4?'transparent':color(j));
          YS.animate(dot,[{opacity:.2,transform:'scale(.2)'},{opacity:1,transform:'none'}],280,first?Math.min(350,idx*7):0);
        }
      }
    }
  }
  let resized;
  window.addEventListener('resize',()=>{
    clearTimeout(resized);
    resized=setTimeout(()=>{if(document.querySelector('.orbit canvas'))drawRing(lastRatio,false)},110);
  });
  return {render};
})();
