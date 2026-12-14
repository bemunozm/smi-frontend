import type { OutboxOp } from './db';

/**
 * La siguiente operación a enviar de una cola YA ORDENADA por `seq` (FIFO), o
 * `undefined`. Función pura, compartida por el motor de la página
 * (`offline/replay.ts`) y el envío en segundo plano del Service Worker
 * (`sw/background-sync.ts`): las dos vías tienen que respetar exactamente el
 * mismo orden y las mismas retenciones.
 *
 * Recorrido FIFO con dos conjuntos de "retenidos": las operaciones que
 * esperan una acción humana (`needs_attention`), las que este run decidió no
 * mandar todavía (`retenidas`: fallaron por algo transitorio, o el Service
 * Worker no sabe mandarlas) o que están bloqueadas por otra, y las entidades
 * que tocan. Una operación posterior se retiene si `dependsOn` apunta a una
 * retenida (transitivo, porque el recorrido sigue el orden) o si actúa sobre
 * una entidad con una operación anterior retenida: mandarla igual aplicaría un
 * cambio sobre algo que nunca llegó, o se saltaría el orden entre dos
 * ediciones del mismo dato. NO cambia su `status` ni altera el orden del resto.
 */
export function siguienteOperacion(
  ordenadas: readonly OutboxOp[],
  retenidas: ReadonlySet<string>,
): OutboxOp | undefined {
  const heldIds = new Set<string>();
  const heldKeys = new Set<string>();
  for (const op of ordenadas) {
    const waitingForSomeone = op.status === 'needs_attention' || retenidas.has(op.id);
    const blocked =
      !waitingForSomeone &&
      ((op.dependsOn ?? []).some((id) => heldIds.has(id)) || (op.entityKey != null && heldKeys.has(op.entityKey)));
    if (waitingForSomeone || blocked) {
      heldIds.add(op.id);
      if (op.entityKey) heldKeys.add(op.entityKey);
      continue;
    }
    // `syncing`: ya la está procesando este mismo run (no debería verse
    // porque el run es secuencial, pero queda como guarda).
    if (op.status !== 'syncing') return op;
  }
  return undefined;
}
