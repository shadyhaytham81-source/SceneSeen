import type { Metadata } from "next";
import { Doc } from "@/components/site/doc";
import { getLang } from "@/lib/site/lang";
import { ApplyForm } from "@/components/site/apply-form";

export async function generateMetadata(): Promise<Metadata> {
  return (await getLang()) === "ar" ? { title: "لجهات الإنتاج", description: "ملابس مسلسلك وديكوره، يجدها المشاهدون بسهولة." } : { title: "For productions", description: "Turn what is on screen into something viewers can shop." };
}
function En() {
  return (
    <Doc translated picture title="For productions" lead="Your wardrobe and set dressing, searchable by the people watching.">
      <h2>How it works for you</h2>
      <ul>
        <li>Upload an episode you hold the rights to and record those rights.</li>
        <li>We find scenes and objects. Your stylist or team attach real products with evidence.</li>
        <li>Preview what viewers will see, then publish. You can unpublish or roll back at any time.</li>
        <li>Print QR codes for an episode or a scene, and revoke them whenever you like.</li>
        <li>Embed the widget in your own player: <a href="/partner-demo.html">see the demo</a>.</li>
      </ul>
      <h2 id="apply" className="scroll-mt-24">Apply for a production workspace</h2>
      <p>Applications are reviewed by a SceneSeen admin. You will see the status in your account.</p>
      <ApplyForm kind="production" />
    </Doc>
  );
}

/** Arabic version: same structure and claims as the English text above; keep both in step. */
function Ar() {
  return (
    <Doc translated picture title="لجهات الإنتاج" lead="ملابس مسلسلك وديكوره، يبحث فيها من يشاهدونه.">
      <h2>كيف يعمل معك</h2>
      <ul>
        <li>ارفع حلقة تملك حقوقها وسجّل هذه الحقوق.</li>
        <li>نكتشف المشاهد والقطع، ويربط الستايلست أو فريقك منتجات حقيقية مع الدليل.</li>
        <li>عاين ما سيراه المشاهدون ثم انشر. يمكنك إلغاء النشر أو الرجوع لنسخة سابقة في أي وقت.</li>
        <li>اطبع رموز QR لحلقة أو لمشهد، وألغِها متى شئت.</li>
        <li>ضمّن الأداة في المشغّل الخاص بك: <a href="/partner-demo.html">شاهد العرض التجريبي</a>.</li>
      </ul>
      <h2 id="apply" className="scroll-mt-24">قدّم على مساحة عمل لجهة الإنتاج</h2>
      <p>يراجع فريق سين سين الطلبات، وستجد حالة طلبك في حسابك.</p>
      <ApplyForm kind="production" />
    </Doc>
  );
}

export default async function ForProductions() {
  return (await getLang()) === "ar" ? <Ar /> : <En />;
}
