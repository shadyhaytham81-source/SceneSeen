import { getMe } from "@/lib/server-api";
import { readFile } from "node:fs/promises";
import { API, WEB } from "@/lib/config";
import { previewEnabled } from "@/lib/preview";
import { setSession, sameOrigin, RT } from "@/lib/session";
import { cookies } from "next/headers";

export async function POST(req:Request){
  if(!await previewEnabled() || !sameOrigin(req) || req.headers.get("origin")!==WEB || req.headers.get("sec-fetch-site")!=="same-origin" || req.headers.get("content-type")!=="application/json")return new Response(null,{status:403});
  const {role}=await req.json();
  if(typeof role!=="string"||!["brand","producer","stylist","viewer","verifier","admin"].includes(role))return new Response(null,{status:400});
  const config=JSON.parse(await readFile(process.env.SCENESEEN_PREVIEW_ACCOUNTS!,"utf8"));
  const email=Object.keys(config).find(e=>e.startsWith(role+"@"));
  if(!email)return new Response(null,{status:404});
  if((await getMe())?.email===email)return new Response(null,{status:204});
  const post=(path:string,data:unknown)=>fetch(API+"/api/v1/auth/"+path,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(data),cache:"no-store",redirect:"error"});
  const r=await post("login",{email,password:config[email]});
  if(!r.ok)return new Response(null,{status:r.status});
  const rt=(await cookies()).get(RT)?.value;
  if(rt)await post("logout",{refresh_token:rt});
  await setSession(await r.json());
  return new Response(null,{status:204});
}
