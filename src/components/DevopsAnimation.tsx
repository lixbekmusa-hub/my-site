import { useEffect, useState } from 'react';
import { Boxes, Pause, Play, RotateCcw } from 'lucide-react';
import type { DevopsVariant } from '../data/devopsLessons';

interface AnimStep {
  label: string;
  desc: string;
  activeNodes: number[];
  statusText: string;
}

const ANIM_CONFIG: Record<
  DevopsVariant,
  { title: string; nodes: string[]; steps: AnimStep[] }
> = {
  git: {
    title: 'Поток изменений в Git (с защитой .gitignore)',
    nodes: ['Working Tree', '.gitignore', 'Staging (add)', 'Commit (ветка)', 'GitHub PR → main'],
    steps: [
      {
        label: '1. Правка файлов',
        desc: 'Вы изменяете код в рабочей папке и создаёте локальный .env.',
        activeNodes: [0],
        statusText: 'git status / diff',
      },
      {
        label: '2. Фильтр .gitignore',
        desc: '.env, .venv/ и *.db отсекаются и не попадают в историю.',
        activeNodes: [0, 1],
        statusText: 'Секреты защищены',
      },
      {
        label: '3. Индексация',
        desc: 'git add собирает только нужные файлы текущей задачи.',
        activeNodes: [0, 2],
        statusText: 'git add <файл>',
      },
      {
        label: '4. Сохранение в ветке',
        desc: 'Коммит фиксирует снимок в ветке feat/... с понятным сообщением.',
        activeNodes: [2, 3],
        statusText: 'HEAD → feat/...',
      },
      {
        label: '5. Проверка и слияние',
        desc: 'Ветка вливается в main через Pull Request; откат безопасен через git revert.',
        activeNodes: [3, 4],
        statusText: 'main стабилен',
      },
    ],
  },
  docker: {
    title: 'От Dockerfile до работающего стека Compose',
    nodes: ['Dockerfile', 'docker build', 'Image (слои)', 'Compose + Volume', '127.0.0.1:8080'],
    steps: [
      {
        label: '1. Описание рецепта',
        desc: 'Dockerfile фиксирует базовый образ, пользователя appuser и .dockerignore.',
        activeNodes: [0],
        statusText: 'Без root',
      },
      {
        label: '2. Кэшируемая сборка',
        desc: 'Сначала копируется requirements.txt, чтобы переиспользовать кэш pip.',
        activeNodes: [0, 1],
        statusText: 'Слой в кэше',
      },
      {
        label: '3. Готовый образ',
        desc: 'Результат сборки — неизменяемый шаблон с приложением и окружением.',
        activeNodes: [1, 2],
        statusText: 'netguard-lab:v1',
      },
      {
        label: '4. Запуск стека',
        desc: 'docker compose up -d поднимает сервисы во внутренней сети с томом для данных.',
        activeNodes: [2, 3],
        statusText: 'Данные сохранены',
      },
      {
        label: '5. Безопасный доступ',
        desc: 'Порт публикуется строго на 127.0.0.1, не открываясь в сеть в обход UFW.',
        activeNodes: [3, 4],
        statusText: 'Loopback OK',
      },
    ],
  },
  k8s: {
    title: 'Маршрут запроса внутри Kubernetes',
    nodes: ['Client Pod', 'NetworkPolicy (CNI)', 'Service (DNS)', 'Deployment', 'Pods (Replicas)'],
    steps: [
      {
        label: '1. Запрос клиента',
        desc: 'Под с меткой role: client обращается к стабильному имени web-demo-svc.',
        activeNodes: [0],
        statusText: 'HTTP :80',
      },
      {
        label: '2. Проверка NetworkPolicy',
        desc: 'CNI-плагин (Calico/Cilium) проверяет, разрешён ли Ingress от этого источника.',
        activeNodes: [0, 1],
        statusText: 'L3/L4 Allow',
      },
      {
        label: '3. Балансировка Service',
        desc: 'Service находит живые поды через Endpoints по метке app: web-demo.',
        activeNodes: [1, 2],
        statusText: '3 Endpoints',
      },
      {
        label: '4. Контроль реплик',
        desc: 'Deployment следит, чтобы заданное число копий всегда было в статусе Running.',
        activeNodes: [2, 3],
        statusText: 'replicas: 3',
      },
      {
        label: '5. Обработка в Pod',
        desc: 'При сбое одного контейнера кластер сам пересоздаст новый под.',
        activeNodes: [3, 4],
        statusText: '1/1 Running',
      },
    ],
  },
  cicd: {
    title: 'Конвейер CI/CD: GitHub Actions → Cloudflare Pages',
    nodes: ['git push / PR', 'Runner (ubuntu)', 'Lint & Tests', 'Build (dist/)', 'Cloudflare Pages'],
    steps: [
      {
        label: '1. Событие в Git',
        desc: 'Push в main или открытие Pull Request запускает workflow.',
        activeNodes: [0],
        statusText: 'contents: read',
      },
      {
        label: '2. Чистая машина',
        desc: 'GitHub Actions поднимает свежий ubuntu-latest и делает npm ci.',
        activeNodes: [0, 1],
        statusText: 'Точный lock-файл',
      },
      {
        label: '3. Автопроверки',
        desc: 'Запускаются проверка типов (npm run lint) и юнит-тесты.',
        activeNodes: [1, 2],
        statusText: '0 ошибок',
      },
      {
        label: '4. Сборка бандла',
        desc: 'npm run build создаёт готовый статический сайт в папке dist/.',
        activeNodes: [2, 3],
        statusText: 'dist/ готов',
      },
      {
        label: '5. Публикация',
        desc: 'Обновлённый сайт автоматически выкладывается на Cloudflare Pages.',
        activeNodes: [3, 4],
        statusText: 'Live',
      },
    ],
  },
};

export function DevopsAnimation({ variant }: { variant: DevopsVariant }) {
  const config = ANIM_CONFIG[variant];
  const [stepIdx, setStepIdx] = useState(0);
  const [playing, setPlaying] = useState(true);

  useEffect(() => {
    setStepIdx(0);
  }, [variant]);

  useEffect(() => {
    if (!playing) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const id = window.setInterval(() => {
      setStepIdx((prev) => (prev + 1) % config.steps.length);
    }, 2600);
    return () => window.clearInterval(id);
  }, [playing, config.steps.length]);

  const current = config.steps[stepIdx] ?? config.steps[0];

  return (
    <div className="p-5 sm:p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Boxes className="w-4 h-4 text-sky-700 dark:text-sky-400" />
          <h4 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
            {config.title}
          </h4>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setPlaying((p) => !p)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            <span>{playing ? 'Пауза' : 'Старт'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setPlaying(false);
              setStepIdx(0);
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Сброс</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-5 gap-2.5">
        {config.nodes.map((node, idx) => {
          const active = current.activeNodes.includes(idx);
          return (
            <div
              key={node}
              className={`p-3.5 rounded-xl border text-center transition-all duration-300 ${
                active
                  ? 'bg-sky-50 border-sky-600 text-sky-900 dark:bg-sky-950/60 dark:border-sky-400 dark:text-sky-100 scale-[1.02]'
                  : 'bg-slate-50 border-slate-200 text-slate-500 dark:bg-slate-950/60 dark:border-slate-800 dark:text-slate-400'
              }`}
            >
              <div className="font-mono text-[11px] opacity-65 tabular-nums">
                0{idx + 1}
              </div>
              <div className="mt-1 text-xs font-semibold leading-snug">{node}</div>
            </div>
          );
        })}
      </div>

      <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="text-xs font-semibold text-sky-700 dark:text-sky-400">
            {current.label}
          </div>
          <p className="text-sm text-slate-700 dark:text-slate-300">{current.desc}</p>
        </div>
        <div className="font-mono text-xs text-emerald-700 dark:text-emerald-400 whitespace-nowrap shrink-0">
          {current.statusText}
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {config.steps.map((s, idx) => (
          <button
            key={s.label}
            type="button"
            onClick={() => {
              setPlaying(false);
              setStepIdx(idx);
            }}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
              stepIdx === idx
                ? 'bg-sky-700 text-white border-sky-700 dark:bg-sky-500 dark:text-slate-950 dark:border-sky-500'
                : 'bg-white text-slate-600 border-slate-200 hover:border-slate-400 dark:bg-slate-900 dark:text-slate-300 dark:border-slate-800'
            }`}
          >
            Шаг {idx + 1}
          </button>
        ))}
      </div>
    </div>
  );
}
