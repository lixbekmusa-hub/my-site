export interface CybersecCommand {
  id: string;
  title: string;
  command: string;
  whatItDoes: string;
  expectedOutput: string;
  tip: string;
}

export interface CybersecMistake {
  id: string;
  symptom: string;
  cause: string;
  howToFind: string;
  fix: string;
}

export interface CybersecQuizQuestion {
  id: number;
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

export interface CybersecSource {
  title: string;
  url: string;
  domain: string;
  status: string;
}

export interface CybersecConceptCard {
  title: string;
  subtitle: string;
  body: string;
  defense: string;
}

export type CybersecVariant = 'basics' | 'attacks' | 'analysis';

export interface CybersecLessonContent {
  meta: {
    id: string;
    number: string;
    title: string;
    category: 'Безопасность';
    level: 'С нуля' | 'Средний';
    duration: string;
    summary: string;
    tags: string[];
  };
  safetyBanner: string;
  plainIntro: string[];
  analogyTitle: string;
  analogyText: string;
  conceptsTitle: string;
  concepts: CybersecConceptCard[];
  commands: CybersecCommand[];
  mistakes: CybersecMistake[];
  lab: {
    title: string;
    scenario: string;
    steps: string[];
    solutionTitle: string;
    solutionCommands: string;
    solutionNotes: string;
  };
  quiz: CybersecQuizQuestion[];
  sources: CybersecSource[];
}

export const CYBERSEC_BASICS_META = {
  id: 'lesson-cybersec-basics',
  number: '01',
  title: 'Основы кибербезопасности: CIA, наименьшие привилегии и защита стенда',
  category: 'Безопасность' as const,
  level: 'С нуля' as const,
  duration: '20–25 мин',
  summary:
    'Триада конфиденциальности, целостности и доступности (CIA), принцип эшелонированной обороны, базовое укрепление учебного Linux-сервера: firewall UFW, закрытие лишних портов и защита SSH.',
  tags: ['CIA', 'Defense in Depth', 'UFW', 'SSH', 'Hardening', 'Blue Team'],
};

export const CYBERSEC_ATTACKS_META = {
  id: 'lesson-cybersec-attacks',
  number: '02',
  title: 'Виды атак и защита от них (OWASP Top 10 и MITRE ATT&CK)',
  category: 'Безопасность' as const,
  level: 'Средний' as const,
  duration: '25–30 мин',
  summary:
    'Разбор частых угроз на уровне принципов (только в учебных стендах): перебор паролей, инъекции, XSS, фишинг, перехват трафика и DoS — и конкретная защита от каждой.',
  tags: ['OWASP Top 10', 'MITRE ATT&CK', 'SQLi', 'XSS', 'Brute Force', 'Защита'],
};

export const CYBERSEC_ANALYSIS_META = {
  id: 'lesson-cybersec-analysis',
  number: '03',
  title: 'Анализ трафика и логов: первые шаги Blue Team',
  category: 'Безопасность' as const,
  level: 'Средний' as const,
  duration: '25–30 мин',
  summary:
    'Как защитник находит инциденты: фильтрация журналов auth.log и Nginx, поиск аномалий в попытках входа, захват заголовков пакетов tcpdump/tshark в локальной лаборатории и чек-лист разбора.',
  tags: ['Blue Team', 'tcpdump', 'tshark', 'auth.log', 'SOC', 'Триаж'],
};

export const CYBERSEC_LESSONS: Record<CybersecVariant, CybersecLessonContent> = {
  basics: {
    meta: CYBERSEC_BASICS_META,
    safetyBanner:
      'Урок посвящён защите собственных систем и учебных виртуальных машин. Все команды проверяйте только на личном стенде или в разрешённых песочницах.',
    plainIntro: [
      'Кибербезопасность — это не «взлом как в кино», а умение сделать так, чтобы данные не утекли, не были тайно изменены и всегда работали для нужных людей.',
      'В основе всей отрасли лежит триада CIA (Confidentiality, Integrity, Availability). Если вы закрыли сервер так надёжно, что на него не может зайти даже владелец, — это нарушение доступности, а не хорошая защита.',
      'Профессионалы строят защиту слоями (Defense in Depth): даже если злоумышленник обойдёт один барьер, его остановят следующий экран, ограниченные права пользователя и сигнал в логах.',
    ],
    analogyTitle: 'Пример из жизни: защищённая квартира',
    analogyText:
      'Входная дверь с замком — это firewall. Домофон с проверкой лица — аутентификация (SSH-ключ + MFA). Сейф внутри комнаты — шифрование данных. А сигнализация и камера у двери — журналы событий и оповещения (как Telegram-алерт в NetGuard).',
    conceptsTitle: 'Ключевые опоры защиты',
    concepts: [
      {
        title: 'Confidentiality (Конфиденциальность)',
        subtitle: 'Данные читает только тот, кому положено',
        body: 'Секреты (пароли, токены, базы) не лежат в открытом виде и не передаются по незашифрованным каналам.',
        defense: 'TLS/HTTPS, SSH-ключи, шифрование дисков, .env вне Git.',
      },
      {
        title: 'Integrity (Целостность)',
        subtitle: 'Никто не подменил файлы и пакеты',
        body: 'Важно знать, что конфигурация, логи и скачанные пакеты не были изменены посторонним.',
        defense: 'Контрольные суммы SHA-256, подписи коммитов/образов, права rwx.',
      },
      {
        title: 'Availability (Доступность)',
        subtitle: 'Сервис работает, когда он нужен',
        body: 'Защита от сбоев, перегрузки и вирусов-шифровальщиков, которые парализуют работу офиса.',
        defense: 'Резервные копии по правилу 3-2-1, мониторинг, ограничение запросов.',
      },
      {
        title: 'Least Privilege (Минимум прав)',
        subtitle: 'Каждому — только необходимое',
        body: 'Если веб-сервер или скрипт мониторинга запущен от root, любая ошибка в нём отдаёт всю машину.',
        defense: 'Отдельные сервисные учётные записи, sudo по списку команд.',
      },
    ],
    commands: [
      {
        id: 'sec-b-ports',
        title: 'Инвентаризация открытых портов на учебном хосте',
        command: `ss -tulpn
sudo systemctl list-units --type=service --state=running`,
        whatItDoes:
          'Показывает, какие сетевые порты реально слушают соединения и какие службы сейчас запущены. Всё лишнее увеличивает поверхность атаки.',
        expectedOutput: `Netid State  Local Address:Port Process
tcp   LISTEN 127.0.0.1:8765     users:(("python3",pid=1422,fd=3))
tcp   LISTEN 0.0.0.0:22         users:(("sshd",pid=811,fd=3))`,
        tip: 'Сервис, слушающий 127.0.0.1, доступен только с самой машины — это намного безопаснее, чем 0.0.0.0.',
      },
      {
        id: 'sec-b-ufw',
        title: 'Включение firewall UFW по принципу default deny',
        command: `sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow from 192.168.10.0/24 to any port 22 proto tcp
sudo ufw enable
sudo ufw status verbose`,
        whatItDoes:
          'Запрещает все входящие подключения по умолчанию и открывает SSH (22/TCP) только для вашей доверенной лабораторной подсети.',
        expectedOutput: `Status: active
Default: deny (incoming), allow (outgoing), disabled (routed)

To                         Action      From
--                         ------      ----
22/tcp                     ALLOW IN    192.168.10.0/24`,
        tip: 'ВСЕГДА добавляйте разрешающее правило для SSH до выполнения ufw enable, иначе можно отрезать себе доступ к удалённому серверу.',
      },
      {
        id: 'sec-b-updates',
        title: 'Проверка обновлений безопасности и прав на секреты',
        command: `sudo apt update && apt list --upgradable
chmod 600 ~/.ssh/id_ed25519
chmod 600 /opt/netguard/.env`,
        whatItDoes:
          'Показывает устаревшие пакеты (частый источник уязвимостей) и ограничивает чтение приватного SSH-ключа и файла с токенами только владельцем.',
        expectedOutput: `-rw------- 1 netadmin netadmin 411 Dec 23 11:02 /home/netadmin/.ssh/id_ed25519
-rw------- 1 netadmin netadmin 128 Dec 23 11:04 /opt/netguard/.env`,
        tip: 'Права 600 означают: читать и писать может только владелец; группа и остальные пользователи не видят файл вообще.',
      },
      {
        id: 'sec-b-ssh-audit',
        title: 'Проверка конфигурации SSH-сервера перед перезапуском',
        command: `sudo sshd -t
sudo sshd -T | grep -E 'permitrootlogin|passwordauthentication|pubkeyauthentication'`,
        whatItDoes:
          'sshd -t проверяет синтаксис настроек без перезапуска, а sshd -T выводит реально действующие параметры входа.',
        expectedOutput: `permitrootlogin no
passwordauthentication no
pubkeyauthentication yes`,
        tip: 'Отключайте вход по паролю только после того, как проверили вход по SSH-ключу в отдельной второй вкладке терминала.',
      },
    ],
    mistakes: [
      {
        id: 'sec-bm-1',
        symptom: 'После включения UFW пропало соединение по SSH.',
        cause: 'Правило allow 22/tcp не было добавлено до ufw enable, либо указана неверная подсеть источника.',
        howToFind: 'Зайдите через локальную консоль виртуальной машины и выполните sudo ufw status numbered.',
        fix: 'Добавьте корректную подсеть (sudo ufw allow from <ваша_подсеть> to any port 22 proto tcp) или временно откатите sudo ufw disable.',
      },
      {
        id: 'sec-bm-2',
        symptom: 'Токены Telegram-бота или пароли БД оказались в публичном GitHub-репозитории.',
        cause: 'Файл .env не был добавлен в .gitignore до git add .',
        howToFind: 'Проверьте git status и git ls-files | grep env.',
        fix: 'Немедленно отзовите и перевыпустите токен (одного удаления файла мало — он остался в истории Git!), затем добавьте .env в .gitignore.',
      },
      {
        id: 'sec-bm-3',
        symptom: 'Сервис для тестов случайно открыт на 0.0.0.0 и доступен всем в сети.',
        cause: 'В коде приложения или настройках базы указан адрес прослушивания 0.0.0.0 вместо 127.0.0.1.',
        howToFind: 'Выполните ss -tulpn и проверьте столбец Local Address:Port.',
        fix: 'Перепривяжите внутренний сервис на 127.0.0.1 и дополнительно закройте порт на UFW.',
      },
    ],
    lab: {
      title: 'Лабораторное задание: базовый харденинг учебного Linux-сервера',
      scenario:
        'У вас есть свежая учебная ВМ Ubuntu Server (подсеть 192.168.56.0/24). На ней запущен SSH и учебный скрипт NetGuard. Нужен базовый слой защиты без потери доступа.',
      steps: [
        'Проверьте все слушающие порты командой ss -tulpn.',
        'Настройте UFW: запретите все входящие, разрешите исходящие и доступ на 22/TCP только из 192.168.56.0/24.',
        'Ограничьте права на файл .env до 600, чтобы его не могли прочитать другие пользователи.',
        'Проверьте, что в действующем конфиге SSH запрещён вход root и включена аутентификация по ключам.',
      ],
      solutionTitle: 'Эталонный набор команд (проверять только в своей ВМ)',
      solutionCommands: `ss -tulpn
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow from 192.168.56.0/24 to any port 22 proto tcp
sudo ufw enable
sudo ufw status verbose
chmod 600 /opt/netguard/.env
sudo sshd -T | grep -E 'permitrootlogin|pubkeyauthentication'`,
      solutionNotes:
        'В конце убедитесь, что новое SSH-подключение с хостовой машины открывается без ошибок, прежде чем закрывать старую сессию.',
    },
    quiz: [
      {
        id: 1,
        question: 'Какую сторону триады CIA нарушает программа-шифровальщик, блокирующая работу офисных компьютеров?',
        options: [
          'Только целостность данных',
          'В первую очередь доступность (Availability), а при утечке копий — и конфиденциальность',
          'Никакую, если у компании есть сайт',
          'Только скорость DNS-сервера',
        ],
        correctIndex: 1,
        explanation:
          'Шифровальщик лишает организацию доступа к системам (Availability), а современные группы часто ещё и крадут данные перед шифрованием (Confidentiality).',
      },
      {
        id: 2,
        question: 'Почему локальную панель управления лучше привязывать к 127.0.0.1, а не к 0.0.0.0?',
        options: [
          'Так быстрее работает процессор',
          '127.0.0.1 принимает подключения только с самой машины, не выставляя сервис в сеть',
          'На 0.0.0.0 не работает протокол TCP',
          'Это автоматически шифрует трафик',
        ],
        correctIndex: 1,
        explanation:
          'Адрес 0.0.0.0 слушает все сетевые интерфейсы, а loopback 127.0.0.1 изолирует сервис внутри локального хоста.',
      },
      {
        id: 3,
        question: 'Что нужно сделать в первую очередь, если API-токен случайно попал в публичный Git-репозиторий?',
        options: [
          'Просто удалить строку в следующем коммите',
          'Переименовать файл .env',
          'Немедленно отозвать и перевыпустить токен, затем убрать секрет из кода и добавить .env в .gitignore',
          'Поменять имя ветки на main',
        ],
        correctIndex: 2,
        explanation:
          'Любой старый коммит навсегда виден в истории и кэшах сканеров. Токен считается скомпрометированным и подлежит немедленному отзыву.',
      },
    ],
    sources: [
      {
        title: 'TryHackMe — Pre Security / Intro to Cyber Security',
        url: 'https://tryhackme.com/',
        domain: 'tryhackme.com',
        status: 'Часть комнат бесплатная; требуется регистрация (остальные — по подписке).',
      },
      {
        title: 'OverTheWire: Bandit',
        url: 'https://overthewire.org/wargames/bandit/',
        domain: 'overthewire.org',
        status: 'Бесплатные учебные уровни в терминале по SSH.',
      },
      {
        title: 'OWASP Cheat Sheet Series',
        url: 'https://cheatsheetseries.owasp.org/',
        domain: 'cheatsheetseries.owasp.org',
        status: 'Открытый справочник практических рекомендаций по защите.',
      },
    ],
  },

  attacks: {
    meta: CYBERSEC_ATTACKS_META,
    safetyBanner:
      'Ниже приведены только принципы угроз и способы защиты. Не проверяйте уязвимости на чужих сайтах или сетях без письменного разрешения — для практики используйте локальные стенды и платформы вроде PortSwigger или TryHackMe.',
    plainIntro: [
      'Чтобы защищать систему, нужно понимать, как её обычно ломают. Для этого в индустрии используют два открытых стандарта: OWASP Top 10:2021 (частые классы веб-уязвимостей) и матрицу MITRE ATT&CK (тактики и цели атакующего от разведки до воздействия).',
      'Обратите внимание: большинство реальных инцидентов начинается не с редких «0-day», а с простых ошибок — слабого пароля без MFA, забытого обновления, подстановки пользовательского ввода прямо в SQL-запрос или успешного фишингового письма.',
      'В каждом блоке ниже угроза сразу разобрана в паре с мерой защиты и признаком обнаружения.',
    ],
    analogyTitle: 'Пример из жизни: проверка билета на стадионе',
    analogyText:
      'Если охранник просто склеивает фразу «пустить » с тем, что написал посетитель на бумажке, хитрый гость допишет «и открыть склад». Так работает инъекция (OWASP A03:2021). Защита — использовать строгий шаблон (параметризованный запрос), где имя воспринимается только как текст, а не как приказ.',
    conceptsTitle: 'Частые классы угроз (OWASP Top 10:2021 & MITRE ATT&CK) и защита',
    concepts: [
      {
        title: 'Brute Force / Credential Access (TA0006)',
        subtitle: 'Перебор паролей к SSH, админкам и почте',
        body: 'Автоматические боты постоянно пробуют пары логин/пароль из словарей и старых утечек (credential stuffing).',
        defense: 'SSH-ключи вместо паролей, MFA, длинные уникальные пароли, Fail2ban и лимит попыток.',
      },
      {
        title: 'Injection: SQLi и OS Command (OWASP A03:2021)',
        subtitle: 'Ввод пользователя исполняется как команда',
        body: 'Возникает, когда строка из формы или параметра URL напрямую подклеивается к SQL-запросу или вызову оболочки.',
        defense: 'Параметризованные запросы (placeholder ?), ORM, запрет shell=True, строгая валидация.',
      },
      {
        title: 'Broken Access Control (OWASP A01:2021)',
        subtitle: 'Нарушение проверки прав на сервере',
        body: 'Пользователь меняет ID заказа или документа в URL и видит чужие данные, если сервер не проверяет владельца.',
        defense: 'Проверка прав (RBAC/владения) на сервере для каждого запроса и отказ по умолчанию.',
      },
      {
        title: 'XSS (входит в OWASP A03:2021)',
        subtitle: 'Выполнение чужого JS в браузере жертвы',
        body: 'Вредоносный скрипт сохраняется в комментарии или попадает в страницу без экранирования и крадёт сессию.',
        defense: 'Экранирование вывода (React делает это по умолчанию), CSP-заголовок, HttpOnly-куки.',
      },
      {
        title: 'Security Misconfiguration (OWASP A05:2021)',
        subtitle: 'Ошибки настроек и пароли по умолчанию',
        body: 'Оставленные стандартные логины на роутере, открытый отладочный режим, лишние порты и открытые бакеты.',
        defense: 'Смена паролей по умолчанию, чек-листы харденинга, регулярный аудит портов.',
      },
      {
        title: 'Phishing / Initial Access (TA0001) и DoS (TA0040)',
        subtitle: 'Обман пользователя и перегрузка ресурса',
        body: 'Поддельные письма ведут к краже учётных записей, а поток мусорных запросов исчерпывает каналы и память.',
        defense: 'Обучение команды, SPF/DKIM/DMARC, MFA; для DoS — CDN/WAF, rate limiting и таймауты.',
      },
    ],
    commands: [
      {
        id: 'sec-a-fail2ban',
        title: 'Защита SSH от перебора паролей с помощью Fail2ban',
        command: `sudo apt install -y fail2ban
sudo fail2ban-client status
sudo fail2ban-client status sshd`,
        whatItDoes:
          'Fail2ban читает логи SSH и временно блокирует IP-адреса, с которых слишком много неудачных попыток входа подряд.',
        expectedOutput: `Status for the jail: sshd
|- Filter
|  |- Currently failed:  2
|  |- Total failed:      19
\`- Actions
   |- Currently banned:  1
   |- Banned IP list:    192.168.56.105`,
        tip: 'Лучшая защита от brute force — всё равно отключить вход по паролю и оставить только SSH-ключи. Fail2ban снижает шум в логах.',
      },
      {
        id: 'sec-a-sqli-safe',
        title: 'Безопасный параметризованный запрос в Python (SQLite)',
        command: `python3 -c '
import sqlite3
conn = sqlite3.connect(":memory:")
conn.execute("CREATE TABLE users(name TEXT, role TEXT)")
conn.execute("INSERT INTO users VALUES (?, ?)", ("alice", "viewer"))
q = "alice"
print(conn.execute("SELECT name, role FROM users WHERE name = ?", (q,)).fetchall())
'`,
        whatItDoes:
          'Демонстрирует безопасную подстановку данных через ? — база данных гарантированно трактует аргумент q только как значение, а не часть SQL-команды.',
        expectedOutput: `[('alice', 'viewer')]`,
        tip: 'Точно так же работают NetGuard (database.py) и все надёжные веб-приложения. Никогда не используйте f-строки для сборки SQL.',
      },
      {
        id: 'sec-a-headers',
        title: 'Проверка защитных HTTP-заголовков на своём стенде',
        command: `curl -sI http://127.0.0.1:8765 | grep -iE 'content-security-policy|x-content-type-options|x-frame-options|strict-transport-security'`,
        whatItDoes:
          'Проверяет, отдаёт ли локальный веб-сервис заголовки, мешающие подмене типов файлов, встраиванию в чужой iframe (clickjacking) и XSS.',
        expectedOutput: `X-Content-Type-Options: nosniff
X-Frame-Options: DENY
Content-Security-Policy: default-src 'self'`,
        tip: 'Если заголовков нет, их легко добавить на уровне reverse-proxy (Nginx/Caddy) или прямо в приложении.',
      },
      {
        id: 'sec-a-updates-audit',
        title: 'Поиск известных уязвимостей в Python-зависимостях (A06:2021)',
        command: `python3 -m pip list --outdated
# При наличии пакета pip-audit:
# pip-audit -r requirements.txt`,
        whatItDoes:
          'Показывает устаревшие библиотеки проекта. OWASP A06:2021 напоминает, что один забытый пакет может открыть вход даже в идеально написанный код.',
        expectedOutput: `Package   Version Latest Type
requests  2.31.0  2.32.3 wheel`,
        tip: 'Регулярно обновляйте зависимости и включайте Dependabot на GitHub — это бесплатно и работает автоматически.',
      },
    ],
    mistakes: [
      {
        id: 'sec-am-1',
        symptom: 'Фильтр заменяет слово SELECT пустой строкой, но инъекция всё равно проходит.',
        cause: 'Попытка защититься «чёрным списком» символов вместо параметризации.',
        howToFind: 'Проверьте код запросов: ищите f"SELECT ...", конкатенацию через + или .format().',
        fix: 'Замените все динамические запросы на параметризованные (?, %s или ORM).',
      },
      {
        id: 'sec-am-2',
        symptom: 'Кнопка удаления скрыта во фронтенде, но обычный пользователь всё равно удаляет чужую запись.',
        cause: 'Проверка прав сделана только в браузере (нарушение OWASP A01:2021).',
        howToFind: 'В тестовом стенде отправьте прямой запрос к API под учётной записью с минимальными правами.',
        fix: 'Добавьте строгую проверку роли и владельца ресурса на стороне сервера.',
      },
      {
        id: 'sec-am-3',
        symptom: 'После настройки Fail2ban администратор случайно заблокировал сам себя.',
        cause: 'Несколько опечаток в пароле подряд с собственного IP без ignoreip.',
        howToFind: 'Через консоль ВМ выполните sudo fail2ban-client status sshd.',
        fix: 'Разбаньте свой IP: sudo fail2ban-client set sshd unbanip <IP> и переходите на SSH-ключи.',
      },
    ],
    lab: {
      title: 'Лабораторное задание: защитный аудит простого локального веб-стенда',
      scenario:
        'В вашей локальной ВМ работает учебный API. Нужно проверить 4 вещи по OWASP Top 10:2021, не используя никаких атакующих инструментов против чужих ресурсов.',
      steps: [
        'Проверьте наличие базовых заголовков безопасности через curl -sI на http://127.0.0.1:<порт>.',
        'Просмотрите список зависимостей проекта на предмет устаревших версий (pip list --outdated).',
        'Проверьте статус Fail2ban для sshd на учебной машине.',
        'Найдите в учебном Python-скрипте хотя бы один пример SQL-запроса и убедитесь, что используются параметры (?), а не f-строки.',
      ],
      solutionTitle: 'Команды для проверки своего локального стенда',
      solutionCommands: `curl -sI http://127.0.0.1:8765 | head -n 20
grep -rn "SELECT .*f'" . || grep -rn 'execute(f"' .
python3 -m pip list --outdated
sudo fail2ban-client status sshd`,
      solutionNotes:
        'Если grep находит f-строки внутри execute(...), перепишите запрос на кортеж параметров (sql, (value,)).',
    },
    quiz: [
      {
        id: 1,
        question: 'Какой главный способ защиты от SQL-инъекций (OWASP A03:2021)?',
        options: [
          'Скрыть форму ввода с главной страницы',
          'Использовать параметризованные запросы (placeholders ?, %s) или ORM',
          'Удалить пробелы из строки поиска',
          'Писать SQL только заглавными буквами',
        ],
        correctIndex: 1,
        explanation:
          'Параметризация строго разделяет код SQL-запроса и пользовательские данные, поэтому ввод не может изменить структуру команды.',
      },
      {
        id: 2,
        question: 'Что означает тактика Credential Access (TA0006) в матрице MITRE ATT&CK?',
        options: [
          'Резервное копирование логов',
          'Попытки атакующего получить логины, пароли или ключи доступа',
          'Обновление прошивки маршрутизатора',
          'Балансировка нагрузки между серверами',
        ],
        correctIndex: 1,
        explanation:
          'Credential Access описывает цели злоумышленника по добыче учётных данных (например, перебор паролей или дампинг секретов).',
      },
      {
        id: 3,
        question: 'Какая мера лучше всего закрывает риск Broken Access Control (OWASP A01:2021)?',
        options: [
          'Убрать ссылку на админку из верхнего меню',
          'Проверять права и принадлежность данных на сервере при каждом запросе',
          'Поменять порт веб-сервера на 8081',
          'Увеличить размер базы данных',
        ],
        correctIndex: 1,
        explanation:
          'Скрытие кнопок в интерфейсе не защищает API. Сервер обязан сам проверять, разрешена ли операция текущему пользователю.',
      },
    ],
    sources: [
      {
        title: 'OWASP Top 10:2021',
        url: 'https://owasp.org/Top10/',
        domain: 'owasp.org',
        status: 'Открытый официальный документ, проверены все 10 категорий A01–A10.',
      },
      {
        title: 'MITRE ATT&CK Enterprise Matrix',
        url: 'https://attack.mitre.org/',
        domain: 'attack.mitre.org',
        status: 'Открытая база тактик и техник, проверены ID тактик (TA0043–TA0040).',
      },
      {
        title: 'PortSwigger Web Security Academy',
        url: 'https://portswigger.net/web-security',
        domain: 'portswigger.net',
        status: 'Бесплатные учебные лаборатории; для запуска стендов нужен бесплатный аккаунт.',
      },
    ],
  },

  analysis: {
    meta: CYBERSEC_ANALYSIS_META,
    safetyBanner:
      'Захват трафика (tcpdump/tshark) выполняйте только на собственных интерфейсах и в локальных учебных лабораториях.',
    plainIntro: [
      'Любое действие в сети оставляет следы: неудачные входы пишутся в /var/log/auth.log (или journalctl), веб-запросы — в access.log Nginx, а сами пакеты идут через сетевой интерфейс.',
      'Работа защитника (Blue Team / SOC) строится вокруг быстрого триажа: отличить обычный шум (единичная опечатка пароля, бот-сканер) от реального инцидента (успешный вход после серии ошибок, подозрительный исходящий порт или аномальный User-Agent).',
      'Эти навыки напрямую усиливают проект NetGuard: вместо слепого доверия локальной сети вы умеете быстро проверить, кто и куда стучался.',
    ],
    analogyTitle: 'Пример из жизни: работа диспетчера видеонаблюдения',
    analogyText:
      'Вы не смотрите подряд 24 часа видео со всех камер. Вы настраиваете фильтр: «показать, где 5 раз подряд дёргали ручку двери, а потом дверь открылась». В терминале Linux таким фильтром служат grep, awk, journalctl и фильтры отображения tshark.',
    conceptsTitle: 'Из чего состоит базовый анализ Blue Team',
    concepts: [
      {
        title: 'Журнал аутентификации (auth.log / journald)',
        subtitle: 'Кто и откуда входил по SSH или sudo',
        body: 'Показывает Failed password, Accepted publickey и вызовы повышенных привилегий sudo.',
        defense: 'Централизованный сбор логов и алерт на успешный вход с неизвестного IP.',
      },
      {
        title: 'Веб-логи (Nginx / Apache access.log)',
        subtitle: 'URL, код ответа, IP и User-Agent',
        body: 'Всплеск ответов 404/401/500 с одного адреса часто указывает на сканирование директорий или подбор.',
        defense: 'Rate limiting, WAF и регулярная проверка топ-IP по ошибкам.',
      },
      {
        title: 'Пакеты (tcpdump и tshark / Wireshark)',
        subtitle: 'Что реально летит по проводу',
        body: 'Позволяют проверить DNS-запросы, незашифрованный HTTP, TCP-рукопожатие и странные порты.',
        defense: 'Отказ от открытых протоколов (Telnet/FTP/HTTP) в пользу SSH/SFTP/HTTPS.',
      },
      {
        title: 'Временная шкала инцидента (Timeline)',
        subtitle: 'Связать факты в одну историю',
        body: 'Взгляд на время событий помогает понять: сначала был вход, потом установка скрипта или просто обновление.',
        defense: 'Единое время через NTP (UTC) на всех серверах и роутерах.',
      },
    ],
    commands: [
      {
        id: 'sec-an-ssh-log',
        title: 'Поиск неудачных и успешных входов SSH в логах',
        command: `sudo grep -E "Failed password|Accepted (password|publickey)" /var/log/auth.log | tail -n 15
# На системах только с systemd-journald:
sudo journalctl -u ssh -n 20 --no-pager`,
        whatItDoes:
          'Выбирает из системного журнала только попытки входа и успешные авторизации SSH, показывая последние 15–20 событий.',
        expectedOutput: `Dec 23 11:10:04 lab sshd[2104]: Failed password for invalid user admin from 192.168.56.105 port 52314 ssh2
Dec 23 11:11:42 lab sshd[2119]: Accepted publickey for netadmin from 192.168.56.1 port 52400 ssh2`,
        tip: 'Если видите десятки строк Failed password, а сразу за ними Accepted password с того же IP — это высокий приоритет для немедленной проверки!',
      },
      {
        id: 'sec-an-top-ips',
        title: 'Топ-5 IP-адресов с ошибками входа (быстрый подсчёт)',
        command: `sudo grep "Failed password" /var/log/auth.log \\
  | awk '{for(i=1;i<=NF;i++) if($i=="from") print $(i+1)}' \\
  | sort | uniq -c | sort -rn | head -n 5`,
        whatItDoes:
          'Достаёт IP-адрес после слова from, группирует одинаковые адреса и выводит пятёрку самых активных источников ошибок.',
        expectedOutput: `     42 192.168.56.105
      3 192.168.56.11`,
        tip: 'Такой же конвейер (sort | uniq -c | sort -rn) отлично работает и для первого столбца Nginx access.log.',
      },
      {
        id: 'sec-an-tcpdump',
        title: 'Короткий захват пакетов на своём интерфейсе в файл .pcap',
        command: `sudo tcpdump -i lo -nn -c 10 'tcp port 8765'
# Запись 100 DNS-пакетов для последующего разбора в Wireshark:
sudo tcpdump -i any -nn -c 100 'udp port 53' -w /tmp/lab_dns.pcap`,
        whatItDoes:
          '-i выбирает интерфейс, -nn отключает медленное преобразование IP и портов в имена, -c ограничивает число пакетов, а -w сохраняет дамп в файл.',
        expectedOutput: `11:18:02.114021 IP 127.0.0.1.54210 > 127.0.0.1.8765: Flags [S], seq 19384210, length 0
11:18:02.114059 IP 127.0.0.1.8765 > 127.0.0.1.54210: Flags [S.], seq 842102, ack 19384211, length 0
10 packets captured`,
        tip: 'Всегда указывайте -c (лимит пакетов) при ручном запуске, чтобы случайно не забить диск огромным pcap-файлом.',
      },
      {
        id: 'sec-an-tshark',
        title: 'Разбор сохранённого DNS-дампа через tshark',
        command: `tshark -r /tmp/lab_dns.pcap -Y "dns.flags.response == 0" \\
  -T fields -e frame.time_relative -e ip.src -e dns.qry.name | head -n 10`,
        whatItDoes:
          'Читает локальный .pcap без нагрузки на сеть, оставляет только DNS-запросы и печатает относительное время, IP отправителя и доменное имя.',
        expectedOutput: `0.000000    192.168.56.10    help.mikrotik.com
0.041203    192.168.56.10    docs.python.org`,
        tip: 'Внезапные длинные случайные поддомены в DNS-логах (например, десятки запросов к непонятному домену) — повод проверить хост на вредоносную активность.',
      },
    ],
    mistakes: [
      {
        id: 'sec-anm-1',
        symptom: 'tcpdump ничего не выводит, хотя запросы точно идут.',
        cause: 'Выбран не тот сетевой интерфейс (например, eth0 вместо lo для трафика на 127.0.0.1).',
        howToFind: 'Проверьте список интерфейсов командой ip -br addr или tcpdump -D.',
        fix: 'Укажите правильный интерфейс (-i lo для локальной панели или -i any для быстрой диагностики).',
      },
      {
        id: 'sec-anm-2',
        symptom: 'Не удаётся сопоставить время в логах Nginx, роутера и Python-скрипта.',
        cause: 'На разных устройствах стоят разные часовые пояса или сбиты часы.',
        howToFind: 'Сравните timedatectl на серверах и настройки NTP на роутере.',
        fix: 'Везде включите синхронизацию NTP и ведите журналы в едином поясе UTC.',
      },
      {
        id: 'sec-anm-3',
        symptom: 'Файлы /var/log/auth.log не существует на свежем Debian/Ubuntu.',
        cause: 'Система использует только systemd-journald без установленного rsyslog.',
        howToFind: 'Выполните ls /var/log/auth.log — увидите No such file.',
        fix: 'Используйте journalctl -u ssh (или поставьте rsyslog, если нужен классический текстовый файл).',
      },
    ],
    lab: {
      title: 'Лабораторное задание: расследование учебного инцидента по логам и дампу',
      scenario:
        'Представьте, что вы дежурный аналитик в учебной лаборатории. На тестовом сервере появилось подозрительно много ошибок SSH и пара неизвестных DNS-запросов.',
      steps: [
        'Подсчитайте топ-5 IP по Failed password в журнале аутентификации своей ВМ.',
        'Проверьте, был ли после ошибок хотя бы один успешный вход Accepted с этого же адреса.',
        'Запишите 20 DNS-пакетов в /tmp/lab_dns.pcap с помощью tcpdump (с флагами -nn и -c 20).',
        'Прочитайте имена запрошенных доменов с помощью tshark и удалите временный файл /tmp/lab_dns.pcap.',
      ],
      solutionTitle: 'Команды разбора (выполнять на своём стенде)',
      solutionCommands: `sudo journalctl -u ssh --no-pager | grep -E "Failed password|Accepted" | tail -n 20
sudo tcpdump -i any -nn -c 20 'udp port 53' -w /tmp/lab_dns.pcap
tshark -r /tmp/lab_dns.pcap -Y "dns.flags.response == 0" -T fields -e ip.src -e dns.qry.name
rm -f /tmp/lab_dns.pcap`,
      solutionNotes:
        'В реальном отчёте аналитик фиксирует 4 пункта: время (UTC), источник (IP), что произошло и какое действие выполнено (например, блок IP / смена ключа).',
    },
    quiz: [
      {
        id: 1,
        question: 'Зачем в команде tcpdump добавляют флаги -nn?',
        options: [
          'Чтобы удалить старые логи автоматически',
          'Чтобы не тратить время и трафик на обратные DNS-запросы и показывать IP и порты числами',
          'Чтобы включить шифрование дампа',
          'Чтобы захватывать только HTTP-пакеты',
        ],
        correctIndex: 1,
        explanation:
          'Флаг -nn ускоряет вывод и не создаёт лишнего DNS-трафика во время анализа сети.',
      },
      {
        id: 2,
        question: 'Какая картина в auth.log требует самого срочного внимания защитника?',
        options: [
          'Одна ошибка опечатки пароля с вашего домашнего IP',
          'Десятки Failed password подряд и сразу после них Accepted password с того же неизвестного IP',
          'Пустой вывод команды за последние 5 минут',
          'Запись о плановом запуске службы cron',
        ],
        correctIndex: 1,
        explanation:
          'Успешная авторизация сразу после серии ошибок подбора может указывать на успешный взлом учётной записи.',
      },
      {
        id: 3,
        question: 'Зачем на всех серверах и роутерах включают NTP и единый часовой пояс UTC?',
        options: [
          'Чтобы увеличить скорость Wi-Fi',
          'Чтобы точно связывать события в логах разных устройств в одну временную шкалу',
          'Чтобы отключить необходимость в firewall',
          'Потому что TCP не работает без UTC',
        ],
        correctIndex: 1,
        explanation:
          'При разборе инцидента важно знать, какое событие было раньше, а какое позже — расхождение часов ломает корреляцию логов.',
      },
    ],
    sources: [
      {
        title: 'CyberDefenders — Blue Team Labs',
        url: 'https://cyberdefenders.org/',
        domain: 'cyberdefenders.org',
        status: 'Есть бесплатные и платные лабораторные задания; требуется аккаунт.',
      },
      {
        title: 'Wireshark / tshark Official Docs',
        url: 'https://www.wireshark.org/docs/',
        domain: 'wireshark.org',
        status: 'Открытая официальная документация по фильтрам и разбору дампов.',
      },
      {
        title: 'tcpdump Official Manual',
        url: 'https://www.tcpdump.org/manpages/tcpdump.1.html',
        domain: 'tcpdump.org',
        status: 'Открытая справочная страница ключей и BPF-фильтров.',
      },
    ],
  },
};
