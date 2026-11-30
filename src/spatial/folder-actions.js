// Release retained cards directly; only remove the shell after motion and persistence.
export async function releaseFolderContents(id,remove,context){
 const {getDocument,eject,itemsIn,save,deleteFolder}=context;
 const folder=getDocument().items.find(i=>i.id===id);
 if(!folder?.domainFolderId||folder.developmentCell)throw Error('Choose a theme folder');
 const items=itemsIn(id);
 if(items.length)await Promise.all([eject(folder,items),save()]);
 else await save();
 if(remove)await deleteFolder(folder.domainFolderId);
}
