export interface ModuleGuide {
  number: string;
  file: string;
  title: string;
  plainExplanation: string;
  whyItMatters: string;
  keyConcept: string;
}

export interface InterviewQuestion {
  id: number;
  category: 'Сети' | 'Безопасность' | 'Python' | 'SQLite и Web' | 'Linux';
  difficulty: 'Базовый' | 'Средний';
  question: string;
  answer: string;
  takeaway: string;
  quizOptions: string[];
  correctOptionIndex: number;
}

export interface ChecklistItem {
  id: string;
  title: string;
  detail: string;
  command?: string;
}

export const MODULE_GUIDES: ModuleGuide[] = [
  {
    number: '01',
    file: 'netguard/config.py',
    title: 'Конфиг и предохранитель подсетей',
    plainExplanation:
      'Читает настройки из config.json и секреты из .env. Главная задача — не дать программе случайно просканировать чужой интернет или открыть веб-панель наружу.',
    whyItMatters:
      'Работодатель сразу проверяет defensive-дисциплину: валидация входных данных, разделение кода и секретов, жёсткий белый список RFC 1918.',
    keyConcept: 'Модуль ipaddress, dataclasses, принцип наименьших привилегий.',
  },
  {
    number: '02',
    file: 'netguard/vendors.py',
    title: 'Определение производителя по MAC',
    plainExplanation:
      'Берёт первые три пары символов MAC-адреса (OUI-префикс) и ищет бренд в локальной таблице. Если второй бит первого байта равен 1 — объясняет, что телефон использует случайный MAC.',
    whyItMatters:
      'Помогает человеку отличить принтер HP или роутер Keenetic от неизвестного устройства — без отправки запросов в интернет.',
    keyConcept: 'OUI (IEEE), побитовая маска & 0b00000010 (Locally Administered Address).',
  },
  {
    number: '03',
    file: 'netguard/scanner.py',
    title: 'Безопасный сканер сети',
    plainExplanation:
      'Отправляет по одному ping каждому адресу вашей подсети, чтобы операционная система обновила ARP-таблицу, затем читает её и проверяет короткий список TCP-портов обычным подключением.',
    whyItMatters:
      'Не требует Scapy и прав root, работает на Linux, macOS и Windows и не вмешивается в чужой трафик.',
    keyConcept: 'ICMP, ARP-кэш, ThreadPoolExecutor, TCP connect_ex.',
  },
  {
    number: '04',
    file: 'netguard/database.py',
    title: 'История и сравнение в SQLite',
    plainExplanation:
      'Хранит все устройства, открытые порты и события в одном файле data/netguard.db. На каждом скане сравнивает новое состояние со старым и фиксирует только реальные изменения.',
    whyItMatters:
      'Без сохранения истории невозможно понять, «был ли этот порт открыт вчера» и «почему пришёл алерт».',
    keyConcept: 'SQLite WAL, внешние ключи (ON DELETE CASCADE), операции над множествами.',
  },
  {
    number: '05',
    file: 'netguard/notifier.py',
    title: 'Уведомления в Telegram',
    plainExplanation:
      'Когда появляется новое недоверенное устройство или новый открытый порт, формирует аккуратное сообщение и отправляет в Telegram Bot API с помощью стандартного urllib.',
    whyItMatters:
      'Токены берутся только из переменных окружения (.env), весь текст экранируется html.escape(), а сетевые ошибки не роняют сервис.',
    keyConcept: 'REST POST, html.escape, fail-safe обработка HTTP/URL ошибок.',
  },
  {
    number: '06',
    file: 'netguard/reporter.py',
    title: 'HTML-отчёт и рекомендации',
    plainExplanation:
      'Собирает самодостаточный HTML-файл с таблицей устройств, рисками и человеческими советами — например, почему нужно закрыть Telnet (23) или SMB (445).',
    whyItMatters:
      'Полезно для малого офиса: директор или администратор получает понятный отчёт, который можно открыть в любом браузере.',
    keyConcept: 'XSS-безопасный рендеринг, оценка рисков по сервисам.',
  },
  {
    number: '07',
    file: 'netguard/web.py',
    title: 'Локальная веб-панель',
    plainExplanation:
      'Поднимает лёгкий встроенный HTTP-сервер строго на 127.0.0.1:8765. Можно посмотреть текущие устройства, открыть отчёт и одной кнопкой пометить устройство как доверенное.',
    whyItMatters:
      'Нет лишних фреймворков вроде Flask. Для POST-запросов проверяется заголовок Origin (базовая защита от CSRF).',
    keyConcept: 'ThreadingHTTPServer, bind 127.0.0.1, Origin CSRF check.',
  },
  {
    number: '08',
    file: 'netguard/logging_setup.py',
    title: 'Логи с ротацией',
    plainExplanation:
      'Пишет события одновременно в терминал и в файл data/netguard.log. Когда файл достигает 2 МБ, старый переносится в архив, чтобы диск никогда не переполнился.',
    whyItMatters:
      'Обязательное требование любого фонового сервиса в Linux: вы всегда знаете, когда и почему произошёл сбой.',
    keyConcept: 'RotatingFileHandler, уровни INFO/WARNING/ERROR.',
  },
  {
    number: '09',
    file: 'main.py + deploy/netguard.service',
    title: 'CLI и автозапуск через systemd',
    plainExplanation:
      'main.py связывает все модули вместе (разовый скан, демон, веб-панель, доверие к MAC), а netguard.service учит Linux автоматически запускать программу после перезагрузки.',
    whyItMatters:
      'Корректная обработка сигналов SIGINT/SIGTERM и systemd hardening показывают зрелый инженерный подход.',
    keyConcept: 'argparse, threading.Event, ProtectSystem=strict, NoNewPrivileges.',
  },
];

export const INTERVIEW_QUESTIONS: InterviewQuestion[] = [
  {
    id: 1,
    category: 'Сети',
    difficulty: 'Базовый',
    question: 'Чем IP-адрес отличается от MAC-адреса и почему NetGuard использует MAC как ключ устройства?',
    answer:
      'IP-адрес работает на сетевом уровне (L3) и может меняться при выдаче нового адреса через DHCP. MAC-адрес работает на канальном уровне (L2) внутри локального сегмента и обычно остаётся постоянным для сетевой карты, поэтому по нему надёжнее отслеживать устройство в истории.',
    takeaway: 'IP может измениться через DHCP, а MAC привязан к интерфейсу в L2-сегменте.',
    quizOptions: [
      'MAC-адрес работает на уровне L2 и обычно не меняется при перевыдаче IP по DHCP',
      'IP-адрес никогда не меняется, а MAC обновляется каждые 5 минут',
      'MAC-адрес передаётся через весь интернет в каждом HTTP-запросе',
    ],
    correctOptionIndex: 0,
  },
  {
    id: 2,
    category: 'Сети',
    difficulty: 'Базовый',
    question: 'Что такое ARP-таблица и зачем NetGuard сначала делает ping перед её чтением?',
    answer:
      'ARP (Address Resolution Protocol) связывает IPv4-адрес с MAC-адресом в локальной сети. Когда хост отправляет ping (ICMP) на адрес в своей подсети, операционная система сначала узнаёт MAC-адрес соседа через ARP-запрос и кэширует его. После ping sweep таблица оказывается заполнена актуальными парами IP–MAC.',
    takeaway: 'ping заставляет ОС обновить локальный ARP-кэш без сырых сокетов и прав root.',
    quizOptions: [
      'Чтобы перехватить пароли устройств в открытом виде',
      'Чтобы ОС выполнила ARP-запросы и заполнила локальный кэш пар IP–MAC',
      'Чтобы ускорить работу базы данных SQLite',
    ],
    correctOptionIndex: 1,
  },
  {
    id: 3,
    category: 'Сети',
    difficulty: 'Базовый',
    question: 'Какие диапазоны IPv4 считаются частными по стандарту RFC 1918?',
    answer:
      'Это три блока, не маршрутизируемых в публичном интернете: 10.0.0.0/8, 172.16.0.0/12 и 192.168.0.0/16. Именно их (плюс loopback 127.0.0.0/8 и link-local 169.254.0.0/16) разрешает валидатор в netguard/config.py по умолчанию.',
    takeaway: 'Запомните тройку: 10/8, 172.16/12, 192.168/16.',
    quizOptions: [
      '8.8.8.0/24, 1.1.1.0/24 и 192.168.0.0/16',
      '10.0.0.0/8, 172.16.0.0/12 и 192.168.0.0/16',
      '100.0.0.0/8, 192.0.0.0/16 и 200.0.0.0/8',
    ],
    correctOptionIndex: 1,
  },
  {
    id: 4,
    category: 'Безопасность',
    difficulty: 'Базовый',
    question: 'Почему у некоторых телефонов в сети меняется MAC-адрес и как NetGuard это распознаёт?',
    answer:
      'Современные iOS, Android и Windows используют рандомизацию MAC-адресов для защиты приватности от отслеживания. У такого адреса установлен второй младший бит первого октета (бит Locally Administered, маска 0x02). Функция is_locally_administered_mac() проверяет именно этот бит.',
    takeaway: 'Проверка first_octet & 0b00000010 выявляет случайный (приватный) MAC.',
    quizOptions: [
      'Потому что роутер шифрует MAC по протоколу HTTPS',
      'Из-за приватной рандомизации; это видно по биту U/L (0x02) в первом байте MAC',
      'Потому что у смартфонов нет сетевого интерфейса Wi-Fi',
    ],
    correctOptionIndex: 1,
  },
  {
    id: 5,
    category: 'Безопасность',
    difficulty: 'Базовый',
    question: 'Почему порты 23 (Telnet) и 21 (FTP) считаются опасными в локальной сети?',
    answer:
      'Оба протокола передают учётные данные и команды в открытом (незашифрованном) виде. Если в сети окажется вредоносное устройство, оно сможет перехватить логин и пароль. Безопасные замены — SSH (22) и SFTP/FTPS.',
    takeaway: 'Telnet → SSH, FTP → SFTP.',
    quizOptions: [
      'Они передают пароли открытым текстом без шифрования',
      'Они занимают слишком много оперативной памяти на роутере',
      'Они работают только в IPv6-сетях',
    ],
    correctOptionIndex: 0,
  },
  {
    id: 6,
    category: 'Безопасность',
    difficulty: 'Средний',
    question: 'Чем опасен открытый порт 445 (SMB) и 3389 (RDP) в малом офисе?',
    answer:
      'SMB (445) часто используют вирусы-шифровальщики и сетевые черви для распространения между ПК внутри офиса. RDP (3389) — популярная цель для перебора паролей и атак на уязвимости удалённого рабочего стола. Оба порта нельзя открывать в интернет; доступ к RDP нужен только через VPN.',
    takeaway: 'SMB ограничивайте сегментацией (VLAN/гостевой Wi-Fi), RDP — только через VPN.',
    quizOptions: [
      'Через SMB распространяются шифровальщики, а RDP часто атакуют перебором паролей',
      'Эти порты нужны только для отправки сообщений в Telegram',
      'Открытый порт 445 автоматически ускоряет интернет',
    ],
    correctOptionIndex: 0,
  },
  {
    id: 7,
    category: 'Безопасность',
    difficulty: 'Базовый',
    question: 'Зачем хранить TELEGRAM_BOT_TOKEN в .env, а не прямо в config.json или коде?',
    answer:
      'config.json и исходный код часто попадают в GitHub и резервные копии. Если туда попадёт токен, любой сможет отправлять сообщения от имени бота или читать обновления. Файл .env добавлен в .gitignore, а в репозиторий кладётся только пустой шаблон .env.example.',
    takeaway: 'Секреты живут в .env / переменных окружения и никогда не коммитятся в Git.',
    quizOptions: [
      'Потому что Python не умеет читать строки из JSON-файлов',
      'Чтобы секретные токены не попали в публичный репозиторий GitHub',
      'Чтобы Telegram-бот работал без доступа к интернету',
    ],
    correctOptionIndex: 1,
  },
  {
    id: 8,
    category: 'Безопасность',
    difficulty: 'Средний',
    question: 'Почему веб-панель NetGuard привязана к 127.0.0.1, а не к 0.0.0.0?',
    answer:
      'Адрес 0.0.0.0 делает сервер доступным со всех сетевых интерфейсов — любой человек в Wi-Fi или офисе сможет открыть список устройств и нажать «Доверять». Привязка к 127.0.0.1 (loopback) гарантирует доступ только с самого компьютера, на котором запущен NetGuard.',
    takeaway: '127.0.0.1 = только локальный хост; 0.0.0.0 = все интерфейсы сети.',
    quizOptions: [
      'Потому что браузеры не умеют открывать адреса, кроме 127.0.0.1',
      'Чтобы панель была видна только с локальной машины и не открывалась другим в сети',
      'Чтобы увеличить скорость TCP-сканирования',
    ],
    correctOptionIndex: 1,
  },
  {
    id: 9,
    category: 'Безопасность',
    difficulty: 'Средний',
    question: 'Зачем в reporter.py и notifier.py используется html.escape()?',
    answer:
      'Имя устройства (hostname) или другие данные из сети считаются недоверенным вводом. Если злоумышленник назовёт свой компьютер <script>alert(1)</script>, без экранирования этот код выполнится в браузере при открытии HTML-отчёта (XSS) или сломает разметку Telegram HTML.',
    takeaway: 'Любой внешний ввод перед вставкой в HTML обязательно экранируем.',
    quizOptions: [
      'Чтобы сжимать размер HTML-файла на диске',
      'Для защиты от XSS-инъекций и поломки HTML-разметки внешними данными',
      'Чтобы автоматически переводить отчёт на английский язык',
    ],
    correctOptionIndex: 1,
  },
  {
    id: 10,
    category: 'Python',
    difficulty: 'Базовый',
    question: 'Чем socket.connect_ex() удобнее обычного socket.connect() при проверке портов?',
    answer:
      'connect() выбрасывает исключение при каждом закрытом порте, а connect_ex() возвращает целочисленный код ошибки (0 — соединение успешно, иначе код отказа). Это делает код чище и избавляет от лишней обработки исключений на массовых проверках.',
    takeaway: 'connect_ex() == 0 значит TCP-порт открыт и принимает соединения.',
    quizOptions: [
      'connect_ex() возвращает 0 при успехе вместо выброса исключения на закрытом порте',
      'connect_ex() умеет взламывать пароли сервиса',
      'connect_ex() работает только по протоколу UDP',
    ],
    correctOptionIndex: 0,
  },
  {
    id: 11,
    category: 'Python',
    difficulty: 'Средний',
    question: 'Почему для ping и проверки портов выбран ThreadPoolExecutor, а не ProcessPoolExecutor?',
    answer:
      'Ожидание ответа от сети (I/O-bound задача) не нагружает процессор. Потоки (ThreadPoolExecutor) тратят минимум памяти и быстро переключаются, пока другие ждут таймаут сокета или ping. Процессы нужны для тяжёлых вычислений на CPU (CPU-bound).',
    takeaway: 'I/O-bound (сеть, файлы) → потоки или asyncio; CPU-bound → процессы.',
    quizOptions: [
      'Сканирование сети — I/O-bound задача, где потоки легче и быстрее запускаются',
      'Потому что ThreadPoolExecutor умеет работать только с одним ядром для игр',
      'ProcessPoolExecutor нельзя использовать на Linux',
    ],
    correctOptionIndex: 0,
  },
  {
    id: 12,
    category: 'SQLite и Web',
    difficulty: 'Средний',
    question: 'Что даёт режим PRAGMA journal_mode=WAL в SQLite?',
    answer:
      'WAL (Write-Ahead Logging) позволяет локальной веб-панели спокойно читать данные из базы одновременно с тем, как сканер записывает результаты нового цикла. Это резко снижает риск ошибки "database is locked".',
    takeaway: 'WAL улучшает конкурентное чтение и запись в SQLite.',
    quizOptions: [
      'Шифрует всю базу данных паролем администратора',
      'Позволяет читать данные одновременно с записью, снижая блокировки БД',
      'Автоматически отправляет резервную копию в облако',
    ],
    correctOptionIndex: 1,
  },
  {
    id: 13,
    category: 'SQLite и Web',
    difficulty: 'Базовый',
    question: 'Зачем использовать параметризованные SQL-запросы (знаки ?) вместо f-строк?',
    answer:
      'Подстановка значений через ? (prepared statements) гарантирует, что данные от устройства или пользователя никогда не будут интерпретированы как SQL-команды. Это полностью предотвращает SQL-инъекции.',
    takeaway: 'Никогда не собирайте SQL через f-строки или конкатенацию.',
    quizOptions: [
      'Это защищает приложение от SQL-инъекций',
      'SQLite не поддерживает обычные строки на английском языке',
      'Параметры ? нужны только для удаления таблиц',
    ],
    correctOptionIndex: 0,
  },
  {
    id: 14,
    category: 'Linux',
    difficulty: 'Средний',
    question: 'Какие настройки в deploy/netguard.service повышают безопасность сервиса systemd?',
    answer:
      'NoNewPrivileges=true запрещает процессу повышать права, PrivateTmp=true изолирует каталог /tmp, ProtectSystem=strict делает файловую систему доступной только для чтения, а ReadWritePaths=/opt/netguard/data открывает запись строго в папку с БД и логами. Плюс запуск от обычного пользователя User=netguard, а не root.',
    takeaway: 'Принцип наименьших привилегий в systemd: свой пользователь + strict FS.',
    quizOptions: [
      'Запуск от root без ограничений на запись в любую папку',
      'NoNewPrivileges=true, ProtectSystem=strict, PrivateTmp=true и отдельный пользователь',
      'Отключение всех логов через /dev/null',
    ],
    correctOptionIndex: 1,
  },
  {
    id: 15,
    category: 'Python',
    difficulty: 'Средний',
    question: 'Как вы бы защитили тест от реальных сетевых вызовов при работе pytest?',
    answer:
      'В юнит-тестах мы проверяем чистую логику отдельно от сети: передаём тестовые строки вывода arp/ip neigh в parse_arp_output(), временный путь tmp_path для SQLite и config.json, а для проверки notifier можно подменять urllib.request.urlopen через monkeypatch. Так тесты быстрые, стабильные и работают даже без интернета.',
    takeaway: 'Изолируйте чистую логику и используйте tmp_path / monkeypatch в pytest.',
    quizOptions: [
      'Каждый тест должен сканировать случайный публичный IP в интернете',
      'Отделять парсинг и логику от сети, использовать tmp_path и mock/monkeypatch',
      'Писать тесты только вручную в блокноте',
    ],
    correctOptionIndex: 1,
  },
];

export const LINUX_SETUP_STEPS: ChecklistItem[] = [
  {
    id: 'linux-1',
    title: 'Установить Python 3.10+ и venv',
    detail: 'Проверьте версию Python и наличие модуля для виртуальных окружений.',
    command: 'sudo apt update && sudo apt install -y python3 python3-venv python3-pip iproute2',
  },
  {
    id: 'linux-2',
    title: 'Разместить проект и создать виртуальное окружение',
    detail: 'Распакуйте скачанный ZIP-архив (или клонируйте свой GitHub-репозиторий) в /opt/netguard.',
    command: 'python3 -m venv .venv && source .venv/bin/activate && pip install -r requirements.txt',
  },
  {
    id: 'linux-3',
    title: 'Настроить подсеть в config.json',
    detail: 'Узнайте свою локальную подсеть командой ip -4 addr и впишите её в allowed_subnets.',
    command: 'ip -4 addr show | grep inet',
  },
  {
    id: 'linux-4',
    title: 'Создать .env из шаблона',
    detail: 'Скопируйте .env.example в .env и добавьте токен и Chat ID (необязательно для первого теста).',
    command: 'cp .env.example .env && chmod 600 .env',
  },
  {
    id: 'linux-5',
    title: 'Прогнать тесты и первое сканирование',
    detail: 'Убедитесь, что тесты проходят, а затем выполните один безопасный цикл сканирования.',
    command: 'pytest -v && python main.py --once',
  },
  {
    id: 'linux-6',
    title: 'Включить автозапуск через systemd',
    detail: 'Создайте отдельного пользователя netguard, передайте права на /opt/netguard и включите сервис.',
    command: 'sudo useradd --system --no-create-home netguard && sudo chown -R netguard:netguard /opt/netguard && sudo cp deploy/netguard.service /etc/systemd/system/ && sudo systemctl daemon-reload && sudo systemctl enable --now netguard.service',
  },
];

export const CLOUDFLARE_STEPS: ChecklistItem[] = [
  {
    id: 'cf-1',
    title: 'Создать репозиторий на GitHub',
    detail: 'Зайдите на github.com → New repository (например, netguard-academy) и загрузите код этого сайта.',
    command: 'git init && git add . && git commit -m "Initial commit" && git branch -M main && git remote add origin https://github.com/<USER>/<REPO>.git && git push -u origin main',
  },
  {
    id: 'cf-2',
    title: 'Подключить репозиторий в Cloudflare Pages',
    detail: 'В панели Cloudflare откройте Workers & Pages → Create → Pages → Connect to Git и выберите ваш репозиторий.',
  },
  {
    id: 'cf-3',
    title: 'Указать параметры сборки Vite',
    detail: 'Framework preset: Vite. Build command: npm run build. Build output directory: dist. Переменные окружения не требуются.',
  },
  {
    id: 'cf-4',
    title: 'Нажать Save and Deploy',
    detail: 'Через 1–2 минуты Cloudflare соберёт сайт и выдаст бесплатный HTTPS-адрес *.pages.dev. Каждый git push автоматически обновляет сайт!',
  },
];

export const ROADMAP_ITEMS: ChecklistItem[] = [
  {
    id: 'rm-1',
    title: 'Уровень 1: Имена и заметки для устройств',
    detail: 'Добавьте колонку alias в SQLite, чтобы подписывать устройства понятными именами («Ноутбук Анны», «Принтер бухгалтерии»).',
  },
  {
    id: 'rm-2',
    title: 'Уровень 1: GitHub Actions CI',
    detail: 'Настройте .github/workflows/tests.yml для автоматического запуска pytest и ruff на каждый push.',
  },
  {
    id: 'rm-3',
    title: 'Уровень 2: Обновление базы OUI по расписанию',
    detail: 'Сделайте команду импорта официального файла IEEE oui.txt локально, чтобы определять больше производителей.',
  },
  {
    id: 'rm-4',
    title: 'Уровень 2: Расширенная проверка баннеров (только пассивно)',
    detail: 'Добавьте чтение заголовков Server на HTTP/HTTPS в своей сети для выявления устаревших версий веб-панелей роутеров.',
  },
  {
    id: 'rm-5',
    title: 'Уровень 2: Экспорт в CSV и JSON',
    detail: 'Добавьте флаг --export-csv для удобной инвентаризации парка техники в малом офисе.',
  },
  {
    id: 'rm-6',
    title: 'Уровень 3: График доступности (uptime) и Docker',
    detail: 'Добавьте Dockerfile, docker-compose.yml (network_mode: host) и визуализацию, в какое время устройства выходят в сеть.',
  },
];
