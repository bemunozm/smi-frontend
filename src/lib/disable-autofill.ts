/**
 * Apaga las sugerencias del navegador en los campos de la app (pedido del
 * cliente, 25/11/2026): en la tablet del supervisor, «Horómetro final» ofrecía
 * «Javier Paez».
 *
 * Por qué pasa: Chrome recuerda lo escrito en cada campo y lo vuelve a ofrecer
 * en campos que cree «iguales». Los campos de HeroUI/React Aria no llevan
 * `name` y sus `id` son generados (`react-aria-:r5:`), así que se repiten entre
 * pantallas: lo que se tipeó en «Operador» aparece después en un horómetro.
 *
 * En vez de tocar los ~150 campos uno por uno, esto marca con
 * `autocomplete="off"` todo `input`/`textarea` que no declare su propio
 * `autocomplete`. Quien sí quiere sugerencias lo declara y se respeta (el login:
 * `email`, `current-password`).
 */

const SELECTOR = 'input:not([autocomplete]), textarea:not([autocomplete])';

/** Marca los campos sin `autocomplete` dentro de `root` (y `root` mismo si es uno). */
export function markFields(root: ParentNode | Element): void {
  if (root instanceof Element && root.matches(SELECTOR)) root.setAttribute('autocomplete', 'off');
  root.querySelectorAll(SELECTOR).forEach((field) => field.setAttribute('autocomplete', 'off'));
}

/**
 * Marca los campos ya presentes y los que se monten después (modales, pantallas
 * nuevas). Devuelve la función para dejar de observar (tests).
 */
export function disableBrowserAutofill(root: HTMLElement = document.body): () => void {
  markFields(root);
  const observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      mutation.addedNodes.forEach((node) => {
        if (node instanceof Element) markFields(node);
      });
    }
  });
  observer.observe(root, { childList: true, subtree: true });
  return () => observer.disconnect();
}
