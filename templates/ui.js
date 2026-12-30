(function () {
  'use strict';
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  const active = new Map();
  const ease = 'cubic-bezier(.18,.80,.21,1)';
  const paths = {
    home: 'M3 11 12 3l9 8v10h-6v-6H9v6H3z',
    flow: 'M3 4h7v6H3z M14 14h7v6h-7z M10 7h5a2 2 0 0 1 2 2v5 M7 10v5a2 2 0 0 0 2 2h5',
    grid: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
    screen: 'M5 4h14q2 0 2 2v10H3V6q0-2 2-2ZM12 16v4M8 20h8',
    remote: 'M8 2h8q2 0 2 2v16q0 2-2 2H8q-2 0-2-2V4q0-2 2-2ZM11 18h2M9.5 9a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0',
    sliders: 'M3 6h10m4 0h4M3 12h4m4 0h10M3 18h11m4 0h3M13 4v4M7 10v4m7 2v4',
    users: 'M3 20v-2q0-4 4-4h4q4 0 4 4v2M9 4a3.5 3.5 0 1 0 .01 0M16 4q6 3 0 7m2 3q3 1 3 5',
    user: 'M12 3a4 4 0 1 0 .01 0M4 21v-2q0-5 8-5t8 5v2',
    search: 'M10.5 3a7.5 7.5 0 1 0 .01 0M16 16l5 5',
    calendar: 'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2ZM7 3v4m10-4v4M3 10h18M8 14h2m4 0h2m-8 3h2',
    file: 'M5 3h9l5 5v13H5zM14 3v6h5M9 13h6m-6 4h4',
    folder: 'M3 5h7l2 3h9v11H3zM3 10h18',
    chat: 'M4 4h16q1 0 1 1v11H9l-6 4V5q0-1 1-1ZM7 9h10M7 12h7',
    back: 'M20 12H4m7-7-7 7 7 7',
    arrow: 'M4 12h16m-7-7 7 7-7 7',
    upRight: 'M6 18 18 6M7 6h11v11',
    check: 'm4 12 5 5L20 6',
    close: 'm6 6 12 12M18 6 6 18',
    trash: 'M3 6h18m-16 0 1 15h12l1-15M9 6V3h6v3M10 10v7m4-7v7',
    copy: 'M9 9h12v12H9z M15 5V3H3v12h2',
    plus: 'M4 12h16M12 4v16',
    bolt: 'M14 2 4 14h7l-1 8 10-12h-7z',
    signal: 'M4 19v-3m5 3v-7m5 7V8m5 11V4',
    timer: 'M12 6a8 8 0 1 0 .01 0M9 2h6m-3 0v4m0 8 3-4m3-2 2-2',
    chart: 'M3 20h18M5 16v-5m7 5V4m7 12V8',
    award: 'M7 3h10v6a5 5 0 1 1-10 0ZM7 5H3q0 7 5 7m9-7h4q0 7-5 7M12 14v6m-4 1h8',
    qr: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h3v3h4m0-3h.1M14 18v3h3m4 0h.1',
    expand: 'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6',
    contract: 'M9 3v6H3m18 0h-6V3m0 18v-6h6M3 15h6v6',
    edit: 'M4 16 16 4a2.8 2.8 0 0 1 4 4L8 20l-5 1zM14 6l4 4',
    map: 'M12 22s8-8 8-13A8 8 0 0 0 4 9c0 5 8 13 8 13ZM12 6a3 3 0 1 0 .01 0',
    more: 'M5 12h.1m6.9 0h.1m6.9 0h.1',
    power: 'M12 3v9M6 6a9 9 0 1 0 12 0',
    download: 'M12 3v12m-5-5 5 5 5-5M4 15v6h16v-6',
    refresh: 'M4 11a8 8 0 1 1 1.6 6.2M4 4v7h7',
    inbox: 'M3 13 6 4h12l3 9v7H3zM3 13h5q4 7 8 0h5'
  };
  function icon(key) {
    return '<svg class="ys-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="'+(key==='more'?4:1.8)+'" stroke-linecap="round" stroke-linejoin="round"><path d="'+(paths[key]||paths.grid)+'"/></svg>';
  }
  function icons(root) {
    (root || document).querySelectorAll('[data-icon]').forEach(el=>{
      el.innerHTML=icon(el.dataset.icon);
      el.removeAttribute('data-icon');
    });
  }
  function animate(el, frames, duration=240, delay=0, easing=ease) {
    if (!el || !el.animate || reduce.matches || document.hidden) return;
    const prev=active.get(el);
    if (prev) prev.cancel();
    const animation=el.animate(frames,{duration,easing,delay,fill:'backwards'});
    active.set(el, animation);
    animation.onfinish=animation.oncancel=()=>{if (active.get(el)===animation) active.delete(el)};
    return animation;
  }
  function reveal(el, direction=0, delay=0) {
    const start=direction?'translate3d('+(direction*(innerWidth<720?12:20))+'px,0,0)':'translate3d(0,12px,0)';
    return animate(el,[{opacity:0,transform:start},{opacity:1,transform:'none'}],300,delay);
  }
  function cascade(elements) {
    Array.from(elements).slice(0,10).forEach((el,i)=>reveal(el,0,Math.min(i*38,195)));
  }
  function pop(el) {
    animate(el,[{transform:'scale(.86)',opacity:.65},{transform:'scale(1.07)',opacity:1,offset:.48},{transform:'none'}],320);
  }
  function change(el, value) {
    if (!el || el.textContent===String(value)) return;
    el.textContent=value;
    pop(el);
  }
  function slideMark(nav, selected) {
    if (!nav || !selected) return;
    let line=nav.querySelector('.ys-underline');
    if(!line){
      line=document.createElement('i');
      line.className='ys-underline'; line.setAttribute('aria-hidden','true');
      nav.appendChild(line);
    }
    line.style.transform='translateX('+selected.offsetLeft+'px) scaleX('+selected.offsetWidth+')';
    const x=selected.offsetLeft;
    if(x<nav.scrollLeft || x+selected.offsetWidth>nav.scrollLeft+nav.clientWidth)
      nav.scrollTo({left:x-(nav.clientWidth-selected.offsetWidth)/2,behavior:reduce.matches?'auto':'smooth'});
  }
  function notice(message, error=false) {
    let el=document.getElementById('ysNotice');
    if(!el){
      el=document.createElement('div'); el.id='ysNotice';
      el.setAttribute('role','status'); el.setAttribute('aria-live','polite');
      document.body.appendChild(el);
    }
    el.hidden=false; el.classList.toggle('is-error',error);
    el.textContent=message;
    reveal(el); clearTimeout(el.dismissTimer);
    el.dismissTimer=setTimeout(()=>{el.hidden=true},error?5000:2300);
  }
  function roomQR(target,room,size) {
    const text=location.origin+'/join?room='+encodeURIComponent(room);
    const label='扫码加入场次 '+room;
    new QRCode(target,{text,width:size,height:size,colorDark:'#0a1219',colorLight:'#ffffff',correctLevel:QRCode.CorrectLevel.M});
    target.querySelectorAll('img').forEach(img=>{img.alt=label});
    target.querySelectorAll('canvas').forEach(c=>{c.setAttribute('role','img');c.setAttribute('aria-label',label)});
  }
  async function copy(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      const input=document.createElement('textarea');
      input.value=text; input.readOnly=true;
      input.style.cssText='position:fixed;left:-9999px;top:0';
      const previous=document.activeElement;
      document.body.appendChild(input); input.select();
      let copied=false;
      try { copied=!!document.execCommand('copy') } catch {}
      input.remove();
      if(previous)previous.focus({preventScroll:true});
      return copied;
    }
  }
  async function json(url, body) {
    const options=body===undefined?{cache:'no-store'}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)};
    // A stalled background read must not block later polls forever.
    if(body===undefined&&typeof AbortSignal!=='undefined'&&AbortSignal.timeout)options.signal=AbortSignal.timeout(15000);
    let response, result;
    try { response=await fetch(url,options); result=await response.json() }
    catch { throw Error('连接中断，请检查网络后重试') }
    if (!response.ok || result.ok===false) throw Object.assign(Error(response.status===401?'登录已过期，请重新登录':result.error||'操作没有完成，请重试'),{status:response.status});
    return result;
  }
  function escape(value) {
    return String(value == null?'':value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
  }
  const adapt=()=>{if(reduce.matches)active.forEach(a=>a.cancel())};
  if(reduce.addEventListener)reduce.addEventListener('change',adapt);
  document.addEventListener('DOMContentLoaded',()=>{
    icons(); cascade(document.querySelectorAll('[data-reveal]'));
  });
  function scope(){return new URL(location.href).searchParams.get('scope')==='all'?'all':'current';}
  function bindScope(load){
    const fields=()=>document.querySelectorAll('[data-work-scope]');
    const sync=()=>fields().forEach(el=>{el.value=scope();});
    sync();
    document.addEventListener('change',event=>{
      const el=event.target.closest('[data-work-scope]');
      if(!el)return;
      const url=new URL(location.href);
      if(el.value==='all')url.searchParams.set('scope','all');
      else url.searchParams.delete('scope');
      history.replaceState(history.state,'',url);
      sync();load();
    });
  }
  window.YS={scope,bindScope,icon,icons,escape,animate,reveal,cascade,pop,change,slideMark,notice,roomQR,copy,json,reduce};
})();
