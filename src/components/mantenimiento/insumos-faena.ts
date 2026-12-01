import { useMemo } from 'react';

import { useBranches } from '../../hooks/useBranches';
import { useItems } from '../../hooks/useInventory';
import type { Branch } from '../../types/branch';
import { UNIT_SYMBOLS, quantityAt, type InventoryItem } from '../../types/inventory';
import type { OpcionSelector } from '../terreno/ui';

/**
 * Cómo se ve cada insumo en el selector del mantenedor (pedido del cliente,
 * 01/12/2026). En negrita (título) lo que tiene que reconocer de un vistazo:
 * el nombre y, si tiene, el n° de parte del filtro. En gris (detalle) la
 * descripción (ahí suele ir el nombre comercial del lubricante) y al final el
 * código interno. El selector busca en título y detalle, así que todo esto
 * también se puede teclear.
 */
export function presentacionInsumo(
  item: Pick<InventoryItem, 'sku' | 'name' | 'partNumber' | 'description'>,
): { titulo: string; detalle: string } {
  const nombre = item.name.trim();
  const nParte = item.partNumber?.trim();
  const titulo = nParte ? `${nombre} · N° parte ${nParte}` : nombre;
  const detalle: string[] = [];
  const descripcion = item.description?.trim();
  if (descripcion && descripcion.toLowerCase() !== nombre.toLowerCase()) detalle.push(descripcion);
  detalle.push(item.sku);
  return { titulo, detalle: detalle.join(' · ') };
}

/**
 * La bodega del taller (SIEMPRE la de faena) y las opciones del selector de
 * insumos: la distinción de Inventario como grupos Suministros/Repuestos, la
 * existencia en Faena como aviso y "sin stock" deshabilitado con su motivo.
 *
 * Fuente única — lo consumen "Finalizar tarea" (intervención) y el checklist
 * de la mantención preventiva, que descuentan stock con la misma regla.
 */
export function useInsumosFaena(): {
  faenaBranch: Branch | undefined;
  opcionesInsumo: OpcionSelector[];
} {
  const { data: items } = useItems({ isActive: true });
  const { data: branches } = useBranches({ isActive: true });

  const faenaBranch = useMemo(
    () => branches?.find((branch) => /faena/i.test(branch.name)),
    [branches],
  );

  const opcionesInsumo: OpcionSelector[] = useMemo(() => {
    const opcion = (item: InventoryItem, grupo: string): OpcionSelector => {
      const stock = faenaBranch ? quantityAt(item, faenaBranch.id) : null;
      const sinStock = stock !== null && stock <= 0;
      return {
        valor: item.id,
        ...presentacionInsumo(item),
        grupo,
        ...(sinStock
          ? { motivo: 'Sin stock en Faena' }
          : stock !== null
            ? { aviso: `${stock} ${UNIT_SYMBOLS[item.unit]} en Faena` }
            : {}),
      };
    };
    const lista = items ?? [];
    return [
      ...lista.filter((item) => item.type === 'SUPPLY').map((item) => opcion(item, 'Suministros')),
      ...lista.filter((item) => item.type === 'PART').map((item) => opcion(item, 'Repuestos')),
    ];
  }, [items, faenaBranch]);

  return { faenaBranch, opcionesInsumo };
}
