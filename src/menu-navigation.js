export function directionalTarget(current,elements,direction,horizontal=false,bounds=element=>element.getBoundingClientRect()){
  if(!current)return elements[0]||null;
  const box=bounds(current),cx=box.x+box.width/2,cy=box.y+box.height/2;
  const positions=elements.filter(e=>e!==current).map(element=>{
    const r=bounds(element),dx=r.x+r.width/2-cx,dy=r.y+r.height/2-cy;
    const overlap=horizontal?Math.min(box.bottom,r.bottom)-Math.max(box.top,r.top):Math.min(box.right,r.right)-Math.max(box.left,r.left);
    return {element,overlap,primary:horizontal?dx:dy,secondary:Math.abs(horizontal?dy:dx)};
  });
  const score=p=>Math.abs(p.primary)+p.secondary*.35+(p.overlap>0?0:1000+p.secondary*2);
  const ahead=positions.filter(p=>p.primary*direction>4).sort((a,b)=>score(a)-score(b));
  if(ahead.length)return ahead[0].element;
  const lane=positions.filter(p=>p.overlap>0).sort((a,b)=>direction*(a.primary-b.primary)||a.secondary-b.secondary);
  return lane[0]?.element||current;
}

export function selectMenuControl(element){
  if(!element)return;
  if(document.body.dataset.uiInput==='gamepad')document.dispatchEvent(new CustomEvent('ui-select',{detail:element}));
  else element.focus();
}
