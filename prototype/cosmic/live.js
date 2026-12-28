export const IN_PROGRESS_BY_BOT = { 0: 2, 1: 1, 2: 1, 4: 1 };

export const WORKERS = [
  { bot: 0, title: 'Revisar diff do galaxy', minutesAgo: 14 },
  { bot: 1, title: 'Relatório semanal do time', minutesAgo: 52 },
  { bot: 2, title: 'Auditar checklist de segurança', minutesAgo: 6 },
  { bot: 4, title: 'Orquestrar fila de workers', minutesAgo: 33 }
];

export function formatElapsed(milliseconds) {
  const minutes = Math.max(1, Math.round(milliseconds / 60000));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h`;
  return `${Math.round(hours / 24)} d`;
}

export const BOT_ROLES = [
  'PO e tech lead',
  'Implementação',
  'Segunda opinião',
  'Estudo guiado',
  'Orquestração',
  'Pesquisa e fontes'
];

export const UNASSIGNED_LABEL = 'Sem bot';
