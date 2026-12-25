export interface ProjectFile {
  path: string;
  language: string;
  category: 'config' | 'core' | 'tests' | 'deploy' | 'docs';
  summary: string;
  content: string;
}

export const NETGUARD_CORE_FILES: ProjectFile[] = [
  {
    path: 'requirements.txt',
    language: 'text',
    category: 'config',
    summary: 'Минимальные внешние зависимости: только загрузка .env и тесты pytest.',
    content: `# NetGuard работает почти полностью на стандартной библиотеке Python 3.10+.
# Внешние пакеты сведены к минимуму для простоты аудита и безопасности.
python-dotenv>=1.0.1,<2.0.0
pytest>=8.0.0,<9.0.0
`,
  },
  {
    path: '.env.example',
    language: 'ini',
    category: 'config',
    summary: 'Шаблон секретов для Telegram-уведомлений. Скопируйте в .env и заполните.',
    content: `# Скопируйте этот файл в .env и впишите свои значения.
# НИКОГДА не коммитьте настоящий .env в GitHub!

# Токен бота, полученный у @BotFather
TELEGRAM_BOT_TOKEN=

# Ваш числовой Chat ID (можно узнать у @userinfobot или через getUpdates)
TELEGRAM_CHAT_ID=
`,
  },
  {
    path: '.gitignore',
    language: 'text',
    category: 'config',
    summary: 'Исключает секреты, базу SQLite, логи, отчёты и временные файлы из Git.',
    content: `# Секреты
.env
*.pem
*.key

# Данные и отчёты (могут содержать IP/MAC вашей сети)
data/*.db
data/*.db-wal
data/*.db-shm
data/*.html
data/*.log
data/*.log.*
reports/

# Python
__pycache__/
*.py[cod]
*$py.class
.venv/
venv/
.pytest_cache/
.mypy_cache/

# Локальные переопределения конфига
config.local.json

# ОС и IDE
.DS_Store
Thumbs.db
.vscode/
.idea/
`,
  },
  {
    path: 'config.json',
    language: 'json',
    category: 'config',
    summary: 'Основной файл настроек: разрешённые подсети, список портов, доверенные MAC.',
    content: `{
  "allowed_subnets": [
    "192.168.1.0/24"
  ],
  "ports_to_scan": [
    21,
    22,
    23,
    53,
    80,
    135,
    139,
    443,
    445,
    3306,
    3389,
    5432,
    5900,
    8080,
    8443
  ],
  "trusted_macs": [],
  "scan_interval_seconds": 300,
  "ping_timeout_seconds": 1.0,
  "port_timeout_seconds": 0.4,
  "max_workers": 32,
  "max_hosts_per_subnet": 512,
  "db_path": "data/netguard.db",
  "report_path": "data/report.html",
  "log_path": "data/netguard.log",
  "web_host": "127.0.0.1",
  "web_port": 8765,
  "telegram_enabled": true,
  "allow_non_private_subnets": false
}
`,
  },
  {
    path: 'netguard/__init__.py',
    language: 'python',
    category: 'core',
    summary: 'Инициализация пакета NetGuard и версия проекта.',
    content: `"""NetGuard — монитор безопасности локальной сети для дома и малого офиса."""

__version__ = "1.0.0"
__all__ = ["__version__"]
`,
  },
  {
    path: 'netguard/logging_setup.py',
    language: 'python',
    category: 'core',
    summary: 'Настройка структурированных логов в консоль и файл с ротацией по размеру.',
    content: `"""Настройка логирования с ротацией файлов."""

from __future__ import annotations

import logging
from logging.handlers import RotatingFileHandler
from pathlib import Path


def setup_logging(log_path: str | Path, level: str = "INFO") -> logging.Logger:
    """Настраивает корневой логгер NetGuard (консоль + файл с ротацией)."""
    logger = logging.getLogger("netguard")
    logger.setLevel(getattr(logging, level.upper(), logging.INFO))
    logger.handlers.clear()

    formatter = logging.Formatter(
        fmt="%(asctime)s | %(levelname)-7s | %(name)s | %(message)s",
        datefmt="%Y-%m-%d %H:%M:%S",
    )

    console_handler = logging.StreamHandler()
    console_handler.setFormatter(formatter)
    logger.addHandler(console_handler)

    path = Path(log_path)
    path.parent.mkdir(parents=True, exist_ok=True)
    file_handler = RotatingFileHandler(
        path,
        maxBytes=2 * 1024 * 1024,  # 2 МБ на файл
        backupCount=3,
        encoding="utf-8",
    )
    file_handler.setFormatter(formatter)
    logger.addHandler(file_handler)

    logger.propagate = False
    return logger
`,
  },
  {
    path: 'netguard/config.py',
    language: 'python',
    category: 'core',
    summary: 'Загрузка и жёсткая валидация конфигурации: защита от сканирования чужих сетей.',
    content: `"""Загрузка и безопасная валидация конфигурации NetGuard."""

from __future__ import annotations

import ipaddress
import json
import os
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

try:
    from dotenv import load_dotenv
except ImportError:  # pragma: no cover
    def load_dotenv(*_args: Any, **_kwargs: Any) -> bool:
        return False


def normalize_mac(mac: str) -> str:
    """Приводит MAC-адрес к единому виду AA:BB:CC:DD:EE:FF."""
    cleaned = mac.strip().replace("-", ":").replace(".", ":").upper()
    parts = [p.zfill(2) for p in cleaned.split(":") if p]
    if len(parts) == 6 and all(len(p) == 2 for p in parts):
        try:
            for p in parts:
                int(p, 16)
            return ":".join(parts)
        except ValueError:
            pass
    return cleaned


def is_allowed_private_network(network: ipaddress.IPv4Network) -> bool:
    """Проверяет, относится ли подсеть к частному диапазону RFC 1918 / loopback / link-local."""
    return bool(
        network.is_private
        or network.is_loopback
        or network.is_link_local
    ) and not network.is_multicast and not network.is_unspecified


@dataclass(slots=True)
class Config:
    """Типизированный объект настроек приложения."""

    allowed_subnets: list[str]
    ports_to_scan: list[int]
    trusted_macs: list[str] = field(default_factory=list)
    scan_interval_seconds: int = 300
    ping_timeout_seconds: float = 1.0
    port_timeout_seconds: float = 0.4
    max_workers: int = 32
    max_hosts_per_subnet: int = 512
    db_path: str = "data/netguard.db"
    report_path: str = "data/report.html"
    log_path: str = "data/netguard.log"
    web_host: str = "127.0.0.1"
    web_port: int = 8765
    telegram_enabled: bool = True
    allow_non_private_subnets: bool = False
    telegram_bot_token: str = ""
    telegram_chat_id: str = ""

    def parsed_subnets(self) -> list[ipaddress.IPv4Network]:
        """Возвращает проверенные объекты IPv4Network."""
        return [ipaddress.ip_network(s, strict=False) for s in self.allowed_subnets]


class ConfigError(ValueError):
    """Ошибка некорректной или небезопасной конфигурации."""


def load_config(config_path: str | Path = "config.json", env_path: str | Path = ".env") -> Config:
    """Загружает config.json и .env, затем валидирует ограничения безопасности."""
    load_dotenv(dotenv_path=env_path, override=False)

    path = Path(config_path)
    if not path.exists():
        raise ConfigError(f"Файл конфигурации не найден: {path}")

    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        raise ConfigError(f"Ошибка JSON в {path}: {exc}") from exc

    if not isinstance(raw, dict):
        raise ConfigError("Конфигурация должна быть JSON-объектом.")

    subnets_raw = raw.get("allowed_subnets", [])
    if not isinstance(subnets_raw, list) or not subnets_raw:
        raise ConfigError("Укажите хотя бы одну подсеть в allowed_subnets.")

    allow_non_private = bool(raw.get("allow_non_private_subnets", False))
    max_hosts = int(raw.get("max_hosts_per_subnet", 512))
    if max_hosts < 1 or max_hosts > 4096:
        raise ConfigError("max_hosts_per_subnet должен быть в диапазоне 1..4096.")

    validated_subnets: list[str] = []
    for item in subnets_raw:
        if not isinstance(item, str):
            raise ConfigError(f"Подсеть должна быть строкой: {item!r}")
        try:
            net = ipaddress.ip_network(item.strip(), strict=False)
        except ValueError as exc:
            raise ConfigError(f"Некорректный CIDR-адрес подсети: {item}") from exc

        if not isinstance(net, ipaddress.IPv4Network):
            raise ConfigError(f"Поддерживаются только IPv4-подсети: {item}")

        if not allow_non_private and not is_allowed_private_network(net):
            raise ConfigError(
                f"Заблокирована публичная подсеть {net}. "
                "По умолчанию NetGuard сканирует только частные адреса RFC 1918 "
                "(10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16)."
            )

        if net.num_addresses > max_hosts:
            raise ConfigError(
                f"Подсеть {net} содержит {net.num_addresses} адресов, "
                f"что превышает лимит max_hosts_per_subnet={max_hosts}."
            )

        validated_subnets.append(str(net))

    ports_raw = raw.get("ports_to_scan", [22, 80, 443])
    if not isinstance(ports_raw, list) or len(ports_raw) > 100:
        raise ConfigError("ports_to_scan должен быть коротким списком (до 100 портов).")

    validated_ports: list[int] = []
    for p in ports_raw:
        if not isinstance(p, int) or not (1 <= p <= 65535):
            raise ConfigError(f"Некорректный TCP-порт: {p!r}")
        if p not in validated_ports:
            validated_ports.append(p)

    web_host = str(raw.get("web_host", "127.0.0.1")).strip()
    if web_host not in {"127.0.0.1", "localhost", "::1"}:
        raise ConfigError(
            f"Веб-панель разрешено запускать только локально (получено {web_host!r}). "
            "Используйте 127.0.0.1."
        )

    web_port = int(raw.get("web_port", 8765))
    if not (1024 <= web_port <= 65535):
        raise ConfigError("web_port должен быть в диапазоне 1024..65535.")

    scan_interval = int(raw.get("scan_interval_seconds", 300))
    if scan_interval < 30:
        raise ConfigError("scan_interval_seconds не может быть меньше 30 секунд.")

    max_workers = int(raw.get("max_workers", 32))
    if not (1 <= max_workers <= 128):
        raise ConfigError("max_workers должен быть в диапазоне 1..128.")

    trusted = [normalize_mac(m) for m in raw.get("trusted_macs", []) if isinstance(m, str) and m.strip()]

    return Config(
        allowed_subnets=validated_subnets,
        ports_to_scan=validated_ports,
        trusted_macs=trusted,
        scan_interval_seconds=scan_interval,
        ping_timeout_seconds=max(0.2, min(5.0, float(raw.get("ping_timeout_seconds", 1.0)))),
        port_timeout_seconds=max(0.1, min(3.0, float(raw.get("port_timeout_seconds", 0.4)))),
        max_workers=max_workers,
        max_hosts_per_subnet=max_hosts,
        db_path=str(raw.get("db_path", "data/netguard.db")),
        report_path=str(raw.get("report_path", "data/report.html")),
        log_path=str(raw.get("log_path", "data/netguard.log")),
        web_host=web_host,
        web_port=web_port,
        telegram_enabled=bool(raw.get("telegram_enabled", True)),
        allow_non_private_subnets=allow_non_private,
        telegram_bot_token=os.getenv("TELEGRAM_BOT_TOKEN", "").strip(),
        telegram_chat_id=os.getenv("TELEGRAM_CHAT_ID", "").strip(),
    )
`,
  },
  {
    path: 'netguard/vendors.py',
    language: 'python',
    category: 'core',
    summary: 'Оффлайн-определение производителя по первым 3 байтам MAC (OUI) и проверка рандомизации.',
    content: `"""Оффлайн-определение производителя устройства по OUI-префиксу MAC-адреса."""

from __future__ import annotations

from netguard.config import normalize_mac

# Компактная встроенная база OUI (IEEE) — не требует доступа в интернет.
OUI_DATABASE: dict[str, str] = {
    "00:1A:2B": "Ayecom Technology",
    "00:1B:63": "Apple",
    "00:25:9C": "Cisco-Linksys",
    "00:50:56": "VMware",
    "00:0C:29": "VMware",
    "00:15:5D": "Microsoft Hyper-V",
    "08:00:27": "Oracle VirtualBox",
    "0C:9D:92": "ASUSTek Computer",
    "14:DD:A9": "ASUSTek Computer",
    "18:D6:C7": "TP-Link",
    "24:5E:BE": "QNAP Systems",
    "28:6C:07": "Xiaomi",
    "2C:F0:5D": "Micro-Star (MSI)",
    "34:97:F6": "ASUSTek Computer",
    "3C:37:86": "NETGEAR",
    "40:B0:76": "ASUSTek Computer",
    "44:D9:E7": "Ubiquiti",
    "50:C7:BF": "TP-Link",
    "50:FF:20": "Keenetic",
    "54:04:A6": "ASUSTek Computer",
    "60:32:B1": "TP-Link",
    "64:D1:54": "MikroTik",
    "6C:5A:B0": "TP-Link",
    "70:85:C2": "ASRock",
    "74:4D:28": "MikroTik",
    "78:8A:20": "Ubiquiti",
    "80:2A:A8": "Ubiquiti",
    "84:16:F9": "TP-Link",
    "88:E9:FE": "Apple",
    "90:9A:4A": "TP-Link",
    "94:DE:80": "GIGA-BYTE",
    "9C:5C:8E": "ASUSTek Computer",
    "A0:F3:C1": "TP-Link",
    "A4:5E:60": "Apple",
    "A8:60:B6": "Apple",
    "AC:DE:48": "Apple",
    "B0:BE:76": "TP-Link",
    "B4:2E:99": "GIGA-BYTE",
    "B8:27:EB": "Raspberry Pi Foundation",
    "BC:5F:F4": "ASRock",
    "C0:4A:00": "TP-Link",
    "C4:AD:34": "MikroTik",
    "C8:3A:35": "Tenda",
    "CC:2D:E0": "MikroTik",
    "D0:50:99": "ASRock",
    "D4:3D:7E": "Micro-Star (MSI)",
    "D8:3A:DD": "Raspberry Pi Trading",
    "DC:A6:32": "Raspberry Pi Trading",
    "E0:D5:5E": "GIGA-BYTE",
    "E4:5F:01": "Raspberry Pi Trading",
    "E8:48:B8": "TP-Link",
    "EC:08:6B": "TP-Link",
    "F0:9F:C2": "Ubiquiti",
    "F4:F2:6D": "TP-Link",
    "FC:EC:DA": "Ubiquiti",
    "00:11:32": "Synology",
    "00:17:88": "Philips Hue",
    "18:FE:34": "Espressif (ESP IoT)",
    "24:0A:C4": "Espressif (ESP IoT)",
    "30:AE:A4": "Espressif (ESP IoT)",
    "3C:71:BF": "Espressif (ESP IoT)",
    "80:7D:3A": "Espressif (ESP IoT)",
    "3C:22:FB": "Apple",
    "F8:FF:C2": "Apple",
    "D0:81:7A": "Apple",
    "00:1E:64": "Intel",
    "3C:A9:F4": "Intel",
    "A4:C3:F0": "Intel",
    "E4:B9:7A": "Dell",
    "F8:B1:56": "Dell",
    "28:D2:44": "Lenovo",
    "54:EE:75": "Lenovo",
    "3C:D9:2B": "HP",
    "A0:D3:C1": "HP",
    "00:1E:8F": "Canon",
    "9C:AE:D3": "Canon",
    "34:23:BA": "Samsung",
    "50:B7:C3": "Samsung",
    "64:77:91": "Samsung",
    "18:B4:30": "Google Nest",
    "54:60:09": "Google",
    "44:65:0D": "Amazon",
    "74:C2:46": "Amazon",
}


def is_locally_administered_mac(mac: str) -> bool:
    """Возвращает True, если MAC сгенерирован случайно (бит U/L = 1).

    Современные iOS/Android/Windows используют случайные MAC в Wi-Fi для приватности.
    """
    normalized = normalize_mac(mac)
    parts = normalized.split(":")
    if len(parts) != 6:
        return False
    try:
        first_octet = int(parts[0], 16)
    except ValueError:
        return False
    return bool(first_octet & 0b00000010)


def lookup_vendor(mac: str) -> str:
    """Возвращает производителя по OUI-префиксу или пояснение для случайного MAC."""
    normalized = normalize_mac(mac)
    if not normalized or normalized == "UNKNOWN":
        return "Неизвестно"

    prefix = ":".join(normalized.split(":")[:3])
    vendor = OUI_DATABASE.get(prefix)
    if vendor:
        return vendor

    if is_locally_administered_mac(normalized):
        return "Случайный MAC (приватный адрес)"

    return "Неизвестный производитель"
`,
  },
  {
    path: 'netguard/scanner.py',
    language: 'python',
    category: 'core',
    summary: 'Поиск устройств через ping + системную ARP-таблицу и безопасная проверка TCP-портов.',
    content: `"""Безопасный сканер локальной сети (ping sweep + ARP-кэш + TCP connect_ex).

Никакой эксплуатации уязвимостей, подбора паролей или перехвата трафика.
Работает без прав root / администратора на Linux, macOS и Windows.
"""

from __future__ import annotations

import ipaddress
import logging
import platform
import re
import socket
import subprocess
from concurrent.futures import ThreadPoolExecutor, as_completed
from dataclasses import dataclass, field
from pathlib import Path

from netguard.config import Config, normalize_mac
from netguard.vendors import lookup_vendor

logger = logging.getLogger("netguard.scanner")

_IP_RE = re.compile(r"\\b(?:\\d{1,3}\\.){3}\\d{1,3}\\b")
_MAC_RE = re.compile(r"\\b(?:[0-9a-fA-F]{1,2}[:-]){5}[0-9a-fA-F]{1,2}\\b")


@dataclass(slots=True)
class DiscoveredDevice:
    """Найденное устройство в локальной сети."""

    ip: str
    mac: str
    vendor: str
    hostname: str
    open_ports: list[int] = field(default_factory=list)


def ping_host(ip: str, timeout_seconds: float = 1.0) -> bool:
    """Отправляет 1 ICMP-пакет, чтобы проверить доступность и обновить ARP-кэш ОС."""
    system = platform.system().lower()
    timeout_int = max(1, int(round(timeout_seconds)))
    if system == "windows":
        cmd = ["ping", "-n", "1", "-w", str(int(timeout_seconds * 1000)), ip]
    elif system == "darwin":
        cmd = ["ping", "-c", "1", "-W", str(int(timeout_seconds * 1000)), ip]
    else:
        cmd = ["ping", "-c", "1", "-W", str(timeout_int), ip]

    try:
        result = subprocess.run(
            cmd,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            timeout=timeout_seconds + 1.5,
            check=False,
        )
        return result.returncode == 0
    except (subprocess.SubprocessError, OSError):
        return False


def parse_arp_output(text: str) -> dict[str, str]:
    """Разбирает вывод ip neigh / arp -a / /proc/net/arp в словарь {ip: mac}."""
    entries: dict[str, str] = {}
    for line in text.splitlines():
        lowered = line.lower()
        if "incomplete" in lowered or "failed" in lowered:
            continue
        ip_match = _IP_RE.search(line)
        mac_match = _MAC_RE.search(line)
        if not ip_match or not mac_match:
            continue
        ip = ip_match.group(0)
        mac = normalize_mac(mac_match.group(0))
        if mac in {"00:00:00:00:00:00", "FF:FF:FF:FF:FF:FF"}:
            continue
        entries[ip] = mac
    return entries


def read_system_arp_table() -> dict[str, str]:
    """Считывает ARP-кэш текущей ОС (без внешних библиотек)."""
    entries: dict[str, str] = {}
    system = platform.system().lower()

    if system == "linux":
        proc_arp = Path("/proc/net/arp")
        if proc_arp.exists():
            try:
                entries.update(parse_arp_output(proc_arp.read_text(encoding="utf-8")))
            except OSError as exc:
                logger.warning("Не удалось прочитать /proc/net/arp: %s", exc)
        if not entries:
            try:
                out = subprocess.run(
                    ["ip", "neigh", "show"],
                    capture_output=True,
                    text=True,
                    timeout=5,
                    check=False,
                )
                entries.update(parse_arp_output(out.stdout))
            except (subprocess.SubprocessError, OSError) as exc:
                logger.warning("Команда 'ip neigh' недоступна: %s", exc)
        return entries

    # macOS и Windows
    try:
        out = subprocess.run(
            ["arp", "-a"],
            capture_output=True,
            text=True,
            timeout=5,
            check=False,
        )
        entries.update(parse_arp_output(out.stdout))
    except (subprocess.SubprocessError, OSError) as exc:
        logger.warning("Команда 'arp -a' завершилась с ошибкой: %s", exc)
    return entries


def resolve_hostname(ip: str) -> str:
    """Выполняет обратный DNS-запрос (PTR) для получения имени устройства."""
    try:
        name, _, _ = socket.gethostbyaddr(ip)
        return name.strip()
    except (socket.herror, socket.gaierror, OSError):
        return ""


def check_tcp_port(ip: str, port: int, timeout_seconds: float = 0.4) -> bool:
    """Проверяет, принимает ли TCP-порт соединение (обычный connect_ex)."""
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.settimeout(timeout_seconds)
        try:
            return sock.connect_ex((ip, port)) == 0
        except OSError:
            return False


def scan_ports(
    ip: str,
    ports: list[int],
    timeout_seconds: float = 0.4,
    max_workers: int = 16,
) -> list[int]:
    """Проверяет короткий настраиваемый список TCP-портов на одном хосте."""
    if not ports:
        return []
    open_ports: list[int] = []
    workers = max(1, min(max_workers, len(ports)))
    with ThreadPoolExecutor(max_workers=workers) as pool:
        future_map = {
            pool.submit(check_tcp_port, ip, port, timeout_seconds): port
            for port in ports
        }
        for future in as_completed(future_map):
            port = future_map[future]
            try:
                if future.result():
                    open_ports.append(port)
            except Exception as exc:  # pragma: no cover
                logger.debug("Ошибка проверки порта %s:%s — %s", ip, port, exc)
    return sorted(open_ports)


def _ip_in_allowed_subnets(ip_str: str, subnets: list[ipaddress.IPv4Network]) -> bool:
    """Гарантирует, что устройство принадлежит одной из разрешённых подсетей."""
    try:
        ip_obj = ipaddress.ip_address(ip_str)
    except ValueError:
        return False
    return any(ip_obj in net for net in subnets)


def discover_network(config: Config) -> list[DiscoveredDevice]:
    """Выполняет полный безопасный цикл поиска устройств и проверки портов."""
    subnets = config.parsed_subnets()
    target_ips: list[str] = []
    for net in subnets:
        for host in net.hosts():
            target_ips.append(str(host))

    logger.info(
        "Старт сканирования: %d подсетей (%d адресов), %d TCP-портов",
        len(subnets),
        len(target_ips),
        len(config.ports_to_scan),
    )

    alive_ips: set[str] = set()
    with ThreadPoolExecutor(max_workers=config.max_workers) as pool:
        future_map = {
            pool.submit(ping_host, ip, config.ping_timeout_seconds): ip
            for ip in target_ips
        }
        for future in as_completed(future_map):
            ip = future_map[future]
            try:
                if future.result():
                    alive_ips.add(ip)
            except Exception as exc:  # pragma: no cover
                logger.debug("Ошибка ping %s: %s", ip, exc)

    arp_table = read_system_arp_table()

    # Объединяем хосты из ping и ARP-кэша (часть устройств игнорирует ICMP, но есть в ARP)
    candidate_ips = sorted(
        {
            ip
            for ip in (alive_ips | set(arp_table.keys()))
            if _ip_in_allowed_subnets(ip, subnets)
        },
        key=lambda x: tuple(int(part) for part in x.split(".")),
    )

    devices: list[DiscoveredDevice] = []
    for ip in candidate_ips:
        mac = arp_table.get(ip, "UNKNOWN")
        # Для локального адреса интерфейса MAC может отсутствовать в ARP-кэше
        vendor = lookup_vendor(mac) if mac != "UNKNOWN" else "Локальный хост / без ARP"
        hostname = resolve_hostname(ip)
        open_ports = scan_ports(
            ip,
            config.ports_to_scan,
            timeout_seconds=config.port_timeout_seconds,
            max_workers=min(16, config.max_workers),
        )
        devices.append(
            DiscoveredDevice(
                ip=ip,
                mac=mac,
                vendor=vendor,
                hostname=hostname,
                open_ports=open_ports,
            )
        )

    logger.info("Сканирование завершено: найдено %d устройств.", len(devices))
    return devices
`,
  },
  {
    path: 'netguard/database.py',
    language: 'python',
    category: 'core',
    summary: 'Хранилище SQLite (WAL): устройства, открытые порты, доверенные MAC и журнал событий.',
    content: `"""Работа с SQLite: история устройств, открытых портов и событий безопасности."""

from __future__ import annotations

import sqlite3
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from netguard.config import normalize_mac
from netguard.scanner import DiscoveredDevice


def utc_now_iso() -> str:
    """Возвращает текущее UTC-время в формате ISO 8601."""
    return datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC")


@dataclass(slots=True)
class NetworkEvent:
    """Событие изменения в сети (для журнала и Telegram-уведомлений)."""

    event_type: str  # new_device | new_port | closed_port | device_offline | device_online
    severity: str    # info | warning | critical
    device_key: str
    ip: str
    mac: str
    message: str
    port: int | None = None


RISKY_PORTS = {21, 23, 135, 139, 445, 3306, 3389, 5432, 5900}


class Database:
    """Обёртка над SQLite для NetGuard."""

    def __init__(self, db_path: str | Path) -> None:
        self.db_path = Path(db_path)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._init_schema()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(self.db_path, timeout=15)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA journal_mode=WAL;")
        conn.execute("PRAGMA foreign_keys=ON;")
        return conn

    def _init_schema(self) -> None:
        with self._connect() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS devices (
                    device_key TEXT PRIMARY KEY,
                    ip TEXT NOT NULL,
                    mac TEXT NOT NULL,
                    vendor TEXT NOT NULL DEFAULT '',
                    hostname TEXT NOT NULL DEFAULT '',
                    is_trusted INTEGER NOT NULL DEFAULT 0,
                    is_online INTEGER NOT NULL DEFAULT 1,
                    first_seen TEXT NOT NULL,
                    last_seen TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS open_ports (
                    device_key TEXT NOT NULL,
                    port INTEGER NOT NULL,
                    first_seen TEXT NOT NULL,
                    last_seen TEXT NOT NULL,
                    PRIMARY KEY (device_key, port),
                    FOREIGN KEY (device_key) REFERENCES devices(device_key) ON DELETE CASCADE
                );

                CREATE TABLE IF NOT EXISTS events (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    created_at TEXT NOT NULL,
                    event_type TEXT NOT NULL,
                    severity TEXT NOT NULL,
                    device_key TEXT,
                    ip TEXT,
                    mac TEXT,
                    port INTEGER,
                    message TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS scans (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    scanned_at TEXT NOT NULL,
                    devices_found INTEGER NOT NULL,
                    new_events INTEGER NOT NULL
                );
                """
            )

    @staticmethod
    def make_device_key(device: DiscoveredDevice) -> str:
        """Уникальный ключ устройства: предпочитаем MAC, иначе IP."""
        mac = normalize_mac(device.mac)
        if mac and mac != "UNKNOWN":
            return mac
        return f"IP:{device.ip}"

    def sync_trusted_from_config(self, trusted_macs: list[str]) -> None:
        """Помечает как доверенные все MAC-адреса, указанные в config.json."""
        if not trusted_macs:
            return
        with self._connect() as conn:
            for mac in trusted_macs:
                key = normalize_mac(mac)
                conn.execute(
                    "UPDATE devices SET is_trusted = 1 WHERE device_key = ? OR mac = ?",
                    (key, key),
                )

    def apply_scan(
        self,
        devices: list[DiscoveredDevice],
        trusted_macs: list[str] | None = None,
    ) -> list[NetworkEvent]:
        """Сохраняет результаты скана и возвращает список обнаруженных изменений."""
        now = utc_now_iso()
        trusted_set = {normalize_mac(m) for m in (trusted_macs or [])}
        events: list[NetworkEvent] = []
        seen_keys: set[str] = set()

        with self._connect() as conn:
            existing_rows = {
                row["device_key"]: dict(row)
                for row in conn.execute("SELECT * FROM devices").fetchall()
            }

            for dev in devices:
                key = self.make_device_key(dev)
                seen_keys.add(key)
                norm_mac = normalize_mac(dev.mac)
                is_cfg_trusted = 1 if norm_mac in trusted_set else 0

                if key not in existing_rows:
                    conn.execute(
                        """
                        INSERT INTO devices (
                            device_key, ip, mac, vendor, hostname,
                            is_trusted, is_online, first_seen, last_seen
                        ) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)
                        """,
                        (
                            key,
                            dev.ip,
                            norm_mac,
                            dev.vendor,
                            dev.hostname,
                            is_cfg_trusted,
                            now,
                            now,
                        ),
                    )
                    if not is_cfg_trusted:
                        events.append(
                            NetworkEvent(
                                event_type="new_device",
                                severity="warning",
                                device_key=key,
                                ip=dev.ip,
                                mac=norm_mac,
                                message=f"Новое недоверенное устройство: {dev.ip} ({norm_mac}, {dev.vendor})",
                            )
                        )
                    else:
                        events.append(
                            NetworkEvent(
                                event_type="new_device",
                                severity="info",
                                device_key=key,
                                ip=dev.ip,
                                mac=norm_mac,
                                message=f"Добавлено доверенное устройство из конфига: {dev.ip} ({norm_mac})",
                            )
                        )
                else:
                    prev = existing_rows[key]
                    trusted_val = 1 if (prev["is_trusted"] or is_cfg_trusted) else 0
                    conn.execute(
                        """
                        UPDATE devices
                        SET ip = ?, mac = ?, vendor = ?,
                            hostname = CASE WHEN ? != '' THEN ? ELSE hostname END,
                            is_trusted = ?, is_online = 1, last_seen = ?
                        WHERE device_key = ?
                        """,
                        (
                            dev.ip,
                            norm_mac,
                            dev.vendor,
                            dev.hostname,
                            dev.hostname,
                            trusted_val,
                            now,
                            key,
                        ),
                    )
                    if prev["is_online"] == 0:
                        events.append(
                            NetworkEvent(
                                event_type="device_online",
                                severity="info",
                                device_key=key,
                                ip=dev.ip,
                                mac=norm_mac,
                                message=f"Устройство снова в сети: {dev.ip} ({norm_mac})",
                            )
                        )

                # Сравниваем открытые TCP-порты с предыдущим состоянием
                prev_ports = {
                    int(r["port"])
                    for r in conn.execute(
                        "SELECT port FROM open_ports WHERE device_key = ?",
                        (key,),
                    ).fetchall()
                }
                current_ports = set(dev.open_ports)

                for port in sorted(current_ports - prev_ports):
                    conn.execute(
                        "INSERT INTO open_ports (device_key, port, first_seen, last_seen) VALUES (?, ?, ?, ?)",
                        (key, port, now, now),
                    )
                    severity = "critical" if port in RISKY_PORTS else "warning"
                    events.append(
                        NetworkEvent(
                            event_type="new_port",
                            severity=severity,
                            device_key=key,
                            ip=dev.ip,
                            mac=norm_mac,
                            port=port,
                            message=f"Обнаружен новый открытый порт {port}/TCP на {dev.ip} ({norm_mac})",
                        )
                    )

                for port in sorted(current_ports & prev_ports):
                    conn.execute(
                        "UPDATE open_ports SET last_seen = ? WHERE device_key = ? AND port = ?",
                        (now, key, port),
                    )

                for port in sorted(prev_ports - current_ports):
                    conn.execute(
                        "DELETE FROM open_ports WHERE device_key = ? AND port = ?",
                        (key, port),
                    )
                    events.append(
                        NetworkEvent(
                            event_type="closed_port",
                            severity="info",
                            device_key=key,
                            ip=dev.ip,
                            mac=norm_mac,
                            port=port,
                            message=f"Порт {port}/TCP закрылся на {dev.ip} ({norm_mac})",
                        )
                    )

            # Помечаем пропавшие устройства как offline
            for key, prev in existing_rows.items():
                if key not in seen_keys and prev["is_online"] == 1:
                    conn.execute(
                        "UPDATE devices SET is_online = 0 WHERE device_key = ?",
                        (key,),
                    )
                    events.append(
                        NetworkEvent(
                            event_type="device_offline",
                            severity="info",
                            device_key=key,
                            ip=prev["ip"],
                            mac=prev["mac"],
                            message=f"Устройство вышло из сети: {prev['ip']} ({prev['mac']})",
                        )
                    )

            for ev in events:
                conn.execute(
                    """
                    INSERT INTO events (created_at, event_type, severity, device_key, ip, mac, port, message)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (now, ev.event_type, ev.severity, ev.device_key, ev.ip, ev.mac, ev.port, ev.message),
                )

            conn.execute(
                "INSERT INTO scans (scanned_at, devices_found, new_events) VALUES (?, ?, ?)",
                (now, len(devices), len(events)),
            )

        return events

    def set_trusted(self, mac_or_key: str, trusted: bool) -> bool:
        """Обновляет признак доверенного устройства в базе данных."""
        key = normalize_mac(mac_or_key)
        with self._connect() as conn:
            cur = conn.execute(
                "UPDATE devices SET is_trusted = ? WHERE device_key = ? OR mac = ?",
                (1 if trusted else 0, key, key),
            )
            return cur.rowcount > 0

    def get_snapshot(self, event_limit: int = 40) -> dict[str, Any]:
        """Возвращает полное текущее состояние для веб-панели и HTML-отчёта."""
        with self._connect() as conn:
            dev_rows = conn.execute(
                "SELECT * FROM devices ORDER BY is_online DESC, is_trusted ASC, ip ASC"
            ).fetchall()

            port_rows = conn.execute(
                "SELECT device_key, port FROM open_ports ORDER BY port ASC"
            ).fetchall()
            ports_by_key: dict[str, list[int]] = {}
            for row in port_rows:
                ports_by_key.setdefault(row["device_key"], []).append(int(row["port"]))

            devices = []
            for row in dev_rows:
                item = dict(row)
                item["is_trusted"] = bool(item["is_trusted"])
                item["is_online"] = bool(item["is_online"])
                item["open_ports"] = ports_by_key.get(row["device_key"], [])
                devices.append(item)

            events = [
                dict(r)
                for r in conn.execute(
                    "SELECT * FROM events ORDER BY id DESC LIMIT ?",
                    (event_limit,),
                ).fetchall()
            ]
            last_scan_row = conn.execute(
                "SELECT * FROM scans ORDER BY id DESC LIMIT 1"
            ).fetchone()

            return {
                "generated_at": utc_now_iso(),
                "last_scan": dict(last_scan_row) if last_scan_row else None,
                "devices": devices,
                "events": events,
            }
`,
  },
  {
    path: 'netguard/notifier.py',
    language: 'python',
    category: 'core',
    summary: 'Уведомления в Telegram через Bot API (чистый urllib, безопасное экранирование HTML).',
    content: `"""Отправка уведомлений о безопасности в Telegram."""

from __future__ import annotations

import html
import json
import logging
import urllib.error
import urllib.request

from netguard.config import Config
from netguard.database import NetworkEvent

logger = logging.getLogger("netguard.notifier")


def format_events_message(events: list[NetworkEvent]) -> str:
    """Форматирует важные события (новое устройство или новый порт) для Telegram."""
    lines = ["<b>NetGuard: обнаружены изменения в сети</b>", ""]
    for ev in events:
        if ev.severity == "critical":
            label = "ВЫСОКИЙ РИСК"
        elif ev.severity == "warning":
            label = "ВНИМАНИЕ"
        else:
            label = "ИНФО"
        lines.append(f"• <b>[{label}]</b> {html.escape(ev.message)}")
    return "\\n".join(lines)


def send_telegram_message(token: str, chat_id: str, text: str, timeout: float = 8.0) -> bool:
    """Отправляет сообщение в Telegram Bot API с обработкой сетевых ошибок."""
    url = f"https://api.telegram.org/bot{token}/sendMessage"
    payload = json.dumps(
        {
            "chat_id": chat_id,
            "text": text,
            "parse_mode": "HTML",
            "disable_web_page_preview": True,
        }
    ).encode("utf-8")

    request = urllib.request.Request(
        url,
        data=payload,
        headers={"Content-Type": "application/json"},
        method="POST",
    )

    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            return 200 <= response.status < 300
    except urllib.error.HTTPError as exc:
        logger.error("Telegram API вернул HTTP %s: %s", exc.code, exc.reason)
        return False
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        logger.error("Не удалось отправить сообщение в Telegram: %s", exc)
        return False


def notify_events(config: Config, events: list[NetworkEvent]) -> bool:
    """Фильтрует важные события и отправляет уведомление в Telegram."""
    alert_events = [
        ev for ev in events
        if ev.event_type in {"new_device", "new_port"} and ev.severity in {"warning", "critical"}
    ]
    if not alert_events:
        return False

    message = format_events_message(alert_events)

    if not config.telegram_enabled:
        logger.info("Telegram отключён в конфиге. Событий: %d", len(alert_events))
        return False

    if not config.telegram_bot_token or not config.telegram_chat_id:
        logger.info(
            "TELEGRAM_BOT_TOKEN или TELEGRAM_CHAT_ID не заданы в .env — уведомление записано только в лог: %s",
            "; ".join(ev.message for ev in alert_events),
        )
        return False

    ok = send_telegram_message(
        token=config.telegram_bot_token,
        chat_id=config.telegram_chat_id,
        text=message,
    )
    if ok:
        logger.info("Отправлено уведомление в Telegram (%d событий).", len(alert_events))
    return ok
`,
  },
  {
    path: 'netguard/reporter.py',
    language: 'python',
    category: 'core',
    summary: 'Генератор автономного HTML-отчёта с понятными рекомендациями по защите портов.',
    content: `"""Генерация HTML-отчёта о состоянии сети и рекомендациями по защите."""

from __future__ import annotations

import html
from pathlib import Path
from typing import Any

PORT_RECOMMENDATIONS: dict[int, tuple[str, str, str]] = {
    21: ("FTP", "Высокий", "Передаёт пароли открытым текстом. Отключите FTP и используйте SFTP (порт 22)."),
    22: ("SSH", "Средний", "Отключите вход по паролю и под root, используйте SSH-ключи и ограничьте доступ по IP."),
    23: ("Telnet", "Высокий", "Критически небезопасен — трафик не шифруется. Немедленно отключите Telnet."),
    53: ("DNS", "Низкий", "Нормально для роутера. На обычных ПК проверьте, зачем открыт DNS-сервер."),
    80: ("HTTP", "Средний", "Трафик без шифрования. Для админ-панелей перейдите на HTTPS."),
    135: ("RPC", "Высокий", "Ограничьте межсетевым экраном внутри локальной сети; не пробрасывайте наружу."),
    139: ("NetBIOS", "Высокий", "Устаревший протокол обмена файлами. Отключите NetBIOS поверх TCP/IP."),
    443: ("HTTPS", "Низкий", "Убедитесь, что сертификат действителен и прошивка устройства обновлена."),
    445: ("SMB", "Высокий", "Частая цель вирусов-шифровальщиков. Закройте доступ из гостевой сети и включите SMBv3."),
    3306: ("MySQL", "Высокий", "База данных не должна слушать локальную сеть без необходимости. Привяжите к 127.0.0.1."),
    3389: ("RDP", "Высокий", "Включите NLA, сложные пароли и доступ только через VPN (не открывайте в интернет!)."),
    5432: ("PostgreSQL", "Высокий", "Ограничьте доступ в pg_hba.conf только нужными хостами."),
    5900: ("VNC", "Высокий", "Часто без надёжного шифрования. Используйте поверх SSH-туннеля или VPN."),
    8080: ("HTTP-Alt", "Средний", "Проверьте, не оставлена ли открытая тестовая или админ-панель без пароля."),
    8443: ("HTTPS-Alt", "Низкий", "Обновите панель управления и включите двухфакторную аутентификацию."),
}


def build_recommendations(devices: list[dict[str, Any]]) -> list[dict[str, str]]:
    """Формирует понятный список рекомендаций на основе найденных устройств и портов."""
    recs: list[dict[str, str]] = []
    untrusted = [d for d in devices if not d.get("is_trusted")]
    if untrusted:
        ips = ", ".join(d["ip"] for d in untrusted[:8])
        recs.append(
            {
                "level": "Внимание",
                "title": f"Недоверенные устройства ({len(untrusted)})",
                "detail": (
                    f"Обнаружены устройства вне белого списка: {ips}. "
                    "Проверьте, принадлежат ли они вам, и при необходимости добавьте MAC в trusted_macs "
                    "или заблокируйте в панели роутера."
                ),
            }
        )

    for dev in devices:
        for port in dev.get("open_ports", []):
            if port in PORT_RECOMMENDATIONS:
                service, level, advice = PORT_RECOMMENDATIONS[port]
                if level in {"Высокий", "Средний"}:
                    recs.append(
                        {
                            "level": level,
                            "title": f"{dev['ip']} — порт {port} ({service})",
                            "detail": advice,
                        }
                    )

    if not recs:
        recs.append(
            {
                "level": "Норма",
                "title": "Критичных рисков не обнаружено",
                "detail": "Все активные устройства находятся в доверенном списке, а опасные порты закрыты.",
            }
        )
    return recs


def render_html_report(snapshot: dict[str, Any]) -> str:
    """Рендерит самодостаточный HTML-отчёт (без внешних CDN и скриптов)."""
    devices: list[dict[str, Any]] = snapshot.get("devices", [])
    events: list[dict[str, Any]] = snapshot.get("events", [])
    generated_at = html.escape(str(snapshot.get("generated_at", "")))

    online_count = sum(1 for d in devices if d.get("is_online"))
    trusted_count = sum(1 for d in devices if d.get("is_trusted"))
    untrusted_count = len(devices) - trusted_count
    total_ports = sum(len(d.get("open_ports", [])) for d in devices)

    device_rows = []
    for dev in devices:
        status_text = "В сети" if dev["is_online"] else "Офлайн"
        trust_text = "Доверенное" if dev["is_trusted"] else "Недоверенное"
        trust_color = "#047857" if dev["is_trusted"] else "#b45309"
        ports_str = ", ".join(str(p) for p in dev.get("open_ports", [])) or "—"
        device_rows.append(
            f"<tr>"
            f"<td><code>{html.escape(dev['ip'])}</code></td>"
            f"<td><code>{html.escape(dev['mac'])}</code></td>"
            f"<td>{html.escape(dev.get('vendor') or '—')}</td>"
            f"<td>{html.escape(dev.get('hostname') or '—')}</td>"
            f"<td>{status_text}</td>"
            f"<td style='color:{trust_color};font-weight:600'>{trust_text}</td>"
            f"<td><code>{html.escape(ports_str)}</code></td>"
            f"</tr>"
        )

    rec_items = []
    for rec in build_recommendations(devices):
        color = (
            "#b91c1c"
            if rec["level"] == "Высокий"
            else "#b45309"
            if rec["level"] in {"Средний", "Внимание"}
            else "#047857"
        )
        rec_items.append(
            f"<li class='rec-item'>"
            f"<strong style='color:{color}'>[{html.escape(rec['level'])}]</strong> "
            f"<strong>{html.escape(rec['title'])}</strong><br/>"
            f"<span>{html.escape(rec['detail'])}</span>"
            f"</li>"
        )

    event_rows = [
        f"<tr>"
        f"<td><code>{html.escape(str(ev.get('created_at', '')))}</code></td>"
        f"<td>{html.escape(str(ev.get('severity', '')))}</td>"
        f"<td>{html.escape(str(ev.get('message', '')))}</td>"
        f"</tr>"
        for ev in events[:25]
    ]

    return f"""<!doctype html>
<html lang="ru">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>NetGuard — Отчёт о безопасности сети</title>
  <style>
    body {{ font-family: system-ui, -apple-system, sans-serif; background: #f8fafc; color: #0f172a; margin: 0; padding: 32px; line-height: 1.5; }}
    .wrap {{ max-width: 1120px; margin: 0 auto; }}
    h1 {{ margin: 0 0 6px; font-size: 28px; }}
    h2 {{ margin: 32px 0 12px; font-size: 20px; border-bottom: 1px solid #cbd5e1; padding-bottom: 6px; }}
    .meta {{ color: #475569; font-size: 14px; margin-bottom: 24px; }}
    .grid {{ display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 16px; margin-bottom: 24px; }}
    .stat {{ background: #fff; border: 1px solid #e2e8f0; border-radius: 10px; padding: 16px; }}
    .stat .label {{ font-size: 13px; color: #64748b; }}
    .stat .value {{ font-size: 28px; font-weight: 700; margin-top: 4px; font-variant-numeric: tabular-nums; }}
    table {{ width: 100%; border-collapse: collapse; background: #fff; border: 1px solid #e2e8f0; border-radius: 10px; overflow: hidden; font-size: 14px; }}
    th, td {{ text-align: left; padding: 10px 12px; border-bottom: 1px solid #e2e8f0; }}
    th {{ background: #f1f5f9; font-weight: 600; color: #334155; }}
    tr:last-child td {{ border-bottom: none; }}
    code {{ font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 13px; }}
    .recs {{ list-style: none; padding: 0; margin: 0; display: grid; gap: 10px; }}
    .rec-item {{ background: #fff; border: 1px solid #e2e8f0; border-radius: 10px; padding: 14px 16px; font-size: 14px; }}
  </style>
</head>
<body>
  <div class="wrap">
    <h1>NetGuard — Отчёт о безопасности локальной сети</h1>
    <div class="meta">Сформирован: {generated_at} · Только для внутреннего аудита вашей сети</div>
    <div class="grid">
      <div class="stat"><div class="label">Всего устройств</div><div class="value">{len(devices)}</div></div>
      <div class="stat"><div class="label">Сейчас в сети</div><div class="value">{online_count}</div></div>
      <div class="stat"><div class="label">Доверенных / новых</div><div class="value">{trusted_count} / {untrusted_count}</div></div>
      <div class="stat"><div class="label">Открытых TCP-портов</div><div class="value">{total_ports}</div></div>
    </div>

    <h2>Рекомендации по защите</h2>
    <ul class="recs">{''.join(rec_items)}</ul>

    <h2>Обнаруженные устройства</h2>
    <table>
      <thead>
        <tr><th>IP</th><th>MAC</th><th>Производитель</th><th>Имя</th><th>Статус</th><th>Доверие</th><th>Открытые порты</th></tr>
      </thead>
      <tbody>{''.join(device_rows) or '<tr><td colspan="7">Устройства пока не обнаружены.</td></tr>'}</tbody>
    </table>

    <h2>Последние события (SQLite)</h2>
    <table>
      <thead>
        <tr><th>Время</th><th>Уровень</th><th>Описание</th></tr>
      </thead>
      <tbody>{''.join(event_rows) or '<tr><td colspan="3">Журнал событий пуст.</td></tr>'}</tbody>
    </table>
  </div>
</body>
</html>
"""


def write_html_report(snapshot: dict[str, Any], report_path: str | Path) -> Path:
    """Сохраняет HTML-отчёт на диск и возвращает путь к файлу."""
    target = Path(report_path)
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(render_html_report(snapshot), encoding="utf-8")
    return target
`,
  },
  {
    path: 'netguard/web.py',
    language: 'python',
    category: 'core',
    summary: 'Локальная веб-панель (только 127.0.0.1) на встроенном ThreadingHTTPServer.',
    content: `"""Простая локальная веб-панель NetGuard (привязана строго к 127.0.0.1)."""

from __future__ import annotations

import json
import logging
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any
from urllib.parse import urlparse

from netguard.config import Config
from netguard.database import Database
from netguard.reporter import render_html_report

logger = logging.getLogger("netguard.web")

DASHBOARD_HTML = """<!doctype html>
<html lang="ru">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>NetGuard — Локальный монитор</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: #f8fafc; color: #0f172a; margin: 0; padding: 24px; }
    .wrap { max-width: 1120px; margin: 0 auto; }
    header { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px; margin-bottom: 24px; }
    h1 { margin: 0; font-size: 24px; }
    .sub { color: #475569; font-size: 13px; margin-top: 4px; }
    .actions { display: flex; gap: 8px; }
    button, a.btn { background: #0f172a; color: #fff; border: none; border-radius: 8px; padding: 8px 14px; font-size: 13px; cursor: pointer; text-decoration: none; }
    button.sec, a.btn.sec { background: #fff; color: #0f172a; border: 1px solid #cbd5e1; }
    table { width: 100%; border-collapse: collapse; background: #fff; border: 1px solid #e2e8f0; border-radius: 10px; overflow: hidden; font-size: 14px; margin-bottom: 24px; }
    th, td { text-align: left; padding: 10px 12px; border-bottom: 1px solid #e2e8f0; }
    th { background: #f1f5f9; }
    code { font-family: ui-monospace, monospace; font-size: 13px; }
  </style>
</head>
<body>
  <div class="wrap">
    <header>
      <div>
        <h1>NetGuard — Локальная панель</h1>
        <div class="sub" id="meta">Загрузка данных…</div>
      </div>
      <div class="actions">
        <button class="sec" onclick="loadData()">Обновить</button>
        <a class="btn" href="/report" target="_blank">Открыть HTML-отчёт</a>
      </div>
    </header>
    <h2>Устройства</h2>
    <table>
      <thead><tr><th>IP</th><th>MAC</th><th>Производитель</th><th>Имя</th><th>Порты</th><th>Доверие</th><th>Действие</th></tr></thead>
      <tbody id="devices"></tbody>
    </table>
    <h2>Последние события</h2>
    <table>
      <thead><tr><th>Время</th><th>Уровень</th><th>Сообщение</th></tr></thead>
      <tbody id="events"></tbody>
    </table>
  </div>
  <script>
    function esc(s) {
      return String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    }
    async function toggleTrust(key, trusted) {
      await fetch('/api/trust', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({device_key: key, trusted})
      });
      await loadData();
    }
    async function loadData() {
      const res = await fetch('/api/status');
      const data = await res.json();
      const scan = data.last_scan ? data.last_scan.scanned_at : 'ещё не выполнялось';
      document.getElementById('meta').textContent = 'Последнее сканирование: ' + scan + ' · Доступно только на 127.0.0.1';
      document.getElementById('devices').innerHTML = data.devices.map(d => \`
        <tr>
          <td><code>\${esc(d.ip)}</code></td>
          <td><code>\${esc(d.mac)}</code></td>
          <td>\${esc(d.vendor)}</td>
          <td>\${esc(d.hostname || '—')}</td>
          <td><code>\${esc((d.open_ports || []).join(', ') || '—')}</code></td>
          <td style="color:\${d.is_trusted ? '#047857' : '#b45309'};font-weight:600">\${d.is_trusted ? 'Доверенное' : 'Новое'}</td>
          <td><button class="sec" onclick="toggleTrust('\${esc(d.device_key)}', \${!d.is_trusted})">\${d.is_trusted ? 'Снять доверие' : 'Доверять'}</button></td>
        </tr>
      \`).join('') || '<tr><td colspan="7">Пока нет записей.</td></tr>';
      document.getElementById('events').innerHTML = data.events.map(e => \`
        <tr><td><code>\${esc(e.created_at)}</code></td><td>\${esc(e.severity)}</td><td>\${esc(e.message)}</td></tr>
      \`).join('') || '<tr><td colspan="3">Событий нет.</td></tr>';
    }
    loadData();
    setInterval(loadData, 15000);
  </script>
</body>
</html>
"""


def make_handler(db: Database, config: Config) -> type[BaseHTTPRequestHandler]:
    """Создаёт HTTP-обработчик с замыканием на SQLite и конфиг."""

    allowed_origins = {
        f"http://127.0.0.1:{config.web_port}",
        f"http://localhost:{config.web_port}",
    }

    class NetGuardHandler(BaseHTTPRequestHandler):
        def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
            logger.debug("HTTP %s", format % args)

        def _send_bytes(self, code: int, body: bytes, content_type: str) -> None:
            self.send_response(code)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self) -> None:  # noqa: N802
            path = urlparse(self.path).path
            if path == "/":
                self._send_bytes(200, DASHBOARD_HTML.encode("utf-8"), "text/html; charset=utf-8")
            elif path == "/api/status":
                payload = json.dumps(db.get_snapshot(event_limit=50), ensure_ascii=False).encode("utf-8")
                self._send_bytes(200, payload, "application/json; charset=utf-8")
            elif path == "/report":
                html_doc = render_html_report(db.get_snapshot(event_limit=50)).encode("utf-8")
                self._send_bytes(200, html_doc, "text/html; charset=utf-8")
            else:
                self._send_bytes(404, b"Not Found", "text/plain; charset=utf-8")

        def do_POST(self) -> None:  # noqa: N802
            path = urlparse(self.path).path
            if path != "/api/trust":
                self._send_bytes(404, b"Not Found", "text/plain; charset=utf-8")
                return

            origin = self.headers.get("Origin")
            if origin and origin not in allowed_origins:
                self._send_bytes(403, b"Forbidden Origin", "text/plain; charset=utf-8")
                return

            try:
                length = int(self.headers.get("Content-Length", "0"))
                if length <= 0 or length > 4096:
                    raise ValueError("invalid length")
                body = json.loads(self.rfile.read(length).decode("utf-8"))
                device_key = str(body.get("device_key", "")).strip()
                trusted = bool(body.get("trusted", False))
            except (ValueError, json.JSONDecodeError):
                self._send_bytes(400, b"Bad Request", "text/plain; charset=utf-8")
                return

            updated = db.set_trusted(device_key, trusted)
            payload = json.dumps({"ok": updated}, ensure_ascii=False).encode("utf-8")
            self._send_bytes(200 if updated else 404, payload, "application/json; charset=utf-8")

    return NetGuardHandler


def run_web_server(config: Config, db: Database) -> ThreadingHTTPServer:
    """Запускает локальный HTTP-сервер (127.0.0.1)."""
    server = ThreadingHTTPServer((config.web_host, config.web_port), make_handler(db, config))
    logger.info("Локальная веб-панель доступна на http://%s:%d", config.web_host, config.web_port)
    return server
`,
  },
  {
    path: 'main.py',
    language: 'python',
    category: 'core',
    summary: 'Точка входа CLI: разовый скан, демон, локальный веб-интерфейс, отчёт и доверие.',
    content: `"""Точка входа CLI для NetGuard."""

from __future__ import annotations

import argparse
import signal
import sys
import threading
import time

from netguard.config import ConfigError, load_config
from netguard.database import Database
from netguard.logging_setup import setup_logging
from netguard.notifier import notify_events
from netguard.reporter import write_html_report
from netguard.scanner import discover_network
from netguard.web import run_web_server


def run_single_scan(config_path: str) -> int:
    """Выполняет один цикл: сканирование -> SQLite -> Telegram -> HTML-отчёт."""
    config = load_config(config_path)
    logger = setup_logging(config.log_path)
    db = Database(config.db_path)

    devices = discover_network(config)
    events = db.apply_scan(devices, trusted_macs=config.trusted_macs)
    notify_events(config, events)
    report_path = write_html_report(db.get_snapshot(event_limit=50), config.report_path)

    logger.info(
        "Цикл завершён: устройств=%d, событий=%d, отчёт=%s",
        len(devices),
        len(events),
        report_path,
    )
    return 0


def run_daemon(config_path: str, with_web: bool = True) -> int:
    """Запускает периодический мониторинг и (опционально) локальную веб-панель."""
    config = load_config(config_path)
    logger = setup_logging(config.log_path)
    db = Database(config.db_path)
    db.sync_trusted_from_config(config.trusted_macs)

    stop_event = threading.Event()

    def handle_signal(signum: int, _frame: object) -> None:
        logger.info("Получен сигнал %s, корректное завершение…", signum)
        stop_event.set()

    signal.signal(signal.SIGINT, handle_signal)
    signal.signal(signal.SIGTERM, handle_signal)

    server = None
    if with_web:
        server = run_web_server(config, db)
        web_thread = threading.Thread(target=server.serve_forever, daemon=True)
        web_thread.start()

    try:
        while not stop_event.is_set():
            started = time.monotonic()
            try:
                devices = discover_network(config)
                events = db.apply_scan(devices, trusted_macs=config.trusted_macs)
                notify_events(config, events)
                write_html_report(db.get_snapshot(event_limit=50), config.report_path)
            except Exception as exc:
                logger.exception("Ошибка во время цикла сканирования: %s", exc)

            elapsed = time.monotonic() - started
            sleep_for = max(5.0, config.scan_interval_seconds - elapsed)
            stop_event.wait(timeout=sleep_for)
    finally:
        if server is not None:
            server.shutdown()
            server.server_close()
        logger.info("NetGuard остановлен.")
    return 0


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        prog="netguard",
        description="NetGuard — безопасный монитор локальной сети для дома и малого офиса.",
    )
    parser.add_argument("--config", default="config.json", help="Путь к config.json")
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--once", action="store_true", help="Выполнить одно сканирование и выйти")
    group.add_argument("--daemon", action="store_true", help="Работать циклически с веб-панелью")
    group.add_argument("--web", action="store_true", help="Запустить только локальную веб-панель")
    group.add_argument("--report", action="store_true", help="Пересобрать HTML-отчёт из SQLite")
    group.add_argument("--trust", metavar="MAC", help="Пометить устройство как доверенное")
    group.add_argument("--untrust", metavar="MAC", help="Снять метку доверия с устройства")
    parser.add_argument("--no-web", action="store_true", help="Отключить веб-панель в режиме --daemon")
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    try:
        if args.trust or args.untrust:
            config = load_config(args.config)
            db = Database(config.db_path)
            target = args.trust or args.untrust
            ok = db.set_trusted(target, trusted=bool(args.trust))
            print("Обновлено." if ok else "Устройство не найдено в базе.")
            return 0 if ok else 1

        if args.report:
            config = load_config(args.config)
            db = Database(config.db_path)
            path = write_html_report(db.get_snapshot(event_limit=50), config.report_path)
            print(f"HTML-отчёт сохранён: {path}")
            return 0

        if args.web:
            config = load_config(args.config)
            setup_logging(config.log_path)
            db = Database(config.db_path)
            server = run_web_server(config, db)
            try:
                server.serve_forever()
            except KeyboardInterrupt:
                server.shutdown()
                server.server_close()
            return 0

        if args.daemon:
            return run_daemon(args.config, with_web=not args.no_web)

        return run_single_scan(args.config)
    except ConfigError as exc:
        print(f"Ошибка конфигурации: {exc}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
`,
  },
];
