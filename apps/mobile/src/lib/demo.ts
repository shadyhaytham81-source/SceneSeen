import { createStore, useStore } from "./store";

/** True when the API says this catalogue is demonstration data (`home.demo`). Set once from the home query; read by the Exact card and Profile. */
export const demo = createStore<{ on: boolean }>({ on: false });
export const useDemo = () => useStore(demo).on;
