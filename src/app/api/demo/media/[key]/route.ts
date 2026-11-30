import { readFile } from "node:fs/promises";
import { join } from "node:path";
import pack from "@/domain/demo/blueboat.json";
export const runtime="nodejs";
export async function GET(_request:Request,{params}:{params:Promise<{key:string}>}){
 const {key}=await params;const item=pack.assets.find(a=>a.key===key);
 if(!item||!("file" in item)||!item.file||!("mime" in item))return new Response("Not found",{status:404});
 const bytes=await readFile(join(process.cwd(),"fixtures/demo/chen-yuanzhou",item.file));
 return new Response(bytes,{headers:{"Content-Type":item.mime!,"Cache-Control":"public, max-age=86400"}});
}
