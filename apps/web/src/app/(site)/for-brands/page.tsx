import type { Metadata } from "next";
import { Doc } from "@/components/site/doc";
import { getLang } from "@/lib/site/lang";
import { ApplyForm } from "@/components/site/apply-form";

export async function generateMetadata(): Promise<Metadata> {
  return (await getLang()) === "ar" ? { title: "للعلامات التجارية", description: "اجعل منتجاتك سهلة الوصول عندما تظهر على الشاشة." } : { title: "For brands", description: "Get your products found when they appear on screen." };
}
function En() {
  return (
    <Doc translated title="For brands" picture lead="Your product is on screen. Be the shop link people find.">
      <h2>What you get</h2>
      <ul>
        <li>Upload your catalogue (Shopify, WooCommerce or a template) and manage it yourself.</li>
        <li>See the scenes where your products are confirmed, and when they were seen.</li>
        <li>Reports with views, shop clicks and saves, split by Exact and Similar. Counts only, no personal data.</li>
      </ul>
      <h2>What stays fair</h2>
      <p>Exact placements are confirmed with evidence and approved by a second person. Similar suggestions are labelled as such, and are never presented as confirmed.</p>
      <h2 id="apply" className="scroll-mt-24">Apply for a brand workspace</h2>
      <p>Applications are reviewed by a SceneSeen admin. You will see the status in your account.</p>
      <ApplyForm kind="brand" />
    </Doc>
  );
}

/** Arabic version: same structure and claims as the English text above; keep both in step. */
function Ar() {
  return (
    <Doc translated title="للعلامات التجارية" picture lead="منتجك ظاهر على الشاشة. كن أنت رابط الشراء الذي يجده الناس.">
      <h2>ماذا تحصل عليه</h2>
      <ul>
        <li>ارفع الكتالوج الخاص بك (Shopify أو WooCommerce أو قالب جاهز) وأدِره بنفسك.</li>
        <li>شاهد المشاهد التي تأكد فيها ظهور منتجاتك، ومتى شوهدت.</li>
        <li>تقارير بعدد المشاهدات ونقرات الشراء والحفظ، مقسّمة بين «مطابق» و«مشابه». أرقام فقط، بلا بيانات شخصية.</li>
      </ul>
      <h2>ما يبقى عادلًا</h2>
      <p>الظهور «المطابق» يُؤكَّد بدليل ويوافق عليه شخص ثانٍ. الاقتراحات «المشابهة» تُوضَّح على أنها كذلك، ولا تُعرض أبدًا على أنها مؤكدة.</p>
      <h2 id="apply" className="scroll-mt-24">قدّم على مساحة عمل لعلامتك</h2>
      <p>يراجع فريق سين سين الطلبات، وستجد حالة طلبك في حسابك.</p>
      <ApplyForm kind="brand" />
    </Doc>
  );
}

export default async function ForBrands() {
  return (await getLang()) === "ar" ? <Ar /> : <En />;
}
