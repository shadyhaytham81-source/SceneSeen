import type { Metadata } from "next";
import { Doc } from "@/components/site/doc";
import { getLang } from "@/lib/site/lang";

export async function generateMetadata(): Promise<Metadata> {
  return (await getLang()) === "ar" ? { title: "طريقة العمل", description: "من صورة الشاشة إلى المنتج، خطوة بخطوة." } : { title: "How it works", description: "From a photo of the screen to the product, step by step." };
}
function En() {
  return (
    <Doc translated picture title="How it works" lead="Three steps for viewers, and a review step that keeps Exact honest.">
      <h2>For viewers</h2>
      <ul>
        <li><strong>Scan.</strong> Take a photo of the screen, upload one, or open the QR code a show displays.</li>
        <li><strong>Find the scene.</strong> We match the photo against published scenes. If several look alike, you choose. If we do not know it, you can pick the show, episode and scene yourself.</li>
        <li><strong>Shop.</strong> Confirmed items are listed first. Similar products are listed in their own section. The shop link opens the brand&rsquo;s own store in a new tab.</li>
      </ul>
      <h2>Behind the scenes</h2>
      <p>A production uploads an episode it has the rights to. The system finds scenes and objects. People then attach real products with evidence, and a second person approves them before anything is published. Only approved items are shown as Exact.</p>
      <h2>Similar products</h2>
      <p>For objects nobody has confirmed, and for items spotted in your photo, we search the catalogue for products that look alike. These are suggestions, not identifications.</p>
      <p><a href="/scan">Try a scan</a> or <a href="/discover">browse products</a>.</p>
    </Doc>
  );
}

/** Arabic version: same structure and claims as the English text above; keep both in step. */
function Ar() {
  return (
    <Doc translated picture title="طريقة العمل" lead="ثلاث خطوات للمشاهد، وخطوة مراجعة تحافظ على مصداقية «مطابق».">
      <h2>للمشاهدين</h2>
      <ul>
        <li><strong>امسح.</strong> صوّر الشاشة، أو ارفع صورة، أو افتح رمز QR الذي يعرضه المسلسل.</li>
        <li><strong>اعثر على المشهد.</strong> نطابق الصورة مع المشاهد المنشورة. إذا تشابهت عدة مشاهد، تختار أنت. وإذا لم نتعرّف عليه، يمكنك اختيار المسلسل والحلقة والمشهد بنفسك.</li>
        <li><strong>تسوّق.</strong> القطع المؤكدة تظهر أولًا، والمنتجات المشابهة في قسم خاص بها. رابط الشراء يفتح متجر العلامة نفسها في نافذة جديدة.</li>
      </ul>
      <h2>خلف الكواليس</h2>
      <p>ترفع جهة الإنتاج حلقة تملك حقوقها. يكتشف النظام المشاهد والقطع. ثم يربط فريق العمل منتجات حقيقية مع الدليل، ويوافق عليها شخص ثانٍ قبل نشر أي شيء. لا يظهر بعلامة «مطابق» إلا ما تمت الموافقة عليه.</p>
      <h2>المنتجات المشابهة</h2>
      <p>للقطع التي لم يؤكدها أحد، وللقطع التي تظهر في صورتك، نبحث في الكتالوج عن منتجات تشبهها. هذه اقتراحات وليست تعرّفًا على القطعة.</p>
      <p><a href="/scan">جرّب المسح</a> أو <a href="/discover">تصفّح المنتجات</a>.</p>
    </Doc>
  );
}

export default async function How() {
  return (await getLang()) === "ar" ? <Ar /> : <En />;
}
