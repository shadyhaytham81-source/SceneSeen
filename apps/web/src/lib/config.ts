/** Server only. The browser never talks to the API directly (except public images and the /r/ redirect). */
export const API = (process.env.API_URL ?? "http://localhost:8000").replace(/\/$/, "");
export const PUBLIC_API = (process.env.NEXT_PUBLIC_API_URL ?? process.env.API_URL ?? "http://localhost:8000").replace(/\/$/, "");
export const WEB = (process.env.NEXT_PUBLIC_WEB_URL ?? "http://localhost:3000").replace(/\/$/, "");
