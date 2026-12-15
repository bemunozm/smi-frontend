import { Table } from '@heroui/react';
import { ChevronDown, ChevronRight } from 'lucide-react';

import { NUM_CL } from '../../lib/dashboard-format';

interface MonthToggleProps {
  /** «Diciembre 2026». */
  label: string;
  count: number;
  /** Dato extra del mes (p. ej. «1.250 L»). */
  summary?: string;
  isOpen: boolean;
  onToggle: () => void;
}

/**
 * Botón de cabecera de mes: «Diciembre 2026 · 42 registros». Es un
 * disclosure (`aria-expanded`) que pliega/despliega los registros del mes.
 */
export function MonthToggle({ label, count, summary, isOpen, onToggle }: MonthToggleProps) {
  const Icon = isOpen ? ChevronDown : ChevronRight;
  const countText = `${NUM_CL.format(count)} ${count === 1 ? 'registro' : 'registros'}`;
  return (
    <button
      aria-expanded={isOpen}
      aria-label={`${label} · ${countText}${summary ? ` · ${summary}` : ''}`}
      className="flex w-full cursor-pointer items-center gap-2 px-3 py-2.5 text-left text-sm font-semibold text-foreground"
      data-testid={`mes-${label}`}
      onClick={onToggle}
      type="button"
    >
      <Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      <span className="font-display tracking-[-0.01em]">{label}</span>
      <span className="font-normal text-muted-foreground">· {countText}</span>
      {summary ? <span className="ms-auto font-mono text-xs font-semibold text-muted-foreground">{summary}</span> : null}
    </button>
  );
}

/** Fila de cabecera de mes dentro de una `Table` HeroUI: una celda que ocupa todo el ancho. */
export function MonthHeaderRow({ colSpan, ...toggle }: MonthToggleProps & { colSpan: number }) {
  return (
    <Table.Row className="[&>td]:border-y [&>td]:border-separator [&>td]:bg-surface-secondary">
      <Table.Cell className="p-0" colSpan={colSpan}>
        <MonthToggle {...toggle} />
      </Table.Cell>
    </Table.Row>
  );
}
