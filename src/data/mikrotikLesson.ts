export interface MikroTikCommand {
  id: string;
  section: 'base' | 'ip_dhcp' | 'nat_fw';
  title: string;
  command: string;
  whatItDoes: string;
  expectedOutput: string;
  tip: string;
}

export interface MikroTikMistake {
  id: string;
  symptom: string;
  cause: string;
  howToFind: string;
  fix: string;
}

export interface MikroTikQuizQuestion {
  id: number;
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

export interface MikroTikSource {
  title: string;
  url: string;
  domain: string;
  status: string;
}

export const MIKROTIK_LESSON_META = {
  id: 'lesson-mikrotik-basics',
  number: '02',
  title: 'MikroTik: первичная настройка, IP, DHCP, NAT и firewall',
  category: 'MikroTik' as const,
  level: 'С нуля' as const,
  duration: '25–30 мин',
  summary:
    'Как с нуля безопасно поднять роутер MikroTik (RouterOS v7): имя и учётные записи, bridge и IP-адреса, раздача адресов по DHCP, выход в интернет через NAT masquerade и защита цепочками input/forward.',
  tags: ['MikroTik', 'RouterOS', 'DHCP', 'NAT', 'Masquerade', 'Firewall', 'input', 'forward'],
};

export const MIKROTIK_COMMANDS: MikroTikCommand[] = [
  {
    id: 'mt-init-user',
    section: 'base',
    title: 'Первичная настройка: имя, новый админ и отключение лишних сервисов',
    command: `/system/identity/set name="LAB-R1"
/user/add name=netadmin group=full password="StrongLabPassword!23"
/ip/service/disable telnet,ftp,www,api,api-ssl`,
    whatItDoes:
      'Задаёт понятное имя устройства, создаёт своего администратора с полными правами и отключает небезопасные сервисы управления (Telnet, FTP, открытый HTTP). После проверки входа под netadmin отключите стандартного admin.',
    expectedOutput: `[admin@MikroTik] > /system/identity/set name="LAB-R1"
[netadmin@LAB-R1] > /ip/service/print
Flags: X - DISABLED, I - INVALID
#   NAME     PORT  CERTIFICATE
0 X telnet     23
1 X ftp        21
2 X www        80
3   ssh        22
4   winbox   8291`,
    tip: 'Никогда не отключайте старого пользователя admin, пока не убедились в отдельном окне терминала, что вход под netadmin работает.',
  },
  {
    id: 'mt-bridge-ip',
    section: 'ip_dhcp',
    title: 'Создание LAN-моста (bridge) и назначение IP-адресов',
    command: `/interface/bridge/add name=bridge-lan
/interface/bridge/port/add bridge=bridge-lan interface=ether2
/interface/bridge/port/add bridge=bridge-lan interface=ether3
/ip/address/add address=192.168.88.1/24 interface=bridge-lan
/ip/dhcp-client/add interface=ether1 disabled=no`,
    whatItDoes:
      'Объединяет локальные порты ether2 и ether3 в один L2-коммутатор bridge-lan, назначает ему IP шлюза 192.168.88.1/24, а на внешний порт ether1 (WAN) включает получение адреса от провайдера по DHCP.',
    expectedOutput: `[netadmin@LAB-R1] > /ip/address/print
Flags: D - DYNAMIC
Columns: ADDRESS, NETWORK, INTERFACE
#   ADDRESS           NETWORK       INTERFACE
0   192.168.88.1/24   192.168.88.0  bridge-lan
1 D 203.0.113.10/24   203.0.113.0   ether1`,
    tip: 'В RouterOS адрес всегда назначается на сам bridge-lan, а не на отдельные порты-участники (ether2/ether3).',
  },
  {
    id: 'mt-dhcp-srv',
    section: 'ip_dhcp',
    title: 'Настройка DHCP-сервера для локальной сети',
    command: `/ip/pool/add name=pool-lan ranges=192.168.88.10-192.168.88.254
/ip/dhcp-server/network/add address=192.168.88.0/24 gateway=192.168.88.1 dns-server=192.168.88.1
/ip/dhcp-server/add name=dhcp-lan interface=bridge-lan address-pool=pool-lan disabled=no
/ip/dns/set allow-remote-requests=yes servers=1.1.1.1,8.8.8.8`,
    whatItDoes:
      'Создаёт пул свободных IP, параметры сети (шлюз и DNS), привязывает DHCP-сервер к bridge-lan и разрешает роутеру кэшировать DNS-запросы клиентов LAN.',
    expectedOutput: `[netadmin@LAB-R1] > /ip/dhcp-server/lease/print
Columns: ADDRESS, MAC-ADDRESS, HOST-NAME, SERVER, STATUS
# ADDRESS        MAC-ADDRESS        HOST-NAME  SERVER    STATUS
0 192.168.88.50  AA:BB:CC:11:22:33  student-pc dhcp-lan  bound`,
    tip: 'Флаг bound означает, что клиент успешно получил адрес. Альтернатива вручную — интерактивный мастер /ip/dhcp-server/setup.',
  },
  {
    id: 'mt-nat',
    section: 'nat_fw',
    title: 'NAT (masquerade) для выхода локальной сети в интернет',
    command: `/interface/list/add name=WAN
/interface/list/add name=LAN
/interface/list/member/add list=WAN interface=ether1
/interface/list/member/add list=LAN interface=bridge-lan
/ip/firewall/nat/add chain=srcnat action=masquerade out-interface-list=WAN comment="LAN to WAN NAT"`,
    whatItDoes:
      'Группирует интерфейсы в списки WAN и LAN и подменяет частный адрес источника (192.168.88.50) на внешний IP порта ether1 (203.0.113.10), чтобы серверы в интернете знали, куда вернуть ответ.',
    expectedOutput: `[netadmin@LAB-R1] > /ip/firewall/nat/print
0  chain=srcnat action=masquerade out-interface-list=WAN
   ;;; LAN to WAN NAT`,
    tip: 'masquerade удобнее src-nat, когда внешний IP провайдера динамический — RouterOS сама подставляет текущий адрес ether1.',
  },
  {
    id: 'mt-fw',
    section: 'nat_fw',
    title: 'Базовый stateful Firewall: защита input и forward',
    command: `/ip/firewall/filter/add chain=input action=accept connection-state=established,related,untracked comment="accept established input"
/ip/firewall/filter/add chain=input action=drop connection-state=invalid comment="drop invalid input"
/ip/firewall/filter/add chain=input action=drop in-interface-list=!LAN comment="drop all not from LAN"

/ip/firewall/filter/add chain=forward action=accept connection-state=established,related,untracked comment="accept established forward"
/ip/firewall/filter/add chain=forward action=drop connection-state=invalid comment="drop invalid forward"
/ip/firewall/filter/add chain=forward action=drop connection-state=new connection-nat-state=!dstnat in-interface-list=WAN comment="drop unsolicited WAN forward"`,
    whatItDoes:
      'Цепочка input защищает САМ роутер (SSH, WinBox, DNS), а forward — трафик устройств за роутером. Сначала разрешаются ответы по уже открытым соединениям (established,related), затем отбрасывается всё непрошенное из WAN.',
    expectedOutput: `[netadmin@LAB-R1] > /ip/firewall/filter/print
0  chain=input   action=accept connection-state=established,related,untracked
1  chain=input   action=drop   connection-state=invalid
2  chain=input   action=drop   in-interface-list=!LAN
3  chain=forward action=accept connection-state=established,related,untracked
4  chain=forward action=drop   connection-state=invalid
5  chain=forward action=drop   connection-state=new connection-nat-state=!dstnat in-interface-list=WAN`,
    tip: 'Порядок правил критичен! Правила проверяются сверху вниз до первого совпадения. Если включить allow-remote-requests=yes в DNS, правило drop not from LAN обязательно — иначе роутер станет открытым DNS-резолвером для атак!',
  },
];

export const MIKROTIK_MISTAKES: MikroTikMistake[] = [
  {
    id: 'mt-m1',
    symptom: 'После добавления правила drop in-interface-list=!LAN вы мгновенно потеряли доступ к роутеру.',
    cause: 'Правило drop поставили выше разрешающего accept established,related либо забыли добавить bridge-lan в список LAN.',
    howToFind: 'Подключитесь по MAC-адресу в WinBox (соседний сегмент) или проверьте /interface/list/member/print.',
    fix: 'Перед настройкой firewall всегда включайте Safe Mode (Ctrl+X в CLI) — при обрыве связи RouterOS сама откатит последнее изменение!',
  },
  {
    id: 'mt-m2',
    symptom: 'ПК получает IP 192.168.88.50 по DHCP, пингует роутер, но интернет не открывается.',
    cause: 'Не настроено правило masquerade в /ip/firewall/nat либо в нём указан неверный out-interface.',
    howToFind: 'Проверьте /ip/firewall/nat/print — счётчик пакетов (Packets/Bytes) должен расти при обращении к сайтам.',
    fix: 'Убедитесь, что out-interface-list=WAN указывает именно на порт провайдера (ether1), а не на LAN.',
  },
  {
    id: 'mt-m3',
    symptom: 'ПК получает IP от DHCP, но не открывает сайты по имени и не знает шлюз.',
    cause: 'Создали пул и DHCP-сервер, но забыли добавить запись в /ip/dhcp-server/network.',
    howToFind: 'Выполните /ip/dhcp-server/network/print — таблица окажется пустой или с неверным gateway.',
    fix: 'Добавьте строку /ip/dhcp-server/network/add address=192.168.88.0/24 gateway=192.168.88.1 dns-server=192.168.88.1.',
  },
  {
    id: 'mt-m4',
    symptom: 'На роутер пытаются ломиться боты по SSH/WinBox, а в логах появляются запросы к DNS из интернета.',
    cause: 'Оставлены открытые сервисы и отсутствует правило drop in-interface-list=!LAN в цепочке input.',
    howToFind: 'Проверьте /ip/service/print, /log/print и наличие правил input в /ip/firewall/filter/print.',
    fix: 'Отключите telnet/ftp/www/api и обязательно закройте входящий трафик из WAN в цепочке input.',
  },
];

export const MIKROTIK_LAB = {
  title: 'Базовая сборка офисного роутера MikroTik с нуля',
  goal: 'Настроить виртуальный MikroTik CHR (в GNS3/EVE-NG) или тестовый роутер в домашней лаборатории так, чтобы клиент в LAN получил IP, вышел наружу через NAT и сам роутер был защищён от входящих соединений из WAN.',
  topology: [
    'ether1 (WAN): подключён к виртуальному NAT/провайдеру (получает IP по DHCP, например 203.0.113.10/24)',
    'ether2, ether3 (LAN): объединены в bridge-lan (192.168.88.1/24)',
    'Клиент PC-LAN: подключён к ether2, получает IP, шлюз и DNS автоматически по DHCP',
    'Внешний хост (тест): имитирует непрошеное подключение к ether1 — должен блокироваться firewall',
  ],
  tasks: [
    'Включите Safe Mode (Ctrl+X), задайте имя LAB-R1 и создайте отдельного пользователя netadmin.',
    'Соберите bridge-lan из ether2 и ether3 и назначьте адрес 192.168.88.1/24.',
    'Поднимите DHCP-клиент на ether1 и DHCP-сервер (pool + network + server) на bridge-lan.',
    'Создайте списки интерфейсов WAN/LAN и правило srcnat masquerade на выход через WAN.',
    'Добавьте правила stateful firewall для цепочек input и forward (accept established,related → drop invalid → drop from WAN).',
    'Отключите небезопасные сервисы (telnet, ftp, www, api, api-ssl).',
  ],
  solutionRouterOs: `/system/identity/set name="LAB-R1"
/user/add name=netadmin group=full password="StrongLabPassword!23"
/ip/service/disable telnet,ftp,www,api,api-ssl

/interface/bridge/add name=bridge-lan
/interface/bridge/port/add bridge=bridge-lan interface=ether2
/interface/bridge/port/add bridge=bridge-lan interface=ether3

/interface/list/add name=WAN
/interface/list/add name=LAN
/interface/list/member/add list=WAN interface=ether1
/interface/list/member/add list=LAN interface=bridge-lan

/ip/address/add address=192.168.88.1/24 interface=bridge-lan
/ip/dhcp-client/add interface=ether1 disabled=no

/ip/pool/add name=pool-lan ranges=192.168.88.10-192.168.88.254
/ip/dhcp-server/network/add address=192.168.88.0/24 gateway=192.168.88.1 dns-server=192.168.88.1
/ip/dhcp-server/add name=dhcp-lan interface=bridge-lan address-pool=pool-lan disabled=no
/ip/dns/set allow-remote-requests=yes servers=1.1.1.1,8.8.8.8

/ip/firewall/nat/add chain=srcnat action=masquerade out-interface-list=WAN comment="LAN to WAN NAT"

/ip/firewall/filter/add chain=input action=accept connection-state=established,related,untracked
/ip/firewall/filter/add chain=input action=drop connection-state=invalid
/ip/firewall/filter/add chain=input action=drop in-interface-list=!LAN

/ip/firewall/filter/add chain=forward action=accept connection-state=established,related,untracked
/ip/firewall/filter/add chain=forward action=drop connection-state=invalid
/ip/firewall/filter/add chain=forward action=drop connection-state=new connection-nat-state=!dstnat in-interface-list=WAN`,
  verifyNote:
    'Проверьте: /ip/dhcp-server/lease/print (есть запись bound), /ip/firewall/nat/print (растёт счётчик пакетов) и /ip/firewall/filter/print stats (правила drop из WAN ловят лишние попытки). После проверки выключите учётку admin: /user/disable admin.',
};

export const MIKROTIK_QUIZ: MikroTikQuizQuestion[] = [
  {
    id: 1,
    question: 'Какая цепочка firewall в MikroTik защищает САМ роутер (его SSH, WinBox и DNS)?',
    options: [
      'forward',
      'input',
      'srcnat',
    ],
    correctIndex: 1,
    explanation:
      'Цепочка input обрабатывает пакеты, адресованные самому роутеру. Цепочка forward нужна для транзитного трафика, который идёт сквозь роутер между LAN и WAN.',
  },
  {
    id: 2,
    question: 'Зачем правило accept connection-state=established,related ставится ВЫШЕ правила drop?',
    options: [
      'Чтобы ответы на запросы, начатые вами из LAN, свободно возвращались обратно',
      'Чтобы отключить шифрование HTTPS',
      'Порядок правил в MikroTik не имеет значения',
    ],
    correctIndex: 0,
    explanation:
      'Правила проверяются сверху вниз до первого совпадения. Если поставить drop выше, роутер отбросит даже ответные пакеты сайтов, которые вы сами открыли.',
  },
  {
    id: 3,
    question: 'Что делает действие masquerade в цепочке srcnat?',
    options: [
      'Шифрует весь Wi-Fi трафик паролем WPA3',
      'Заменяет частный IP источника (из LAN) на текущий внешний IP исходящего WAN-интерфейса',
      'Автоматически выдаёт IP-адреса телефонам в локальной сети',
    ],
    correctIndex: 1,
    explanation:
      'Частные адреса 192.168.88.x не маршрутизируются в интернете. Masquerade подменяет их на внешний IP роутера и запоминает соответствие в таблице соединений (conntrack).',
  },
  {
    id: 4,
    question: 'Зачем включать Safe Mode (Ctrl+X) перед изменением правил firewall на MikroTik?',
    options: [
      'Он увеличивает скорость Wi-Fi в два раза',
      'При потере связи с роутером все изменения в этой сессии автоматически откатятся назад',
      'Он скрывает роутер от других устройств в локальной сети',
    ],
    correctIndex: 1,
    explanation:
      'Safe Mode спасает от случайной блокировки самого себя: если неудачное правило drop оборвало SSH/WinBox, RouterOS вернёт рабочую конфигурацию.',
  },
  {
    id: 5,
    question: 'ПК получил IP от DHCP MikroTik, но не получил адрес шлюза (Gateway) и DNS. Какой раздел не настроен?',
    options: [
      '/ip/dhcp-server/network',
      '/system/identity',
      '/ip/service',
    ],
    correctIndex: 0,
    explanation:
      'Пул задаёт только диапазон адресов, а параметры подсети (gateway, dns-server, маска) выдаются клиентам именно из /ip/dhcp-server/network.',
  },
];

export const MIKROTIK_SOURCES: MikroTikSource[] = [
  {
    title: 'MikroTik Help — Firewall Filter (цепочки input/forward, connection-state)',
    url: 'https://help.mikrotik.com/docs/spaces/ROS/pages/328513/Filter',
    domain: 'help.mikrotik.com',
    status: 'Публичная документация — проверен синтаксис RouterOS v7 и порядок правил.',
  },
  {
    title: 'MikroTik Help — NAT (srcnat и action=masquerade)',
    url: 'https://help.mikrotik.com/docs/spaces/ROS/pages/3211299/NAT',
    domain: 'help.mikrotik.com',
    status: 'Публичная документация — проверены параметры srcnat/masquerade.',
  },
  {
    title: 'MikroTik Help — DHCP Server (/ip/pool, /ip/dhcp-server/network)',
    url: 'https://help.mikrotik.com/docs/spaces/ROS/pages/24805500/DHCP',
    domain: 'help.mikrotik.com',
    status: 'Публичная документация — проверены шаги настройки DHCP-сервера в RouterOS.',
  },
  {
    title: 'MikroTik Forum — разбор реальных конфигураций',
    url: 'https://forum.mikrotik.com/',
    domain: 'forum.mikrotik.com',
    status: 'Сообщество (для чтения вопросов и примеров; часть ссылок может требовать входа для публикации).',
  },
];
