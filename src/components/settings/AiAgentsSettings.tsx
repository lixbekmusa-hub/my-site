import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Bot,
  Check,
  ChevronDown,
  ChevronUp,
  Coins,
  KeyRound,
  Loader2,
  Plus,
  Power,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  Zap,
} from 'lucide-react';
import {
  useSettings,
  type AiPersonaId,
  type AiProviderId,
} from '../../context/SettingsContext';
import type { AgentConfig } from '../../agent/agentConfig';
import { AgentSettingsPanel } from '../agent/AgentSettingsPanel';
import {
  DEFAULT_PROVIDER_TIERS,
  PROVIDER_DESCRIPTORS,
  type MaskedKeySlot,
  type ProviderPoolSnapshot,
  type ProviderTier,
  type ProvidersApiResponse,
  type RoutingStrategy,
} from '../../../functions/api/_shared/aiTypes';
import {
  detectClientKeyProvider,
  fetchProvidersSnapshot,
  loadClientAiRouterState,
  maskClientKey,
  parseMultilineKeysInput,
  postProvidersAction,
  saveClientAiRouterState,
  type ClientAiRouterState,
} from '../../services/aiRouterClient';

export interface AiAgentsSettingsProps {
  agentConfig?: AgentConfig;
  onUpdateAgentConfig?: (updater: (prev: AgentConfig) => AgentConfig) => void;
  onOpenAgent?: () => void;
  onTriggerProactiveTip?: () => void;
}

const STRATEGIES: Array<{ id: RoutingStrategy; title: string; desc: string }> = [
  {
    id: 'min_latency',
    title: 'Min-Latency Sticky',
    desc: 'Самый быстрый ключ внутри одного провайдера (эшелоны не смешиваются).',
  },
  {
    id: 'round_robin',
    title: 'Round-Robin',
    desc: 'Равномерно чередует здоровые ключи внутри текущего эшелона.',
  },
  {
    id: 'free_first',
    title: 'Free-Tier First',
    desc: 'Сначала бесплатные лимиты в рамках эшелона, затем платные ключи.',
  },
];

const TIER_OPTIONS: Array<{ value: ProviderTier; label: string }> = [
  { value: 1, label: 'Эшелон 1 · Основной' },
  { value: 2, label: 'Эшелон 2 · Сильный резерв' },
  { value: 3, label: 'Эшелон 3 · Аварийный' },
  { value: 'disabled', label: 'Отключён' },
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

function formatKeyPillText(slot: MaskedKeySlot): string {
  const parts: string[] = [slot.label];
  const rl = slot.rateLimitInfo;
  if (rl?.balanceUsd !== null && rl?.balanceUsd !== undefined) {
    parts.push(`$${rl.balanceUsd.toFixed(2)}`);
  } else if (rl?.remainingRequests !== null && rl?.remainingRequests !== undefined) {
    parts.push(`${rl.remainingRequests} req`);
  }
  if (slot.status === 'invalid') {
    parts.push(slot.lastHttpStatus === 401 ? '401' : 'ERR');
  } else if (slot.status === 'exhausted_daily') {
    parts.push(slot.cooldownRemainingSec > 0 ? `RPD ${Math.ceil(slot.cooldownRemainingSec / 60)}м` : 'RPD');
  } else if (slot.status === 'cooldown') {
    parts.push(`429 · ${slot.cooldownRemainingSec}с`);
  } else if (slot.ewmaLatencyMs !== null) {
    parts.push(`${slot.ewmaLatencyMs}ms · OK`);
  } else if (!slot.enabled) {
    parts.push('OFF');
  } else {
    parts.push('OK');
  }
  return parts.join(' · ');
}

function keyPillTone(slot: MaskedKeySlot): string {
  if (!slot.enabled) {
    return 'border-warm-400/40 bg-warm-200/40 text-warm-600 dark:border-amber-200/15 dark:bg-amber-950/20 dark:text-amber-200/50 line-through';
  }
  if (slot.status === 'invalid') {
    return 'border-rose-500/45 bg-rose-500/15 text-rose-800 dark:text-rose-200';
  }
  if (slot.status === 'exhausted_daily') {
    return 'border-orange-500/45 bg-orange-500/15 text-orange-800 dark:text-orange-200';
  }
  if (slot.status === 'cooldown') {
    return 'border-amber-500/45 bg-amber-500/15 text-amber-800 dark:text-amber-200';
  }
  if (slot.ewmaLatencyMs !== null) {
    return 'border-emerald-500/45 bg-emerald-500/15 text-emerald-800 dark:text-emerald-200';
  }
  return 'border-[color:var(--ng-border)] bg-warm-100/70 text-warm-800 dark:bg-amber-950/35 dark:text-amber-100/90';
}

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

  const [routerState, setRouterState] = useState<ClientAiRouterState>(loadClientAiRouterState);
  const [snapshot, setSnapshot] = useState<ProvidersApiResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pingAllBusy, setPingAllBusy] = useState(false);
  const [pingingKeyIds, setPingingKeyIds] = useState<Record<string, boolean>>({});
  const [fetchingModelsFor, setFetchingModelsFor] = useState<Record<string, boolean>>({});
  const [checkingBalanceFor, setCheckingBalanceFor] = useState<Record<string, boolean>>({});
  const [liveModels, setLiveModels] = useState<Partial<Record<AiProviderId, string[]>>>({});
  const [expandedProvider, setExpandedProvider] = useState<AiProviderId | null>(null);

  // Per-drawer form drafts
  const [bulkKeysDraft, setBulkKeysDraft] = useState('');
  const [labelDraft, setLabelDraft] = useState('');
  const [baseUrlDraft, setBaseUrlDraft] = useState('');
  const [accountIdDraft, setAccountIdDraft] = useState('');

  const persistRouter = useCallback((updater: (prev: ClientAiRouterState) => ClientAiRouterState) => {
    setRouterState((prev) => {
      const next = updater(prev);
      saveClientAiRouterState(next);
      return next;
    });
  }, []);

  const refreshSnapshot = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchProvidersSnapshot();
      setSnapshot(data);
    } catch {
      setError('Маршрут /api/agent/providers недоступен. Проверьте, что сервер запущен.');
    } finally {
      setLoading(false);
    }
  }, []);

  const providerTiersKey = JSON.stringify(routerState.providerTiers);
  useEffect(() => {
    void refreshSnapshot();
  }, [
    refreshSnapshot,
    routerState.userKeys.length,
    routerState.disabledKeyIds.length,
    routerState.strategy,
    routerState.autoFailover,
    routerState.allowEmergencyFallback,
    providerTiersKey,
  ]);

  const handlePingAll = async () => {
    playSound('click');
    setPingAllBusy(true);
    setNotice(null);
    try {
      const res = await postProvidersAction<{
        ok: boolean;
        results?: Array<{ ok: boolean; latencyMs: number | null }>;
        snapshot?: ProvidersApiResponse;
      }>({ action: 'ping_all' });
      if (res.snapshot) setSnapshot(res.snapshot);
      const total = res.results?.length ?? 0;
      const okCount = res.results?.filter((r) => r.ok).length ?? 0;
      playSound(okCount > 0 ? 'success' : 'alert');
      setNotice(total > 0 ? `Проверено ключей: ${okCount}/${total} здоровы.` : 'Активных ключей для проверки пока нет.');
    } catch (err) {
      playSound('alert');
      setError(err instanceof Error ? err.message : 'Ошибка проверки пула');
    } finally {
      setPingAllBusy(false);
    }
  };

  const handleResetCooldowns = async (provider?: AiProviderId, keyId?: string) => {
    playSound('click');
    try {
      const res = await postProvidersAction<{
        ok: boolean;
        resetCount?: number;
        snapshot?: ProvidersApiResponse;
      }>({ action: 'reset_cooldowns', provider, keyId });
      if (res.snapshot) setSnapshot(res.snapshot);
      playSound('success');
      setNotice(`Сброшено кулдаунов/флагов: ${res.resetCount ?? 0}`);
    } catch (err) {
      playSound('alert');
      setError(err instanceof Error ? err.message : 'Не удалось сбросить кулдауны');
    }
  };

  const handlePingKey = async (keyId: string, provider: AiProviderId) => {
    playSound('click');
    setPingingKeyIds((prev) => ({ ...prev, [keyId]: true }));
    try {
      const res = await postProvidersAction<{
        ok: boolean;
        result?: {
          ok: boolean;
          provider?: AiProviderId;
          maskedKey?: string;
          endpointUrl?: string;
          status?: number | null;
          latencyMs: number | null;
          error?: string;
          quotaLabel?: string | null;
        };
        snapshot?: ProvidersApiResponse;
      }>({ action: 'ping_key', keyId, provider });
      if (res.snapshot) setSnapshot(res.snapshot);
      const r = res.result;
      const endpointTag = r?.endpointUrl ? ` · ${r.endpointUrl}` : '';
      const keyTag = r?.maskedKey ? ` · ${r.maskedKey}` : '';
      if (r?.ok) {
        playSound('success');
        setNotice(`[provider=${r.provider ?? provider}]${endpointTag}${keyTag} · HTTP ${r.status ?? 200} (${r.latencyMs ?? 0}ms)${r.quotaLabel ? ` · ${r.quotaLabel}` : ''}`);
      } else {
        playSound('alert');
        setNotice(r?.error ?? `${PROVIDER_DESCRIPTORS[provider].shortName}: Ошибка проверки`);
      }
    } catch (err) {
      playSound('alert');
      setError(err instanceof Error ? err.message : 'Ошибка пинга ключа');
    } finally {
      setPingingKeyIds((prev) => ({ ...prev, [keyId]: false }));
    }
  };

  const handleFetchModels = async (provider: AiProviderId) => {
    playSound('click');
    setFetchingModelsFor((prev) => ({ ...prev, [provider]: true }));
    try {
      const res = await postProvidersAction<{ ok: boolean; models?: string[]; error?: string }>({
        action: 'fetch_models',
        provider,
      });
      if (res.models && res.models.length > 0) {
        setLiveModels((prev) => ({ ...prev, [provider]: res.models }));
        playSound(res.ok ? 'success' : 'click');
        setNotice(res.ok
          ? `${PROVIDER_DESCRIPTORS[provider].shortName}: загружено ${res.models.length} моделей.`
          : `${PROVIDER_DESCRIPTORS[provider].shortName}: показан базовый список (${res.error ?? 'недоступно'}).`);
      }
    } catch (err) {
      playSound('alert');
      setNotice(err instanceof Error ? err.message : 'Не удалось загрузить модели');
    } finally {
      setFetchingModelsFor((prev) => ({ ...prev, [provider]: false }));
    }
  };

  const handleCheckBalance = async (provider: AiProviderId) => {
    playSound('click');
    setCheckingBalanceFor((prev) => ({ ...prev, [provider]: true }));
    try {
      const res = await postProvidersAction<{
        ok: boolean;
        snapshot?: ProvidersApiResponse;
      }>({ action: 'check_balance', provider });
      if (res.snapshot) setSnapshot(res.snapshot);
      playSound('success');
      setNotice(`Баланс/квота ${PROVIDER_DESCRIPTORS[provider].shortName} обновлены.`);
    } catch (err) {
      playSound('alert');
      setNotice(err instanceof Error ? err.message : 'Ошибка проверки баланса');
    } finally {
      setCheckingBalanceFor((prev) => ({ ...prev, [provider]: false }));
    }
  };

  const handleMoveProvider = (providerId: AiProviderId, dir: -1 | 1) => {
    playSound('click');
    persistRouter((prev) => {
      const order = [...prev.providerOrder];
      const idx = order.indexOf(providerId);
      if (idx === -1) return prev;
      const target = idx + dir;
      if (target < 0 || target >= order.length) return prev;
      const tmp = order[idx];
      order[idx] = order[target];
      order[target] = tmp;
      return { ...prev, providerOrder: order };
    });
  };

  const handleToggleKeyEnabled = (keyId: string) => {
    playSound('click');
    persistRouter((prev) => {
      const exists = prev.disabledKeyIds.includes(keyId);
      return {
        ...prev,
        disabledKeyIds: exists
          ? prev.disabledKeyIds.filter((id) => id !== keyId)
          : [...prev.disabledKeyIds, keyId],
      };
    });
  };

  const handleAddKeysForProvider = (provider: AiProviderId) => {
    const parsed = parseMultilineKeysInput(bulkKeysDraft);
    if (parsed.length === 0) {
      setNotice('Вставьте хотя бы один корректный API-ключ (по одному на строку или через запятую).');
      return;
    }
    playSound('success');
    const customBase = baseUrlDraft.trim();
    const accountId = accountIdDraft.trim();
    const baseLabel = labelDraft.trim();
    const hasCustomNonOpenAiProxy = Boolean(customBase && !/^https?:\/\/api\.openai\.com\b/i.test(customBase));
    const redirectedNames = new Set<string>();

    persistRouter((prev) => {
      const additions = parsed.map((apiKey, idx) => {
        const detected = detectClientKeyProvider(apiKey);
        const shouldRedirect = Boolean(
          detected
          && detected !== provider
          && (detected === 'gemini' || !hasCustomNonOpenAiProxy),
        );
        const targetProvider = shouldRedirect && detected ? detected : provider;
        if (shouldRedirect && detected) {
          redirectedNames.add(`${PROVIDER_DESCRIPTORS[detected].shortName} (${PROVIDER_DESCRIPTORS[detected].defaultBaseUrl})`);
        }
        const existingCount = prev.userKeys.filter((k) => k.provider === targetProvider).length;
        const resolvedBaseUrl = shouldRedirect && detected
          ? PROVIDER_DESCRIPTORS[detected].defaultBaseUrl
          : (customBase || undefined);
        return {
          id: `${Date.now().toString(36)}_${idx}`,
          provider: targetProvider,
          apiKey,
          label: baseLabel ? (parsed.length > 1 ? `${baseLabel} #${idx + 1}` : baseLabel) : `User #${existingCount + idx + 1}`,
          baseUrl: resolvedBaseUrl,
          accountId: targetProvider === 'cloudflare' && accountId ? accountId : undefined,
          enabled: true,
        };
      });
      return {
        ...prev,
        userKeys: [...prev.userKeys, ...additions],
        customBaseUrls: customBase && redirectedNames.size === 0
          ? { ...prev.customBaseUrls, [provider]: customBase }
          : prev.customBaseUrls,
      };
    });
    setBulkKeysDraft('');
    setLabelDraft('');
    if (redirectedNames.size > 0) {
      setNotice(`Ключи (${parsed.length}) автоматически направлены к правильному провайдеру: ${[...redirectedNames].join(', ')}.`);
    } else {
      setNotice(`Добавлено ключей (${PROVIDER_DESCRIPTORS[provider].shortName}): ${parsed.length}`);
    }
  };

  const handleDeleteUserKey = (userKeyId: string) => {
    playSound('click');
    persistRouter((prev) => ({
      ...prev,
      userKeys: prev.userKeys.filter((k) => k.id !== userKeyId),
      disabledKeyIds: prev.disabledKeyIds.filter((id) => !id.endsWith(`:${userKeyId}`)),
    }));
  };

  const toggleExpand = (provider: AiProviderId) => {
    playSound('click');
    setExpandedProvider((prev) => {
      const next = prev === provider ? null : provider;
      if (next) {
        setBaseUrlDraft(routerState.customBaseUrls[next] ?? PROVIDER_DESCRIPTORS[next].defaultBaseUrl);
        setBulkKeysDraft('');
        setLabelDraft('');
        setAccountIdDraft('');
      }
      return next;
    });
  };

  const providerMap = new Map<AiProviderId, ProviderPoolSnapshot>();
  for (const p of snapshot?.providers ?? []) {
    providerMap.set(p.id, p);
  }
  const orderedIds = routerState.providerOrder;

  const totalHealthyAll = (snapshot?.providers ?? []).reduce((sum, p) => sum + p.healthyKeyCount, 0);
  const totalActiveAll = (snapshot?.providers ?? []).reduce((sum, p) => sum + p.totalActiveKeyCount, 0);

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-4 text-xs text-warm-900 dark:text-emerald-100/90 space-y-1.5">
        <div className="font-bold inline-flex items-center gap-1.5 text-emerald-800 dark:text-emerald-300">
          <ShieldCheck size={15} aria-hidden="true" />
          Маскирование серверных ключей и защита пользовательских ключей
        </div>
        <p className="leading-relaxed">
          Серверные ключи (Cloudflare Secrets / <code className="font-mono">.env</code>) никогда не отправляются на фронтенд — видны только маски (<code className="font-mono">AIza...7xQ</code>) и задержка. Свои ключи, добавленные ниже, хранятся локально в вашем браузере, передаются в защищённом заголовке <code className="font-mono">X-AI-Key-Overrides</code> и не логируются на сервере.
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

      {/* Smart Key Pool & Auto-Failover Control Panel */}
      <div className="obsidian-panel p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <SlidersHorizontal size={19} className="text-flame-500" aria-hidden="true" />
            <div>
              <h2 className="font-display text-lg font-extrabold text-warm-900 dark:text-amber-50">
                Smart Key Pool & Auto-Failover
              </h2>
              <p className="text-xs text-warm-600 dark:text-amber-200/70">
                Мгновенная ротация пула ключей и резервных провайдеров · Здоровых в пуле:{' '}
                <span className="font-mono font-bold text-warm-900 dark:text-amber-100">
                  {totalHealthyAll}/{totalActiveAll}
                </span>
                {snapshot?.cfAiBinding && ' · CF env.AI active'}
                {snapshot?.kvSyncEnabled && ' · KV Sync'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handlePingAll()}
              disabled={pingAllBusy || loading}
              className="ng-primary text-xs font-bold px-3.5 py-2 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              {pingAllBusy ? <Loader2 size={13} className="animate-spin" /> : <Activity size={13} />}
              Проверить весь пул и лимиты
            </button>
            <button
              type="button"
              onClick={() => void handleResetCooldowns()}
              className="ng-knowledge-button text-xs py-2 px-3 min-h-0"
            >
              <RotateCcw size={13} aria-hidden="true" />
              Сбросить кулдауны
            </button>
            <button
              type="button"
              onClick={() => {
                playSound('click');
                void refreshSnapshot();
              }}
              disabled={loading}
              className="ng-knowledge-button text-xs py-2 px-3 min-h-0"
            >
              <RefreshCw size={13} className={loading ? 'animate-spin' : ''} aria-hidden="true" />
              Обновить
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-3 pt-2 border-t border-[color:var(--ng-border)]">
          <button
            type="button"
            aria-pressed={routerState.autoFailover}
            onClick={() => {
              playSound('click');
              persistRouter((prev) => ({ ...prev, autoFailover: !prev.autoFailover }));
            }}
            className={`p-3 rounded-xl border text-left transition-all cursor-pointer flex items-center justify-between gap-2 ${
              routerState.autoFailover
                ? 'border-emerald-500/50 bg-emerald-500/12 text-warm-900 dark:text-emerald-100'
                : 'border-[color:var(--ng-border)] text-warm-700 dark:text-amber-200/70'
            }`}
          >
            <div>
              <div className="text-xs font-bold">Авто-ротация</div>
              <div className="text-[11px] opacity-80 mt-0.5">
                {routerState.autoFailover ? 'Failover включён' : 'Только 1-й ключ'}
              </div>
            </div>
            <Power size={16} className={routerState.autoFailover ? 'text-emerald-500' : 'opacity-40'} />
          </button>

          <button
            type="button"
            aria-pressed={routerState.allowEmergencyFallback}
            onClick={() => {
              playSound('click');
              persistRouter((prev) => ({ ...prev, allowEmergencyFallback: !prev.allowEmergencyFallback }));
            }}
            className={`p-3 rounded-xl border text-left transition-all cursor-pointer flex items-center justify-between gap-2 ${
              routerState.allowEmergencyFallback
                ? 'border-amber-500/50 bg-amber-500/12 text-warm-900 dark:text-amber-100'
                : 'border-[color:var(--ng-border)] text-warm-700 dark:text-amber-200/70'
            }`}
          >
            <div>
              <div className="text-xs font-bold">Аварийный резерв (Эшелон 3)</div>
              <div className="text-[11px] opacity-80 mt-0.5">
                {routerState.allowEmergencyFallback ? 'Только если легли 1–2' : 'Заблокирован'}
              </div>
            </div>
            <AlertTriangle size={16} className={routerState.allowEmergencyFallback ? 'text-amber-500' : 'opacity-40'} />
          </button>

          {STRATEGIES.map((st) => {
            const active = routerState.strategy === st.id;
            return (
              <button
                key={st.id}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  playSound('click');
                  persistRouter((prev) => ({ ...prev, strategy: st.id }));
                }}
                className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                  active
                    ? 'border-[color:var(--ng-flame-hot)] bg-[color:var(--ng-display-shadow)]'
                    : 'border-[color:var(--ng-border)] hover:border-[color:var(--ng-accent)]'
                }`}
              >
                <div className="text-xs font-bold text-warm-900 dark:text-amber-50 flex items-center justify-between gap-1">
                  <span>{st.title}</span>
                  {active && <Check size={13} className="text-flame-500 shrink-0" />}
                </div>
                <div className="text-[11px] text-warm-600 dark:text-amber-200/70 mt-0.5 leading-snug">
                  {st.desc}
                </div>
              </button>
            );
          })}
        </div>

        {(error || notice) && (
          <div className="space-y-1.5">
            {error && (
              <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-2.5 text-xs text-rose-800 dark:text-rose-200">
                {error}
              </div>
            )}
            {notice && (
              <div className="rounded-lg border border-emerald-500/35 bg-emerald-500/10 p-2.5 text-xs font-mono text-emerald-900 dark:text-emerald-100 flex items-center justify-between gap-2">
                <span>{notice}</span>
                <button type="button" className="underline text-[11px] cursor-pointer" onClick={() => setNotice(null)}>
                  скрыть
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* All 9 Providers in Fallback Chain Order */}
      <div className="obsidian-panel p-5 space-y-4">
        <div className="flex items-center gap-2.5">
          <Bot size={19} className="text-flame-500" aria-hidden="true" />
          <div>
            <h2 className="font-display text-lg font-extrabold text-warm-900 dark:text-amber-50">
              Провайдеры ИИ-агентов и Ping (Fallback Chain)
            </h2>
            <p className="text-xs text-warm-600 dark:text-amber-200/70">
              Порядок переключения ↑↓: при исчерпании всех ключей провайдера роутер мгновенно переходит на следующий подходящий по capability.
            </p>
          </div>
        </div>

        <div className="space-y-3">
          {orderedIds.map((providerId, idx) => {
            const desc = PROVIDER_DESCRIPTORS[providerId];
            const snap = providerMap.get(providerId);
            const serverCount = snap?.serverKeyCount ?? 0;
            const userCount = snap?.userKeyCount ?? routerState.userKeys.filter((k) => k.provider === providerId).length;
            const healthyCount = snap?.healthyKeyCount ?? 0;
            const activeCount = snap?.totalActiveKeyCount ?? userCount;
            const selectedModel = routerState.selectedModels[providerId] ?? snap?.selectedModel ?? desc.defaultModel;
            const modelChoices = Array.from(new Set([selectedModel, ...(liveModels[providerId] ?? []), ...desc.suggestedModels]));
            const isExpanded = expandedProvider === providerId;
            const isPrimary = activeAiProvider === providerId;
            const providerUserKeys = routerState.userKeys.filter((k) => k.provider === providerId);
            const keys = snap?.keys ?? [];
            const configuredTier: ProviderTier = routerState.providerTiers[providerId] ?? DEFAULT_PROVIDER_TIERS[providerId];
            const effectiveTier: ProviderTier = snap?.tier ?? configuredTier;
            const autoDemoted = Boolean(snap?.autoDemoted);
            const errorCountTotal = snap?.errorCountTotal ?? 0;

            return (
              <div
                key={providerId}
                className={`rounded-xl border p-4 transition-all space-y-3 ${
                  configuredTier === 'disabled'
                    ? 'border-[color:var(--ng-border)] opacity-60'
                    : isPrimary
                      ? 'border-[color:var(--ng-flame-hot)] bg-[color:var(--ng-display-shadow)]'
                      : effectiveTier === 3
                        ? 'border-amber-500/35 bg-amber-500/[0.03]'
                        : 'border-[color:var(--ng-border)]'
                }`}
              >
                {/* Row Header */}
                <div className="flex flex-wrap items-start justify-between gap-2.5">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[11px] font-bold text-flame-600 dark:text-flame-300">
                        #{idx + 1}
                      </span>
                      <span className="font-display text-sm font-extrabold text-warm-900 dark:text-amber-50">
                        {desc.name}
                      </span>
                      {desc.supportsVision && (
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded border border-sky-500/35 bg-sky-500/10 text-sky-800 dark:text-sky-200">
                          Vision
                        </span>
                      )}
                      {desc.supportsAudio && (
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded border border-violet-500/35 bg-violet-500/10 text-violet-800 dark:text-violet-200">
                          Audio
                        </span>
                      )}
                      {desc.supportsTts && (
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded border border-amber-500/35 bg-amber-500/10 text-amber-800 dark:text-amber-200">
                          TTS
                        </span>
                      )}
                      {desc.isFreeFriendly && (
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded border border-emerald-500/35 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200">
                          Free-Tier
                        </span>
                      )}
                      {snap?.bindingAvailable && (
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded border border-orange-500/40 bg-orange-500/15 text-orange-800 dark:text-orange-200">
                          env.AI
                        </span>
                      )}
                      {autoDemoted ? (
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded border border-amber-500/50 bg-amber-500/15 text-amber-800 dark:text-amber-200">
                          Ошибок: {errorCountTotal} · Понижен в Аварийный
                        </span>
                      ) : errorCountTotal > 0 ? (
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded border border-rose-500/40 bg-rose-500/10 text-rose-800 dark:text-rose-200">
                          Ошибок: {errorCountTotal}
                        </span>
                      ) : healthyCount > 0 ? (
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded border border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200">
                          OK
                        </span>
                      ) : null}
                    </div>
                    <p className="text-xs text-warm-600 dark:text-amber-200/75 leading-snug">{desc.role}</p>
                    <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-warm-600 dark:text-amber-200/70">
                      <span>
                        Сервер: {serverCount} · Пользователь: {userCount} · Здоровых:{' '}
                        <span className={healthyCount > 0 ? 'text-emerald-700 dark:text-emerald-300 font-bold' : ''}>
                          {healthyCount}/{activeCount}
                        </span>
                        {snap?.bestLatencyMs !== null && snap?.bestLatencyMs !== undefined && ` · best ${snap.bestLatencyMs}ms`}
                      </span>
                      <select
                        aria-label={`Эшелон приоритета для ${desc.name}`}
                        value={String(configuredTier)}
                        onChange={(e) => {
                          const raw = e.target.value;
                          const nextTier: ProviderTier = raw === 'disabled' ? 'disabled' : (Number(raw) as 1 | 2 | 3);
                          playSound('click');
                          persistRouter((prev) => ({
                            ...prev,
                            providerTiers: { ...prev.providerTiers, [providerId]: nextTier },
                          }));
                        }}
                        className="rounded border border-[color:var(--ng-border)] bg-warm-50 dark:bg-black/40 px-2 py-0.5 text-[11px] font-sans font-semibold text-warm-900 dark:text-amber-100 cursor-pointer"
                      >
                        {TIER_OPTIONS.map((opt) => (
                          <option key={String(opt.value)} value={String(opt.value)}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      title="Выше в цепочке"
                      aria-label={`Поднять ${desc.name} выше`}
                      disabled={idx === 0}
                      onClick={() => handleMoveProvider(providerId, -1)}
                      className="ng-knowledge-button p-1.5 min-h-0 disabled:opacity-35"
                    >
                      <ArrowUp size={13} />
                    </button>
                    <button
                      type="button"
                      title="Ниже в цепочке"
                      aria-label={`Опустить ${desc.name} ниже`}
                      disabled={idx === orderedIds.length - 1}
                      onClick={() => handleMoveProvider(providerId, 1)}
                      className="ng-knowledge-button p-1.5 min-h-0 disabled:opacity-35"
                    >
                      <ArrowDown size={13} />
                    </button>
                    <button
                      type="button"
                      aria-pressed={isPrimary}
                      onClick={() => {
                        setActiveAiProvider(providerId);
                        playSound('click');
                      }}
                      className={`px-2 py-1 rounded text-[11px] font-semibold border cursor-pointer ${
                        isPrimary
                          ? 'border-transparent bg-[color:var(--ng-accent)] text-[#120E0A]'
                          : 'border-[color:var(--ng-border)] text-warm-700 dark:text-amber-100 hover:border-[color:var(--ng-accent)]'
                      }`}
                    >
                      {isPrimary ? 'Основной' : 'Выбрать'}
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleExpand(providerId)}
                      className="ng-knowledge-button text-xs py-1 px-2.5 min-h-0"
                    >
                      <KeyRound size={12} aria-hidden="true" />
                      Управление
                      {isExpanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                    </button>
                  </div>
                </div>

                {/* Model Picker + Fetch Live Models + Balance */}
                <div className="flex flex-col sm:flex-row sm:items-center gap-2 pt-2 border-t border-[color:var(--ng-border)]">
                  <div className="flex items-center gap-2 flex-1 min-w-0">
                    <span className="text-[11px] font-mono text-warm-500 dark:text-amber-200/60 shrink-0">Модель:</span>
                    <input
                      type="text"
                      list={`models-${providerId}`}
                      value={selectedModel}
                      onChange={(e) => {
                        const val = e.target.value;
                        persistRouter((prev) => ({
                          ...prev,
                          selectedModels: { ...prev.selectedModels, [providerId]: val },
                        }));
                      }}
                      aria-label={`Модель для ${desc.name}`}
                      className="flex-1 min-w-0 rounded-lg border border-[color:var(--ng-border)] bg-warm-50 dark:bg-black/30 px-2.5 py-1 text-xs font-mono text-warm-900 dark:text-amber-50"
                    />
                    <datalist id={`models-${providerId}`}>
                      {modelChoices.map((m) => (
                        <option key={m} value={m} />
                      ))}
                    </datalist>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={Boolean(fetchingModelsFor[providerId]) || activeCount === 0}
                      onClick={() => void handleFetchModels(providerId)}
                      className="ng-knowledge-button text-[11px] py-1 px-2.5 min-h-0 disabled:opacity-45"
                    >
                      {fetchingModelsFor[providerId] ? <Loader2 size={11} className="animate-spin" /> : <RefreshCw size={11} />}
                      Модели
                    </button>
                    {desc.supportsBalanceCheck && (
                      <button
                        type="button"
                        disabled={Boolean(checkingBalanceFor[providerId]) || activeCount === 0}
                        onClick={() => void handleCheckBalance(providerId)}
                        className="ng-knowledge-button text-[11px] py-1 px-2.5 min-h-0 disabled:opacity-45"
                      >
                        {checkingBalanceFor[providerId] ? <Loader2 size={11} className="animate-spin" /> : <Coins size={11} />}
                        Баланс
                      </button>
                    )}
                  </div>
                </div>

                {/* Key Status Mini-Pills */}
                {keys.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {keys.map((k) => (
                      <button
                        key={k.keyId}
                        type="button"
                        onClick={() => void handlePingKey(k.keyId, providerId)}
                        disabled={Boolean(pingingKeyIds[k.keyId])}
                        title={`${k.source === 'server' ? 'Серверный' : k.source === 'binding' ? 'CF Binding' : 'Пользовательский'} · ${k.maskedKey}${k.lastError ? ` · ${k.lastError}` : ''} — нажмите для пинга`}
                        className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-mono cursor-pointer transition-opacity ${keyPillTone(k)}`}
                      >
                        {pingingKeyIds[k.keyId] && <Loader2 size={10} className="animate-spin" />}
                        <span>{formatKeyPillText(k)}</span>
                      </button>
                    ))}
                  </div>
                )}

                {/* Expandable Management Drawer */}
                {isExpanded && (
                  <div className="rounded-xl border border-[color:var(--ng-border)] bg-warm-100/60 dark:bg-black/25 p-3.5 space-y-3">
                    <div className="text-[11px] font-mono text-warm-600 dark:text-amber-200/75">
                      Серверные переменные: {desc.envPlural} / {desc.envSingle} / {desc.envSingle}_1..20
                      {desc.envExtras ? ` · ${desc.envExtras.join(', ')}` : ''}
                    </div>

                    {/* Existing keys table */}
                    {keys.length > 0 && (
                      <div className="space-y-1.5">
                        {keys.map((k) => {
                          const matchedUser = k.source === 'user'
                            ? providerUserKeys.find((u) => k.keyId.endsWith(`:${u.id}`))
                            : undefined;
                          return (
                            <div
                              key={k.keyId}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[color:var(--ng-border)] bg-warm-50/90 dark:bg-black/30 px-2.5 py-1.5 text-[11px] font-mono"
                            >
                              <div className="flex flex-wrap items-center gap-2 min-w-0">
                                <span className="font-bold text-warm-900 dark:text-amber-50">{k.label}</span>
                                <span className="opacity-70">{k.maskedKey}</span>
                                <span className="opacity-60">[{k.source}]</span>
                                {k.baseUrl && (
                                  <span className="text-[10px] opacity-65 truncate max-w-[190px]" title={k.baseUrl}>
                                    {k.baseUrl}
                                  </span>
                                )}
                                {k.rateLimitInfo?.quotaLabel && (
                                  <span className="text-emerald-700 dark:text-emerald-300">{k.rateLimitInfo.quotaLabel}</span>
                                )}
                                {k.lastError && (
                                  <span className="text-rose-700 dark:text-rose-300 truncate max-w-[260px]" title={k.lastError}>
                                    {k.lastError}
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => handleToggleKeyEnabled(k.keyId)}
                                  className="ng-knowledge-button py-0.5 px-2 text-[10px] min-h-0"
                                >
                                  {k.enabled ? 'Выкл' : 'Вкл'}
                                </button>
                                <button
                                  type="button"
                                  disabled={Boolean(pingingKeyIds[k.keyId])}
                                  onClick={() => void handlePingKey(k.keyId, providerId)}
                                  className="ng-knowledge-button py-0.5 px-2 text-[10px] min-h-0"
                                >
                                  <Zap size={10} />
                                  Ping
                                </button>
                                {k.status !== 'healthy' && (
                                  <button
                                    type="button"
                                    onClick={() => void handleResetCooldowns(providerId, k.keyId)}
                                    className="ng-knowledge-button py-0.5 px-2 text-[10px] min-h-0"
                                  >
                                    Сброс
                                  </button>
                                )}
                                {matchedUser && (
                                  <button
                                    type="button"
                                    aria-label={`Удалить ${k.label}`}
                                    onClick={() => handleDeleteUserKey(matchedUser.id)}
                                    className="p-1 rounded border border-rose-500/35 text-rose-600 dark:text-rose-300 hover:bg-rose-500/10 cursor-pointer"
                                  >
                                    <Trash2 size={11} />
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Bulk Add User Keys Form */}
                    <div className="space-y-2 pt-2 border-t border-[color:var(--ng-border)]">
                      <div className="text-xs font-bold text-warm-900 dark:text-amber-50">
                        Добавить ключи {desc.name} (построчно или через запятую)
                      </div>
                      <textarea
                        rows={2}
                        value={bulkKeysDraft}
                        onChange={(e) => setBulkKeysDraft(e.target.value)}
                        placeholder={`Вставьте один или несколько ключей (${maskClientKey('tc_live_example_1234')})`}
                        className="w-full rounded-lg border border-[color:var(--ng-border)] bg-warm-50 dark:bg-black/40 p-2 text-xs font-mono text-warm-900 dark:text-amber-50"
                      />
                      {(() => {
                        const detectedSet = new Set(
                          parseMultilineKeysInput(bulkKeysDraft)
                            .map((k) => detectClientKeyProvider(k))
                            .filter((p): p is AiProviderId => Boolean(p && p !== providerId)),
                        );
                        if (detectedSet.size === 0) return null;
                        const names = [...detectedSet].map((p) => `${PROVIDER_DESCRIPTORS[p].name} → ${PROVIDER_DESCRIPTORS[p].defaultBaseUrl}`).join(', ');
                        return (
                          <div className="rounded-lg border border-amber-500/50 bg-amber-500/12 px-2.5 py-2 text-[11px] text-amber-900 dark:text-amber-100">
                            Обнаружен ключ другого провайдера: <span className="font-mono font-bold">{names}</span>. При нажатии «Добавить в пул» он автоматически пойдёт на правильный Base URL (не на api.openai.com).
                          </div>
                        );
                      })()}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={labelDraft}
                          onChange={(e) => setLabelDraft(e.target.value)}
                          placeholder="Метка (напр. Личный #1)"
                          className="rounded-lg border border-[color:var(--ng-border)] bg-warm-50 dark:bg-black/40 px-2.5 py-1.5 text-xs font-mono text-warm-900 dark:text-amber-50"
                        />
                        <input
                          type="url"
                          value={baseUrlDraft}
                          onChange={(e) => setBaseUrlDraft(e.target.value)}
                          placeholder={`Base URL (${desc.defaultBaseUrl})`}
                          className="rounded-lg border border-[color:var(--ng-border)] bg-warm-50 dark:bg-black/40 px-2.5 py-1.5 text-xs font-mono text-warm-900 dark:text-amber-50"
                        />
                      </div>
                      {providerId === 'cloudflare' && (
                        <input
                          type="text"
                          value={accountIdDraft}
                          onChange={(e) => setAccountIdDraft(e.target.value)}
                          placeholder="Cloudflare Account ID (для REST API)"
                          className="w-full rounded-lg border border-[color:var(--ng-border)] bg-warm-50 dark:bg-black/40 px-2.5 py-1.5 text-xs font-mono text-warm-900 dark:text-amber-50"
                        />
                      )}
                      <button
                        type="button"
                        onClick={() => handleAddKeysForProvider(providerId)}
                        className="ng-primary text-xs font-bold px-3 py-1.5 inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Plus size={13} />
                        Добавить в пул
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Persona Selector */}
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
