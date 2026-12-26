export const price = (value: number | null) => (value == null ? null : `${Math.round(value).toLocaleString('en')} EGP`);

/** Some shops write every name in capitals, which is hard to read: "DARK BROWN JACKET" becomes "Dark brown jacket". */
export const tidy = (title: string) => (/[a-z]/.test(title) || title.length < 5 ? title : title.charAt(0) + title.slice(1).toLowerCase());
