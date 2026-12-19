import type { Metadata } from "next";
import { Doc } from "@/components/site/doc";

export const metadata: Metadata = { title: "Terms", description: "The rules for using SceneSeen." };
export default function Terms() {
  return (
    <Doc title="Terms of use" lead="Plain terms for using the SceneSeen website." draft>
      <h2>The service</h2>
      <p>SceneSeen helps you find products that appear, or look similar to items that appear, in shows. We do not sell products and we do not stream shows. Purchases happen on the brand&rsquo;s own store under that store&rsquo;s terms.</p>
      <h2>Exact and Similar</h2>
      <p>Exact items are confirmed by a person with evidence at the time shown. Similar items are suggestions and may differ in material, colour, size or maker. Prices and availability come from the brand and may change.</p>
      <h2>Commissions</h2>
      <p>SceneSeen earns nothing from shop links today. If that changes, it will be said next to the link, and it will never change what is marked Exact.</p>
      <h2>Your account</h2>
      <p>Keep your password private and give accurate information. You may delete your account at any time from the account page.</p>
      <h2>Your photos</h2>
      <p>Only scan screens you are entitled to photograph. Do not upload anything unlawful. We do not store the photos.</p>
      <h2>Acceptable use</h2>
      <p>Do not attack, overload or scrape the service, or try to access other people&rsquo;s data.</p>
      <h2>Changes and contact</h2>
      <p>We may update these terms and will change the date of this page when we do. Questions: <a href="/contact">contact us</a>.</p>
    </Doc>
  );
}
