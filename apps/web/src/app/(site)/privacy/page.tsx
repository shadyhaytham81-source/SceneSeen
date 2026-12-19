import type { Metadata } from "next";
import { Doc } from "@/components/site/doc";

export const metadata: Metadata = { title: "Privacy", description: "What SceneSeen collects and what it does not." };
export default function Privacy() {
  return (
    <Doc title="Privacy" lead="Short and specific. This describes what the software does today." draft>
      <h2>Photos you scan</h2>
      <p>A photo is sent to our server, processed in memory to find the scene and the objects in it, and discarded. We do not store the image. We keep a scan record: the result (which scene, or that nothing was recognised), the time, and the list of similar products shown.</p>
      <h2>If you do not have an account</h2>
      <p>Your scan result is tied to a random token kept in your browser&rsquo;s session storage for that tab only. We keep only a hash of it. Close the tab and the link is gone.</p>
      <h2>If you have an account</h2>
      <p>We store your email, name, language, a hashed password, your saved products and your scan records. You can see and delete scans in your account and delete the whole account at any time. Deleting the account removes this data.</p>
      <h2>Analytics</h2>
      <p>We count events such as product views, impressions, shop clicks, saves, scans and QR scans. Each count records what happened (which product, episode or scene, and whether it was Exact or Similar) and when. It does not store a user ID, device ID, IP address or advertising ID, so a count cannot be traced back to a person. Brands and productions see totals only.</p>
      <h2>Cookies and storage</h2>
      <ul>
        <li>Sign-in cookies (httpOnly), only if you sign in.</li>
        <li>A language cookie (<code>lang</code>).</li>
        <li>Session storage for your latest scan in the tab.</li>
      </ul>
      <p>No advertising or third-party tracking scripts are loaded.</p>
      <h2>Shop links</h2>
      <p>Shop links go through SceneSeen so we can count the click, then open the brand&rsquo;s store. The store has its own privacy practices. The camera is used only on the scan page, only after you allow it.</p>
      <h2>Your rights and contact</h2>
      <p>To ask about your data, use the <a href="/contact">contact form</a> and choose &ldquo;Privacy request&rdquo;.</p>
    </Doc>
  );
}
