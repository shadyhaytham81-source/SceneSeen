import type { Metadata } from "next";
import { Doc } from "@/components/site/doc";
import { getLang } from "@/lib/site/lang";

export async function generateMetadata(): Promise<Metadata> {
  return (await getLang()) === "ar" ? { title: "من نحن", description: "لماذا وُجدت سين سين وكيف تحافظ على مصداقيتها." } : { title: "About", description: "Why SceneSeen exists and how it stays honest." };
}
function En() {
  return (
    <Doc translated title="About SceneSeen" picture lead="You see a jacket in a series. You want to know where it is from. SceneSeen answers that.">
      <h2>What we do</h2>
      <p>SceneSeen links what appears on screen in Egyptian and Arabic series to real products. You scan the screen with your phone, or scan a QR code the show displays, and we show the scene and the items in it.</p>
      <h2>Exact and Similar are different things</h2>
      <p><strong>Exact</strong> means a person confirmed the item with evidence, such as the stylist, the production or the brand. It carries a gold pill and says who confirmed it. <strong>Similar</strong> means a product that looks close, found by a computer. It is always shown separately, marked with a teal pill and the words &ldquo;Not the same item&rdquo;. We never show a similarity score as a percentage.</p>
      <h2>What we do not do</h2>
      <ul>
        <li>We do not stream shows. You watch on your usual service.</li>
        <li>We do not store the photos you scan.</li>
        <li>We do not follow you around the web. See the <a href="/privacy">privacy page</a>.</li>
      </ul>
      <h2>Where this is today</h2>
      <p>SceneSeen is early. The catalogue and the shows you see here are limited, and the demo episode is an open film used to show how the product works. We list partners only when they exist.</p>
      <p>Questions? <a href="/contact">Contact us</a>.</p>
    </Doc>
  );
}

/** Arabic version: same structure and claims as the English text above; keep both in step. */
function Ar() {
  return (
    <Doc translated title="عن سين سين" picture lead="تشوف جاكيت في مسلسل وعايز تعرف هو منين؟ سين سين بتجاوبك.">
      <h2>ماذا نفعل</h2>
      <p>تربط سين سين ما يظهر على الشاشة في المسلسلات المصرية والعربية بمنتجات حقيقية. صوّر الشاشة بموبايلك، أو امسح رمز QR الذي يعرضه المسلسل، وسنعرض لك المشهد والقطع الموجودة فيه.</p>
      <h2>«مطابق» و«مشابه» شيئان مختلفان</h2>
      <p><strong>مطابق</strong> يعني أن شخصًا أكّد القطعة بدليل، مثل الستايلست أو جهة الإنتاج أو العلامة التجارية. تظهر بعلامة ذهبية مع اسم من أكّدها. <strong>مشابه</strong> يعني منتجًا يبدو قريبًا وجده الكمبيوتر. يُعرض دائمًا في قسم منفصل، بعلامة فيروزية وعبارة «ليست القطعة نفسها». ولا نعرض نسبة التشابه كرقم مئوي أبدًا.</p>
      <h2>ما لا نفعله</h2>
      <ul>
        <li>لا نبث المسلسلات. تشاهدها على منصتك المعتادة.</li>
        <li>لا نحتفظ بالصور التي تمسحها.</li>
        <li>لا نتتبعك عبر الإنترنت. راجع <a href="/privacy">صفحة الخصوصية</a>.</li>
      </ul>
      <h2>أين نحن اليوم</h2>
      <p>سين سين في بدايتها. الكتالوج والمسلسلات المعروضة هنا محدودة، والحلقة التجريبية فيلم مفتوح المصدر نستخدمه لشرح طريقة العمل. لا نذكر شركاء إلا إذا كانوا موجودين فعلًا.</p>
      <p>عندك سؤال؟ <a href="/contact">تواصل معنا</a>.</p>
    </Doc>
  );
}

export default async function About() {
  return (await getLang()) === "ar" ? <Ar /> : <En />;
}
