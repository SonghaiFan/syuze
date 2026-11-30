import definitions from "./themes.json";
export const folderThemes = definitions;
export const themeByKey = (key: string) => folderThemes.find(theme => theme.key === key);
export const folderThemeMime = "application/x-syuze-folder-theme";
export const assetFolderPosition = (folder: {position:number;x?:number|null;y?:number|null}) => ({x:folder.x ?? (folder.position%2)*320,y:folder.y ?? Math.floor(folder.position/2)*270});
