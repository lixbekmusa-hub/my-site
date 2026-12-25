export interface CodeCommand {
  id: string;
  title: string;
  command: string;
  whatItDoes: string;
  expectedOutput: string;
  tip: string;
}

export interface CodeMistake {
  id: string;
  symptom: string;
  cause: string;
  howToFind: string;
  fix: string;
}

export interface CodeQuizQuestion {
  id: number;
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

export interface CodeSource {
  title: string;
  url: string;
  domain: string;
  status: string;
}

export interface CodeConceptCard {
  title: string;
  subtitle: string;
  body: string;
  benefit: string;
}

export type CodeVariant = 'python' | 'netmiko' | 'go';

export interface CodeLessonContent {
  meta: {
    id: string;
    number: string;
    title: string;
    category: 'Код';
    level: 'С нуля' | 'Средний';
    duration: string;
    summary: string;
    tags: string[];
  };
  introBanner?: string;
  plainIntro: string[];
  analogyTitle: string;
  analogyText: string;
  conceptsTitle: string;
  concepts: CodeConceptCard[];
  commands: CodeCommand[];
  mistakes: CodeMistake[];
  lab: {
    title: string;
    scenario: string;
    steps: string[];
    solutionTitle: string;
    solutionCommands: string;
    solutionNotes: string;
  };
  quiz: CodeQuizQuestion[];
  sources: CodeSource[];
}

export const CODE_PYTHON_META = {
  id: 'lesson-code-python',
  number: '01',
  title: 'Python для автоматизации сети и скриптов',
  category: 'Код' as const,
  level: 'С нуля' as const,
  duration: '25–30 мин',
  summary:
    'Практическая база Python для инженера: виртуальное окружение venv, работа с файлами через pathlib, чтение JSON-конфигов, проверка подсетей модулем ipaddress и разбор вывода без внешних зависимостей.',
  tags: ['Python', 'venv', 'pathlib', 'json', 'ipaddress', 'Автоматизация'],
};

export const CODE_NETMIKO_META = {
  id: 'lesson-code-netmiko',
  number: '02',
  title: 'netmiko: автоматизация Cisco IOS и MikroTik RouterOS по SSH',
  category: 'Код' as const,
  level: 'Средний' as const,
  duration: '25–30 мин',
  summary:
    'Как за один скрипт безопасно зайти по SSH на парк роутеров и коммутаторов, снять резервные копии конфигураций, не хранить пароли в коде (переменные окружения и getpass) и корректно ловить ошибки связи.',
  tags: ['netmiko', 'SSH', 'Cisco IOS', 'MikroTik', 'Backup', 'Python'],
};

export const CODE_GO_META = {
  id: 'lesson-code-go',
  number: '03',
  title: 'Основы Go и простые DevOps-утилиты',
  category: 'Код' as const,
  level: 'Средний' as const,
  duration: '25–30 мин',
  summary:
    'Почему Go любят в DevOps и инфраструктуре: go mod init, строгая типизация, явная обработка ошибок, флаги CLI, быстрая проверка TCP-порта через net.DialTimeout и сборка одного переносимого бинарника.',
  tags: ['Go', 'go mod', 'CLI', 'net.DialTimeout', 'DevOps', 'go build'],
};

export const CODE_LESSONS: Record<CodeVariant, CodeLessonContent> = {
  python: {
    meta: CODE_PYTHON_META,
    plainIntro: [
      'Когда в сети 2 устройства, их легко проверить руками. Когда их 20 или 200 — ручная проверка превращается в источник опечаток и потерянного времени. Python идеально подходит для автоматизации: он читается почти как английский текст и имеет мощную стандартную библиотеку.',
      'В проекте NetGuard почти вся логика — проверка подсетей, хранение истории, сбор отчётов и веб-панель — написана вообще без сторонних библиотек, на чистом Python 3.',
      'Освоив четыре базовых инструмента (venv, pathlib, json, ipaddress), вы уже сможете автоматизировать инвентаризацию, бэкапы и разбор логов.',
    ],
    analogyTitle: 'Пример из жизни: швейцарский нож для инженера',
    analogyText:
      'Виртуальное окружение (venv) — это отдельный чемодан с инструментами под каждый проект, чтобы версии пакетов не конфликтовали между собой. А модули стандартной библиотеки (json, pathlib, ipaddress) — готовые насадки, которые уже встроены в нож с завода.',
    conceptsTitle: 'Четыре модуля, нужных с первого дня',
    concepts: [
      {
        title: 'venv (Виртуальное окружение)',
        subtitle: 'Изоляция зависимостей проекта',
        body: 'Создаёт отдельную папку с интерпретатором и библиотеками, не засоряя системный Python в Linux.',
        benefit: 'Один проект не ломает другой при обновлении пакетов.',
      },
      {
        title: 'pathlib (Пути и файлы)',
        subtitle: 'Удобная работа с каталогами',
        body: 'Заменяет хрупкую склейку строк через / на объекты Path с методами exists(), read_text(), write_text().',
        benefit: 'Один и тот же код работает на Linux, macOS и Windows.',
      },
      {
        title: 'json (Конфигурации и обмен данными)',
        subtitle: 'Хранение списков устройств и настроек',
        body: 'Преобразует текстовые конфиги в словари/списки Python и обратно с проверкой синтаксиса.',
        benefit: 'Настройки легко отделяются от логики скрипта.',
      },
      {
        title: 'ipaddress (Адреса и подсети)',
        subtitle: 'Проверка IPv4/IPv6 и CIDR',
        body: 'Умеет проверять, приватная ли подсеть (RFC 1918), входит ли IP в диапазон и перебирать адреса хостов.',
        benefit: 'Нет самодельных ошибок при разборе IP-строк.',
      },
    ],
    commands: [
      {
        id: 'py-venv',
        title: 'Создание и активация виртуального окружения',
        command: `mkdir -p ~/labs/net_auto && cd ~/labs/net_auto
python3 -m venv .venv
source .venv/bin/activate
python3 --version`,
        whatItDoes:
          'Создаёт изолированное окружение .venv и активирует его для текущей сессии терминала (в приглашении появится (.venv)).',
        expectedOutput: `(.venv) student@lab:~/labs/net_auto$ python3 --version
Python 3.12.3`,
        tip: 'Всегда добавляйте .venv/ в .gitignore — на GitHub загружают только requirements.txt, а не тысячи файлов окружения.',
      },
      {
        id: 'py-ipaddr',
        title: 'Проверка приватной подсети и списка IP (ipaddress)',
        command: `python3 -c '
import ipaddress
net = ipaddress.ip_network("192.168.10.0/29")
print("Приватная:", net.is_private)
print("Хосты:", [str(h) for h in net.hosts()])
print("192.168.10.5 внутри:", ipaddress.ip_address("192.168.10.5") in net)
'`,
        whatItDoes:
          'Разбирает сеть /29, проверяет, является ли она частной, выводит адреса доступных хостов и проверяет принадлежность IP.',
        expectedOutput: `Приватная: True
Хосты: ['192.168.10.1', '192.168.10.2', '192.168.10.3', '192.168.10.4', '192.168.10.5', '192.168.10.6']
192.168.10.5 внутри: True`,
        tip: 'Метод .hosts() автоматически исключает адрес сети (.0) и широковещательный адрес (.7) — точно как нужно для сканера NetGuard.',
      },
      {
        id: 'py-json-pathlib',
        title: 'Чтение списка устройств из JSON с помощью pathlib',
        command: `cat << 'EOF' > devices.json
[
  {"name": "core-r1", "host": "192.168.10.1", "vendor": "cisco_ios"},
  {"name": "branch-mk", "host": "192.168.10.2", "vendor": "mikrotik_routeros"}
]
EOF

python3 -c '
import json
from pathlib import Path
devices = json.loads(Path("devices.json").read_text(encoding="utf-8"))
for d in devices:
    print(f"{d[\"name\"]:10s} -> {d[\"host\"]} ({d[\"vendor\"]})")
'`,
        whatItDoes:
          'Создаёт инвентарный файл devices.json и безопасно читает его в список словарей Python с явной кодировкой UTF-8.',
        expectedOutput: `core-r1    -> 192.168.10.1 (cisco_ios)
branch-mk  -> 192.168.10.2 (mikrotik_routeros)`,
        tip: 'Отдельный файл инвентаризации позволяет добавлять новые роутеры, не правя код Python-скрипта.',
      },
      {
        id: 'py-tcp-check',
        title: 'Безопасная проверка одного TCP-порта на локальном стенде',
        command: `python3 -c '
import socket
def check_port(host, port, timeout=1.0):
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.settimeout(timeout)
        return s.connect_ex((host, port)) == 0

for p in (22, 80, 8765):
    print(f"127.0.0.1:{p} open={check_port(\"127.0.0.1\", p)}")
'`,
        whatItDoes:
          'Использует стандартный сокет с коротким таймаутом. connect_ex возвращает 0, если порт открыт, и не выбрасывает исключение на закрытом порту.',
        expectedOutput: `127.0.0.1:22 open=True
127.0.0.1:80 open=False
127.0.0.1:8765 open=True`,
        tip: 'Конструкция with socket.socket(...) гарантированно закрывает соединение сразу после проверки, не оставляя висящих дескрипторов.',
      },
    ],
    mistakes: [
      {
        id: 'py-m-1',
        symptom: 'pip install ломается с ошибкой externally-managed-environment.',
        cause: 'На свежих Ubuntu/Debian запрещено ставить пакеты прямо в системный Python.',
        howToFind: 'Убедитесь, что в начале строки терминала нет (.venv).',
        fix: 'Создайте и активируйте виртуальное окружение: python3 -m venv .venv && source .venv/bin/activate.',
      },
      {
        id: 'py-m-2',
        symptom: 'Скрипт зависает на несколько минут при недоступном хосте.',
        cause: 'Не задан таймаут на сокет или сетевой запрос.',
        howToFind: 'Ищите вызовы socket.connect или urllib/requests без timeout=.',
        fix: 'Всегда указывайте явный таймаут (например, 1–3 секунды для локальной сети).',
      },
      {
        id: 'py-m-3',
        symptom: 'JSONDecodeError при чтении config.json.',
        cause: 'Лишняя запятая после последнего элемента массива/объекта или одинарные кавычки вместо двойных.',
        howToFind: 'Выполните python3 -m json.tool devices.json — укажет точную строку ошибки.',
        fix: 'Уберите завершающую запятую и используйте только двойные кавычки в JSON.',
      },
    ],
    lab: {
      title: 'Лабораторное задание: валидатор инвентаря роутеров',
      scenario:
        'У вас есть файл devices.json со списком лабораторных устройств. Нужно написать короткий Python-скрипт, который проверяет корректность каждого IP-адреса и выводит только приватные адреса.',
      steps: [
        'Создайте папку проекта и активируйте .venv.',
        'Добавьте в devices.json 3 записи: две приватные (192.168.10.1, 10.0.0.1) и одну намеренно внешнюю (8.8.8.8).',
        'Напишите скрипт check_inventory.py, который с помощью ipaddress оставляет только адреса с is_private == True.',
        'Выведите отчёт: сколько устройств допущено и сколько отклонено.',
      ],
      solutionTitle: 'Пример решения (check_inventory.py)',
      solutionCommands: `cat << 'EOF' > check_inventory.py
import ipaddress
import json
from pathlib import Path

devices = json.loads(Path("devices.json").read_text(encoding="utf-8"))
ok, skipped = 0, 0

for d in devices:
    ip = ipaddress.ip_address(d["host"])
    if ip.is_private:
        print(f"[OK] {d['name']} ({ip}) - {d['vendor']}")
        ok += 1
    else:
        print(f"[SKIP] {d['name']} ({ip}) - не приватный адрес")
        skipped += 1

print(f"Итого: допущено {ok}, отклонено {skipped}")
EOF
python3 check_inventory.py`,
      solutionNotes:
        'Именно такой защитный фильтр реализован в config.py проекта NetGuard, чтобы исключить случайную проверку внешних адресов.',
    },
    quiz: [
      {
        id: 1,
        question: 'Зачем нужен модуль venv в проектах на Python?',
        options: [
          'Он ускоряет выполнение циклов в 10 раз',
          'Он изолирует библиотеки конкретного проекта, чтобы они не конфликтовали с системой и другими проектами',
          'Он заменяет firewall',
          'Он автоматически отправляет код на GitHub',
        ],
        correctIndex: 1,
        explanation:
          'У каждого проекта своё виртуальное окружение с точными версиями зависимостей.',
      },
      {
        id: 2,
        question: 'Что возвращает sock.connect_ex((host, port)), если TCP-порт открыт?',
        options: ['True', '200', '0', '"open"'],
        correctIndex: 2,
        explanation:
          'connect_ex возвращает код ошибки ОС: 0 означает отсутствие ошибки (соединение успешно установлено).',
      },
      {
        id: 3,
        question: 'Как быстро проверить синтаксис JSON-файла прямо из терминала?',
        options: [
          'chmod +x devices.json',
          'python3 -m json.tool devices.json',
          'ping devices.json',
          'ls -la devices.json',
        ],
        correctIndex: 1,
        explanation:
          'Встроенный модуль json.tool красиво форматирует JSON или сообщает строку и столбец синтаксической ошибки.',
      },
    ],
    sources: [
      {
        title: 'Python 3 Official Documentation — Standard Library',
        url: 'https://docs.python.org/3/library/',
        domain: 'docs.python.org',
        status: 'Открытая официальная документация (pathlib, json, ipaddress, socket, venv).',
      },
      {
        title: 'Automate the Boring Stuff with Python',
        url: 'https://automatetheboringstuff.com/',
        domain: 'automatetheboringstuff.com',
        status: 'Бесплатная онлайн-книга для старта автоматизации.',
      },
    ],
  },

  netmiko: {
    meta: CODE_NETMIKO_META,
    introBanner:
      'Запускайте SSH-скрипты только на собственных роутерах, домашних лабораториях (GNS3/EVE-NG/CHR) или разрешённых песочницах Cisco DevNet.',
    plainIntro: [
      'netmiko — самая популярная Python-библиотека для автоматизации сетевого оборудования по SSH. Она построена поверх Paramiko, но сама знает особенности приглашений командной строки (prompts), постраничного вывода (--More--) и команд у десятков вендоров.',
      'Вместо того чтобы вручную открывать PuTTY на 15 роутерах ради команды show ip interface brief или бэкапа конфигурации, один скрипт делает это за секунды и сохраняет файлы с датой.',
      'Главное правило безопасности в netmiko: НИКОГДА не пишите пароли прямо в исходный код — используйте переменные окружения (os.environ) или интерактивный ввод getpass.',
    ],
    analogyTitle: 'Пример из жизни: дирижёр вместо обхода каждого музыканта',
    analogyText:
      'Обычный Paramiko даёт вам «сырую» SSH-трубу, где приходится самому следить, когда роутер закончил печатать длинный вывод. netmiko уже знает, как ведут себя Cisco IOS и MikroTik RouterOS, и аккуратно забирает полный ответ команды.',
    conceptsTitle: 'Главные строительные блоки netmiko',
    concepts: [
      {
        title: 'ConnectHandler',
        subtitle: 'Единая точка подключения',
        body: 'Принимает словарь параметров устройства и сам подбирает драйвер по ключу device_type.',
        benefit: 'Через with ConnectHandler(**dev) сессия SSH закрывается автоматически.',
      },
      {
        title: 'device_type',
        subtitle: 'Точное имя платформы',
        body: 'Для классического Cisco IOS используется "cisco_ios", для MikroTik RouterOS — "mikrotik_routeros".',
        benefit: 'Обеспечивает правильное распознавание промпта и команд.',
      },
      {
        title: 'send_command()',
        subtitle: 'Чтение состояния (show / print)',
        body: 'Отправляет команду просмотра и возвращает её чистый текстовый вывод в переменную Python.',
        benefit: 'Идеально для мониторинга, аудита и резервных копий.',
      },
      {
        title: 'Исключения и секреты',
        subtitle: 'Надёжность в реальной сети',
        body: 'Один выключенный роутер не должен ронять весь скрипт — ловите NetmikoTimeoutException и NetmikoAuthenticationException.',
        benefit: 'Скрипт аккуратно логирует сбой и переходит к следующему устройству.',
      },
    ],
    commands: [
      {
        id: 'nm-install',
        title: 'Установка netmiko внутри виртуального окружения',
        command: `source .venv/bin/activate
python3 -m pip install netmiko
python3 -c "import netmiko; print(netmiko.__version__)"`,
        whatItDoes:
          'Устанавливает библиотеку netmiko и её зависимости (включая paramiko) строго в активное окружение .venv и проверяет версию.',
        expectedOutput: `Successfully installed netmiko-4.x.x paramiko-...
4.x.x`,
        tip: 'После установки сохраните список зависимостей: python3 -m pip freeze > requirements.txt.',
      },
      {
        id: 'nm-cisco',
        title: 'Опрос Cisco IOS по SSH с безопасным вводом пароля',
        command: `cat << 'EOF' > check_cisco.py
from getpass import getpass
from netmiko import ConnectHandler

device = {
    "device_type": "cisco_ios",
    "host": "192.168.10.1",
    "username": "netadmin",
    "password": getpass("SSH password: "),
}

with ConnectHandler(**device) as conn:
    print("Prompt:", conn.find_prompt())
    output = conn.send_command("show ip interface brief")
    print(output)
EOF`,
        whatItDoes:
          'Запрашивает пароль скрытым вводом (не попадает в код и историю bash), подключается к Cisco IOS через ConnectHandler и выводит краткую сводку интерфейсов.',
        expectedOutput: `Prompt: R1#
Interface              IP-Address      OK? Method Status                Protocol
GigabitEthernet0/0     192.168.10.1    YES manual up                    up`,
        tip: 'Оператор **device распаковывает словарь в именованные аргументы функции ConnectHandler.',
      },
      {
        id: 'nm-mikrotik',
        title: 'Резервная копия конфигурации MikroTik RouterOS',
        command: `cat << 'EOF' > backup_mikrotik.py
import os
from datetime import date
from pathlib import Path
from netmiko import ConnectHandler, NetmikoTimeoutException, NetmikoAuthenticationException

device = {
    "device_type": "mikrotik_routeros",
    "host": os.environ["MT_HOST"],
    "username": os.environ["MT_USER"],
    "password": os.environ["MT_PASS"],
    "conn_timeout": 10,
}

try:
    with ConnectHandler(**device) as conn:
        export_text = conn.send_command("/export terse show-sensitive=no")
        out = Path("backups") / f"mikrotik_{date.today().isoformat()}.rsc"
        out.parent.mkdir(exist_ok=True)
        out.write_text(export_text, encoding="utf-8")
        print(f"Сохранено: {out}")
except NetmikoAuthenticationException:
    print("Ошибка: неверный логин или пароль")
except NetmikoTimeoutException:
    print("Ошибка: устройство недоступно по SSH")
EOF`,
        whatItDoes:
          'Берёт адрес, логин и пароль из переменных окружения, делает экспорт RouterOS без открытых секретов и сохраняет его в папку backups/ с сегодняшней датой.',
        expectedOutput: `Сохранено: backups/mikrotik_2026-12-23.rsc`,
        tip: 'Перед запуском в текущей сессии передайте переменные: MT_HOST=192.168.88.1 MT_USER=admin MT_PASS=... python3 backup_mikrotik.py (лучше из .env вне Git).',
      },
    ],
    mistakes: [
      {
        id: 'nm-m-1',
        symptom: 'Unsupported device_type при запуске скрипта.',
        cause: 'Опечатка в имени драйвера (например, "mikrotik" вместо "mikrotik_routeros" или "cisco" вместо "cisco_ios").',
        howToFind: 'Сверьте список поддерживаемых имён на github.com/ktbyers/netmiko.',
        fix: 'Укажите точные строки: "cisco_ios" или "mikrotik_routeros".',
      },
      {
        id: 'nm-m-2',
        symptom: 'Пароли от роутеров оказались внутри Git-коммита.',
        cause: 'Учётные данные были прописаны прямо в словаре device.',
        howToFind: 'Проверьте код на строки "password": "..." перед коммитом.',
        fix: 'Используйте getpass() для ручного запуска или os.environ / SSH-ключи для регулярных задач; скомпрометированные пароли немедленно смените.',
      },
      {
        id: 'nm-m-3',
        symptom: 'Скрипт падает на первом выключенном устройстве из списка и не опрашивает остальные.',
        cause: 'Вызов ConnectHandler не обёрнут в try/except.',
        howToFind: 'В трассировке видите NetmikoTimeoutException или socket.timeout.',
        fix: 'Оберните обработку каждого хоста в try/except, записывая ошибку в отчёт и продолжая цикл.',
      },
    ],
    lab: {
      title: 'Лабораторное задание: скрипт массового опроса (dry-run + backup)',
      scenario:
        'В вашей лаборатории есть 2 виртуальных роутера (Cisco IOS в Packet Tracer/GNS3/EVE-NG или MikroTik CHR). Нужно собрать show ip interface brief / /ip address print и сохранить результат в отдельные файлы.',
      steps: [
        'Подготовьте inventory.json только с host, name и device_type (без паролей!).',
        'Запрашивайте логин и пароль один раз при запуске через input() и getpass().',
        'В цикле по устройствам подключайтесь через with ConnectHandler(**conn_params) с обработкой таймаута и ошибки входа.',
        'Сохраняйте вывод каждого устройства в backups/<name>.txt и проверьте, что файлы не пустые.',
      ],
      solutionTitle: 'Каркас решения (multi_backup.py)',
      solutionCommands: `cat << 'EOF' > multi_backup.py
import json
from getpass import getpass
from pathlib import Path
from netmiko import ConnectHandler, NetmikoTimeoutException, NetmikoAuthenticationException

username = input("SSH user: ")
password = getpass("SSH password: ")
devices = json.loads(Path("inventory.json").read_text(encoding="utf-8"))
Path("backups").mkdir(exist_ok=True)

for d in devices:
    cmd = "show ip interface brief" if d["device_type"] == "cisco_ios" else "/ip address print"
    params = {
        "device_type": d["device_type"],
        "host": d["host"],
        "username": username,
        "password": password,
        "conn_timeout": 10,
    }
    try:
        with ConnectHandler(**params) as conn:
            out = conn.send_command(cmd)
        target = Path("backups") / f"{d['name']}.txt"
        target.write_text(out, encoding="utf-8")
        print(f"[OK] {d['name']} -> {target}")
    except (NetmikoTimeoutException, NetmikoAuthenticationException) as err:
        print(f"[ERR] {d['name']}: {err}")
EOF`,
      solutionNotes:
        'Хорошая привычка перед любыми изменениями на реальной сети — всегда начинать со скриптов только на чтение (show / print / export) и хранить копию прежнего конфига.',
    },
    quiz: [
      {
        id: 1,
        question: 'Какое значение device_type используется в netmiko для MikroTik RouterOS?',
        options: ['routeros', 'mikrotik', 'mikrotik_routeros', 'mt_ssh'],
        correctIndex: 2,
        explanation: 'Официальное имя платформы в netmiko — "mikrotik_routeros".',
      },
      {
        id: 2,
        question: 'Почему ConnectHandler рекомендуют использовать с конструкцией with?',
        options: [
          'Она шифрует пароль алгоритмом RSA',
          'Она гарантированно закрывает SSH-сессию после выхода из блока, даже если возникла ошибка',
          'Она автоматически меняет конфигурацию роутера',
          'Без with нельзя импортировать netmiko',
        ],
        correctIndex: 1,
        explanation:
          'Контекстный менеджер освобождает VTY-линии на Cisco и SSH-сессии на MikroTik, не оставляя «зависших» подключений.',
      },
      {
        id: 3,
        question: 'Где безопаснее всего передавать пароль в учебный скрипт netmiko?',
        options: [
          'В комментарии первой строки скрипта',
          'Прямо в словаре device внутри файла, который уходит в Git',
          'Через getpass(), переменные окружения или SSH-ключи',
          'В названии файла .py',
        ],
        correctIndex: 2,
        explanation:
          'Секреты никогда не должны храниться в исходном коде или системе контроля версий.',
      },
    ],
    sources: [
      {
        title: 'ktbyers/netmiko — Official Repository',
        url: 'https://github.com/ktbyers/netmiko',
        domain: 'github.com',
        status: 'Открытый репозиторий; проверены ConnectHandler, cisco_ios и mikrotik_routeros.',
      },
      {
        title: 'Cisco DevNet — Network Automation',
        url: 'https://developer.cisco.com/',
        domain: 'developer.cisco.com',
        status: 'Официальные песочницы и учебные модули; для доступа к sandbox нужен аккаунт.',
      },
    ],
  },

  go: {
    meta: CODE_GO_META,
    plainIntro: [
      'Go (Golang) — язык, на котором написаны Docker, Kubernetes, Terraform и Prometheus. Он прост в синтаксисе, строго типизирован и компилируется в один самостоятельный бинарный файл.',
      'Для DevOps и сетевого инженера это огромный плюс: вы собираете маленькую утилиту проверки портов или HTTP-сервис на своей машине, копируете один файл на любой Linux-сервер — и он работает без установки Python, venv и pip.',
      'В этом уроке вы создадите модуль через go mod init, разберётесь с явной проверкой ошибок if err != nil и соберёте собственную быструю CLI-утилиту проверки доступности TCP-порта.',
    ],
    analogyTitle: 'Пример из жизни: готовый мультитул против набора «собери сам»',
    analogyText:
      'Скрипт на Python требует, чтобы на целевом сервере стояла нужная версия интерпретатора и все библиотеки из requirements.txt. Скомпилированный Go-файл — это готовая запаянная коробочка: скопировал и запустил.',
    conceptsTitle: 'Ключевые особенности Go для DevOps',
    concepts: [
      {
        title: 'go mod init',
        subtitle: 'Файл go.mod в корне проекта',
        body: 'Объявляет имя модуля и фиксирует версию Go и внешних зависимостей (аналог связки package.json / requirements.txt).',
        benefit: 'Предсказуемая сборка на любой машине и в CI/CD.',
      },
      {
        title: 'if err != nil',
        subtitle: 'Ошибки — обычные значения',
        body: 'Вместо скрытых исключений функции возвращают пару (result, err). Программист явно решает, что делать при сбое.',
        benefit: 'Сложно забыть обработать таймаут или недоступный хост.',
      },
      {
        title: 'Стандартная библиотека',
        subtitle: 'flag, net, net/http, encoding/json',
        body: 'В Go из коробки есть всё для CLI-утилит, TCP/HTTP-клиентов, серверов и многопоточности (горутины).',
        benefit: 'Минимум сторонних пакетов — выше безопасность.',
      },
      {
        title: 'go build',
        subtitle: 'Один бинарный файл',
        body: 'Компилирует проект в исполняемый файл (можно даже кросс-компилировать под Linux прямо с macOS или Windows).',
        benefit: 'Крошечные Docker-образы и мгновенный запуск.',
      },
    ],
    commands: [
      {
        id: 'go-init',
        title: 'Инициализация нового Go-модуля',
        command: `mkdir -p ~/labs/portprobe && cd ~/labs/portprobe
go version
go mod init example.com/portprobe
cat go.mod`,
        whatItDoes:
          'Проверяет установленную версию Go и создаёт файл go.mod с корневым именем модуля.',
        expectedOutput: `go version go1.22.x linux/amd64
go: creating new go.mod: module example.com/portprobe
module example.com/portprobe

go 1.22`,
        tip: 'Если публикуете утилиту на GitHub, в качестве имени модуля указывайте путь вида github.com/ваш_ник/portprobe.',
      },
      {
        id: 'go-cli-probe',
        title: 'Мини-утилита проверки TCP-порта (main.go)',
        command: `cat << 'EOF' > main.go
package main

import (
	"flag"
	"fmt"
	"net"
	"os"
	"time"
)

func main() {
	host := flag.String("host", "127.0.0.1", "адрес хоста")
	port := flag.Int("port", 22, "TCP-порт для проверки")
	timeout := flag.Duration("timeout", 2*time.Second, "таймаут ожидания")
	flag.Parse()

	addr := fmt.Sprintf("%s:%d", *host, *port)
	conn, err := net.DialTimeout("tcp", addr, *timeout)
	if err != nil {
		fmt.Printf("[CLOSED] %s (%v)\\n", addr, err)
		os.Exit(1)
	}
	defer conn.Close()
	fmt.Printf("[OPEN] %s\\n", addr)
}
EOF
go run . -host 127.0.0.1 -port 22`,
        whatItDoes:
          'Читает флаги командной строки, пытается установить TCP-соединение с таймаутом и возвращает код выхода 0 при успехе или 1 при ошибке (удобно для bash-скриптов и CI).',
        expectedOutput: `[OPEN] 127.0.0.1:22`,
        tip: 'Ключевое слово defer conn.Close() гарантирует закрытие соединения при выходе из функции.',
      },
      {
        id: 'go-build',
        title: 'Сборка одного переносимого бинарника',
        command: `go build -o portprobe .
ls -lh portprobe
./portprobe -host 127.0.0.1 -port 22`,
        whatItDoes:
          'Компилирует код в готовый исполняемый файл portprobe, который можно запускать напрямую без go run.',
        expectedOutput: `-rwxr-xr-x 1 student student 2.6M Dec 23 12:10 portprobe
[OPEN] 127.0.0.1:22`,
        tip: 'Функция fmt.Sprintf("%s:%d", ...) корректно собирает строку адреса, а при проверке IPv6 лучше использовать net.JoinHostPort(host, strconv.Itoa(port)).',
      },
    ],
    mistakes: [
      {
        id: 'go-m-1',
        symptom: 'Ошибки компиляции imported and not used или declared and not used.',
        cause: 'Go принципиально не даёт оставить неиспользуемый импорт или переменную.',
        howToFind: 'Компилятор сам указывает точную строку и имя переменной.',
        fix: 'Удалите лишний импорт/переменную (или временно замените на _ только если это осознанно).',
      },
      {
        id: 'go-m-2',
        symptom: 'Забыт go.mod — команда go run . жалуется go.mod file not found.',
        cause: 'Не была выполнена инициализация модуля в корне папки.',
        howToFind: 'Проверьте ls -la в текущем каталоге.',
        fix: 'Выполните go mod init example.com/имя_проекта.',
      },
      {
        id: 'go-m-3',
        symptom: 'После ошибки соединения программа всё равно вызывает conn.Close() и падает (nil pointer).',
        cause: 'defer conn.Close() был написан ДО проверки if err != nil.',
        howToFind: 'Посмотрите порядок строк после вызова net.DialTimeout.',
        fix: 'Всегда ставьте defer conn.Close() только ПОСЛЕ успешной проверки if err != nil.',
      },
    ],
    lab: {
      title: 'Лабораторное задание: проверка списка портов одной утилитой',
      scenario:
        'Доработайте утилиту portprobe так, чтобы она проверяла сразу несколько локальных портов (например, 22, 80, 8765) на 127.0.0.1 и печатала аккуратную таблицу OPEN/CLOSED.',
      steps: [
        'Инициализируйте модуль go mod init example.com/portprobe.',
        'Создайте срез ports := []int{22, 80, 8765}.',
        'В цикле for _, port := range ports вызывайте net.DialTimeout с таймаутом 1*time.Second.',
        'Соберите бинарник через go build -o portprobe . и запустите его.',
      ],
      solutionTitle: 'Пример решения (main.go)',
      solutionCommands: `cat << 'EOF' > main.go
package main

import (
	"fmt"
	"net"
	"strconv"
	"time"
)

func main() {
	host := "127.0.0.1"
	ports := []int{22, 80, 8765}

	for _, p := range ports {
		addr := net.JoinHostPort(host, strconv.Itoa(p))
		conn, err := net.DialTimeout("tcp", addr, time.Second)
		if err != nil {
			fmt.Printf("%-18s CLOSED\\n", addr)
			continue
		}
		conn.Close()
		fmt.Printf("%-18s OPEN\\n", addr)
	}
}
EOF
go build -o portprobe . && ./portprobe`,
      solutionNotes:
        'Здесь использован net.JoinHostPort — это лучшая практика в Go, так как она корректно оборачивает IPv6-адреса в квадратные скобки.',
    },
    quiz: [
      {
        id: 1,
        question: 'Какой файл создаёт команда go mod init?',
        options: ['package.json', 'go.mod', 'requirements.txt', 'Makefile'],
        correctIndex: 1,
        explanation:
          'go.mod задаёт имя модуля, версию Go и отслеживает зависимости проекта.',
      },
      {
        id: 2,
        question: 'Почему Go часто выбирают для написания DevOps-утилит?',
        options: [
          'Он компилируется в один самостоятельный бинарный файл и имеет богатую сетевую stdlib',
          'Он работает только внутри браузера',
          'Его не нужно компилировать в принципе',
          'Он автоматически настраивает роутеры MikroTik без SSH',
        ],
        correctIndex: 0,
        explanation:
          'Готовый бинарник легко копировать на любой сервер и упаковывать в минимальные Docker-образы.',
      },
      {
        id: 3,
        question: 'Где правильно писать defer conn.Close()?',
        options: [
          'В самом начале функции main',
          'Сразу до вызова net.DialTimeout',
          'Сразу ПОСЛЕ блока if err != nil { ... }',
          'После return',
        ],
        correctIndex: 2,
        explanation:
          'При ошибке conn может быть nil, поэтому закрывать соединение нужно только после подтверждения, что err == nil.',
      },
    ],
    sources: [
      {
        title: 'Go Official Getting Started Tutorial',
        url: 'https://go.dev/doc/tutorial/getting-started',
        domain: 'go.dev',
        status: 'Открытая официальная документация; проверены go mod init и go run .',
      },
      {
        title: 'A Tour of Go',
        url: 'https://go.dev/tour/',
        domain: 'go.dev',
        status: 'Бесплатный интерактивный учебник прямо в браузере.',
      },
      {
        title: 'Go by Example',
        url: 'https://gobyexample.com/',
        domain: 'gobyexample.com',
        status: 'Открытые короткие примеры по флагам, ошибкам и сети.',
      },
    ],
  },
};
