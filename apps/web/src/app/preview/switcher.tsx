"use client";
import { useState, type ReactNode } from "react";
import { Logo } from "@/components/brand/logo";
import { useT } from "@/lib/site/lang-context";
const choices=[
 ["Business","الأعمال","brand","/business","Catalogue · analytics · reports","الكتالوج · التحليلات · التقارير"],
 ["Studio","الاستوديو","admin","/studio","Content library · upload · review","مكتبة المحتوى · الرفع · المراجعة"],
 ["Control","الإدارة","admin","/control","Operations · users · health","التشغيل · المستخدمين · حالة النظام"],
 ["AI Intelligence","ذكاء المنصة","admin","/control/intelligence","Shared reporting · read only","تقارير مشتركة · قراءة فقط"],
 ["Production","الإنتاج","producer","/studio","Shows · episodes · publishing","المسلسلات · الحلقات · النشر"],
 ["Stylist","منسّق الأزياء","stylist","/studio","Objects · product associations","القطع · ربط المنتجات"],
 ["Verification","التحقق","verifier","/control/verification","Review proposed matches","مراجعة المطابقات المقترحة"],
 ["Viewer","المشاهد","viewer","/account","Account · saved items","الحساب · المحفوظات"]
];
export function Switcher({ setup }: { setup?: ReactNode }){
 const [busy,set]=useState(""),[error,fail]=useState("");
 const ar=useT().lang==="ar";
 async function enter(name:string,role:string,path:string){
  set(name);fail("");
  try{
   const res=await fetch("/api/preview",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({role})});
   if(!res.ok)throw Error();
   window.location.replace(path);
  }catch{set("");fail(ar?"تعذّر فتح المعاينة. حاول مرة أخرى.":"Preview unavailable. Try again shortly.")}
 }
 return <main className="max-w-5xl px-6 py-12 mx-auto">
  <a href="/"><Logo/></a>
  {setup}
  <p className="kicker mt-14 text-gold">{ar?"معاينة محلية":"Local preview"}</p>
  <h1 className="title text-4xl mt-3">{ar?"اختار مساحة العمل":"Explore workspaces"}</h1>
  <p className="my-5 text-muted">{ar?"اختيار مساحة عمل هيبدّل الجلسة الحالية بحساب تجريبي.":"Choosing a workspace replaces this browser’s current session with a local demo account."}</p>
  {error&&<p role="alert">{error}</p>}
  <div className="grid sm:grid-cols-2 gap-3">{choices.map(([name,arabic,role,path,desc,descAr])=><button key={name} disabled={!!busy} onClick={()=>enter(name,role,path)} className="text-start rounded-2xl border border-hair p-5 bg-surface hover:border-gold">
   <span className="float-end text-gold">{busy===name?"…":"↗"}</span><strong className="text-xl">{ar?arabic:name}</strong><span className="block mt-2 text-sm text-muted">{ar?descAr:desc}</span>
  </button>)}</div>
  <div className="flex gap-6 mt-8 text-gold"><a href="/">{ar?"الرئيسية":"Home"}</a><a href="/scan">{ar?"امسح":"Scan"}</a><a href="/sign-in">{ar?"تسجيل الدخول":"Sign in"}</a><a href="/register">{ar?"إنشاء حساب":"Register"}</a></div>
 </main>
}
