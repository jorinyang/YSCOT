(function(){
  function esc(s){return String(s==null?'':s).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})}
  var current=null;
  function close(target){
    var panel=target||current;
    if(!panel||panel!==current)return;
    current=null;
    document.removeEventListener('keydown',onKey);
    if(panel.open&&panel.close)panel.close();
    panel.remove();
    if(panel.origin&&panel.origin.isConnected)panel.origin.focus({preventScroll:true});
  }
  function onKey(e){
    if(!current||e.isComposing)return;
    if(e.key==='Escape'){e.preventDefault();close();return}
    if(e.key==='Enter'&&e.target.matches('input:not([type=date])')){
      e.preventDefault();current.querySelector('[data-ok]').click();return;
    }
    if(e.key!=='Tab')return;
    var nodes=Array.from(current.querySelectorAll('input,select,textarea,button')).filter(function(x){return !x.disabled&&x.getClientRects().length});
    if(!nodes.length)return;
    var first=nodes[0],last=nodes[nodes.length-1];
    if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus()}
    else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus()}
  }
  function fieldHtml(f){
    var val=f.value==null?'':String(f.value);
    var input;
    if(f.type==='select'){
      input='<select data-name="'+esc(f.name)+'">'+(f.options||[]).map(function(o){return '<option value="'+esc(o.value)+'"'+(String(o.value)===val?' selected':'')+'>'+esc(o.label)+'</option>'}).join('')+'</select>';
    }else if(f.type==='textarea'){
      input='<textarea data-name="'+esc(f.name)+'" placeholder="'+esc(f.placeholder||'')+'">'+esc(val)+'</textarea>';
    }else{
      input='<input data-name="'+esc(f.name)+'" type="'+esc(f.type||'text')+'" value="'+esc(val)+'" placeholder="'+esc(f.placeholder||'')+'" />';
    }
    return '<label class="gtsc-field'+(f.full?' full':'')+'"><span>'+esc(f.label)+(f.required?' *':'')+'</span>'+input+(f.hint?'<em class="hint">'+esc(f.hint)+'</em>':'')+'</label>';
  }
  function dialog(opts){
    close();
    var fields=opts.fields||[];
    var overlay=document.createElement('dialog');
    overlay.origin=document.activeElement;
    overlay.setAttribute('aria-labelledby','gtsc-title');
    overlay.setAttribute('aria-modal','true');
    overlay.className='gtsc-overlay';
    overlay.innerHTML='<div class="gtsc-modal" style="max-width:'+(opts.width||640)+'px">'
      +'<div class="gtsc-head"><h3 id="gtsc-title">'+esc(opts.title||'')+'</h3><button class="gtsc-x" type="button" aria-label="关闭">×</button></div>'
      +'<div class="gtsc-body">'+(fields.length?'<div class="gtsc-grid">'+fields.map(fieldHtml).join('')+'</div>':'<div class="gtsc-text">'+esc(opts.message||'')+'</div>')+'</div>'
      +'<div class="gtsc-msg" role="alert" style="display:none"></div>'
      +'<div class="gtsc-foot">'
        +(opts.cancelText===false?'':'<button class="gtsc-btn" type="button" data-cancel>'+esc(opts.cancelText||'取消')+'</button>')
        +'<button class="gtsc-btn '+(opts.danger?'danger':'primary')+'" type="button" data-ok>'+esc(opts.submitText||'确定')+'</button>'
      +'</div></div>';
    document.body.appendChild(overlay);
    current=overlay;
    if(overlay.showModal)overlay.showModal();else overlay.setAttribute('open','');
    overlay.addEventListener('cancel',function(e){e.preventDefault();close(overlay)});
    document.addEventListener('keydown',onKey);
    var okBtn=overlay.querySelector('[data-ok]');
    var cancelBtn=overlay.querySelector('[data-cancel]');
    var xBtn=overlay.querySelector('.gtsc-x');
    function values(){
      var out={};
      overlay.querySelectorAll('[data-name]').forEach(function(el){ out[el.getAttribute('data-name')]=el.value; });
      return out;
    }
    var msg=overlay.querySelector('.gtsc-msg');
    function dismiss(){close(overlay)}
    function fail(text){
      msg.style.display='block'; msg.textContent=text;
      okBtn.disabled=false;okBtn.removeAttribute('aria-busy');
    }
    function guardAndSubmit(){
      if(okBtn.disabled)return;
      var vals=values();
      msg.style.display='none';
      var controls=overlay.querySelectorAll('[data-name]');
      for(var i=0;i<fields.length;i++){
        var f=fields[i],el=controls[i];
        el.removeAttribute('aria-invalid');
        if(f.required&&!String(vals[f.name]||'').trim()){
          fail('请填写「'+f.label+'」');el.setAttribute('aria-invalid','true');el.focus();return;
        }
      }
      try{
        var r=opts.onSubmit&&opts.onSubmit(vals,dismiss);
        if(r&&typeof r.then==='function'){
          okBtn.disabled=true; okBtn.setAttribute('aria-busy','true');
          r.then(function(value){
            okBtn.disabled=false;okBtn.removeAttribute('aria-busy');
            if(value!==false)dismiss();
          }).catch(function(error){fail(error.message||'提交失败，请重试')});
        }else if(r!==false)dismiss();
      }catch(error){fail(error.message||'提交失败，请重试')}
    }
    okBtn.onclick=guardAndSubmit;
    if(cancelBtn) cancelBtn.onclick=dismiss;
    xBtn.onclick=dismiss;
    overlay.addEventListener('mousedown',function(e){ if(e.target===overlay) dismiss(); });
    if(typeof opts.onReady==='function') opts.onReady(overlay,close);
    var focus=overlay.querySelector('[data-name]')||(opts.danger&&cancelBtn)||okBtn;
    focus.focus({preventScroll:true});
    return {el:overlay,close:dismiss};
  }
  function confirm(opts){
    return dialog({title:opts.title||'确认',message:opts.message||'',submitText:opts.submitText||'确定',cancelText:'取消',danger:!!opts.danger,width:opts.width||420,onSubmit:function(){ if(opts.onConfirm) return opts.onConfirm(); }});
  }
  function alert(message,title,onClose){
    return dialog({title:title||'提示',message:message,submitText:'知道了',cancelText:false,width:420,onSubmit:function(){ if(onClose)onClose(); }});
  }
  window.GTSC={dialog:dialog,confirm:confirm,alert:alert,close:function(){close()}};
  window.alert=function(msg){ alert(String(msg==null?"":msg)); };
})();
