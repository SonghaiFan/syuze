// A Fragment (or Plot) stacked with its sources opens around the document: the document stays where it is
// and its sources spread out from it in a ring, each as close as it can be without touching. An ordinary
// stack of originals has no document at its heart and opens as a grid (model.js).
export const hubOf=members=>members.find(item=>item.storyId&&!item.storyReference);

export function radialStackLayout(members,gap=36){
 const hub=hubOf(members),layout=new Map();
 layout.set(hub.id,{x:hub.x,y:hub.y,width:hub.width,height:hub.height,rotation:0});
 const around=members.filter(item=>item!==hub),count=around.length;
 if(!count)return layout;
 const cx=hub.x+hub.width/2,cy=hub.y+hub.height/2;
 // Start off the vertical so the ring does not sit squarely above and below; one source sits to the right.
 const start=count===1?0:-Math.PI/2+Math.PI/count;
 const reach=around.map((item,index)=>{
  const angle=start+index*2*Math.PI/count,ux=Math.cos(angle),uy=Math.sin(angle);
  // Distance along this direction at which the source just clears the document on its nearer axis.
  const along=Math.min(Math.abs(ux)<1e-6?Infinity:((hub.width+item.width)/2+gap)/Math.abs(ux),Math.abs(uy)<1e-6?Infinity:((hub.height+item.height)/2+gap)/Math.abs(uy));
  return {item,ux,uy,along};
 });
 // Neighbours must not touch either: widen the ring when many sources share it.
 const widest=Math.max(...around.map(item=>item.width)),chord=2*Math.min(...reach.map(r=>r.along))*Math.sin(Math.PI/Math.max(count,2));
 const grow=count>2?Math.max(1,(widest+gap/2)/chord):1;
 for(const {item,ux,uy,along} of reach){
  const x=cx+ux*along*grow-item.width/2,y=cy+uy*along*grow-item.height/2;
  layout.set(item.id,{x,y,width:item.width,height:item.height,rotation:0});
 }
 return layout;
}
