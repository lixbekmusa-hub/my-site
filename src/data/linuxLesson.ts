export interface LinuxCommand {
  id: string;
  section: 'files' | 'proc_net' | 'ssh_sys' | 'bash';
  title: string;
  command: string;
  whatItDoes: string;
  expectedOutput: string;
  tip: string;
}

export interface LinuxMistake {
  id: string;
  symptom: string;
  cause: string;
  howToFind: string;
  fix: string;
}

export interface LinuxQuizQuestion {
  id: number;
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

export interface LinuxSource {
  title: string;
  url: string;
  domain: string;
  status: string;
}

export const LINUX_LESSON_META = {
  id: 'lesson-linux-sysadmin',
  number: '03',
  title: 'Linux и сисадминство: терминал, права, сеть, SSH, службы и bash',
  category: 'Linux' as const,
  level: 'С нуля' as const,
  duration: '30–35 мин',
  objective: 'На учебной машине найдите текущий каталог, прочитайте права файла и отличите прослушивающий сокет от запущенной службы.',
  summary:
    'Практическая база администратора: навигация и права доступа (rwx), процессы и открытые порты, вход по SSH-ключам, управление службами systemd, чтение логов journalctl и свой первый безопасный bash-скрипт.',
  tags: ['Linux', 'chmod', 'ps', 'ss', 'SSH', 'systemd', 'journalctl', 'Bash'],
};

export const LINUX_COMMANDS: LinuxCommand[] = [
  {
    id: 'lin-files',
    section: 'files',
    title: 'Терминал, файлы и права доступа (rwx)',
    command: `pwd && ls -la /opt/netguard
mkdir -p /opt/netguard/logs
chmod 750 /opt/netguard/logs
chown -R netadmin:netadmin /opt/netguard`,
    whatItDoes:
      'Показывает текущую папку, список файлов с правами и владельцами, создаёт каталог и задаёт права 750 (владелец: чтение/запись/вход, группа: чтение/вход, остальные: нет доступа).',
    expectedOutput: `/opt/netguard
drwxr-x--- 2 netadmin netadmin 4096 Dec 23 10:15 logs
-rw-r----- 1 netadmin netadmin  412 Dec 23 10:12 config.json`,
    tip: 'Цифры прав: r (чтение) = 4, w (запись) = 2, x (выполнение/вход в папку) = 1. 750 = 7(rwx) 5(r-x) 0(---).',
  },
  {
    id: 'lin-proc-net',
    section: 'proc_net',
    title: 'Процессы, память и открытые сетевые порты',
    command: `ps aux | grep python
ip -4 addr show
ss -tulpn`,
    whatItDoes:
      'ps aux ищет запущенные процессы, ip -4 addr show выводит IP-адреса интерфейсов, а ss -tulpn показывает все слушающие TCP/UDP-порты и какие программы их заняли.',
    expectedOutput: `Netid State  Recv-Q Send-Q Local Address:Port Peer Address:Port Process
tcp   LISTEN 0      128        127.0.0.1:8765      0.0.0.0:*    users:(("python3",pid=1422,fd=3))
tcp   LISTEN 0      128          0.0.0.0:22        0.0.0.0:*    users:(("sshd",pid=811,fd=3))`,
    tip: 'ss заменил устаревший netstat. Ключи: -t (TCP), -u (UDP), -l (слушающие), -p (процесс), -n (числа вместо имён).',
  },
  {
    id: 'lin-ssh',
    section: 'ssh_sys',
    title: 'Безопасный вход по SSH-ключам (без пароля)',
    command: `ssh-keygen -t ed25519 -C "student@lab"
ssh-copy-id netadmin@192.168.10.20
ssh netadmin@192.168.10.20`,
    whatItDoes:
      'Генерирует пару ключей ed25519 (приватный остаётся у вас, публичный копируется на сервер в ~/.ssh/authorized_keys) и проверяет вход без ввода пароля.',
    expectedOutput: `Generating public/private ed25519 key pair.
Your identification has been saved in /home/student/.ssh/id_ed25519
Your public key has been saved in /home/student/.ssh/id_ed25519.pub
Number of key(s) added: 1`,
    tip: 'Права на ~/.ssh должны быть 700, а на authorized_keys — 600, иначе SSH откажется использовать ключ. После проверки ключа в /etc/ssh/sshd_config отключают PasswordAuthentication no и PermitRootLogin no.',
  },
  {
    id: 'lin-systemd',
    section: 'ssh_sys',
    title: 'Службы systemd и чтение логов journalctl',
    command: `sudo systemctl status ssh --no-pager
sudo systemctl restart ssh
sudo journalctl -u ssh -n 20 --no-pager`,
    whatItDoes:
      'Показывает состояние службы (active/running или failed), перезапускает её и выводит последние 20 строк журнала именно этого сервиса.',
    expectedOutput: `● ssh.service - OpenBSD Secure Shell server
     Loaded: loaded (/lib/systemd/system/ssh.service; enabled)
     Active: active (running) since Mon 2026-12-23 09:00:12 UTC; 1h 12min ago
Dec 23 10:11:04 lab-srv sshd[2041]: Accepted publickey for netadmin from 192.168.10.10`,
    tip: 'Добавьте флаг -f (journalctl -u netguard -f), чтобы следить за новыми логами в реальном времени (выход — Ctrl+C).',
  },
  {
    id: 'lin-bash',
    section: 'bash',
    title: 'Безопасный bash-скрипт проверки сети и службы',
    command: `cat << 'EOF' > check_server.sh
#!/usr/bin/env bash
set -euo pipefail

SERVICE="ssh"
echo "=== Дата: $(date -u '+%Y-%m-%d %H:%M:%S UTC') ==="
echo "IP-адреса:"
ip -4 -brief addr

if systemctl is-active --quiet "$SERVICE"; then
  echo "OK: служба $SERVICE работает"
else
  echo "ALERT: служба $SERVICE остановлена!" >&2
  exit 1
fi
EOF
chmod +x check_server.sh && ./check_server.sh`,
    whatItDoes:
      'Создаёт готовый скрипт с защитным заголовком set -euo pipefail, выводит текущие IP-адреса и проверяет активность службы ssh, возвращая код 1 при сбое.',
    expectedOutput: `=== Дата: 2026-12-23 10:18:40 UTC ===
IP-адреса:
lo               UNKNOWN        127.0.0.1/8
eth0             UP             192.168.10.20/24
OK: служба ssh работает`,
    tip: 'Всегда начинайте скрипты с set -euo pipefail: -e остановит скрипт при ошибке, -u поймает опечатку в имени переменной, -o pipefail не скроет сбой в конвейере (|).',
  },
];

export const LINUX_MISTAKES: LinuxMistake[] = [
  {
    id: 'lin-m1',
    symptom: 'bash: ./script.sh: Permission denied — скрипт не запускается.',
    cause: 'У файла нет бита исполнения (+x).',
    howToFind: 'Выполните ls -l script.sh — в начале строки не будет буквы x (например, -rw-r--r--).',
    fix: 'Выдайте право на запуск: chmod +x script.sh (или chmod 750 script.sh для безопасности).',
  },
  {
    id: 'lin-m2',
    symptom: 'SSH всё равно спрашивает пароль, хотя вы скопировали публичный ключ.',
    cause: 'Слишком широкие права на ~/.ssh (например, 777 или 775) или на authorized_keys.',
    howToFind: 'Подключитесь с подробным выводом: ssh -v user@host и проверьте журнал journalctl -u ssh.',
    fix: 'Выставьте строгие права: chmod 700 ~/.ssh && chmod 600 ~/.ssh/authorized_keys.',
  },
  {
    id: 'lin-m3',
    symptom: 'Служба в systemd падает сразу после старта (status: failed).',
    cause: 'Опечатка в пути к файлу, неверные права пользователя службы или порт уже занят другим процессом.',
    howToFind: 'Посмотрите последние логи: sudo journalctl -u <имя_службы> -n 40 --no-pager и проверьте порты через ss -tulpn.',
    fix: 'Исправьте путь/права/порт, выполните sudo systemctl daemon-reload и sudo systemctl restart <имя_службы>.',
  },
  {
    id: 'lin-m4',
    symptom: 'Скрипт отработал «успешно», хотя команда внутри конвейера (cmd1 | cmd2) упала.',
    cause: 'В bash по умолчанию код возврата конвейера берётся только от последней команды.',
    howToFind: 'Убедитесь, что в начале скрипта нет set -euo pipefail.',
    fix: 'Добавляйте set -euo pipefail в первую строку после #!/usr/bin/env bash и всегда берите переменные в двойные кавычки: "$VAR".',
  },
];

export const LINUX_LAB = {
  title: 'Диагностический скрипт и подготовка Linux-сервера',
  goal: 'На учебном сервере Ubuntu/Debian (VM или контейнер) создать каталог с правильными правами, настроить вход по SSH-ключу, проверить открытые порты и написать bash-скрипт отчёта о состоянии сервера.',
  topology: [
    'Локальный ПК (клиент): генерация пары ключей ed25519',
    'Учебная VM Ubuntu/Debian (192.168.10.20): пользователь netadmin',
    'Службы для проверки: ssh (22/TCP) и локальная папка /opt/lab-monitor',
  ],
  tasks: [
    'Сгенерируйте SSH-ключ ed25519 и скопируйте его на VM командой ssh-copy-id.',
    'Проверьте права на ~/.ssh (700) и ~/.ssh/authorized_keys (600).',
    'Создайте папку /opt/lab-monitor с правами 750 и владельцем netadmin.',
    'С помощью ss -tulpn запишите, какие TCP-порты слушают все интерфейсы (0.0.0.0).',
    'Напишите bash-скрипт server_audit.sh с set -euo pipefail, который сохраняет дату, IP, свободное место (df -h) и статус службы ssh в /opt/lab-monitor/audit.log.',
  ],
  solutionBash: `#!/usr/bin/env bash
set -euo pipefail

OUT_DIR="/opt/lab-monitor"
LOG_FILE="$OUT_DIR/audit.log"

mkdir -p "$OUT_DIR"
chmod 750 "$OUT_DIR"

{
  echo "=== Аудит сервера: $(date -u '+%Y-%m-%d %H:%M:%S UTC') ==="
  echo "[IP]"
  ip -4 -brief addr
  echo "[Диск]"
  df -h /
  echo "[Открытые TCP-порты]"
  ss -tln
  echo "[Служба SSH]"
  if systemctl is-active --quiet ssh; then
    echo "ssh: active"
  else
    echo "ssh: NOT active"
  fi
  echo ""
} >> "$LOG_FILE"

echo "Отчёт дописан в $LOG_FILE"`,
  verifyNote:
    'Выполните chmod 750 server_audit.sh && ./server_audit.sh, затем посмотрите результат командой tail -n 25 /opt/lab-monitor/audit.log. Попробуйте добавить запуск раз в час через cron или systemd timer!',
};

export const LINUX_QUIZ: LinuxQuizQuestion[] = [
  {
    id: 1,
    question: 'Что означают права chmod 750 для каталога?',
    options: [
      'Все пользователи могут удалять и менять файлы внутри',
      'Владелец: rwx (7), группа: r-x (5), остальные: нет доступа (0)',
      'Файл автоматически шифруется паролем администратора',
    ],
    correctIndex: 1,
    explanation:
      'Каждая цифра — сумма r(4)+w(2)+x(1): 7 = rwx (владелец), 5 = r-x (группа), 0 = --- (остальные).',
  },
  {
    id: 2,
    question: 'Какая команда покажет, какие TCP-порты открыты на сервере и какая программа их слушает?',
    options: [
      'ls -la /etc',
      'ss -tulpn',
      'mkdir -p /var/log',
    ],
    correctIndex: 1,
    explanation:
      'ss -tulpn выводит слушающие TCP/UDP-сокеты (-t -u -l), числовые порты (-n) и процесс (-p, обычно с sudo).',
  },
  {
    id: 3,
    question: 'Какие права должны быть на папке ~/.ssh и файле ~/.ssh/authorized_keys, чтобы SSH принял ключ?',
    options: [
      '777 и 666',
      '700 и 600',
      '444 и 444',
    ],
    correctIndex: 1,
    explanation:
      'OpenSSH проверяет, что чужие пользователи не могут изменить ваш authorized_keys. Поэтому папка — 700 (только владелец), файл — 600.',
  },
  {
    id: 4,
    question: 'Какой командой посмотреть последние 50 строк логов конкретной службы netguard в systemd?',
    options: [
      'sudo journalctl -u netguard -n 50 --no-pager',
      'systemctl disable netguard',
      'cat /proc/net/arp',
    ],
    correctIndex: 0,
    explanation:
      'Флаг -u фильтрует журнал по unit-файлу службы, -n 50 ограничивает количество последних строк.',
  },
  {
    id: 5,
    question: 'Зачем в начале bash-скрипта писать set -euo pipefail?',
    options: [
      'Чтобы скрипт автоматически отправлял отчёт на GitHub',
      'Чтобы скрипт сразу останавливался при ошибке команды, неизвестной переменной или сбое в конвейере',
      'Чтобы ускорить чтение файлов в 10 раз',
    ],
    correctIndex: 1,
    explanation:
      'Этот режим защищает от «тихих» сбоев, когда ошибка в середине скрипта остаётся незамеченной и последующие команды портят данные.',
  },
];

export const LINUX_SOURCES: LinuxSource[] = [
  {
    title: 'ArchWiki — systemd, Permissions, OpenSSH',
    url: 'https://wiki.archlinux.org/',
    domain: 'wiki.archlinux.org',
    status: 'Публичный справочник — проверены права для SSH, ключи journalctl и базовые практики systemd.',
  },
  {
    title: 'Linux Journey — интерактивные разделы по Linux',
    url: 'https://linuxjourney.com/',
    domain: 'linuxjourney.com',
    status: 'Открытый учебный сайт — рекомендован для закрепления базовых команд.',
  },
  {
    title: 'LinuxCommand.org — руководство по командной строке и bash',
    url: 'https://linuxcommand.org/',
    domain: 'linuxcommand.org',
    status: 'Открытая книга — рекомендована для углубления в bash-скрипты и права доступа.',
  },
  {
    title: 'explainshell.com — визуальный разбор флагов команд',
    url: 'https://explainshell.com/',
    domain: 'explainshell.com',
    status: 'Открытая утилита — удобно вставлять команды вроде ss -tulpn и читать описание каждого ключа.',
  },
];
