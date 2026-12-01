import { createApp } from "vue";
import App from "./App.vue";
import "./styles.css";

window.addEventListener("contextmenu", (e) => {
  // Mantém o menu de contexto só nos campos de texto (copiar/colar).
  const t = e.target as HTMLElement;
  if (!t.closest("input, textarea")) e.preventDefault();
});

createApp(App).mount("#app");
