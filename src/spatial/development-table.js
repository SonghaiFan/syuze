// Table chrome shares the Spatial world transform; it never owns camera or drag state.
export function renderDevelopmentTable(world,cells,{canAdd=false,addCharacter}={}){
 let table=world.querySelector('.development-table');
 if(!cells?.length){table?.remove();return;}
 const signature=JSON.stringify([cells,canAdd]);if(table?.dataset.signature===signature)return;
 if(!table){table=document.createElement('div');table.className='development-table';world.prepend(table);}
 table.dataset.signature=signature;table.replaceChildren();
 const label=(text,x,y,className)=>{const n=document.createElement('div');n.className=className;n.textContent=text;Object.assign(n.style,{left:x+'px',top:y+'px'});table.append(n);};
 const editing=cells[0].stage==='editing';table.classList.toggle('editing-table',editing);
 label(editing?'EDITING':'STORY DEVELOPMENT',160,20,'development-legend');
 label(editing?'READER’S STEPS →':'HERO’S STEPS →',400,20,'development-axis');
 label(editing?'LEVELS ↓':'CHARACTERS ↓',160,100,'development-axis');
 label(editing?'PLOTS · 待编排':'MEMORIES · 待整理',-700,20,'development-axis');
 const rows=new Set(),columns=new Set();
 for(const cell of cells){
  if(!columns.has(cell.column)){columns.add(cell.column);label(`${cell.column+1}. ${cell.step}`,cell.x,85,'development-column');}
  if(!rows.has(cell.row)){rows.add(cell.row);label(cell.character,160,cell.y+130,'development-row');}
 }
 if(!editing&&canAdd&&addCharacter){
  const control=document.createElement('div');control.className='development-add-row';
  Object.assign(control.style,{left:'160px',top:(Math.max(...cells.map(c=>c.y))+550)+'px'});
  const plus=document.createElement('button');plus.type='button';plus.textContent='+';plus.title='添加人物';plus.setAttribute('aria-label','添加人物行');
  const form=document.createElement('form');form.hidden=true;
  const input=document.createElement('input');input.placeholder='人物名字';input.maxLength=100;input.required=true;input.setAttribute('aria-label','人物名字');
  const submit=document.createElement('button');submit.type='submit';submit.textContent='添加';
  const cancel=document.createElement('button');cancel.type='button';cancel.textContent='取消';
  const error=document.createElement('span');error.setAttribute('role','alert');
  const close=()=>{form.hidden=true;plus.hidden=false;input.value='';error.textContent='';plus.focus();};
  plus.onclick=()=>{plus.hidden=true;form.hidden=false;input.focus();};cancel.onclick=close;
  for(const event of ['pointerdown','click','dblclick','keydown'])control.addEventListener(event,e=>e.stopPropagation());
  input.onkeydown=e=>{if(e.key==='Escape'&&!submit.disabled)close();};
  form.onsubmit=async e=>{e.preventDefault();const name=input.value.trim();if(!name||submit.disabled)return;submit.disabled=true;cancel.disabled=true;input.disabled=true;error.textContent='';try{await addCharacter(name);if(control.isConnected)close();}catch(e){error.textContent=e instanceof Error?e.message:'无法添加人物';}finally{submit.disabled=false;cancel.disabled=false;input.disabled=false;}};
  form.append(input,submit,cancel,error);control.append(plus,form);table.append(control);
 }

}
