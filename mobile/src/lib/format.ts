export const price = (value: number | null) => (value == null ? null : `${Math.round(value).toLocaleString('en')} EGP`);
