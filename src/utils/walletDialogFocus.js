// WalletProvider dialogs are portals outside the prototype app. Keep keyboard
// focus in the active portal without disturbing the prototype's own modal trap.
export function installWalletDialogFocus(doc, win) {
  let dialog=null,returnFocus=null,previousInert=false;
  const controls=()=>dialog?[...dialog.querySelectorAll('input:not([type="hidden"]),button:not([disabled]),a[href],select,textarea,[tabindex="0"]')].filter(el=>!el.disabled&&el.getClientRects().length):[];
  const focusFirst=()=>{const target=controls()[0]||dialog;target?.focus({preventScroll:true});};
  const restore=()=>{
    const app=doc.querySelector('.app');
    if(app)app.inert=previousInert||!!doc.querySelector('#overlay.open');
    if(returnFocus?.isConnected&&!doc.querySelector('#overlay.open'))returnFocus.focus({preventScroll:true});
    dialog=null;returnFocus=null;
  };
  const scan=()=>{
    const portals=[...doc.querySelectorAll('.modal-backdrop [role="dialog"]')];
    const next=portals.at(-1)||null;
    if(next===dialog)return;
    if(!next){if(dialog)restore();return;}
    if(!dialog){returnFocus=doc.activeElement;previousInert=!!doc.querySelector('.app')?.inert;}
    dialog=next;
    const app=doc.querySelector('.app');if(app)app.inert=true;
    win.requestAnimationFrame(()=>{if(dialog===next&&!dialog.contains(doc.activeElement))focusFirst();});
  };
  const onKey=e=>{
    if(!dialog||e.key!=='Tab')return;
    const list=controls(),first=list[0],last=list.at(-1);
    if(!first){e.preventDefault();e.stopPropagation();focusFirst();return;}
    if(!dialog.contains(doc.activeElement)||e.shiftKey&&doc.activeElement===first||!e.shiftKey&&doc.activeElement===last){
      e.preventDefault();e.stopPropagation();(e.shiftKey?last:first).focus({preventScroll:true});
    }
  };
  const onFocus=()=>{if(dialog&&!dialog.contains(doc.activeElement))focusFirst();};
  const observer=new win.MutationObserver(scan);
  observer.observe(doc.body,{childList:true,subtree:true});
  doc.addEventListener('keydown',onKey,true);doc.addEventListener('focusin',onFocus,true);scan();
  return()=>{observer.disconnect();doc.removeEventListener('keydown',onKey,true);doc.removeEventListener('focusin',onFocus,true);if(dialog)restore();};
}
