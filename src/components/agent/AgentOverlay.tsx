import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Loader2,
  Mic,
  MicOff,
  Send,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  PERMISSION_LABELS,
  type AgentConfig,
  type AgentMood,
  type AgentPermissionCategory,
} from '../../agent/agentConfig';
import {
  sendAgentMessage,
  type AgentChatMessage,
} from '../../agent/agentService';
import {
  buildSiteContextSnapshot,
  executeAgentAction,
  type AgentAction,
  type AgentActionHandlers,
} from '../../agent/siteActions';
import {
  isSttSupported,
  speakText,
  startSpeechRecognition,
  stopSpeaking,
  type SttController,
} from '../../agent/speechService';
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
  'Сводка здоровья за сегодня',
  'Открой Едамер и запиши +500 мл воды',
  'Открой AI-аудит лица',
  'Включи тёмную тему',
];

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
        ? `Привет${config.userName ? `, ${config.userName}` : ''}! Я рядом. Скажи или напиши, что открыть, записать воду/еду или сделать заметку.`
        : `Привет${config.userName ? `, ${config.userName}` : ''}! Знаю весь NetGuard — помогу записать воду, открыть Едамер, создать заметку или подсказать по дню.`,
      createdAt: Date.now(),
    },
  ]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [statusText, setStatusText] = useState('');
  const [listening, setListening] = useState(false);
  const [interimText, setInterimText] = useState('');
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [speaking, setSpeaking] = useState(false);
  const [mood, setMood] = useState<AgentMood>('idle');

  const sttRef = useRef<SttController | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const lastAutoListen = useRef(0);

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
  }, [messages, sending, interimText]);

  useEffect(() => {
    if (!open) {
      sttRef.current?.abort();
      sttRef.current = null;
      setListening(false);
      stopSpeaking();
      setSpeaking(false);
      return;
    }
    const id = window.setTimeout(() => inputRef.current?.focus({ preventScroll: true }), 80);
    return () => window.clearTimeout(id);
  }, [open]);

  const stopListening = useCallback(() => {
    sttRef.current?.stop();
    sttRef.current = null;
    setListening(false);
  }, []);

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

  const speakReply = useCallback(
    (text: string) => {
      if (!config.autoSpeak || config.ttsMuted) return;
      speakText(text, {
        gender: config.voiceGender,
        voiceUri: config.voiceUri,
        pitch: config.voicePitch,
        rate: config.voiceRate,
        onStart: () => setSpeaking(true),
        onEnd: () => setSpeaking(false),
      });
    },
    [config.autoSpeak, config.ttsMuted, config.voiceGender, config.voicePitch, config.voiceRate, config.voiceUri],
  );

  const handleSend = useCallback(
    async (rawText?: string) => {
      const text = (rawText ?? input).trim();
      if (!text || sending) return;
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
      const nextHistory = [...messages, userMsg];
      setMessages(nextHistory);
      setSending(true);
      setStatusText('Думаю…');

      const controller = new AbortController();
      abortRef.current = controller;

      try {
        const snapshot = await buildSiteContextSnapshot({
          section: currentSection,
          healthState: handlers.getHealthState(),
          theme,
          darkMode,
          soundEnabled,
        });

        const res = await sendAgentMessage({
          message: text,
          history: nextHistory,
          config,
          siteContext: snapshot,
          signal: controller.signal,
          onStatus: (stage, elapsedMs) => {
            const sec = (elapsedMs / 1000).toFixed(0);
            setStatusText(stage === 'responding' ? `Формирую ответ… ${sec}с` : `Анализирую запрос… ${sec}с`);
          },
        });

        // Apply client-side permission policy strictly
        const evaluatedActions: AgentAction[] = res.actions.map((action) => {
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
        });

        const assistantMsgId = crypto.randomUUID();
        const assistantMsg: AgentChatMessage = {
          id: assistantMsgId,
          role: 'assistant',
          text: res.reply,
          mood: res.mood,
          actions: evaluatedActions,
          createdAt: Date.now(),
        };

        setMessages((prev) => [...prev, assistantMsg]);
        setMood(res.mood);
        speakReply(res.reply);

        // Auto-execute allowed actions immediately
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
        setStatusText('');
        abortRef.current = null;
      }
    },
    [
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
  }, [handleSend, stopListening]);

  // Trigger auto-listen when opened via long-press with autoListenOnHold enabled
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
        className={`relative w-full ${showFullPortrait ? 'max-w-4xl' : 'max-w-xl'} h-[min(86vh,680px)] rounded-2xl border bg-[#120E0A]/95 dark:bg-[#0B0907]/95 text-amber-50 shadow-2xl overflow-hidden flex flex-col md:flex-row`}
        style={{
          borderColor: `${config.accentColor}66`,
          boxShadow: `0 0 48px -12px ${config.accentColor}66`,
        }}
      >
        {/* Full Portrait Side Panel */}
        {showFullPortrait && (
          <aside className="hidden md:flex md:w-[270px] shrink-0 flex-col items-center justify-between p-5 border-r border-white/10 bg-gradient-to-b from-white/[0.04] to-transparent">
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
                    ? 'Думаю над ответом…'
                    : effectiveMood === 'talking'
                      ? 'Говорю…'
                      : effectiveMood === 'caring'
                        ? 'Забочусь о тебе'
                        : 'На связи · NetGuard'}
              </div>
              <div className="text-[10px] text-amber-200/50">
                Голос: {config.voiceGender === 'male' ? 'Мужской' : 'Женский'}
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
                  {listening ? 'Слушаю микрофон…' : sending ? statusText : 'Знаю весь сайт · Alt+Space'}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                title={config.ttsMuted ? 'Включить озвучку' : 'Выключить озвучку'}
                aria-label={config.ttsMuted ? 'Включить озвучку' : 'Выключить озвучку'}
                onClick={() => {
                  const next = !config.ttsMuted;
                  if (next) stopSpeaking();
                  onUpdateConfig((prev) => ({ ...prev, ttsMuted: next }));
                }}
                className="p-2 rounded-lg border border-white/10 text-amber-100/80 hover:text-white hover:bg-white/[0.06] cursor-pointer"
              >
                {config.ttsMuted ? <VolumeX size={15} aria-hidden="true" /> : <Volume2 size={15} aria-hidden="true" />}
              </button>
              <button
                type="button"
                title="Очистить диалог"
                aria-label="Очистить диалог"
                onClick={() => {
                  stopSpeaking();
                  setMessages((prev) => prev.slice(0, 1));
                }}
                className="p-2 rounded-lg border border-white/10 text-amber-100/80 hover:text-white hover:bg-white/[0.06] cursor-pointer"
              >
                <Trash2 size={15} aria-hidden="true" />
              </button>
              <button
                type="button"
                title="Настроить агента и голос"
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
              return (
                <div key={msg.id} className={`flex flex-col gap-2 ${isUser ? 'items-end' : 'items-start'}`}>
                  <div
                    className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-wrap ${
                      isUser
                        ? 'bg-amber-500/20 border border-amber-400/40 text-amber-50 rounded-br-sm'
                        : 'bg-white/[0.05] border border-white/10 text-amber-50/95 rounded-bl-sm'
                    }`}
                  >
                    {msg.text}
                  </div>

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
                                  onClick={() => updateActionState(msg.id, act.id, { status: 'denied', resultText: 'Отменено пользователем.' })}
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
              <div className="flex items-center gap-2.5 text-xs text-amber-200/80 font-mono">
                <Loader2 size={15} className="animate-spin shrink-0" aria-hidden="true" />
                <span>{statusText || 'Думаю…'}</span>
                <button
                  type="button"
                  onClick={() => abortRef.current?.abort()}
                  className="text-rose-300 hover:underline cursor-pointer ml-1"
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
              placeholder="Спроси или дай команду (например: запиши +500 мл воды)…"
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
