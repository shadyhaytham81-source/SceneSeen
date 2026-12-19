"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, Pause, Play, Plus, ScanLine, X } from "lucide-react";
import "./premiere.css";

const labels = {
  burgundy: ["Burgundy tee", "تيشيرت نبيتي"],
  blue: ["Blue shirt", "قميص أزرق"],
  black: ["Leather jacket", "جاكيت جلد"],
  white: ["White tee", "تيشيرت أبيض"],
};
type Look = keyof typeof labels;
type Shot = { id: string; title: string[]; spots: [Look,number,number][]; pexels?: number };
const shots: Shot[] = [
  {id:"because",title:["His story","حكايته"],spots:[["burgundy",37,63],["blue",90,69]]},
  {id:"circle",title:["The circle","الدائرة"],spots:[["blue",78,51],["burgundy",52,33]]},
  {id:"drive",title:["Night drive","مشوار بالليل"],spots:[["black",66,81]],pexels:9531113},
  {id:"day",title:["Off duty","بعد الشغل"],spots:[["white",71,60]],pexels:8508641},
];
type Item = {id:string; brand_id:string; price:number|null; title:string; product_url:string; image_url:string};
type Catalogue = Partial<Record<Look,Item[]>>;

export function Premiere({ar}:{ar:boolean}) {
  const tr = (en:string, arabic:string) => ar ? arabic : en;
  const [cover,showCover] = useState(true);
  const [index,select] = useState(0);
  const [phase,set] = useState<"intro"|"playing"|"paused"|"capture"|"results">("intro");
  const [active,pick] = useState(0);
  const [data,receive] = useState<Catalogue>();
  const [failed,fail] = useState(false);
  const [retry,again] = useState(0);
  const [error,videoError] = useState(false);
  const screen = useRef<HTMLDivElement>(null);
  const v = useRef<HTMLVideoElement>(null);
  const shot = shots[index], lang = Number(ar);
  const look = shot.spots[active][0];
  const captured = phase==="capture" || phase==="results";
  const film = phase==="playing" || phase==="paused";
  const close = () => { v.current?.pause(); set("intro"); pick(0); };
  /** play() refused: interrupted or blocked by the browser = back to the still and its Play button, quietly. Anything else is a real failure. */
  const blocked = (e: DOMException) => { set("intro"); if(e.name!=="AbortError" && e.name!=="NotAllowedError") videoError(true); };
  function capture(i:number) {
    v.current?.pause(); pick(i);
    set(window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "results" : "capture");
  }
  useEffect(()=>{
    if(phase!=="capture") return;
    const timer=setTimeout(()=>set("results"),640);
    return ()=>clearTimeout(timer);
  },[phase]);
  useEffect(()=>{
    if(!captured || data) return;
    const ctl=new AbortController();
    fetch("/api/proxy/shared/reel",{signal:ctl.signal}).then(r=>{
      if(!r.ok) throw Error();
      return r.json();
    }).then(receive).catch(()=>{if(!ctl.signal.aborted)fail(true)});
    return ()=>ctl.abort();
  },[captured,data,retry]);
  return <section className="prem" aria-label={tr("Interactive scenes","مشاهد تفاعلية")} onKeyDown={e=>{if(e.key==="Escape") close()}}>
    <div ref={screen} className={'screen '+(cover?'giza':phase)}>
      {cover ? <>
        <picture className="giza-photo">
          <source media="(max-width: 800px)" srcSet="/reel/giza-mobile.webp"/>
          <img fetchPriority="high" src="/reel/giza.webp" alt={tr("Woman in a red dress overlooking the Giza pyramid","امرأة بفستان أحمر أمام هرم الجيزة")} />
        </picture>
        <div className="cover-copy">
          <p className="kicker">{tr("Giza, Egypt","الجيزة، مصر")}</p>
          <h1 className="display">{tr("See it.","شوفه.")}{" "}<br/>{tr("Scan it.","لقّطه.")}<br/>{tr("Shop it.","اشتريه.")}</h1>
          <div className="flex flex-wrap gap-3">
            <Link href="/scan" className="btn-gold"><ScanLine size={18}/>{tr("Scan a look","امسح اللوك")}</Link>
            <button className="btn-quiet" onClick={()=>{select(0);showCover(false)}}><Play size={16}/>{tr("Explore the demo","جرّب العرض")}</button>
          </div>
        </div>
      </> : <>

      <div className="picture" key={shot.id} dir="ltr">
        <picture hidden={film}>
          <source media="(max-width: 800px)" srcSet={'/reel/'+shot.id+'-mobile.jpg'}/>
          <img fetchPriority="high" src={'/reel/'+shot.id+'.jpg'} alt={shot.title[lang]}/>
        </picture>
        <video hidden={!film} muted playsInline preload="none" ref={v}
          onEnded={()=>capture(0)} onError={e=>{const el=e.currentTarget;            // a <source> skipped for this screen size also fires "error": only a failed element counts
            if(el.error || el.networkState===HTMLMediaElement.NETWORK_NO_SOURCE){videoError(true);set("intro")}}}>
          <source media="(max-width: 800px)" src={'/reel/'+shot.id+'-mobile.mp4'} type="video/mp4"/>
          <source src={'/reel/'+shot.id+'.mp4'} type="video/mp4"/>
        </video>
        {!film && shot.spots.map(([key,x,y],i)=>
          <button hidden={!captured && i!==0} key={key} style={{left:x+"%",top:y+"%"}} className="spot"
            aria-pressed={captured && active===i} aria-label={labels[key][lang]} onClick={()=>captured ? pick(i) : capture(i)}>
            <Plus size={19}/><span className={x>72?"west":""}>{labels[key][lang]}</span>
          </button>)}
        {phase==="capture" && <div className="brackets"><i/></div>}
        {film && <div className="flex absolute bottom-3 inset-x-3 justify-center gap-2">
          <button className="btn-quiet bg-black/80" aria-label={phase==="playing"?tr("Pause","إيقاف"):tr("Resume","كمّل")} onClick={()=>{
            if(phase==="playing"){v.current?.pause();set("paused")} else {void v.current?.play().catch(blocked);set("playing")}
          }}>{phase==="playing"?<Pause size={17}/>:<Play size={17}/>}</button>
          <button className="btn-gold" onClick={()=>capture(0)}><ScanLine size={18}/>{tr("Capture look","لقّط اللوك")}</button>
        </div>}
      </div>
      {phase==="intro" && <div className="billing">
        <p className="kicker">{shot.pexels?"SceneSeen  /  0"+(index+1):tr("Because of Him  /  Egypt  ·  2021","بسببه  /  مصر  ·  ٢٠٢١")}</p>
        <h1 className="display" key={index}>{shot.title[lang]}</h1>
        <p className="text-lg">{tr("See it. Scan it. Shop it.","شوفه. لقّطه. اشتريه.")}</p>
        <div className="flex flex-wrap gap-2">
          <button className="btn-gold" onClick={()=>capture(0)}><ScanLine size={19}/>{tr("Shop this scene","تسوّق المشهد")}</button>
          <button className="btn-quiet" onClick={()=>{
            const el=v.current;
            if(el && (el.error || el.networkState===HTMLMediaElement.NETWORK_NO_SOURCE)){videoError(true);return}   // no usable file: play() would wait forever
            videoError(false); set("playing");
            if(el){el.currentTime=0;void el.play().catch(blocked)}
          }}><Play size={15}/>{tr("Play clip","شغّل المشهد")}</button>
        </div>
        {error && <p role="alert">{tr("Playback unavailable. Try the still.","جرّب الصورة بدل الفيديو.")}</p>}
        <p className="tc text-muted">{tr("Curated demo","تجربة مختارة")}　 /　 00:08</p>
      </div>}
      {phase!=="intro" && <button className="exit" onClick={close}><X size={16}/>{tr("Exit","رجوع")}</button>}
      {captured && <aside aria-live="polite">
        <p className="kicker">{tr("Curated demo · Similar","تجربة مختارة · شبيه")}</p>
        <h2 className="title text-3xl">{labels[look][lang]}</h2>
        <div className="flex flex-wrap gap-2">{shot.spots.map(([k],i)=><button key={k} aria-pressed={i===active} className="rounded-full border border-hair py-2 px-3 text-sm aria-pressed:text-gold aria-pressed:border-gold" onClick={()=>pick(i)}>{labels[k][lang]}</button>)}</div>
        {failed?<button onClick={()=>{fail(false);again(n=>n+1)}}>{tr("Catalogue unavailable · Retry","الكتالوج مش متاح · جرّب تاني")}</button>:
          phase==="capture" || !data?<p role="status">{tr("Loading the selection…","بنجهز اللوك…")}</p>:
          !data[look]?.length?<p>{tr("No similar products available.","مفيش منتجات مشابهة متاحة.")}</p>:
          data[look]?.map(p=><a key={p.id} className="option" href={p.product_url} target="_blank" rel="noopener noreferrer">
            <img src={p.image_url+(p.image_url.includes("?")?"&":"?")+"width=320"} alt={p.title} referrerPolicy="no-referrer"/>
            <div><small>{p.brand_id.replaceAll("_"," ").toUpperCase()}</small><p className="font-medium">{p.title}</p>
              {p.price!=null && <bdi>{p.price.toLocaleString("en")} EGP</bdi>}</div><ArrowUpRight size={18}/>
          </a>)}
        <Link className="text-gold text-sm" href="/scan">{tr("Try a live scan with your own photo ↗","جرّب البحث بصورتك ↗")}</Link>
      </aside>}
      </>}
    </div>
    <div className="wrap">
      <div className="flex gap-3 justify-between items-center mb-4"><h2 className="title text-2xl">{tr("Explore scenes","استكشف المشاهد")}</h2><span className="tc text-muted" dir="ltr">0{cover?1:index+2}　/　05</span></div>
      <div className="reel"><button aria-pressed={cover} onClick={()=>{close();showCover(true);screen.current?.scrollIntoView({block:"start"})}}><img alt="" src="/reel/giza-thumb.webp"/>{tr("Giza in red","الجيزة بالأحمر")}</button>{shots.map((s,i)=><button key={s.id} aria-pressed={!cover && i===index} onClick={()=>{close();showCover(false);select(i);videoError(false);
          screen.current?.scrollIntoView({block:"start",behavior:window.matchMedia("(prefers-reduced-motion: reduce)").matches?"instant":"smooth"})}}>
        <img alt="" src={'/reel/'+s.id+'-thumb.jpg'}/>{s.title[lang]}</button>)}</div>
      <p className="text-xs text-muted mt-4" dir="ltr">{cover?tr("AI-generated editorial image","صورة تحريرية مولّدة بالذكاء الاصطناعي"):shot.pexels?<a href={'https://www.pexels.com/video/'+shot.pexels+'/'}>Pexels · {shot.pexels}</a>:<>
        <a href="https://commons.wikimedia.org/wiki/File:Ali_Ayman_-_Because_of_Him_(2021).webm">Because of Him (بسببه) · Ali Ayman</a> · <a href="https://creativecommons.org/licenses/by/3.0/">CC BY 3.0</a> · {tr("Silent excerpts and stills, resized","مقتطفات صامتة وصور معدّلة المقاس")}</>} · {tr("Editorial styling only. No endorsement.","اقتراحات للتنسيق فقط، من غير تأييد تجاري.")}</p>
    </div>
  </section>
}
