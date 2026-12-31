// Motion enhances the existing dialog. It never replaces nodes or owns focus.
export const DETAIL_SPRING = Object.freeze({type:'spring',stiffness:420,damping:36,mass:.8});

export function installWalletDetailMotion(doc,win,animate){
  const overlay=doc.getElementById('overlay'),modal=doc.getElementById('modal');
  if(!overlay||!modal)return()=>{};
  const preference=win.matchMedia('(prefers-reduced-motion: reduce)');
  let key='',ranges=null,indicator=null,lastRange=null,resize=null,rangeAnimation=null;
  const animations=new Set(),touched=new Set();
  const run=(node,frames,options)=>{const control=animate(node,frames,options);animations.add(control);touched.add(node);return control;};
  const clear=()=>{
    animations.forEach(control=>control.stop());animations.clear();rangeAnimation=null;
    touched.forEach(node=>{node.style.removeProperty('opacity');node.style.removeProperty('transform');});touched.clear();
    indicator?.remove();ranges?.classList.remove('qs-motion-ranges');resize?.disconnect();
    ranges=null;indicator=null;resize=null;lastRange=null;modal.classList.remove('qs-detail-motion');
  };
  const moveRange=(immediate=false)=>{
    if(!ranges||!indicator)return;
    const selected=ranges.querySelector('[aria-pressed="true"]');if(!selected)return;
    const x=selected.offsetLeft-4;
    if(!immediate&&selected===lastRange)return;
    rangeAnimation?.stop();if(rangeAnimation)animations.delete(rangeAnimation);
    if(immediate||preference.matches)indicator.style.transform='translateX('+x+'px)';
    else{rangeAnimation=run(indicator,{x},{...DETAIL_SPRING});}
    lastRange=selected;
  };
  const mountRanges=()=>{
    const next=modal.querySelector('.qs-chart-ranges');
    if(next===ranges)return;
    resize?.disconnect();indicator?.remove();ranges?.classList.remove('qs-motion-ranges');
    ranges=next;lastRange=null;
    if(!ranges)return;
    indicator=doc.createElement('span');indicator.className='qs-range-indicator';indicator.setAttribute('aria-hidden','true');
    ranges.prepend(indicator);ranges.classList.add('qs-motion-ranges');moveRange(true);
    if(win.ResizeObserver){resize=new win.ResizeObserver(()=>moveRange(true));resize.observe(ranges);}
  };
  const scan=()=>{
    const open=overlay.classList.contains('open')&&!modal.classList.contains('qs-square-out')&&modal.classList.contains('qs-detail-shell');
    if(!open){if(key){key='';clear();}return;}
    const next=modal.dataset.qsDetailKey||modal.querySelector('.m-head h2')?.textContent||'detail';
    if(next!==key){
      clear();key=next;modal.classList.add('qs-detail-motion');
      if(!preference.matches){
        run(modal,{y:[10,0],scale:[.985,1]},{...DETAIL_SPRING});
        run(modal,{opacity:[0,1]},{duration:.14,ease:'easeOut'});
        [...modal.querySelectorAll('.qs-asset-heading,.qs-detail-holding,.qs-asset-market,.qs-receipt-top,.qs-receipt-hero,.qs-hash-stack')].slice(0,4).forEach((node,index)=>run(node,{opacity:[0,1],y:[5,0]},{duration:.16,ease:'easeOut',delay:index*.025}));
      }
    }
    mountRanges();moveRange();
  };
  const onPreference=()=>{clear();key='';scan();};
  const observer=new win.MutationObserver(scan);
  observer.observe(overlay,{childList:true,subtree:true,attributes:true,attributeFilter:['class','aria-pressed','data-qs-detail-key']});
  preference.addEventListener?.('change',onPreference);scan();
  return()=>{observer.disconnect();preference.removeEventListener?.('change',onPreference);clear();};
}
