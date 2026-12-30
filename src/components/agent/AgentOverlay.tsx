import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Brain,
  Check,
  FlaskConical,
  Loader2,
  Mic,
  MicOff,
  Send,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react';
import { parseAlyaSegments } from '../../agent/audioDsp';
import {
  PERMISSION_LABELS,
  type AgentConfig,
  type AgentMood,
  type AgentPermissionCategory,
} from '../../agent/agentConfig';
import { routeAgentRequest } from '../../agent/agentRouter';
import {
  sendAgentMessage,
  type AgentChatMessage,
} from '../../agent/agentService';
import {
  addLearnedLesson,
  detectCorrectionMessage,
  findRelevantLessons,
  hydrateLearningMemory,
  recordCorrectionMetric,
  recordDeniedFeedback,
  recordPositiveFeedback,
  recordRunMetric,
  recordSuccessfulLlmCommand,
  saveLearnedShortcut,
} from '../../agent/learningMemory';
import {
  buildSiteContextSnapshot,
  executeAgentAction,
  type AgentAction,
  type AgentActionHandlers,
} from '../../agent/siteActions';
import {
  feedStreamingSpeechDelta,
  finishStreamingSpeech,
  isSttSupported,
  playVoicePackReaction,
  resetStreamingSpeech,
  speakText,
  startSpeechRecognition,
  stopSpeaking,
  unlockSpeechSynthesis,
  type SpeakOptions,
  type SttController,
} from '../../agent/speechService';
import { resolveVoicePackIdForPreset } from '../../agent/agentConfig';
import { warmupOnnxPack } from '../../agent/onnxTtsEngine';
import { getVoicePackById, hydrateVoicePacks } from '../../agent/voicePackDb';
import type { NavSection } from '../Sidebar';
import type { ThemeId } from '../../context/SettingsContext';
import { CompanionAvatar } from './CompanionAvatar';

interface AgentOverlayProps {
  open: boolean;
  autoListenTrigger: number;
  config: AgentConfig;
  currentSection: NavSection;
  theme: ThemeId;
  darkMode: boolean;
  soundEnabled: boolean;
  handlers: AgentActionHandlers;
  onUpdateConfig: (updater: (prev: AgentConfig) => AgentConfig) => void;
  onClose: () => void;
  onOpenSettings: () => void;
  onMoodChange?: (mood: AgentMood) => void;
}

const QUICK_PROMPTS = [
  'Открой заметки и напиши туда: тренировка спины в 19:00',
  'Выпил 500 мл воды',
  'Сколько мне нужно есть каждый день в течение месяца чтобы набрать массу?',
  'Сводка здоровья за сегодня',
];

function formatLatencyBadge(msg: AgentChatMessage): { label: string; cls: string; icon: 'fast' | 'low' | 'high' } | null {
  if (msg.role !== 'assistant' || msg.tier === undefined) return null;
  const sec = ((msg.durationMs ?? 0) / 1000);
  const formatted = sec < 1 ? `${sec.toFixed(2)}s` : `${sec.toFixed(1)}s`;
  if (msg.tier === 0) {
    return {
      label: `${msg.fromLearnedShortcut ? 'Правило · ' : 'Мгновенно · '}${formatted}`,
      cls: 'text-emerald-300 border-emerald-500/35 bg-emerald-500/10',
      icon: 'fast',
    };
  }
  if (msg.tier === 2) {
    return {
      label: `Глубокий расчёт · ${formatted}`,
      cls: 'text-sky-300 border-sky-500/35 bg-sky-500/10',
      icon: 'high',
    };
  }
  return {
    label: `Быстрый ответ · ${formatted}`,
    cls: 'text-amber-300 border-amber-500/35 bg-amber-500/10',
    icon: 'low',
  };
}

/**
 * Safe lightweight JSX renderer for Tier 2 structured calculation cards (no raw HTML injection).
 */
function DetailCalculationCard({ text }: { text: string }) {
  const lines = text.split('\n');
  return (
    <div className="mt-2.5 rounded-xl border border-sky-500/30 bg-sky-950/35 p-3 text-xs leading-relaxed space-y-1 text-sky-50/95">
      {lines.map((rawLine, idx) => {
        const line = rawLine.trim();
        if (!line) return <div key={idx} className="h-1" />;
        if (line.startsWith('### ') || line.startsWith('## ') || line.startsWith('# ')) {
          return (
            <div key={idx} className="font-display font-bold text-sky-200 pt-1">
              {line.replace(/^#{1,3}\s+/, '').replace(/\*\*/g, '')}
            </div>
          );
        }
        if (line.startsWith('|')) {
          const cells = line
            .split('|')
            .map((c) => c.trim())
            .filter(Boolean);
          if (cells.every((c) => /^[-:]+$/.test(c))) return null;
          return (
            <div key={idx} className="grid grid-flow-col auto-cols-fr gap-2 font-mono text-[11px] py-0.5 border-b border-white/10">
              {cells.map((cell, ci) => (
                <span key={ci} className={ci === 0 ? 'font-semibold text-sky-200' : 'text-amber-100/90'}>
                  {cell.replace(/\*\*/g, '')}
                </span>
              ))}
            </div>
          );
        }
        if (/^[-*]\s+/.test(line)) {
          return (
            <div key={idx} className="pl-2.5 border-l border-sky-400/40 text-amber-50/90">
              {line.replace(/^[-*]\s+/, '').replace(/\*\*/g, '')}
            </div>
          );
        }
        return (
          <div key={idx} className="text-amber-50/90">
            {line.replace(/\*\*/g, '')}
          </div>
        );
      })}
    </div>
  );
}

export function AgentOverlay({
  open,
  autoListenTrigger,
  config,
  currentSection,
  theme,
  darkMode,
  soundEnabled,
  handlers,
  onUpdateConfig,
  onClose,
  onOpenSettings,
  onMoodChange,
}: AgentOverlayProps) {
  const [messages, setMessages] = useState<AgentChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      mood: 'happy',
      text: config.preset === 'waifu'
        ? `Привет${config.userName ? `, ${config.userName}` : ''}! Я рядом. Простые команды и диктовку в заметки делаю мгновенно, а сложные расчёты БЖУ считаю глубоко с проверкой цифр.`
        : `Привет${config.userName ? `, ${config.userName}` : ''}! Простые команды выполняю мгновенно без ожидания ИИ, а расчёты питания и планов — в глубоком режиме.`,
      createdAt: Date.now(),
    },
  ]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [activeTier, setActiveTier] = useState<0 | 1 | 2 | null>(null);
  const [statusText, setStatusText] = useState('');
  const [listening, setListening] = useState(false);
  const [interimText, setInterimText] = useState('');
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [speaking, setSpeaking] = useState(false);
  const [mood, setMood] = useState<AgentMood>('idle');
  const [correctingMsgId, setCorrectingMsgId] = useState<string | null>(null);
  const [correctionText, setCorrectionText] = useState('');
  const [promoteAlias, setPromoteAlias] = useState(true);

  const sttRef = useRef<SttController | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const lastAutoListen = useRef(0);

  useEffect(() => {
    void hydrateLearningMemory();
  }, []);

  const effectiveMood: AgentMood = listening
    ? 'listening'
    : sending
      ? 'thinking'
      : speaking
        ? 'talking'
        : mood;

  useEffect(() => {
    onMoodChange?.(effectiveMood);
  }, [effectiveMood, onMoodChange]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, sending, interimText, correctingMsgId]);

  useEffect(() => {
    if (!open) {
      sttRef.current?.abort();
      sttRef.current = null;
      setListening(false);
      resetStreamingSpeech();
      stopSpeaking();
      setSpeaking(false);
      return;
    }
    const id = window.setTimeout(() => inputRef.current?.focus({ preventScroll: true }), 80);
    // Warm up active ONNX model lazily off the main thread when chat opens
    if (config.ttsEngine === 'zip_onnx') {
      const pid = resolveVoicePackIdForPreset(config, config.preset);
      if (pid) {
        void hydrateVoicePacks().then(() => {
          const pack = getVoicePackById(pid);
          if (pack && pack.type === 'onnx') {
            void warmupOnnxPack(pack).catch(() => {});
          }
        });
      }
    }
    // Play subtle greeting reaction clip if user has a ZIP audio-pack active
    if (config.autoSpeak && !config.ttsMuted && config.ttsEngine === 'zip_audiopack') {
      const pid = resolveVoicePackIdForPreset(config, config.preset);
      if (pid) {
        void playVoicePackReaction('greeting', {
          voicePackId: pid,
          volume: config.voiceVolume,
          rate: config.voiceRate,
          onStart: () => setSpeaking(true),
          onEnd: () => setSpeaking(false),
        });
      }
    }
    return () => window.clearTimeout(id);
  }, [open, config]);

  const stopListening = useCallback(() => {
    sttRef.current?.stop();
    sttRef.current = null;
    setListening(false);
  }, []);

  const buildSpeakOptions = useCallback((reactionCategory?: SpeakOptions['reactionCategory']): SpeakOptions => {
    const resolvedPackId = resolveVoicePackIdForPreset(config, config.preset);
    return {
      gender: config.voiceGender,
      preset: config.preset,
      voiceUri: config.voiceUri,
      pitch: config.voicePitch,
      rate: config.voiceRate,
      volume: config.voiceVolume,
      engine: config.ttsEngine,
      voicePackId: resolvedPackId || undefined,
      audioPackMode: config.audioPackMode,
      externalTtsUrl: config.externalTtsUrl,
      onnxSpeakerId: resolvedPackId ? (config.onnxSpeakerIds?.[resolvedPackId] ?? 0) : 0,
      animeTuner: config.animeTuner,
      alyaMode: config.preset === 'waifu' && config.alyaMode,
      reactionCategory,
      onStart: () => setSpeaking(true),
      onEnd: () => setSpeaking(false),
      onError: (msg) => {
        setSpeaking(false);
        setVoiceError(msg);
      },
    };
  }, [config]);

  const speakReply = useCallback(
    (text: string, force = false, reactionCategory?: SpeakOptions['reactionCategory']) => {
      if (!force && (!config.autoSpeak || config.ttsMuted)) return;
      setVoiceError(null);
      resetStreamingSpeech();
      speakText(text, buildSpeakOptions(reactionCategory));
    },
    [buildSpeakOptions, config.autoSpeak, config.ttsMuted],
  );

  const updateActionState = useCallback(
    (msgId: string, actionId: string, patch: Partial<AgentAction>) => {
      setMessages((prev) =>
        prev.map((m) =>
          m.id !== msgId
            ? m
            : {
                ...m,
                actions: m.actions?.map((a) => (a.id === actionId ? { ...a, ...patch } : a)),
              },
        ),
      );
    },
    [],
  );

  const runAction = useCallback(
    async (msgId: string, action: AgentAction) => {
      try {
        const resultText = await executeAgentAction(action, handlers);
        updateActionState(msgId, action.id, { status: 'executed', resultText });
      } catch (err: unknown) {
        updateActionState(msgId, action.id, {
          status: 'error',
          resultText: err instanceof Error ? err.message : 'Ошибка выполнения действия.',
        });
      }
    },
    [handlers, updateActionState],
  );

  const applyPermissionGate = useCallback(
    (actions: AgentAction[]): AgentAction[] => actions.map((action) => {
      const policy = action.category === 'destructive'
        ? (config.permissions.destructive === 'deny' ? 'deny' : 'ask')
        : config.permissions[action.category];

      if (policy === 'deny') {
        return { ...action, status: 'denied', resultText: 'Запрещено политикой разрешений.' };
      }
      if (policy === 'allow') {
        return { ...action, status: 'approved' };
      }
      return { ...action, status: 'pending' };
    }),
    [config.permissions],
  );

  const handleSend = useCallback(
    async (rawText?: string) => {
      const text = (rawText ?? input).trim();
      if (!text || sending) return;
      // CRITICAL: unlock TTS/HTMLAudio synchronously inside the user gesture before any await!
      unlockSpeechSynthesis();
      resetStreamingSpeech();
      if (!rawText) setInput('');
      setVoiceError(null);
      setInterimText('');
      stopListening();

      const userMsg: AgentChatMessage = {
        id: crypto.randomUUID(),
        role: 'user',
        text,
        createdAt: Date.now(),
      };
      const prevAssistant = [...messages].reverse().find((m) => m.role === 'assistant' && m.id !== 'welcome');
      const nextHistory = [...messages, userMsg];
      setMessages(nextHistory);

      // Source #1 of error learning: explicit in-chat correction ("нет, не так", "я просил другое")
      const corrCheck = detectCorrectionMessage(text);
      if (corrCheck.isCorrection && prevAssistant) {
        recordCorrectionMetric();
        await addLearnedLesson({
          userPhrase: prevAssistant.userPrompt ?? '',
          wrongBehavior: prevAssistant.text.slice(0, 180),
          expectedRule: corrCheck.extractedRule ?? text,
        });
      }

      const routeStart = performance.now();
      const decision = routeAgentRequest(text, config, handlers.getHealthState());

      // ---------------- TIER 0: INSTANT LOCAL EXECUTOR (0–150 ms, ZERO LLM) ----------------
      if (decision.tier === 0 && decision.instantReply) {
        const evaluatedActions = applyPermissionGate(decision.instantActions ?? []);
        const assistantMsgId = crypto.randomUUID();

        // Execute auto-allowed actions right away
        for (const act of evaluatedActions) {
          if (act.status === 'approved') {
            void runAction(assistantMsgId, act);
          }
        }

        const elapsedMs = Math.max(1, Math.round(performance.now() - routeStart));
        recordRunMetric(0, elapsedMs);

        const assistantMsg: AgentChatMessage = {
          id: assistantMsgId,
          role: 'assistant',
          text: decision.instantReply,
          mood: decision.instantMood ?? 'happy',
          actions: evaluatedActions,
          tier: 0,
          thinkingLevel: 'low',
          durationMs: elapsedMs,
          fromLearnedShortcut: decision.fromLearnedShortcut,
          userPrompt: text,
          createdAt: Date.now(),
        };

        setMessages((prev) => [...prev, assistantMsg]);
        setMood(decision.instantMood ?? 'happy');
        // Play instant "confirm" clip for Tier 0 when using a ZIP audio-pack
        speakReply(
          decision.instantReply,
          false,
          config.ttsEngine === 'zip_audiopack' ? 'confirm' : undefined,
        );
        return;
      }

      // ---------------- TIER 1 (low) & TIER 2 (high) ----------------
      setSending(true);
      setActiveTier(decision.tier);
      setStatusText(
        decision.tier === 2
          ? 'Переключаюсь в глубокий расчёт… (беру данные из Паспорта тела и дневника)'
          : 'Быстрый ответ…',
      );

      // Short "thinking" reaction clip during Tier 2 deep calculation if audio-pack has one
      if (decision.tier === 2 && config.autoSpeak && !config.ttsMuted && config.ttsEngine === 'zip_audiopack') {
        const pid = resolveVoicePackIdForPreset(config, config.preset);
        if (pid) {
          void playVoicePackReaction('thinking', {
            voicePackId: pid,
            volume: config.voiceVolume,
            rate: config.voiceRate,
          });
        }
      }

      const controller = new AbortController();
      abortRef.current = controller;
      const callStart = performance.now();
      const canStreamTts =
        config.autoSpeak &&
        !config.ttsMuted &&
        decision.tier === 1 &&
        (config.ttsEngine === 'auto' || config.ttsEngine === 'browser' || config.ttsEngine === 'edge_neural');
      const speakOpts = buildSpeakOptions();

      try {
        const snapshot = await buildSiteContextSnapshot({
          section: currentSection,
          healthState: handlers.getHealthState(),
          theme,
          darkMode,
          soundEnabled,
          modules: decision.contextModules,
          includeTrends: decision.tier === 2,
        });

        const learnedRules = findRelevantLessons(text, 7);

        const llmTier: 1 | 2 = decision.tier === 2 ? 2 : 1;
        const res = await sendAgentMessage({
          message: text,
          history: nextHistory,
          config,
          siteContext: snapshot,
          tier: llmTier,
          thinkingLevel: decision.thinkingLevel,
          learnedRules,
          contextModules: decision.contextModules,
          signal: controller.signal,
          onStatus: (stage, elapsedMs) => {
            const sec = (elapsedMs / 1000).toFixed(0);
            if (decision.tier === 2) {
              setStatusText(
                stage === 'responding'
                  ? `Проверяю математику и собираю план… ${sec}с`
                  : `Глубокий расчёт (BMR/TDEE и тренды)… ${sec}с`,
              );
            } else {
              setStatusText(stage === 'responding' ? `Формирую ответ… ${sec}с` : `Думаю… ${sec}с`);
            }
          },
          onReplyDelta: canStreamTts
            ? (prefix) => feedStreamingSpeechDelta(prefix, speakOpts)
            : undefined,
        });

        const evaluatedActions = applyPermissionGate(res.actions);
        const totalMs = Math.max(res.durationMs, Math.round(performance.now() - callStart));
        recordRunMetric(res.tier, totalMs);

        // Auto-promote repeated simple Tier 1 commands to Tier 0 Intent Cache after 2 runs
        if (res.tier === 1 && evaluatedActions.length > 0) {
          void recordSuccessfulLlmCommand(text, res.actions);
        }

        const assistantMsgId = crypto.randomUUID();
        const assistantMsg: AgentChatMessage = {
          id: assistantMsgId,
          role: 'assistant',
          text: res.reply,
          spokenSummary: res.spokenSummary,
          detailMarkdown: res.detailMarkdown,
          mood: res.mood,
          actions: evaluatedActions,
          tier: res.tier,
          thinkingLevel: res.thinkingLevel,
          durationMs: totalMs,
          userPrompt: text,
          createdAt: Date.now(),
        };

        setMessages((prev) => [...prev, assistantMsg]);
        setMood(res.mood);

        // Voice output: Streaming TTS finishes remaining tail for Tier 1; Tier 2 speaks concise spokenSummary!
        if (config.autoSpeak && !config.ttsMuted) {
          if (canStreamTts) {
            finishStreamingSpeech(res.reply, speakOpts);
          } else {
            speakReply(res.spokenSummary || res.reply);
          }
        }

        // Auto-execute allowed actions
        for (const action of evaluatedActions) {
          if (action.status === 'approved') {
            void runAction(assistantMsgId, action);
          }
        }
      } catch (err: unknown) {
        const errMsg = err instanceof Error ? err.message : 'Ошибка связи с сервером.';
        setMood('warning');
        setMessages((prev) => [
          ...prev,
          {
            id: crypto.randomUUID(),
            role: 'assistant',
            mood: 'warning',
            text: errMsg,
            createdAt: Date.now(),
          },
        ]);
      } finally {
        setSending(false);
        setActiveTier(null);
        setStatusText('');
        abortRef.current = null;
      }
    },
    [
      applyPermissionGate,
      buildSpeakOptions,
      config,
      currentSection,
      darkMode,
      handlers,
      input,
      messages,
      runAction,
      sending,
      soundEnabled,
      speakReply,
      stopListening,
      theme,
    ],
  );

  const startListening = useCallback(() => {
    setVoiceError(null);
    unlockSpeechSynthesis();
    resetStreamingSpeech();
    stopSpeaking();
    setSpeaking(false);
    if (!isSttSupported()) {
      setVoiceError('Браузер не поддерживает голосовой ввод (Web Speech API). Напишите текстом.');
      return;
    }
    setInterimText('');
    setListening(true);
    const ctrl = startSpeechRecognition({
      onInterim: (t) => setInterimText(t),
      onFinal: (finalText) => {
        setInterimText('');
        setInput('');
        void handleSend(finalText);
      },
      onError: (msg) => setVoiceError(msg),
      onEnd: () => {
        setListening(false);
        sttRef.current = null;
      },
    });
    sttRef.current = ctrl;
  }, [handleSend]);

  useEffect(() => {
    if (!open || autoListenTrigger === 0 || autoListenTrigger === lastAutoListen.current) return;
    lastAutoListen.current = autoListenTrigger;
    const t = window.setTimeout(() => startListening(), 140);
    return () => window.clearTimeout(t);
  }, [autoListenTrigger, open, startListening]);

  useEffect(() => {
    if (!open) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [onClose, open]);

  if (!open) return null;

  const showFullPortrait = config.displayMode === 'full' || config.displayMode === 'waifu';

  const handleAllowAlways = (msgId: string, action: AgentAction) => {
    if (action.category === 'destructive') return;
    onUpdateConfig((prev) => ({
      ...prev,
      permissions: { ...prev.permissions, [action.category as AgentPermissionCategory]: 'allow' },
    }));
    void runAction(msgId, action);
  };

  const handleDenyAction = async (msgId: string, msg: AgentChatMessage, action: AgentAction) => {
    recordDeniedFeedback();
    updateActionState(msgId, action.id, { status: 'denied', resultText: 'Отменено пользователем (запомнил отказ).' });
    if (msg.userPrompt) {
      await addLearnedLesson({
        userPhrase: msg.userPrompt,
        wrongBehavior: `Предложил действие: ${action.title}`,
        expectedRule: `Не предлагать «${action.title}» на похожую фразу без явного запроса.`,
      });
    }
  };

  const handleThumbsUp = (msgId: string) => {
    recordPositiveFeedback();
    setMessages((prev) => prev.map((m) => (m.id === msgId ? { ...m, feedback: 'up' } : m)));
  };

  const handleSubmitCorrection = async (msg: AgentChatMessage) => {
    const rule = correctionText.trim();
    if (!rule) return;
    recordCorrectionMetric();

    await addLearnedLesson({
      userPhrase: msg.userPrompt ?? '',
      wrongBehavior: msg.text.slice(0, 180),
      expectedRule: rule,
    });

    // If user checked alias promotion and the correction itself parses as a Tier 0 command, save it to Intent Cache!
    let promoted = false;
    if (promoteAlias && msg.userPrompt) {
      const reRouted = routeAgentRequest(rule, config, handlers.getHealthState());
      if (reRouted.tier === 0 && reRouted.instantActions && reRouted.instantActions.length > 0) {
        await saveLearnedShortcut({
          phrase: msg.userPrompt,
          actions: reRouted.instantActions,
          source: 'correction',
        });
        promoted = true;
      }
    }

    setMessages((prev) => [
      ...prev.map((m) => (m.id === msg.id ? { ...m, feedback: 'down' as const } : m)),
      {
        id: crypto.randomUUID(),
        role: 'assistant',
        mood: 'caring',
        tier: 0,
        durationMs: 2,
        text: promoted
          ? `Запомнил ошибку и добавил быстрое правило для «${msg.userPrompt}» — в следующий раз выполню мгновенно и правильно!`
          : `Спасибо за поправку! Записал правило в память и буду строго учитывать его в следующих ответах.`,
        createdAt: Date.now(),
      },
    ]);

    setCorrectingMsgId(null);
    setCorrectionText('');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/60 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={`AI-Агент ${config.agentName}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`relative w-full ${showFullPortrait ? 'max-w-4xl' : 'max-w-xl'} h-[min(86vh,700px)] rounded-2xl border bg-[#120E0A]/95 dark:bg-[#0B0907]/95 text-amber-50 shadow-2xl overflow-hidden flex flex-col md:flex-row`}
        style={{
          borderColor: `${config.accentColor}66`,
          boxShadow: `0 0 48px -12px ${config.accentColor}66`,
        }}
      >
        {/* Full Portrait Side Panel */}
        {showFullPortrait && (
          <aside className="hidden md:flex md:w-[260px] shrink-0 flex-col items-center justify-between p-5 border-r border-white/10 bg-gradient-to-b from-white/[0.04] to-transparent">
            <div className="w-full flex items-center justify-between text-[11px] font-mono text-amber-200/70">
              <span className="truncate">{config.agentName}</span>
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ background: config.accentColor, boxShadow: `0 0 8px ${config.accentColor}` }}
                aria-hidden="true"
              />
            </div>

            <div className="flex-1 flex items-center justify-center w-full py-2">
              <CompanionAvatar
                preset={config.preset}
                mood={effectiveMood}
                accentColor={config.accentColor}
                slot="portrait"
                size="full"
              />
            </div>

            <div className="w-full text-center space-y-1">
              <div className="font-mono text-[11px] text-amber-200/80">
                {effectiveMood === 'listening'
                  ? 'Слушаю тебя…'
                  : effectiveMood === 'thinking'
                    ? (activeTier === 2 ? 'Глубокий расчёт…' : 'Думаю…')
                    : effectiveMood === 'talking'
                      ? 'Говорю…'
                      : effectiveMood === 'caring'
                        ? 'Забочусь о тебе'
                        : 'На связи · NetGuard'}
              </div>
              <div className="text-[10px] text-amber-200/50">
                Режим: {config.speedMode === 'fast' ? 'Быстро' : config.speedMode === 'accurate' ? 'Точно' : 'Авто'}
              </div>
            </div>
          </aside>
        )}

        {/* Chat Area */}
        <div className="flex-1 flex flex-col min-w-0 min-h-0">
          {/* Header */}
          <header className="flex items-center justify-between gap-3 px-4 py-3 border-b border-white/10 bg-white/[0.03]">
            <div className="flex items-center gap-3 min-w-0">
              {!showFullPortrait && (
                <CompanionAvatar
                  preset={config.preset}
                  mood={effectiveMood}
                  accentColor={config.accentColor}
                  slot={config.displayMode === 'chibi' ? 'chibi' : 'portrait'}
                  size="sm"
                />
              )}
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="font-display text-base font-extrabold text-white truncate">
                    {config.agentName}
                  </span>
                  <Sparkles size={13} style={{ color: config.accentColor }} aria-hidden="true" />
                </div>
                <div className="text-[11px] text-amber-200/65 truncate">
                  {listening ? 'Слушаю микрофон…' : sending ? statusText : 'Tier 0–2 Адаптивный · Alt+Space'}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                title={config.ttsMuted ? 'Включить голос агента (независимо от SFX)' : 'Выключить голос агента'}
                aria-label={config.ttsMuted ? 'Включить озвучку' : 'Выключить озвучку'}
                onClick={() => {
                  const next = !config.ttsMuted;
                  if (next) {
                    resetStreamingSpeech();
                    stopSpeaking();
                  } else {
                    unlockSpeechSynthesis();
                  }
                  onUpdateConfig((prev) => ({ ...prev, ttsMuted: next }));
                }}
                className={`p-2 rounded-lg border cursor-pointer ${
                  config.ttsMuted
                    ? 'border-rose-500/40 text-rose-300 hover:bg-rose-500/10'
                    : 'border-white/10 text-emerald-300 hover:text-white hover:bg-white/[0.06]'
                }`}
              >
                {config.ttsMuted ? <VolumeX size={15} aria-hidden="true" /> : <Volume2 size={15} aria-hidden="true" />}
              </button>
              <button
                type="button"
                title="Очистить диалог"
                aria-label="Очистить диалог"
                onClick={() => {
                  resetStreamingSpeech();
                  stopSpeaking();
                  setMessages((prev) => prev.slice(0, 1));
                }}
                className="p-2 rounded-lg border border-white/10 text-amber-100/80 hover:text-white hover:bg-white/[0.06] cursor-pointer"
              >
                <Trash2 size={15} aria-hidden="true" />
              </button>
              <button
                type="button"
                title="Настроить агента, голос и память"
                aria-label="Настроить агента"
                onClick={() => {
                  onClose();
                  onOpenSettings();
                }}
                className="p-2 rounded-lg border border-white/10 text-amber-100/80 hover:text-white hover:bg-white/[0.06] cursor-pointer"
              >
                <Settings2 size={15} aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label="Закрыть агента"
                onClick={onClose}
                className="p-2 rounded-lg border border-white/10 text-amber-100/80 hover:text-rose-300 hover:bg-white/[0.06] cursor-pointer"
              >
                <X size={15} aria-hidden="true" />
              </button>
            </div>
          </header>

          {/* Messages */}
          <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3.5">
            {messages.map((msg) => {
              const isUser = msg.role === 'user';
              const badge = formatLatencyBadge(msg);
              const showFeedback = !isUser && msg.id !== 'welcome';
              return (
                <div key={msg.id} className={`flex flex-col gap-2 ${isUser ? 'items-end' : 'items-start'}`}>
                  <div
                    className={`max-w-[90%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-wrap ${
                      isUser
                        ? 'bg-amber-500/20 border border-amber-400/40 text-amber-50 rounded-br-sm'
                        : 'bg-white/[0.05] border border-white/10 text-amber-50/95 rounded-bl-sm'
                    }`}
                  >
                    <div>
                      {parseAlyaSegments(msg.text).map((seg, idx) =>
                        seg.kind === 'jp' ? (
                          <span
                            key={`jp-${idx}`}
                            className="inline-flex items-center px-1.5 py-0.5 mx-0.5 rounded-md bg-rose-500/15 border border-rose-400/35 text-rose-700 dark:text-rose-200 font-semibold text-[11px] align-baseline"
                          >
                            {seg.text}
                          </span>
                        ) : (
                          <span key={`ru-${idx}`}>{seg.text}</span>
                        ),
                      )}
                    </div>

                    {msg.detailMarkdown && (
                      <DetailCalculationCard text={msg.detailMarkdown} />
                    )}

                    {/* Latency badge + Voice replay + Learning feedback */}
                    {!isUser && (
                      <div className="mt-2 pt-1.5 border-t border-white/[0.07] flex flex-wrap items-center gap-2 text-[10px] font-mono">
                        {badge && (
                          <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border ${badge.cls}`}>
                            {badge.icon === 'fast' ? <Zap size={10} aria-hidden="true" /> : badge.icon === 'high' ? <FlaskConical size={10} aria-hidden="true" /> : <Brain size={10} aria-hidden="true" />}
                            {badge.label}
                          </span>
                        )}

                        <button
                          type="button"
                          onClick={() => {
                            unlockSpeechSynthesis();
                            speakReply(msg.spokenSummary || msg.text, true);
                          }}
                          title="Озвучить этот ответ"
                          className="text-amber-200/65 hover:text-emerald-300 inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Volume2 size={11} aria-hidden="true" />
                          Озвучить
                        </button>

                        {showFeedback && (
                          <div className="flex items-center gap-1 ml-auto">
                            <button
                              type="button"
                              onClick={() => handleThumbsUp(msg.id)}
                              title="Точно, всё правильно"
                              aria-label="Оценка: точно"
                              className={`p-1 rounded cursor-pointer ${
                                msg.feedback === 'up'
                                  ? 'text-emerald-300 bg-emerald-500/20'
                                  : 'text-amber-200/50 hover:text-emerald-300'
                              }`}
                            >
                              <ThumbsUp size={11} aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setCorrectingMsgId(correctingMsgId === msg.id ? null : msg.id);
                                setCorrectionText('');
                              }}
                              title="Ошибка — поправить и научить"
                              className={`px-1.5 py-0.5 rounded inline-flex items-center gap-1 cursor-pointer ${
                                msg.feedback === 'down' || correctingMsgId === msg.id
                                  ? 'text-rose-300 bg-rose-500/20'
                                  : 'text-amber-200/55 hover:text-rose-300'
                              }`}
                            >
                              <ThumbsDown size={11} aria-hidden="true" />
                              Поправить
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Inline Correction Input */}
                  {correctingMsgId === msg.id && (
                    <div className="w-full max-w-[90%] rounded-xl border border-rose-500/40 bg-rose-950/35 p-3 space-y-2 text-xs">
                      <div className="text-rose-200 font-medium">
                        Что я сделал не так? Напиши правило — я запомню:
                      </div>
                      <input
                        type="text"
                        value={correctionText}
                        onChange={(e) => setCorrectionText(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            void handleSubmitCorrection(msg);
                          }
                        }}
                        placeholder="Например: выпил 500 мл воды / не добавляй вступления при диктовке"
                        className="w-full rounded-lg border border-white/15 bg-black/40 px-2.5 py-1.5 text-xs text-white placeholder:text-amber-100/35 focus:outline-none focus:border-rose-400"
                      />
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="inline-flex items-center gap-1.5 text-[11px] text-amber-100/75 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={promoteAlias}
                            onChange={(e) => setPromoteAlias(e.target.checked)}
                            className="w-3.5 h-3.5 accent-emerald-500"
                          />
                          <span>Запомнить как быструю команду (Уровень 0)</span>
                        </label>
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleSubmitCorrection(msg)}
                            disabled={!correctionText.trim()}
                            className="px-2.5 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-[#071510] font-semibold cursor-pointer"
                          >
                            Запомнить
                          </button>
                          <button
                            type="button"
                            onClick={() => setCorrectingMsgId(null)}
                            className="px-2.5 py-1 rounded-lg border border-white/15 text-amber-100/75 cursor-pointer"
                          >
                            Отмена
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Permission Gate & Action Cards */}
                  {msg.actions && msg.actions.length > 0 && (
                    <div className="w-full max-w-[92%] space-y-2">
                      {msg.actions.map((act) => {
                        const permMeta = PERMISSION_LABELS[act.category];
                        const isDestructive = act.category === 'destructive';
                        return (
                          <div
                            key={act.id}
                            className={`rounded-xl border p-3 text-xs space-y-2 ${
                              act.status === 'executed'
                                ? 'border-emerald-500/40 bg-emerald-500/10'
                                : act.status === 'denied'
                                  ? 'border-white/10 bg-white/[0.03] opacity-65'
                                  : act.status === 'error'
                                    ? 'border-rose-500/45 bg-rose-500/10'
                                    : isDestructive
                                      ? 'border-rose-500/50 bg-rose-500/12'
                                      : 'border-amber-500/40 bg-amber-500/10'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="font-semibold text-white inline-flex items-center gap-1.5">
                                  {isDestructive ? (
                                    <ShieldAlert size={14} className="text-rose-400 shrink-0" aria-hidden="true" />
                                  ) : act.status === 'executed' ? (
                                    <Check size={14} className="text-emerald-400 shrink-0" aria-hidden="true" />
                                  ) : (
                                    <ShieldCheck size={14} className="text-amber-300 shrink-0" aria-hidden="true" />
                                  )}
                                  <span>{act.title}</span>
                                </div>
                                {act.description && (
                                  <p className="text-amber-100/75 mt-0.5 leading-snug">{act.description}</p>
                                )}
                              </div>
                              <span className="font-mono text-[10px] text-amber-200/60 shrink-0">
                                {permMeta.label}
                              </span>
                            </div>

                            {act.status === 'pending' && (
                              <div className="flex flex-wrap items-center gap-2 pt-1">
                                <button
                                  type="button"
                                  onClick={() => void runAction(msg.id, act)}
                                  className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-[#071510] font-semibold text-xs cursor-pointer inline-flex items-center gap-1"
                                >
                                  <Check size={13} aria-hidden="true" />
                                  Разрешить
                                </button>
                                {!isDestructive && (
                                  <button
                                    type="button"
                                    onClick={() => handleAllowAlways(msg.id, act)}
                                    className="px-3 py-1.5 rounded-lg border border-amber-400/40 bg-amber-500/15 hover:bg-amber-500/25 text-amber-100 font-medium text-xs cursor-pointer"
                                  >
                                    Разрешать такое всегда
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => void handleDenyAction(msg.id, msg, act)}
                                  className="px-3 py-1.5 rounded-lg border border-white/15 hover:bg-white/[0.08] text-amber-100/80 text-xs cursor-pointer"
                                >
                                  Отмена
                                </button>
                              </div>
                            )}

                            {act.resultText && (
                              <div className="text-[11px] font-mono text-emerald-200/90 pt-0.5">
                                {act.resultText}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}

            {sending && (
              <div className={`rounded-xl border px-3 py-2 flex items-center gap-2.5 text-xs font-mono ${
                activeTier === 2
                  ? 'border-sky-500/40 bg-sky-500/10 text-sky-200'
                  : 'border-amber-500/25 bg-amber-500/5 text-amber-200/85'
              }`}>
                <Loader2 size={15} className="animate-spin shrink-0" aria-hidden="true" />
                <span className="flex-1">{statusText || 'Думаю…'}</span>
                <button
                  type="button"
                  onClick={() => abortRef.current?.abort()}
                  className="text-rose-300 hover:underline cursor-pointer"
                >
                  Стоп
                </button>
              </div>
            )}

            {listening && (
              <div className="rounded-xl border border-sky-400/45 bg-sky-500/10 px-3.5 py-2.5 flex items-center gap-3 text-xs text-sky-100">
                <div className="flex items-center gap-0.5 h-5 shrink-0" aria-hidden="true">
                  {[0, 1, 2, 3, 4].map((i) => (
                    <span
                      key={i}
                      className="w-1 h-full rounded-full bg-sky-400 ng-voice-bar"
                      style={{ animationDelay: `${i * 0.11}s` }}
                    />
                  ))}
                </div>
                <span className="flex-1 truncate">
                  {interimText || 'Говорите… (нажмите на микрофон ещё раз для остановки)'}
                </span>
              </div>
            )}

            {voiceError && (
              <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200 flex items-start gap-2">
                <AlertTriangle size={14} className="shrink-0 mt-0.5" aria-hidden="true" />
                <span>{voiceError}</span>
              </div>
            )}

            <div ref={endRef} />
          </div>

          {/* Quick prompts */}
          {messages.length <= 2 && !sending && (
            <div className="px-4 pb-2 flex flex-wrap gap-1.5">
              {QUICK_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => void handleSend(prompt)}
                  className="px-2.5 py-1 rounded-lg border border-white/10 bg-white/[0.04] hover:border-amber-400/50 text-[11px] text-amber-100/80 hover:text-white cursor-pointer transition-colors"
                >
                  {prompt}
                </button>
              ))}
            </div>
          )}

          {/* Input Bar */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleSend();
            }}
            className="flex items-center gap-2 p-3 border-t border-white/10 bg-black/30"
          >
            <button
              type="button"
              onClick={() => (listening ? stopListening() : startListening())}
              title={listening ? 'Остановить запись' : 'Голосовой ввод'}
              aria-label={listening ? 'Остановить голосовой ввод' : 'Запустить голосовой ввод'}
              className={`p-2.5 rounded-xl border cursor-pointer shrink-0 transition-colors ${
                listening
                  ? 'bg-sky-500/25 border-sky-400 text-sky-200'
                  : 'border-white/15 bg-white/[0.05] text-amber-100 hover:border-amber-400/60'
              }`}
            >
              {listening ? <MicOff size={17} aria-hidden="true" /> : <Mic size={17} aria-hidden="true" />}
            </button>

            <input
              ref={inputRef}
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Команда, диктовка в заметки или расчёт питания…"
              disabled={sending}
              className="flex-1 min-w-0 rounded-xl border border-white/15 bg-white/[0.05] px-3.5 py-2.5 text-sm text-white placeholder:text-amber-100/40 focus:outline-none focus:border-amber-400"
            />

            <button
              type="submit"
              disabled={!input.trim() || sending}
              aria-label="Отправить сообщение"
              className="p-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-40 disabled:cursor-not-allowed text-[#120E0A] font-bold cursor-pointer shrink-0"
            >
              <Send size={17} aria-hidden="true" />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
