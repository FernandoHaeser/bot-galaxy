import { createRandom } from './random.js';

export const BOTS = [
  { name: 'Leader', color: '#ffc15e', count: 95 },
  { name: 'Builder', color: '#ff6f61', count: 40 },
  { name: 'Reviewer', color: '#ff7ad9', count: 70 },
  { name: 'Tutor', color: '#b58cff', count: 55 },
  { name: 'Dispatcher', color: '#4d8dff', count: 80 },
  { name: 'Scout', color: '#5ee0b8', count: 60 }
];

const VERBS = [
  ['Planejar', 'Priorizar', 'Delegar', 'Fechar', 'Alinhar'],
  ['Triar', 'Resumir', 'Encaminhar', 'Registrar', 'Atualizar'],
  ['Revisar', 'Auditar', 'Comentar', 'Aprovar', 'Reprovar'],
  ['Explicar', 'Preparar', 'Corrigir', 'Gerar', 'Praticar'],
  ['Orquestrar', 'Dividir', 'Integrar', 'Disparar', 'Monitorar'],
  ['Mapear', 'Escrever', 'Ajustar', 'Comparar', 'Simular']
];

const OBJECTS = [
  ['sprint da semana', 'backlog do app', 'escopo da release', 'metas do mês', 'agenda de entregas'],
  ['demandas do trabalho', 'reunião de alinhamento', 'tarefas do quadro', 'relatório semanal', 'pendências do time'],
  ['PR do plugin', 'diff do galaxy', 'testes de regressão', 'migração do banco', 'checklist de segurança'],
  ['conceito de closures', 'exercícios de SQL', 'plano de estudo', 'resumo de Rust', 'quiz de redes'],
  ['fila de workers', 'pipeline de build', 'lote de tarefas', 'sessões paralelas', 'rotina noturna'],
  ['comparar bibliotecas', 'resumir guias', 'achar exemplos', 'mapear opções', 'listar fontes']
];

const DAY_MS = 86400000;
const BOT_START_OFFSET_DAYS = [0, 8, 18, 28, 38, 46];
const MAX_ITEM_AGE_DAYS = 60;

const DEFAULT_IN_PROGRESS = { 0: 1, 1: 1, 2: 1, 4: 1, 5: 1 };

export function createItems(now, inProgressByBot = DEFAULT_IN_PROGRESS) {
  const random = createRandom(20261228);
  const items = [];

  BOTS.forEach((bot, botIndex) => {
    for (let index = 0; index < bot.count; index++) {
      const isInProgress = index >= bot.count - (inProgressByBot[botIndex] ?? 0);
      const ageDays = isInProgress
        ? 0.03 + random() * 0.3
        : 0.6 + Math.pow(random(), 1.7) * (MAX_ITEM_AGE_DAYS - 0.6 - BOT_START_OFFSET_DAYS[botIndex]);
      const verb = VERBS[botIndex][Math.floor(random() * 5)];
      const object = OBJECTS[botIndex][Math.floor(random() * 5)];
      items.push({
        bot: botIndex,
        title: `${verb} ${object}`,
        status: isInProgress ? 'in-progress' : 'done',
        ageDays,
        createdAt: new Date(now - ageDays * DAY_MS),
        steps: 2 + Math.floor(random() * 9),
        files: 1 + Math.floor(random() * 14)
      });
    }
  });

  return items;
}

export function brightnessForAge(ageDays) {
  return 0.13 + 0.87 * Math.exp(-ageDays / 15);
}
