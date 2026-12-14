/**
 * Refresco de las lecturas que deciden qué equipo está libre u ocupado en
 * Terreno (lista de equipos con `openShift`, tarjetas propias). La PWA queda
 * abierta horas en el teléfono y `refetchOnWindowFocus` está apagado por
 * defecto (`lib/query-client.ts`): sin esto, lo que cerró o abrió otro
 * supervisor no aparecía hasta cambiar de pantalla, y el turno siguiente veía
 * equipos «en turno» que ya estaban libres (14-12). Mismo criterio que
 * «Mi camioneta».
 */
export const TERRENO_REFRESH = {
  refetchInterval: 60_000,
  refetchOnWindowFocus: true,
} as const;
