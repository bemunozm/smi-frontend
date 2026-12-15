import { useCallback, useState } from 'react';

import { clearNavOrder, readNavOrder, saveNavOrder, type SavedNavOrder } from '../lib/nav-order';

export interface NavOrderState {
  /** Orden guardado (por sección, o lista plana antigua) o `null` = por defecto. */
  order: SavedNavOrder | null;
  setOrder: (order: SavedNavOrder) => void;
  reset: () => void;
}

/**
 * Orden personalizado del menú lateral, guardado POR USUARIO en `localStorage`
 * (sin backend). Sin `userId` no se persiste: solo vive mientras dura el montaje.
 */
export function useNavOrder(userId: string | null): NavOrderState {
  const [state, setState] = useState<{ userId: string | null; order: SavedNavOrder | null }>(() => ({
    userId,
    order: userId ? readNavOrder(userId) : null,
  }));
  // Cambió el usuario (login/logout sin desmontar): releer su orden.
  const current = state.userId === userId ? state.order : userId ? readNavOrder(userId) : null;
  if (state.userId !== userId) setState({ userId, order: current });

  const setOrder = useCallback(
    (order: SavedNavOrder) => {
      if (userId) saveNavOrder(userId, order);
      setState({ userId, order });
    },
    [userId],
  );
  const reset = useCallback(() => {
    if (userId) clearNavOrder(userId);
    setState({ userId, order: null });
  }, [userId]);

  return { order: current, setOrder, reset };
}
