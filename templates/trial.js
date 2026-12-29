// A public, local-only question. No room selection or answer submission.
(() => {
  'use strict';
  // Do not attach media until play. Some engines fetch it even with preload="none".
  for(const poster of document.querySelectorAll('a.film')){
    poster.onclick=event=>{
      if(event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
      const video=document.createElement('video');
      if(!video.canPlayType('video/mp4'))return;
      event.preventDefault();
      video.controls=video.playsInline=video.muted=true;
      video.poster=poster.querySelector('img').src;
      video.setAttribute('aria-label',poster.getAttribute('aria-label'));
      video.onerror=()=>{
        poster.onclick=null;
        poster.querySelector('span').textContent='直接打开视频';
        video.replaceWith(poster);
        poster.focus({preventScroll:true});
        YS.notice('视频加载失败，可直接打开文件重试',true);
      };
      poster.replaceWith(video);
      video.src=poster.href;
      video.focus({preventScroll:true});
      video.play().catch(()=>{
        if(video.isConnected&&!video.error)YS.notice('请用视频控件开始播放');
      });
    };
  }
  const root=document.getElementById('practice');
  const seats=root.querySelector('.seats');
  const result=document.getElementById('result');
  const explanations={
    '75':'这是乙渠道的到场率。把两组到场人数相加，再除以全部报名人数试试。',
    '82.5':'两个渠道的报名人数不同。直接平均 90% 和 75% 会给小组过高的权重。',
    '81':'正确。全场到场 36 + 45 = 81 人，报名 40 + 60 = 100 人，合计到场率为 81%。'
  };
  for(const [size,present] of [[40,36],[60,45]]){
    for(let i=0;i<size;i++){
      const seat=document.createElement('i');
      if(i<present)seat.className='attended';
      seats.append(seat);
    }
  }
  document.getElementById('seatView').hidden=false;
  const options=root.querySelectorAll('[data-rate]');
  for(const b of options)b.onclick=()=>{
    const answer=b.dataset.rate;
    options.forEach(other=>other.setAttribute('aria-pressed',String(other===b)));
    result.dataset.ok=String(answer==='81');
    result.textContent=explanations[answer];
    YS.reveal(result);
    if(answer==='81'&&!YS.reduce.matches){
      [...seats.children].forEach((seat,i)=>{
        if(seat.classList.contains('attended'))YS.animate(seat,
          [{opacity:.3,transform:'scale(.62)'},{opacity:1,transform:'scale(1.18)',offset:.64},{transform:'scale(1)'}],310,i*3);
      });
    }
  };
  for(const b of root.querySelectorAll('[data-copy]'))b.onclick=async()=>{
    const value=document.getElementById(b.dataset.copy).textContent;
    if(await YS.copy(value))YS.notice(b.dataset.copy==='reviewFocus'?'已复制评审重点':'已复制作答正文');
    else window.prompt('请手动复制下列文字',value);
  };
})();
