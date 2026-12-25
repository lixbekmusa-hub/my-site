export interface CommandExample {
  id: string;
  platform: 'cisco' | 'mikrotik';
  title: string;
  command: string;
  whatItDoes: string;
  expectedOutput: string;
  tip: string;
}

export interface MistakeItem {
  id: string;
  symptom: string;
  cause: string;
  howToFind: string;
  fix: string;
}

export interface LessonQuizQuestion {
  id: number;
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

export interface SourceReference {
  title: string;
  url: string;
  domain: string;
  status: string;
}

export const ROUTER_LESSON_META = {
  id: 'lesson-router-basics',
  title: 'Как работает роутер',
  category: 'Сети' as const,
  level: 'С нуля' as const,
  duration: '15–20 мин',
  summary:
    'Как пакет переходит из одной сети в другую, зачем меняются MAC-адреса при неизменных IP и как читать таблицу маршрутизации на Cisco IOS и MikroTik RouterOS.',
  tags: ['Роутер', 'L3', 'IP', 'MAC', 'ARP', 'Cisco IOS', 'RouterOS', 'Packet Tracer'],
};

export const ROUTER_COMMANDS: CommandExample[] = [
  {
    id: 'cisco-route',
    platform: 'cisco',
    title: 'Посмотреть таблицу маршрутизации',
    command: 'show ip route',
    whatItDoes:
      'Показывает все известные роутеру сети и через какой интерфейс или следующий роутер (next-hop) отправлять пакеты.',
    expectedOutput: `R1# show ip route
Codes: L - local, C - connected, S - static, O - OSPF

C    10.20.30.0/24 is directly connected, GigabitEthernet0/1
L    10.20.30.1/32 is directly connected, GigabitEthernet0/1
C    192.168.10.0/24 is directly connected, GigabitEthernet0/0
L    192.168.10.1/32 is directly connected, GigabitEthernet0/0`,
    tip: 'Буква C означает напрямую подключённую подсеть (connected), L — точный /32 адрес самого интерфейса роутера (local), S — статический маршрут.',
  },
  {
    id: 'cisco-int-brief',
    platform: 'cisco',
    title: 'Проверить IP и состояние интерфейсов',
    command: 'show ip interface brief',
    whatItDoes:
      'Короткая сводка по каждому порту роутера: назначенный IP, включён ли порт (Status) и работает ли канальный уровень (Protocol).',
    expectedOutput: `R1# show ip interface brief
Interface              IP-Address      OK? Method Status                Protocol
GigabitEthernet0/0     192.168.10.1    YES manual up                    up
GigabitEthernet0/1     10.20.30.1      YES manual up                    up`,
    tip: 'Если Status равен administratively down, на интерфейсе не выполнена команда no shutdown.',
  },
  {
    id: 'cisco-arp',
    platform: 'cisco',
    title: 'Посмотреть ARP-таблицу роутера',
    command: 'show ip arp',
    whatItDoes:
      'Показывает соответствия IP-адресов и MAC-адресов устройств, с которыми роутер недавно обменивался пакетами.',
    expectedOutput: `R1# show ip arp
Protocol  Address          Age (min)  Hardware Addr   Type   Interface
Internet  192.168.10.10           2   aaaa.aa11.1111  ARPA   GigabitEthernet0/0
Internet  10.20.30.50             1   dddd.dd55.5555  ARPA   GigabitEthernet0/1`,
    tip: 'Cisco выводит MAC группами по 4 hex-символа через точку (aaaa.aa11.1111), но это тот же адрес AA:AA:AA:11:11:11.',
  },
  {
    id: 'mt-route',
    platform: 'mikrotik',
    title: 'Посмотреть таблицу маршрутизации',
    command: '/ip/route/print',
    whatItDoes:
      'Выводит маршруты RouterOS с флагами: D (dynamic), A (active), c (connect), s (static). Можно уточнить: /ip/route/print where connect.',
    expectedOutput: `[admin@MikroTik] > /ip/route/print where connect
Flags: D - DYNAMIC; A - ACTIVE; c - CONNECT
Columns: DST-ADDRESS, GATEWAY, ROUTING-TABLE, DISTANCE
#   DST-ADDRESS      GATEWAY   ROUTING-TABLE  DISTANCE
0 DAc 10.20.30.0/24  ether2    main           0
1 DAc 192.168.10.0/24 ether1   main           0`,
    tip: 'В RouterOS v7 используется синтаксис с косой чертой /ip/route/print (или с пробелами /ip route print — оба работают).',
  },
  {
    id: 'mt-addr',
    platform: 'mikrotik',
    title: 'Проверить IP-адреса на интерфейсах',
    command: '/ip/address/print',
    whatItDoes:
      'Показывает, какие IP-адреса и маски назначены на порты или bridge, и активны ли они.',
    expectedOutput: `[admin@MikroTik] > /ip/address/print
Flags: X - DISABLED, I - INVALID; D - DYNAMIC
Columns: ADDRESS, NETWORK, INTERFACE
#   ADDRESS          NETWORK        INTERFACE
0   192.168.10.1/24  192.168.10.0   ether1
1   10.20.30.1/24    10.20.30.0     ether2`,
    tip: 'Флаг X означает, что адрес выключен; флаг I (invalid) — часто из-за выключенного интерфейса или ошибки привязки.',
  },
  {
    id: 'mt-arp',
    platform: 'mikrotik',
    title: 'Посмотреть ARP-таблицу',
    command: '/ip/arp/print',
    whatItDoes:
      'Показывает пары IP и MAC, обнаруженные роутером на локальных интерфейсах.',
    expectedOutput: `[admin@MikroTik] > /ip/arp/print
Flags: D - DYNAMIC; C - COMPLETE
Columns: ADDRESS, MAC-ADDRESS, INTERFACE
#   ADDRESS         MAC-ADDRESS        INTERFACE
0 DC 192.168.10.10  AA:AA:AA:11:11:11  ether1
1 DC 10.20.30.50    DD:DD:DD:55:55:55  ether2`,
    tip: 'Буква C (complete) подтверждает, что устройство ответило на ARP-запрос и его MAC известен.',
  },
];

export const ROUTER_MISTAKES: MistakeItem[] = [
  {
    id: 'm1',
    symptom: 'ПК пингует роутер 192.168.10.1, но не пингует сервер 10.20.30.50.',
    cause: 'На ПК не указан или указан с опечаткой Default Gateway (шлюз по умолчанию).',
    howToFind: 'На Windows: ipconfig, на Linux: ip route. Проверьте строку Default Gateway / default via.',
    fix: 'Укажите на ПК шлюз 192.168.10.1 (IP ближайшего интерфейса роутера в той же подсети).',
  },
  {
    id: 'm2',
    symptom: 'После настройки IP на порту Cisco подсеть не появляется в show ip route.',
    cause: 'На роутерах Cisco интерфейсы по умолчанию выключены (shutdown).',
    howToFind: 'Выполните show ip interface brief — в столбце Status будет administratively down.',
    fix: 'Зайдите в настройки интерфейса и включите его командой no shutdown.',
  },
  {
    id: 'm3',
    symptom: 'Сервер получает запрос, но ping не возвращается (таймаут).',
    cause: 'На сервере не указан шлюз 10.20.30.1 или включён локальный firewall, блокирующий ICMP из другой подсети.',
    howToFind: 'Проверьте ipconfig / ip route на сервере и сделайте ping 10.20.30.1 с самого сервера.',
    fix: 'Задайте правильный шлюз 10.20.30.1 и для теста проверьте правила firewall (разрешить ICMP из своей лаб-подсети).',
  },
  {
    id: 'm4',
    symptom: 'Один ПК думает, что сосед в той же подсети, а другой — нет.',
    cause: 'Перепутана маска подсети (например, на ПК поставили /16 вместо /24).',
    howToFind: 'Сравните маски на ПК, роутере и сервере через ipconfig /all или ip -4 addr.',
    fix: 'Приведите маску к единому виду 255.255.255.0 (/24) на всех устройствах сегмента.',
  },
];

export const PACKET_TRACER_LAB = {
  title: 'Собери свою первую маршрутизацию между двумя сетями',
  goal: 'Соединить две разные IP-сети через один роутер Cisco 2911 (или 1941) в Packet Tracer и добиться успешного ping от PC1 к SRV1.',
  topology: [
    'PC1: IP 192.168.10.10, маска 255.255.255.0, шлюз 192.168.10.1 → порт Fa0/1 свитча SW1',
    'SW1 (2960): порт G0/1 → порт G0/0 роутера R1',
    'R1 (2911): G0/0 = 192.168.10.1/24, G0/1 = 10.20.30.1/24',
    'SRV1: IP 10.20.30.50, маска 255.255.255.0, шлюз 10.20.30.1 → порт G0/1 роутера R1 (медный кроссовер или авто-кабель)',
  ],
  tasks: [
    'Соберите схему из 4 устройств: PC1, SW1, R1 и SRV1.',
    'Настройте IP, маски и шлюзы на PC1 и SRV1.',
    'Настройте оба интерфейса на роутере R1 и включите их.',
    'Проверьте таблицу маршрутизации командой show ip route — должны появиться две строки с кодом C.',
    'Сделайте ping 10.20.30.50 из командной строки PC1 и откройте режим Simulation в Packet Tracer, чтобы увидеть смену MAC-адресов!',
  ],
  solutionCisco: `enable
configure terminal
hostname R1

interface GigabitEthernet0/0
 description LAN-PC
 ip address 192.168.10.1 255.255.255.0
 no shutdown
exit

interface GigabitEthernet0/1
 description LAN-SERVER
 ip address 10.20.30.1 255.255.255.0
 no shutdown
exit

end
write memory

! Проверка:
show ip interface brief
show ip route
show ip arp`,
  verifyNote:
    'На PC1 выполните ping 10.20.30.50. Первый пакет может пропасть (таймаут), пока роутер и ПК выполняют ARP-запрос; со второго пакета все ответы приходят успешно (Reply from 10.20.30.50).',
};

export const ROUTER_QUIZ: LessonQuizQuestion[] = [
  {
    id: 1,
    question: 'Что происходит с IP-адресами источника и назначения, когда обычный роутер пересылает пакет между сетями (без NAT)?',
    options: [
      'Оба IP-адреса полностью заменяются на IP роутера',
      'IP-адреса источника и назначения остаются неизменными',
      'Меняется только Dst IP на адрес свитча',
    ],
    correctIndex: 1,
    explanation:
      'Без NAT обычный роутер НЕ меняет IP-адреса — они нужны, чтобы сервер понял, кто прислал запрос и куда отправлять ответ. Меняются только MAC-адреса канального уровня и уменьшается TTL.',
  },
  {
    id: 2,
    question: 'Какой Dst MAC указывает ПК (192.168.10.10), когда отправляет пакет серверу в другой сети (10.20.30.50)?',
    options: [
      'MAC-адрес сервера SRV1',
      'Широковещательный FF:FF:FF:FF:FF:FF навсегда',
      'MAC-адрес своего шлюза по умолчанию (интерфейса G0/0 роутера)',
    ],
    correctIndex: 2,
    explanation:
      'ARP работает только внутри своей локальной сети (L2-сегмента). ПК не может узнать MAC удалённого сервера, поэтому кладёт в Dst MAC адрес ближайшего роутера (шлюза).',
  },
  {
    id: 3,
    question: 'Зачем роутер уменьшает поле TTL (Time To Live) на 1 на каждом переходе?',
    options: [
      'Чтобы защитить сеть от бесконечного кружения пакета при петле маршрутизации',
      'Чтобы ускорить передачу файла по Ethernet',
      'Чтобы зашифровать заголовок IP-пакета',
    ],
    correctIndex: 0,
    explanation:
      'Если в сети возникнет ошибка маршрутизации (петля), без TTL пакет летал бы бесконечно и забил канал. Когда TTL доходит до 0, роутер отбрасывает пакет и отправляет отправителю ICMP Time Exceeded.',
  },
  {
    id: 4,
    question: 'Что означает буква «C» в выводе Cisco IOS «show ip route» и флаг «c» в MikroTik «/ip/route/print»?',
    options: [
      'Маршрут закрыт firewall',
      'Подсеть подключена напрямую к активному интерфейсу роутера (Connected)',
      'Маршрут загружен из облака по HTTPS',
    ],
    correctIndex: 1,
    explanation:
      'Connected-маршрут создаётся роутером автоматически, как только на активном интерфейсе задан IP-адрес и маска. Роутер сразу знает, что к этой подсети не нужен следующий шлюз.',
  },
  {
    id: 5,
    question: 'Вы настроили IP на интерфейсе Cisco GigabitEthernet0/0, но маршрут не появился в show ip route. Какую команду чаще всего забывают?',
    options: [
      'no shutdown',
      'erase startup-config',
      'ping 8.8.8.8',
    ],
    correctIndex: 0,
    explanation:
      'На маршрутизаторах Cisco физические интерфейсы по умолчанию находятся в состоянии shutdown (administratively down). Команда no shutdown включает порт, после чего в таблице появляются строки C и L.',
  },
];

export const ROUTER_SOURCES: SourceReference[] = [
  {
    title: 'MikroTik Help — IP Routing (флаги D, A, c и /ip/route/print)',
    url: 'https://help.mikrotik.com/docs/spaces/ROS/pages/328084/IP+Routing',
    domain: 'help.mikrotik.com',
    status: 'Публичная документация — проверены команды и формат вывода RouterOS.',
  },
  {
    title: 'Cisco — IP Routing Command Reference (show ip route, коды C/L/S)',
    url: 'https://www.cisco.com/c/en/us/td/docs/ios-xml/ios/iproute_pi/command/iri-cr-book/iri-cr-s1.html',
    domain: 'cisco.com',
    status: 'Публичная документация — проверены коды таблицы маршрутизации Cisco IOS.',
  },
  {
    title: 'Cisco Networking Academy (Packet Tracer)',
    url: 'https://www.netacad.com/',
    domain: 'netacad.com',
    status: 'Курсы требуют входа в аккаунт — закрытый текст не открывался и не копировался; сайт указан как площадка для скачивания Packet Tracer и прохождения официальной программы.',
  },
  {
    title: 'NetworkLessons — разборы основ маршрутизации',
    url: 'https://networklessons.com/',
    domain: 'networklessons.com',
    status: 'Часть материалов платная / за пейволлом — содержимое уроков не копировалось, рекомендовано как дополнительное чтение.',
  },
];
