import type { ProjectFile } from './netguardProjectCore';

export const README_RU = `# NetGuard — Монитор безопасности локальной сети

Лёгкий и безопасный инструмент на **Python 3** для дома и малого офиса. Помогает вовремя заметить неизвестные устройства и неожиданно открытые TCP-порты в вашей локальной сети.

> **Принцип безопасности:** NetGuard сканирует **только разрешённые частные подсети** из \`config.json\`. Нет эксплуатации уязвимостей, подбора паролей или перехвата чужого трафика.

## Возможности
- Поиск устройств в LAN: IP, MAC, производитель (встроенная оффлайн-база OUI) и имя (reverse DNS).
- Распознавание случайных (приватных) MAC-адресов современных смартфонов и ноутбуков.
- Безопасная проверка короткого настраиваемого списка TCP-портов через \`connect_ex\`.
- Белый список доверенных устройств и уведомления в Telegram о новых хостах и портах.
- История изменений и событий в **SQLite** (режим WAL).
- Локальная веб-панель, доступная строго на \`127.0.0.1:8765\`.
- Самодостаточный **HTML-отчёт** с понятными рекомендациями по защите.
- Минимум зависимостей (\`python-dotenv\`, \`pytest\` для тестов) и работа без прав root.

## Быстрый старт (Linux / macOS / Windows)

\`\`\`bash
python3 -m venv .venv
source .venv/bin/activate   # Windows: .venv\\Scripts\\activate
pip install -r requirements.txt

cp .env.example .env        # заполните TELEGRAM_BOT_TOKEN и TELEGRAM_CHAT_ID
# Проверьте allowed_subnets в config.json (например, 192.168.1.0/24)

python main.py --once       # одно сканирование + HTML-отчёт в data/report.html
python main.py --daemon     # постоянный мониторинг + локальная панель http://127.0.0.1:8765
\`\`\`

## Полезные команды
- \`python main.py --report\` — пересобрать HTML-отчёт из текущей базы SQLite.
- \`python main.py --web\` — запустить только локальную веб-панель.
- \`python main.py --trust AA:BB:CC:DD:EE:FF\` — добавить устройство в доверенные.
- \`python main.py --untrust AA:BB:CC:DD:EE:FF\` — снять метку доверия.
- \`pytest -v\` — запустить автоматические тесты.

## Автозапуск через systemd (Linux)
\`\`\`bash
sudo cp deploy/netguard.service /etc/systemd/system/
# Отредактируйте User= и пути в файле, если отличаются
sudo systemctl daemon-reload
sudo systemctl enable --now netguard.service
sudo systemctl status netguard.service
\`\`\`

## Структура проекта
\`\`\`
netguard/
  __init__.py
  config.py          # Загрузка и валидация конфига + защита от публичных IP
  logging_setup.py   # Логи в консоль и файл с ротацией
  vendors.py         # Оффлайн-определение производителя по MAC (OUI)
  scanner.py         # ping sweep + ARP-кэш + TCP connect_ex
  database.py        # SQLite (устройства, порты, события, сканы)
  notifier.py        # Telegram Bot API (чистый urllib)
  reporter.py        # HTML-отчёт с рекомендациями по защите
  web.py             # Локальная веб-панель на 127.0.0.1
deploy/
  netguard.service   # Юнит systemd с усиленной изоляцией
tests/
  test_config.py
  test_scanner.py
  test_database.py
  test_reporter.py
main.py
config.json
.env.example
.gitignore
requirements.txt
\`\`\`
`;

export const README_EN = `# NetGuard — Local Network Security Monitor

A lightweight, defensive **Python 3** network monitor built for homes and small offices. It helps you spot unknown devices and newly exposed TCP ports inside your own LAN.

> **Safety First:** NetGuard only scans **explicitly allowed private subnets** configured in \`config.json\`. No exploitation, no password guessing, and no traffic sniffing.

## Key Features
- LAN device discovery: IP, MAC, vendor (offline IEEE OUI lookup), and hostname (reverse DNS).
- Detects randomized (locally administered) MAC addresses used by modern iOS/Android/Windows devices.
- Safe TCP \`connect_ex\` check against a short configurable port list.
- Trusted device allowlist with **Telegram** alerts for new devices and newly opened ports.
- Full change history persisted in **SQLite** (WAL mode).
- Local-only web status dashboard bound strictly to \`127.0.0.1:8765\`.
- Standalone **HTML security report** with actionable hardening recommendations.
- Minimal dependencies (\`python-dotenv\`, \`pytest\` for tests); runs without root privileges.

## Quick Start (Linux / macOS / Windows)

\`\`\`bash
python3 -m venv .venv
source .venv/bin/activate   # Windows: .venv\\Scripts\\activate
pip install -r requirements.txt

cp .env.example .env        # set TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID
# Verify allowed_subnets in config.json (e.g., 192.168.1.0/24)

python main.py --once       # single scan + HTML report at data/report.html
python main.py --daemon     # continuous monitor + local dashboard http://127.0.0.1:8765
\`\`\`

## CLI Commands
- \`python main.py --report\` — regenerate the HTML report from SQLite.
- \`python main.py --web\` — run only the local status dashboard.
- \`python main.py --trust AA:BB:CC:DD:EE:FF\` — mark a device as trusted.
- \`python main.py --untrust AA:BB:CC:DD:EE:FF\` — remove trusted status.
- \`pytest -v\` — run the unit test suite.

## systemd Autostart (Linux)
\`\`\`bash
sudo cp deploy/netguard.service /etc/systemd/system/
# Update User= and WorkingDirectory= if needed
sudo systemctl daemon-reload
sudo systemctl enable --now netguard.service
sudo systemctl status netguard.service
\`\`\`

## Verification Note
Use \`pytest -v\` locally after cloning to validate config guardrails, ARP parsing across OS formats, SQLite diffing logic, and HTML report escaping.

## License
MIT
`;

export const NETGUARD_EXTRA_FILES: ProjectFile[] = [
  {
    path: 'deploy/netguard.service',
    language: 'ini',
    category: 'deploy',
    summary: 'Unit-файл systemd для автозапуска NetGuard в Linux с базовым hardening.',
    content: `[Unit]
Description=NetGuard Local Network Security Monitor
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
# Замените на имя вашего обычного пользователя (НЕ root!)
User=netguard
Group=netguard
WorkingDirectory=/opt/netguard
EnvironmentFile=-/opt/netguard/.env
ExecStart=/opt/netguard/.venv/bin/python /opt/netguard/main.py --daemon --config /opt/netguard/config.json
Restart=on-failure
RestartSec=10

# Базовые меры изоляции systemd (security hardening)
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=/opt/netguard/data

[Install]
WantedBy=multi-user.target
`,
  },
  {
    path: 'tests/test_config.py',
    language: 'python',
    category: 'tests',
    summary: 'Тесты валидации config.json: запрет публичных IP, лимит хостов, bind только 127.0.0.1.',
    content: `"""Тесты валидации конфигурации и защиты подсетей."""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from netguard.config import ConfigError, load_config, normalize_mac


def _write_cfg(tmp_path: Path, payload: dict) -> Path:
    cfg_file = tmp_path / "config.json"
    cfg_file.write_text(json.dumps(payload), encoding="utf-8")
    return cfg_file


def test_normalize_mac() -> None:
    assert normalize_mac("aa-bb-cc-dd-ee-ff") == "AA:BB:CC:DD:EE:FF"
    assert normalize_mac("0:a:1:b:2:c") == "00:0A:01:0B:02:0C"


def test_load_valid_private_config(tmp_path: Path) -> None:
    cfg_path = _write_cfg(
        tmp_path,
        {
            "allowed_subnets": ["192.168.10.0/24"],
            "ports_to_scan": [22, 80, 443, 80],
            "trusted_macs": ["aa-bb-cc-11-22-33"],
            "web_host": "127.0.0.1",
            "web_port": 8765,
        },
    )
    cfg = load_config(cfg_path, env_path=tmp_path / ".env")
    assert cfg.allowed_subnets == ["192.168.10.0/24"]
    assert cfg.ports_to_scan == [22, 80, 443]
    assert cfg.trusted_macs == ["AA:BB:CC:11:22:33"]


def test_reject_public_subnet_by_default(tmp_path: Path) -> None:
    cfg_path = _write_cfg(tmp_path, {"allowed_subnets": ["8.8.8.0/24"]})
    with pytest.raises(ConfigError, match="Заблокирована публичная подсеть"):
        load_config(cfg_path, env_path=tmp_path / ".env")


def test_reject_oversized_subnet(tmp_path: Path) -> None:
    cfg_path = _write_cfg(
        tmp_path,
        {"allowed_subnets": ["10.0.0.0/16"], "max_hosts_per_subnet": 512},
    )
    with pytest.raises(ConfigError, match="превышает лимит"):
        load_config(cfg_path, env_path=tmp_path / ".env")


def test_reject_non_local_web_host(tmp_path: Path) -> None:
    cfg_path = _write_cfg(
        tmp_path,
        {"allowed_subnets": ["192.168.1.0/24"], "web_host": "0.0.0.0"},
    )
    with pytest.raises(ConfigError, match="только локально"):
        load_config(cfg_path, env_path=tmp_path / ".env")
`,
  },
  {
    path: 'tests/test_scanner.py',
    language: 'python',
    category: 'tests',
    summary: 'Тесты парсинга ARP-вывода (Linux, macOS, Windows), OUI-базы и случайных MAC.',
    content: `"""Тесты парсера ARP и определения производителя."""

from __future__ import annotations

from netguard.scanner import parse_arp_output
from netguard.vendors import is_locally_administered_mac, lookup_vendor


def test_parse_linux_proc_arp() -> None:
    sample = """IP address       HW type     Flags       HW address            Mask     Device
192.168.1.1      0x1         0x2         50:ff:20:aa:bb:cc     *        eth0
192.168.1.25     0x1         0x0         00:00:00:00:00:00     *        eth0
"""
    assert parse_arp_output(sample) == {"192.168.1.1": "50:FF:20:AA:BB:CC"}


def test_parse_windows_and_macos_arp() -> None:
    windows_sample = """Interface: 192.168.1.10 --- 0x4
  Internet Address      Physical Address      Type
  192.168.1.1           50-ff-20-11-22-33     dynamic
  192.168.1.255         ff-ff-ff-ff-ff-ff     static
"""
    macos_sample = "? (192.168.1.50) at d8:3a:dd:1:2:3 on en0 ifscope [ethernet]"
    assert parse_arp_output(windows_sample) == {"192.168.1.1": "50:FF:20:11:22:33"}
    assert parse_arp_output(macos_sample) == {"192.168.1.50": "D8:3A:DD:01:02:03"}


def test_vendor_and_randomized_mac() -> None:
    assert lookup_vendor("50:ff:20:11:22:33") == "Keenetic"
    assert lookup_vendor("b8:27:eb:00:11:22") == "Raspberry Pi Foundation"
    assert is_locally_administered_mac("DA:A1:19:00:11:22") is True
    assert lookup_vendor("DA:A1:19:00:11:22") == "Случайный MAC (приватный адрес)"
`,
  },
  {
    path: 'tests/test_database.py',
    language: 'python',
    category: 'tests',
    summary: 'Тесты SQLite: обнаружение нового устройства, нового порта и смены статуса доверия.',
    content: `"""Тесты хранилища SQLite и логики сравнения состояний."""

from __future__ import annotations

from pathlib import Path

from netguard.database import Database
from netguard.scanner import DiscoveredDevice


def test_detect_new_device_and_new_port(tmp_path: Path) -> None:
    db = Database(tmp_path / "test.db")

    dev1 = DiscoveredDevice(
        ip="192.168.1.1",
        mac="50:FF:20:11:22:33",
        vendor="Keenetic",
        hostname="router.local",
        open_ports=[80],
    )
    events_first = db.apply_scan([dev1], trusted_macs=["50:FF:20:11:22:33"])
    assert any(e.event_type == "new_device" and e.severity == "info" for e in events_first)
    assert any(e.event_type == "new_port" and e.port == 80 for e in events_first)

    # Второй скан: открылся опасный порт 23 (Telnet) + пришло новое устройство
    dev1_updated = DiscoveredDevice(
        ip="192.168.1.1",
        mac="50:FF:20:11:22:33",
        vendor="Keenetic",
        hostname="router.local",
        open_ports=[80, 23],
    )
    dev2 = DiscoveredDevice(
        ip="192.168.1.99",
        mac="DA:A1:19:AA:BB:CC",
        vendor="Случайный MAC (приватный адрес)",
        hostname="",
        open_ports=[445],
    )
    events_second = db.apply_scan([dev1_updated, dev2], trusted_macs=["50:FF:20:11:22:33"])
    assert any(e.event_type == "new_port" and e.port == 23 and e.severity == "critical" for e in events_second)
    assert any(e.event_type == "new_device" and e.severity == "warning" for e in events_second)

    assert db.set_trusted("DA:A1:19:AA:BB:CC", True) is True
    snapshot = db.get_snapshot()
    assert len(snapshot["devices"]) == 2
    assert all(d["is_trusted"] for d in snapshot["devices"])
`,
  },
  {
    path: 'tests/test_reporter.py',
    language: 'python',
    category: 'tests',
    summary: 'Тесты HTML-отчёта: рекомендации по рискам и защита от XSS-инъекций.',
    content: `"""Тесты генерации HTML-отчёта."""

from __future__ import annotations

from netguard.reporter import build_recommendations, render_html_report


def test_report_escapes_html_and_builds_recommendations() -> None:
    snapshot = {
        "generated_at": "2026-12-23 10:00:00 UTC",
        "devices": [
            {
                "ip": "192.168.1.40",
                "mac": "AA:BB:CC:DD:EE:FF",
                "vendor": "HP",
                "hostname": "<script>alert(1)</script>",
                "is_online": True,
                "is_trusted": False,
                "open_ports": [23, 445],
            }
        ],
        "events": [],
    }
    recs = build_recommendations(snapshot["devices"])
    assert any("Telnet" in r["title"] for r in recs)
    assert any("SMB" in r["title"] for r in recs)

    html_doc = render_html_report(snapshot)
    assert "<script>alert(1)</script>" not in html_doc
    assert "&lt;script&gt;alert(1)&lt;/script&gt;" in html_doc
    assert "Недоверенные устройства" in html_doc
`,
  },
  {
    path: 'README.md',
    language: 'markdown',
    category: 'docs',
    summary: 'Полная двуязычная документация для GitHub (Русский + English).',
    content: `${README_RU}\n\n---\n\n${README_EN}`,
  },
];
