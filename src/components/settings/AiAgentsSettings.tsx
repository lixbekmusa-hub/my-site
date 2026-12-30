import { useCallback, useEffect, useState } from 'react';
import { Bot, Check, Loader2, RefreshCw, ShieldCheck, Zap } from 'lucide-react';
import {
  useSettings,
  type AiPersonaId,
  type AiProviderId,
} from '../../context/SettingsContext';
import type { AgentConfig } from '../../agent/agentConfig';
import { AgentSettingsPanel } from '../agent/AgentSettingsPanel';

export interface AiAgentsSettingsProps {
  agentConfig?: AgentConfig;
  onUpdateAgentConfig?: (updater: (prev: AgentConfig) => AgentConfig) => void;
  onOpenAgent?: () => void;
  onTriggerProactiveTip?: () => void;
}

interface ProviderStatusInfo {
  configured: boolean;
  model: string;
  envVar: string;
}

interface PingState {
  status: 'idle' | 'loading' | 'ok' | 'error';
  latencyMs: number | null;
  message?: string;
}

const PROVIDERS: Array<{
  id: AiProviderId;
  name: string;
  role: string;
  envVar: string;
  defaultModel: string;
}> = [
  {
    id: 'gemini',
    name: 'Google Gemini',
    role: 'Аудит лица в «Здоровье» и разбор сетевых топологий.',
    envVar: 'GEMINI_API_KEY',
    defaultModel: 'gemini-helium',
  },
  {
    id: 'openai',
    name: 'OpenAI',
    role: 'Разбор ошибок bash-скриптов и объяснение сложных тем.',
    envVar: 'OPENAI_API_KEY',
    defaultModel: 'gpt-4o-mini',
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    role: 'Экономичный разбор кода, маршрутизации и лабораторных.',
    envVar: 'DEEPSEEK_API_KEY',
    defaultModel: 'deepseek-flash',
  },
  {
    id: 'groq',
    name: 'Groq (GPT-OSS)',
    role: 'Сверхбыстрые ответы с минимальной задержкой.',
    envVar: 'GROQ_API_KEY',
    defaultModel: 'openai/gpt-oss-20b',
  },
];

const PERSONAS: Array<{
  id: AiPersonaId;
  title: string;
  desc: string;
  sample: string;
}> = [
  {
    id: 'mentor',
    title: 'Бескомпромиссный ментор',
    desc: 'Сухой, прямой разбор без лести: указывает на ошибки в коде и отёчность.',
    sample: '«В правиле ACL перепутана wildcard-маска. Исправь на 0.0.0.255 и перепроверь маршрут.»',
  },
  {
    id: 'sensei',
    title: 'Сэнсэй-наставник',
    desc: 'Подробные аналогии из жизни, поддержка и лёгкая кибер-аниме подача.',
    sample: '«NAT работает как диспетчер на входе в додзё: запоминает, кто вышел, и возвращает ответ нужному ученику.»',
  },
  {
    id: 'senior',
    title: 'Senior Инженер',
    desc: 'Краткие выжимки по стандартам RFC и чистый рабочий код без лишних слов.',
    sample: '«RFC 1918: 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16. Включите conntrack перед SNAT.»',
  },
];

export function AiAgentsSettings({
  agentConfig,
  onUpdateAgentConfig,
  onOpenAgent,
  onTriggerProactiveTip,
}: AiAgentsSettingsProps = {}) {
  const {
    aiPersona,
    setAiPersona,
    activeAiProvider,
    setActiveAiProvider,
    playSound,
  } = useSettings();

  const [statusMap, setStatusMap] = useState<Partial<Record<AiProviderId, ProviderStatusInfo>>>({});
  const [statusLoading, setStatusLoading] = useState(true);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [pings, setPings] = useState<Record<AiProviderId, PingState>>({
    gemini: { status: 'idle', latencyMs: null },
    openai: { status: 'idle', latencyMs: null },
    deepseek: { status: 'idle', latencyMs: null },
    groq: { status: 'idle', latencyMs: null },
  });

  const refreshStatus = useCallback(async () => {
    setStatusLoading(true);
    setStatusError(null);
    try {
      const res = await fetch('/api/ai/status');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as {
        providers?: Partial<Record<AiProviderId, ProviderStatusInfo>>;
      };
      setStatusMap(data.providers ?? {});
    } catch {
      setStatusError('Серверный маршрут /api/ai/status недоступен (например, на статическом хостинге).');
    } finally {
      setStatusLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus]);

  const handlePing = async (provider: AiProviderId) => {
    playSound('click');
    setPings((prev) => ({
      ...prev,
      [provider]: { status: 'loading', latencyMs: null },
    }));
    try {
      const res = await fetch('/api/ai/ping', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        latencyMs?: number | null;
        error?: string;
        configured?: boolean;
      };
      if (data.ok) {
        playSound('success');
        setPings((prev) => ({
          ...prev,
          [provider]: {
            status: 'ok',
            latencyMs: typeof data.latencyMs === 'number' ? data.latencyMs : null,
            message: 'Подключено',
          },
        }));
      } else {
        playSound('alert');
        setPings((prev) => ({
          ...prev,
          [provider]: {
            status: 'error',
            latencyMs: typeof data.latencyMs === 'number' ? data.latencyMs : null,
            message: data.error ?? 'Нет ответа от провайдера',
          },
        }));
      }
    } catch {
      playSound('alert');
      setPings((prev) => ({
        ...prev,
        [provider]: {
          status: 'error',
          latencyMs: null,
          message: 'Не удалось выполнить запрос к /api/ai/ping',
        },
      }));
    }
  };

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-4 text-xs text-warm-900 dark:text-emerald-100/90 space-y-1.5">
        <div className="font-bold inline-flex items-center gap-1.5 text-emerald-800 dark:text-emerald-300">
          <ShieldCheck size={15} aria-hidden="true" />
          Безопасное серверное хранение ключей
        </div>
        <p className="leading-relaxed">
          В целях безопасности API-ключи не вводятся в интерфейсе и не сохраняются в браузерном <code className="font-mono">localStorage</code>. Все ключи задаются только на стороне сервера через переменные окружения (<code className="font-mono">GEMINI_API_KEY</code>, <code className="font-mono">OPENAI_API_KEY</code>, <code className="font-mono">DEEPSEEK_API_KEY</code>, <code className="font-mono">GROQ_API_KEY</code>) и проверяются через защищённый прокси <code className="font-mono">/api/ai/ping</code>.
        </p>
      </div>

      {agentConfig && onUpdateAgentConfig && onOpenAgent && onTriggerProactiveTip && (
        <AgentSettingsPanel
          config={agentConfig}
          onUpdateConfig={onUpdateAgentConfig}
          onOpenAgent={onOpenAgent}
          onTriggerProactiveTip={onTriggerProactiveTip}
        />
      )}

      <div className="obsidian-panel p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Bot size={19} className="text-flame-500" aria-hidden="true" />
            <div>
              <h2 className="font-display text-lg font-extrabold text-warm-900 dark:text-amber-50">
                Провайдеры ИИ-агентов и Ping
              </h2>
              <p className="text-xs text-warm-600 dark:text-amber-200/70">
                Реальный статус серверных переменных и тест задержки соединения.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              playSound('click');
              void refreshStatus();
            }}
            disabled={statusLoading}
            className="ng-knowledge-button text-xs"
          >
            <RefreshCw size={14} className={statusLoading ? 'animate-spin' : ''} aria-hidden="true" />
            Обновить статус
          </button>
        </div>

        {statusError && (
          <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-warm-800 dark:text-amber-100">
            {statusError}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {PROVIDERS.map((provider) => {
            const info = statusMap[provider.id];
            const configured = Boolean(info?.configured);
            const ping = pings[provider.id];
            const isSelected = activeAiProvider === provider.id;

            let dotClass = 'bg-amber-400';
            let statusLabel = statusLoading ? 'Проверка…' : configured ? 'Ключ задан на сервере' : 'Не задан на сервере';

            if (ping.status === 'ok') {
              dotClass = 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]';
              statusLabel = ping.latencyMs !== null ? `Подключено (${ping.latencyMs} мс)` : 'Подключено';
            } else if (ping.status === 'error') {
              dotClass = 'bg-rose-400';
              statusLabel = ping.message ?? 'Ошибка авторизации';
            }

            return (
              <div
                key={provider.id}
                className={`p-4 rounded-xl border transition-all space-y-3 ${
                  isSelected
                    ? 'border-[color:var(--ng-flame-hot)] bg-[color:var(--ng-display-shadow)]'
                    : 'border-[color:var(--ng-border)]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-display text-sm font-bold text-warm-900 dark:text-amber-50">
                      {provider.name}
                    </div>
                    <div className="text-[11px] font-mono text-warm-500 dark:text-amber-200/60 mt-0.5">
                      {provider.envVar} · {info?.model ?? provider.defaultModel}
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => {
                      setActiveAiProvider(provider.id);
                      playSound('click');
                    }}
                    className={`px-2 py-1 rounded text-[11px] font-semibold border cursor-pointer shrink-0 ${
                      isSelected
                        ? 'border-transparent bg-[color:var(--ng-accent)] text-[#120E0A]'
                        : 'border-[color:var(--ng-border)] text-warm-700 dark:text-amber-100 hover:border-[color:var(--ng-accent)]'
                    }`}
                  >
                    {isSelected ? (
                      <span className="inline-flex items-center gap-1">
                        <Check size={11} aria-hidden="true" />
                        Основной
                      </span>
                    ) : (
                      'Выбрать'
                    )}
                  </button>
                </div>

                <p className="text-xs text-warm-600 dark:text-amber-200/75 leading-relaxed">
                  {provider.role}
                </p>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-2.5 border-t border-[color:var(--ng-border)]">
                  <div className="flex items-start gap-2 text-xs min-w-0 flex-1">
                    <span className={`w-2 h-2 rounded-full shrink-0 mt-1.5 ${dotClass}`} aria-hidden="true" />
                    <span className="font-mono text-[11px] leading-snug break-words text-warm-800 dark:text-amber-100/90">
                      {statusLabel}
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={ping.status === 'loading'}
                    onClick={() => void handlePing(provider.id)}
                    className="ng-knowledge-button text-xs py-1.5 px-3 min-h-0 shrink-0 self-start sm:self-center"
                  >
                    {ping.status === 'loading' ? (
                      <Loader2 size={12} className="animate-spin" aria-hidden="true" />
                    ) : (
                      <Zap size={12} aria-hidden="true" />
                    )}
                    Проверить
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="obsidian-panel p-5 space-y-4">
        <div>
          <h3 className="font-display text-base font-extrabold text-warm-900 dark:text-amber-50">
            Характер ИИ-агента (Persona)
          </h3>
          <p className="text-xs text-warm-600 dark:text-amber-200/70 mt-0.5">
            Выбранный стиль сохраняется локально и задаёт тон будущих AI-разборов.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {PERSONAS.map((persona) => {
            const active = aiPersona === persona.id;
            return (
              <button
                key={persona.id}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setAiPersona(persona.id);
                  playSound('click');
                }}
                className={`p-4 rounded-xl border text-left transition-all cursor-pointer space-y-2 ${
                  active
                    ? 'border-[color:var(--ng-flame-hot)] bg-[color:var(--ng-display-shadow)] shadow-[0_0_18px_-6px_var(--ng-display-shadow)]'
                    : 'border-[color:var(--ng-border)] hover:border-[color:var(--ng-accent)]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-display text-sm font-bold text-warm-900 dark:text-amber-50">
                    {persona.title}
                  </span>
                  {active && <Check size={15} className="text-flame-500 shrink-0" aria-hidden="true" />}
                </div>
                <p className="text-xs text-warm-600 dark:text-amber-200/75 leading-relaxed">
                  {persona.desc}
                </p>
                <div className="text-[11px] font-mono italic text-warm-700 dark:text-amber-100/80 border-l-2 border-flame-400 pl-2.5">
                  {persona.sample}
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
