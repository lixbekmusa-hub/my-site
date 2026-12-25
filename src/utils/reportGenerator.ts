export interface PortInfo {
  port: number;
  service: string;
  level: 'Низкий' | 'Средний' | 'Высокий';
  advice: string;
}

export const PORT_CATALOG: Record<number, PortInfo> = {
  21: {
    port: 21,
    service: 'FTP',
    level: 'Высокий',
    advice: 'Передаёт пароли открытым текстом. Отключите FTP и используйте SFTP (порт 22).',
  },
  22: {
    port: 22,
    service: 'SSH',
    level: 'Средний',
    advice: 'Отключите вход по паролю и под root, используйте SSH-ключи и ограничьте доступ по IP.',
  },
  23: {
    port: 23,
    service: 'Telnet',
    level: 'Высокий',
    advice: 'Критически небезопасен — трафик не шифруется. Немедленно отключите Telnet.',
  },
  53: {
    port: 53,
    service: 'DNS',
    level: 'Низкий',
    advice: 'Нормально для роутера. На обычных ПК проверьте, зачем открыт DNS-сервер.',
  },
  80: {
    port: 80,
    service: 'HTTP',
    level: 'Средний',
    advice: 'Трафик без шифрования. Для админ-панелей перейдите на HTTPS.',
  },
  443: {
    port: 443,
    service: 'HTTPS',
    level: 'Низкий',
    advice: 'Убедитесь, что сертификат действителен и прошивка устройства обновлена.',
  },
  445: {
    port: 445,
    service: 'SMB',
    level: 'Высокий',
    advice: 'Частая цель вирусов-шифровальщиков. Закройте доступ из гостевой сети и включите SMBv3.',
  },
  3306: {
    port: 3306,
    service: 'MySQL',
    level: 'Высокий',
    advice: 'База данных не должна слушать локальную сеть без необходимости. Привяжите к 127.0.0.1.',
  },
  3389: {
    port: 3389,
    service: 'RDP',
    level: 'Высокий',
    advice: 'Включите NLA, сложные пароли и доступ только через VPN (не открывайте в интернет!).',
  },
  5900: {
    port: 5900,
    service: 'VNC',
    level: 'Высокий',
    advice: 'Часто без надёжного шифрования. Используйте поверх SSH-туннеля или VPN.',
  },
  8080: {
    port: 8080,
    service: 'HTTP-Alt',
    level: 'Средний',
    advice: 'Проверьте, не оставлена ли открытая тестовая или админ-панель без пароля.',
  },
};

export interface SimulatedDevice {
  key: string;
  ip: string;
  mac: string;
  vendor: string;
  hostname: string;
  deviceType: 'router' | 'laptop' | 'workstation' | 'printer' | 'server' | 'iot';
  isTrusted: boolean;
  isOnline: boolean;
  openPorts: number[];
}

export interface SimulatedEvent {
  id: string;
  timestamp: string;
  type: 'new_device' | 'new_port' | 'closed_port' | 'trusted_change' | 'scan_done';
  severity: 'info' | 'warning' | 'critical';
  message: string;
}

export function validatePrivateCidr(input: string): {
  valid: boolean;
  message: string;
  hostCount?: number;
} {
  const trimmed = input.trim();
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\/(\d{1,2})$/.exec(trimmed);
  if (!match) {
    return {
      valid: false,
      message: 'Укажите подсеть в формате CIDR, например 192.168.1.0/24.',
    };
  }

  const octets = [match[1], match[2], match[3], match[4]].map(Number);
  const prefix = Number(match[5]);

  if (octets.some((o) => o < 0 || o > 255) || prefix < 0 || prefix > 32) {
    return {
      valid: false,
      message: 'Некорректные значения октетов (0–255) или маски (/0–/32).',
    };
  }

  const [a, b] = octets;
  const isPrivate =
    a === 10 ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    a === 127 ||
    (a === 169 && b === 254);

  if (!isPrivate) {
    return {
      valid: false,
      message: `Заблокировано: ${trimmed} — публичная подсеть! NetGuard разрешает только RFC 1918 (10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16).`,
    };
  }

  const numAddresses = 2 ** (32 - prefix);
  if (numAddresses > 512) {
    return {
      valid: false,
      message: `Слишком большая подсеть (${numAddresses} адресов). Лимит по умолчанию в config.json: 512 (например, /24 или /23).`,
    };
  }

  return {
    valid: true,
    hostCount: Math.max(1, numAddresses - 2),
    message: `Разрешённая частная подсеть: ${trimmed} (${Math.max(1, numAddresses - 2)} хостов).`,
  };
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function generateStandaloneHtmlReport(
  subnet: string,
  devices: SimulatedDevice[],
  events: SimulatedEvent[]
): string {
  const now = new Date().toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
  const onlineCount = devices.filter((d) => d.isOnline).length;
  const trustedCount = devices.filter((d) => d.isTrusted).length;
  const untrusted = devices.filter((d) => !d.isTrusted);
  const totalPorts = devices.reduce((sum, d) => sum + d.openPorts.length, 0);

  const recs: Array<{ level: string; title: string; detail: string }> = [];
  if (untrusted.length > 0) {
    recs.push({
      level: 'Внимание',
      title: `Недоверенные устройства (${untrusted.length})`,
      detail: `Проверьте адреса ${untrusted.map((d) => d.ip).join(', ')}. Если устройства ваши — добавьте их MAC в trusted_macs.`,
    });
  }
  for (const dev of devices) {
    for (const p of dev.openPorts) {
      const info = PORT_CATALOG[p];
      if (info && (info.level === 'Высокий' || info.level === 'Средний')) {
        recs.push({
          level: info.level,
          title: `${dev.ip} — порт ${p} (${info.service})`,
          detail: info.advice,
        });
      }
    }
  }
  if (recs.length === 0) {
    recs.push({
      level: 'Норма',
      title: 'Критичных рисков не обнаружено',
      detail: 'Все устройства в списке доверенных, опасные порты закрыты.',
    });
  }

  const deviceRows = devices
    .map((d) => {
      const trustColor = d.isTrusted ? '#047857' : '#b45309';
      return `<tr>
        <td><code>${escapeHtml(d.ip)}</code></td>
        <td><code>${escapeHtml(d.mac)}</code></td>
        <td>${escapeHtml(d.vendor)}</td>
        <td>${escapeHtml(d.hostname || '—')}</td>
        <td style="color:${trustColor};font-weight:600">${d.isTrusted ? 'Доверенное' : 'Новое'}</td>
        <td><code>${escapeHtml(d.openPorts.join(', ') || '—')}</code></td>
      </tr>`;
    })
    .join('');

  const recItems = recs
    .map((r) => {
      const color =
        r.level === 'Высокий'
          ? '#b91c1c'
          : r.level === 'Средний' || r.level === 'Внимание'
            ? '#b45309'
            : '#047857';
      return `<li class="rec-item"><strong style="color:${color}">[${escapeHtml(r.level)}]</strong> <strong>${escapeHtml(r.title)}</strong><br/><span>${escapeHtml(r.detail)}</span></li>`;
    })
    .join('');

  const eventRows = events
    .slice(0, 20)
    .map(
      (e) =>
        `<tr><td><code>${escapeHtml(e.timestamp)}</code></td><td>${escapeHtml(e.severity)}</td><td>${escapeHtml(e.message)}</td></tr>`
    )
    .join('');

  return `<!doctype html>
<html lang="ru">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>NetGuard — Демо-отчёт безопасности (${escapeHtml(subnet)})</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: #f8fafc; color: #0f172a; margin: 0; padding: 32px; line-height: 1.5; }
    .wrap { max-width: 1120px; margin: 0 auto; }
    h1 { margin: 0 0 6px; font-size: 28px; }
    h2 { margin: 28px 0 12px; font-size: 20px; border-bottom: 1px solid #cbd5e1; padding-bottom: 6px; }
    .meta { color: #475569; font-size: 14px; margin-bottom: 24px; }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 16px; margin-bottom: 24px; }
    .stat { background: #fff; border: 1px solid #e2e8f0; border-radius: 10px; padding: 16px; }
    .stat .label { font-size: 13px; color: #64748b; }
    .stat .value { font-size: 28px; font-weight: 700; margin-top: 4px; font-variant-numeric: tabular-nums; }
    table { width: 100%; border-collapse: collapse; background: #fff; border: 1px solid #e2e8f0; border-radius: 10px; overflow: hidden; font-size: 14px; }
    th, td { text-align: left; padding: 10px 12px; border-bottom: 1px solid #e2e8f0; }
    th { background: #f1f5f9; font-weight: 600; color: #334155; }
    tr:last-child td { border-bottom: none; }
    code { font-family: ui-monospace, Menlo, monospace; font-size: 13px; }
    .recs { list-style: none; padding: 0; margin: 0; display: grid; gap: 10px; }
    .rec-item { background: #fff; border: 1px solid #e2e8f0; border-radius: 10px; padding: 14px 16px; font-size: 14px; }
  </style>
</head>
<body>
  <div class="wrap">
    <h1>NetGuard — Отчёт о безопасности локальной сети</h1>
    <div class="meta">Сформирован: ${escapeHtml(now)} · Подсеть: ${escapeHtml(subnet)} · Пример из интерактивного симулятора</div>
    <div class="grid">
      <div class="stat"><div class="label">Всего устройств</div><div class="value">${devices.length}</div></div>
      <div class="stat"><div class="label">Сейчас в сети</div><div class="value">${onlineCount}</div></div>
      <div class="stat"><div class="label">Доверенных / новых</div><div class="value">${trustedCount} / ${untrusted.length}</div></div>
      <div class="stat"><div class="label">Открытых TCP-портов</div><div class="value">${totalPorts}</div></div>
    </div>
    <h2>Рекомендации по защите</h2>
    <ul class="recs">${recItems}</ul>
    <h2>Обнаруженные устройства</h2>
    <table>
      <thead><tr><th>IP</th><th>MAC</th><th>Производитель</th><th>Имя</th><th>Доверие</th><th>Открытые порты</th></tr></thead>
      <tbody>${deviceRows}</tbody>
    </table>
    <h2>Последние события (симуляция SQLite)</h2>
    <table>
      <thead><tr><th>Время</th><th>Уровень</th><th>Описание</th></tr></thead>
      <tbody>${eventRows || '<tr><td colspan="3">Журнал событий пуст.</td></tr>'}</tbody>
    </table>
  </div>
</body>
</html>`;
}
