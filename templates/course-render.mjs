// 课程包渲染器：把结构化内容 JSON 渲染成单文件 HTML（确定性，可复现）
function esc(s){ return String(s==null?'':s).replace(/[&<>"]/g, function(c){ return ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'})[c]; }); }

export function renderCoursePackage(meta, doc){
  const m = Object.assign({title:'课程', subtitle:'', date:'', footer:''}, meta||{});
  const d = Object.assign({title:m.title, subtitle:m.subtitle, sections:[]}, doc||{});
  const css = `
:root{color-scheme:dark;--bg:#0a0d12;--line:#303949;--text:#f4f7fc;--muted:#bcc8da;--accent:#c5fa60;--amber-l:#c5fa60;--ease:cubic-bezier(.18,.8,.21,1)}
*{box-sizing:border-box;margin:0;padding:0}
html,body{height:100%}
body{background:var(--bg);color:var(--text);font-family:"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;overflow:hidden;display:flex;flex-direction:column}
.deck{flex:1;position:relative;min-height:0;isolation:isolate}
.deck:before{content:"";position:absolute;inset:0;z-index:-1;background:radial-gradient(ellipse at 95% 90%,#648ee820,transparent 60%),radial-gradient(#c2d1e214 .8px,transparent .9px) 0 0 / 22px 22px;mask-image:linear-gradient(100deg,transparent,#000)}
.deck:after{content:"";position:absolute;right:0;bottom:0;z-index:-2;width:28vw;height:36%;background:repeating-radial-gradient(ellipse at 100% 100%,transparent 0 calc(6% - 1px),#c5fa602d calc(6% - 1px) 6%);mask-image:linear-gradient(134deg,transparent 20%,#000);pointer-events:none}
.slide{position:absolute;inset:0;display:none;flex-direction:column;align-items:flex-start;padding:6vh 7vw;overflow:auto;overflow-wrap:anywhere;scrollbar-color:#424d5e transparent}
.slide.on{display:flex}
.slide:before,.slide:after{content:"";flex:1 0 0}
.slide>*{max-width:100%;flex:none}
.slide.on>*{animation:arrive .44s both var(--ease)}
.slide.on>*:nth-child(2){animation-delay:.06s}
.slide.on>*:nth-child(n+3){animation-delay:.11s}
@keyframes arrive{from{opacity:0;transform:translate3d(var(--from,26px),10px,0)}}
.eyebrow{font-size:clamp(14px,1.4vw,26px);letter-spacing:.1em;color:var(--accent);margin-bottom:1.2em;display:flex;align-items:center;gap:.8em}
.eyebrow:before{content:"";height:.24em;width:2em;border-radius:4em;background:var(--accent)}
h1,h2{line-height:1.28;letter-spacing:-.035em;text-wrap:balance;margin-bottom:.5em}
h1{font-size:clamp(34px,5.8vw,124px)}
h2{font-size:clamp(30px,4vw,96px)}
p,li{font-size:clamp(18px,2vw,52px);line-height:1.65;color:var(--muted);white-space:pre-wrap}
ul{padding-left:1.25em;font-size:clamp(18px,2vw,52px)}li{margin-top:.38em}li::marker{color:var(--accent)}
.quote{border-left:5px solid var(--accent);padding-left:.85em;font-size:clamp(24px,3vw,76px);line-height:1.5;color:#e3fbc0;white-space:pre-wrap}
.timeline{width:min(100%,58em)}.timeline .row{display:flex;gap:1em;flex-wrap:wrap;padding:.6em 0;border-bottom:1px solid var(--line);font-size:clamp(18px,2vw,54px)}
.bar{position:relative;display:flex;gap:12px;justify-content:space-between;align-items:center;padding:12px 4vw;padding-bottom:max(12px,env(safe-area-inset-bottom));font-size:15px;color:var(--muted);border-top:1px solid var(--line);background:#0d1119}
.bar>span:first-child{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
.bar>span:last-child{display:flex;align-items:center;gap:10px;flex:none}
.bar:before{content:"";position:absolute;top:-2px;left:0;right:0;height:3px;background:var(--accent);transform-origin:left;transform:scaleX(var(--progress,0));transition:transform .45s var(--ease)}
.bar button{padding:9px 15px;border-radius:10px;border:1px solid var(--line);color:var(--text);background:#1c2330;font:inherit;font-size:14px;font-weight:600;min-height:42px;cursor:pointer}
.bar button:last-child{background:var(--accent);color:#121b08}
.bar button:disabled{opacity:.48;cursor:default}
.bar button:focus-visible{outline:2px solid #73dff3;outline-offset:3px}
#pg{font:16px Consolas,monospace;color:var(--text);min-width:5ch}
.meta{color:var(--muted);font-size:clamp(14px,1.4vw,32px);margin-top:1.2em}
@media(max-width:570px){.bar{justify-content:center}.bar>span:first-child{display:none}.bar button{min-height:44px;font-size:16px}}
@media(prefers-reduced-motion:reduce){.slide.on>*{animation:none}.bar:before{transition:none}}
`;
  const sections = (d.sections||[]).map(function(sec, i){
    let inner='';
    const type=sec.type||'bullets';
    if(type==='cover'){
      inner = '<div class="eyebrow">'+esc(sec.eyebrow||m.subtitle||'')+'</div><h1>'+esc(sec.title||d.title)+'</h1>'
        + (sec.text?('<p>'+esc(sec.text)+'</p>'):'')
        + (sec.meta?('<p class="meta" style="margin-top:18px">'+esc(sec.meta)+'</p>'):'');
    }else if(type==='quote'){
      inner = '<h2>'+esc(sec.title||'')+'</h2><div class="quote">'+esc(sec.text||'')+'</div>';
    }else if(type==='timeline'){
      inner = '<h2>'+esc(sec.title||'')+'</h2><div class="timeline">'
        + (sec.items||[]).map(function(it){ return '<div class="row"><b style="min-width:110px;color:var(--amber-l)">'+esc(it.time||'')+'</b><span>'+esc(it.text||it)+'</span></div>'; }).join('')
        + '</div>';
    }else if(type==='image'){
      inner = '<h2>'+esc(sec.title||'')+'</h2>' + (sec.src?('<img src="'+esc(sec.src)+'" alt="'+esc(sec.title||'课程图片')+'" style="max-height:60vh;max-width:100%;border-radius:12px" />'):'') + (sec.text?('<p class="meta">'+esc(sec.text)+'</p>'):'');
    }else{
      inner = '<h2>'+esc(sec.title||'')+'</h2>' + (sec.text?('<p>'+esc(sec.text)+'</p>'):'')
        + ((sec.items||[]).length?('<ul>'+sec.items.map(function(it){return '<li>'+esc(it)+'</li>'}).join('')+'</ul>'):'');
    }
    return '<section class="slide'+(i===0?' on':'')+'" data-i="'+i+'">'+inner+'</section>';
  }).join('');

  const js = `
(function(){
  var slides=Array.from(document.querySelectorAll('.slide')), i=0;
  var prev=document.getElementById('prev'), next=document.getElementById('next');
  function show(n){
    var target=Math.max(0,Math.min(slides.length-1,n));
    document.body.style.setProperty('--from',target<i?'-26px':'26px');
    i=target;
    slides.forEach(function(s,k){s.classList.toggle('on',k===i)});
    prev.disabled=!i; next.disabled=i>=slides.length-1;
    document.getElementById('pg').textContent=(slides.length?i+1:0)+' / '+slides.length;
    document.body.style.setProperty('--progress',slides.length?(i+1)/slides.length:0);
  }
  document.addEventListener('keydown',function(e){
    if(e.altKey||e.ctrlKey||e.metaKey||e.key===' '&&e.target.closest('button'))return;
    var keys={ArrowRight:i+1,' ':i+1,PageDown:i+1,ArrowLeft:i-1,PageUp:i-1,Home:0,End:slides.length-1};
    if(Object.hasOwn(keys,e.key)){e.preventDefault();show(keys[e.key])}
  });
  next.onclick=function(){show(i+1)};prev.onclick=function(){show(i-1)};
  show(0);
  var room=new URLSearchParams(location.search).get('room'), last=null, loading=false;
  function sync(){
    if(document.hidden||loading)return;
    loading=true;
    fetch('/api/screen'+(room?'?room='+encodeURIComponent(room):''),{cache:'no-store'})
      .then(function(r){return r.json()}).then(function(d){
        var command=[d.courseRevision,d.slide].join('/');
        if(typeof d.slide==='number'&&command!==last){last=command;show(d.slide)}
      }).catch(function(){}).finally(function(){loading=false});
  }
  if(location.protocol.indexOf('http')===0){sync();setInterval(sync,2000)}
})();
`;
  return '<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
    + '<title>'+esc(d.title)+'</title><style>'+css+'</style></head><body><div class="deck">'+sections+'</div>'
    + '<div class="bar"><span>'+esc(d.title)+' · '+esc(m.date||'')+'</span><span><span id="pg" role="status">1 / '+(d.sections||[]).length+'</span>'
    + '<button id="prev">上一页</button><button id="next">下一页</button></span></div>'
    + '<script>'+js+'</script></body></html>';
}
