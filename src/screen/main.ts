import { createApp } from "vue";
import ScreenView from "./ScreenView.vue";

// Nada de recarregar a página a meio de um evento (F5, Ctrl+R).
window.addEventListener(
  "keydown",
  (e) => {
    if (e.key === "F5" || ((e.ctrlKey || e.metaKey) && (e.key === "r" || e.key === "R"))) e.preventDefault();
  },
  true,
);
window.addEventListener("contextmenu", (e) => e.preventDefault());

createApp(ScreenView).mount("#app");
