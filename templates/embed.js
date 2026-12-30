// The script can run in a deck hosted on another origin.
(()=>{
  'use strict';
  const script=document.currentScript;
  if(!script?.src)return;
  const names={poll:'现场投票',buzz:'抢答',quiz:'答题进度',groups:'小组积分'};
  const widget=script.dataset.widget||'poll',room=(script.dataset.room||'').trim().toUpperCase();
  const box=document.createElement('div'),notice=document.createElement('div');
  box.dataset.yscotWidget=widget;
  notice.setAttribute('role','status');
  notice.style.cssText='padding:.7rem;font:14px/1.6 system-ui;color:#235744;background:#edfbf4;border-radius:12px';
  box.appendChild(notice);
  const parent=script.parentElement;
  if(parent===document.head){
    if(document.body)document.body.appendChild(box);
    else document.addEventListener('DOMContentLoaded',()=>document.body.appendChild(box),{once:true});
  }else script.after(box);
  if(!Object.hasOwn(names,widget)||room&&!/^(?:[A-Z0-9]{4}|ROOM0)$/.test(room)){
    notice.textContent='弈策组件无法加载，请核对场次码和组件类型。';return;
  }
  const url=new URL('/embed',script.src);
  url.search=new URLSearchParams({room,widget}).toString();
  const frame=document.createElement('iframe');
  const height=Math.min(3000,Math.max(140,Number(script.dataset.height)||360));
  frame.src=url.href;frame.title='弈策 · '+names[widget]+(room?' · '+room:'');
  frame.referrerPolicy='no-referrer';
  frame.style.cssText='display:block;width:100%;height:'+height+'px;border:0;border-radius:12px;background:#101b24';
  const retry=document.createElement('a');
  retry.textContent='单独打开'+names[widget];retry.href=url.href;retry.target='_blank';retry.rel='noopener noreferrer';
  retry.style.cssText='color:#006249;text-decoration:underline';
  const waiting=()=>{
    notice.replaceChildren('暂时无法显示课堂组件，请核对网络和场次。',retry);
    notice.hidden=false;
  };
  const timeout=setTimeout(waiting,8500);
  function ready(ev){
    if(ev.source!==frame.contentWindow||ev.origin!==url.origin||ev.data?.type!=='yscot-embed')return;
    if(ev.data.status==='offline'){waiting();return;}
    if(ev.data.status!=='ready')return;
    clearTimeout(timeout);notice.hidden=true;
    window.removeEventListener('message',ready);
  }
  window.addEventListener('message',ready);
  frame.onerror=waiting;notice.hidden=true;box.prepend(frame);
})();
