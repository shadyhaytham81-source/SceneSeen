/** JSON for a <script type="application/ld+json">: "<" is escaped so data can never close the tag. */
export const jsonLd = (v: unknown) => JSON.stringify(v).replace(/</g, "\\u003c");
