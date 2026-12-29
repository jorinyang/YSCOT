// One-shot, high-DPI line field. It settles after entry and stays idle until resized.
function YSWave(canvas, live) {
  if (!canvas) return;
  const ctx=canvas.getContext('2d');
  if(!ctx)return;
  let id=0;
  function paint(enter) {
    if(!canvas.isConnected)return;
    cancelAnimationFrame(id);
    const box=canvas.getBoundingClientRect();
    if(!box.width||!box.height)return;
    const w=900,h=340,scale=Math.min(devicePixelRatio||1,2);
    canvas.width=Math.round(box.width*scale);canvas.height=Math.round(box.height*scale);
    ctx.setTransform(canvas.width/w,0,0,canvas.height/h,0,0);
    const start=performance.now();
    const gradient=ctx.createLinearGradient(0,0,w,0);
    gradient.addColorStop(0,'rgba(125,187,255,0)');
    gradient.addColorStop(.35,'#59d7fc');
    gradient.addColorStop(.7,live?'#c5fa60':'#b2a6ff');
    gradient.addColorStop(1,live?'#6df7b8':'#6fdafb');
    function frame(t){
      if(!canvas.isConnected)return;
      const p=(!enter||YS.reduce.matches||document.hidden)?1:Math.min(1,Math.max(0,(t-start)/900));
      const offset=(1-p)**3;
      ctx.clearRect(0,0,w,h);
      ctx.strokeStyle=gradient;
      for(let j=0;j<52;j++){
        const u=j/51;
        ctx.lineWidth=j%8===0?1.25:.9;ctx.globalAlpha=(.26+.4*Math.sin(Math.PI*u))*(1-offset*.65);
        ctx.beginPath();
        for(let x=0;x<=w;x+=4){
          const q=x/w,phase=q*7.9+u*2+offset*1.5;
          const y=194+(u-.5)*120+Math.sin(phase-1.5)*(32+q*58)+Math.sin(q*13.2-u*2.6+offset)*44;
          if(!x)ctx.moveTo(x,y);else ctx.lineTo(x,y);
        }
        ctx.stroke();
      }
      ctx.globalAlpha=1;
      if(p<1)id=requestAnimationFrame(frame);
    }
    frame(start);
  }
  paint(true);
  if(window.ResizeObserver){
    let first=true;
    const observer=new ResizeObserver(()=>{
      if(!canvas.isConnected){observer.disconnect();return}
      if(!first)paint(false);
      first=false;
    });
    observer.observe(canvas);
  }
}
